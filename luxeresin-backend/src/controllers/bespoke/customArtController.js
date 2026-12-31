import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Joi from 'joi';
import fs from 'fs';
import { v2 as cloudinary } from 'cloudinary';
import {
    CustomArtRequest,
    BespokeConfig,
    Coupon,
    CouponRedemption,
    Counter,
} from '../../models/index.js';
import { hasUserRedeemedCoupon } from '../order/couponController.js'; // Apne couponController ke exact path se match kar lein
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';
import {
    CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET,
} from '../../config/index.js';

cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
});

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Concurrency Guards (Zero race conditions & zero duplicate Razorpay API hits)
const inFlightBespokeReconciliations = new Map();
const inFlightUserSubmissions = new Set();

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB hard cap
const COUPON_CODE_REGEX = /^[A-Z0-9_-]{2,32}$/;

const ACTIVE_UNPAID_STATUSES = ['PENDING', 'REVIEWING', 'ACCEPTED', 'AWAITING_ADVANCE'];
const UNPAID_QUOTE_STATUSES = new Set(ACTIVE_UNPAID_STATUSES);
const ALLOWED_PAID_FLOW_STATUSES = new Set(['PAID', 'IN_MAKING', 'SHIPPED', 'DELIVERED']);

const escapeHtml = (value = '') =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const sanitizeSubject = (value = '') => String(value).replace(/[\r\n]+/g, ' ').trim();

const safeUnlink = (filePath) => {
    if (!filePath) return;
    try {
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
        // Temp file already cleaned
    }
};

// ANTI-HACKER MAGIC-BYTE VERIFICATION: Spoofed MIME/SVG/HTML/Polyglot uploads ko Cloudinary se pehle block karega
const isValidImageBinary = (filePath) => {
    if (!filePath) return false;
    let fd = null;
    try {
        const stats = fs.statSync(filePath);
        if (!stats.isFile() || stats.size <= 0 || stats.size > MAX_UPLOAD_BYTES) {
            return false;
        }
        const buf = Buffer.alloc(12);
        fd = fs.openSync(filePath, 'r');
        const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
        if (bytesRead < 12) return false;

        // JPEG: FF D8 FF
        const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        const isPng =
            buf[0] === 0x89 &&
            buf[1] === 0x50 &&
            buf[2] === 0x4e &&
            buf[3] === 0x47 &&
            buf[4] === 0x0d &&
            buf[5] === 0x0a &&
            buf[6] === 0x1a &&
            buf[7] === 0x0a;
        // WEBP: RIFF....WEBP
        const isWebp =
            buf.toString('ascii', 0, 4) === 'RIFF' &&
            buf.toString('ascii', 8, 12) === 'WEBP';

        return isJpeg || isPng || isWebp;
    } catch {
        return false;
    } finally {
        if (fd !== null) {
            try {
                fs.closeSync(fd);
            } catch {
                // ignore
            }
        }
    }
};

const isSafeHttpUrl = (rawUrl) => {
    if (!rawUrl) return true;
    try {
        const parsed = new URL(rawUrl);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
};

const formatSafeWalletSocketPayload = (wallet) => {
    const balanceInPaise = Number(wallet?.balanceInPaise || 0);
    const lifetimeCreditedInPaise = Number(wallet?.lifetimeCreditedInPaise || 0);
    const lifetimeDebitedInPaise = Number(wallet?.lifetimeDebitedInPaise || 0);

    return {
        _id: wallet._id,
        balanceInPaise,
        balanceInRupees: Number((balanceInPaise / 100).toFixed(2)),
        pinSet: Boolean(wallet.pinSet),
        isFrozen: Boolean(wallet.isFrozen),
        frozenReason: wallet.isFrozen ? wallet.frozenReason || '' : '',
        isPinLocked: Boolean(wallet.pinLockedUntil && new Date(wallet.pinLockedUntil) > new Date()),
        pinLockedUntil: wallet.pinLockedUntil || null,
        lifetimeCreditedInRupees: Number((lifetimeCreditedInPaise / 100).toFixed(2)),
        lifetimeDebitedInRupees: Number((lifetimeDebitedInPaise / 100).toFixed(2)),
        updatedAt: wallet.updatedAt,
    };
};

const dispatchEmailAsync = (mailOptions, label) => {
    sendEmail(mailOptions).catch((err) => {
        console.error(`❌ ${label} email failed:`, err.message);
    });
};

const emitBespokePrivateUpdate = (io, requestDoc) => {
    if (!io || !requestDoc) return;
    const ownerId = requestDoc.user?._id?.toString() || requestDoc.user?.toString();
    io.to('admins_room').emit('custom-art-updated', requestDoc);
    if (ownerId) {
        io.to(`user_${ownerId}`).emit('custom-art-updated', requestDoc);
    }
};

// ZERO-TRUST COUPON EVALUATOR FOR BESPOKE QUOTES
const evaluateBespokeCoupon = async ({
    rawCode,
    baseAmount,
    userId,
    session = null,
}) => {
    const cleanCode = typeof rawCode === 'string' ? rawCode.trim().toUpperCase() : '';
    if (!cleanCode) {
        return {
            couponDoc: null,
            couponCode: null,
            discountAmount: 0,
            finalPayableAmount: baseAmount,
        };
    }

    if (!COUPON_CODE_REGEX.test(cleanCode)) {
        throw CustomErrorHandler.badRequest('Invalid coupon code format.');
    }

    const config = await BespokeConfig.getActiveConfig();
    if (!config.allowCoupons) {
        throw CustomErrorHandler.badRequest('Coupons are currently disabled for bespoke commissions.');
    }

    const couponQuery = Coupon.findOne({ code: cleanCode })
        .select('_id code discountType discountValue minCartValue expiryDate isActive')
        .lean()
        .maxTimeMS(2500);
    if (session) couponQuery.session(session);

    const couponDoc = await couponQuery;
    if (!couponDoc) {
        throw CustomErrorHandler.notFound('Invalid coupon code.');
    }
    if (!couponDoc.isActive) {
        throw CustomErrorHandler.badRequest('This coupon is no longer active.');
    }
    if (new Date(couponDoc.expiryDate) < new Date()) {
        throw CustomErrorHandler.badRequest('This coupon has expired.');
    }

    const alreadyUsed = await hasUserRedeemedCoupon(couponDoc._id, userId, session);
    if (alreadyUsed) {
        throw CustomErrorHandler.badRequest('You have already used this coupon code once!');
    }

    if (baseAmount < Number(couponDoc.minCartValue || 0)) {
        const shortfall = Math.ceil(Number(couponDoc.minCartValue) - baseAmount);
        throw CustomErrorHandler.badRequest(
            `Minimum quote value of ₹${Number(couponDoc.minCartValue).toLocaleString('en-IN')} required (short by ₹${shortfall.toLocaleString('en-IN')}).`
        );
    }

    let discountAmount = 0;
    if (couponDoc.discountType === 'FLAT') {
        discountAmount = Math.max(0, Math.min(Number(couponDoc.discountValue) || 0, baseAmount));
    } else if (couponDoc.discountType === 'PERCENTAGE') {
        discountAmount = Math.max(
            0,
            Math.min(Math.round((baseAmount * Number(couponDoc.discountValue || 0)) / 100), baseAmount)
        );
    }

    const finalPayableAmount = Math.round(baseAmount - discountAmount);
    if (finalPayableAmount < 1) {
        throw CustomErrorHandler.badRequest(
            'Coupon discount cannot reduce payable amount below ₹1.'
        );
    }

    return {
        couponDoc,
        couponCode: couponDoc.code,
        discountAmount,
        finalPayableAmount,
    };
};

// Parse selectedAddons safely from multipart/form-data
const parseSelectedAddons = (raw) => {
    if (!raw) return [];
    if (Array.isArray(raw)) {
        return [...new Set(raw.map((item) => String(item || '').trim()).filter(Boolean))];
    }
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return [];
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) {
                    return [...new Set(parsed.map((item) => String(item || '').trim()).filter(Boolean))];
                }
            } catch {
                return [];
            }
        }
        return [trimmed];
    }
    return [];
};

const getEffectivePayableAmount = (reqDoc) => {
    const finalPayable = Number(reqDoc?.finalPayableAmount || 0);
    if (finalPayable > 0) return finalPayable;
    return Number(reqDoc?.estimatedPrice || 0);
};

// REUSABLE ATOMIC ACID BESPOKE FINALIZER (Frontend Verify + Auto-Reconcile + Razorpay Webhook)
export const finalizeBespokePayment = async ({
    customArtId = null,
    razorpayOrderId = null,
    razorpayPaymentId,
    expectedAmountInPaise = null,
    io = null,
    source = 'FRONTEND_VERIFY',
}) => {
    if (customArtId && !mongoose.Types.ObjectId.isValid(customArtId)) {
        throw CustomErrorHandler.badRequest('Invalid custom art request ID.');
    }
    if (!customArtId && !razorpayOrderId) {
        throw CustomErrorHandler.badRequest('Missing custom art reference identifier.');
    }
    if (typeof razorpayPaymentId !== 'string' || !razorpayPaymentId.trim()) {
        throw CustomErrorHandler.badRequest('Missing valid Razorpay payment ID.');
    }

    const cleanPaymentId = razorpayPaymentId.trim();
    const query = customArtId ? { _id: customArtId } : { razorpayOrderId };
    const existing = await CustomArtRequest.findOne(query);

    if (!existing) {
        throw CustomErrorHandler.notFound('Custom art request not found!');
    }

    if (existing.paymentStatus === 'COMPLETED' || existing.paymentStatus === 'REFUNDED') {
        const populatedExisting = await CustomArtRequest.findById(existing._id).populate(
            'user',
            'full_name name email'
        );
        return { alreadyProcessed: true, request: populatedExisting };
    }

    const payableAmount = getEffectivePayableAmount(existing);
    if (expectedAmountInPaise !== null) {
        const expectedPaise = Math.round(payableAmount * 100);
        if (Number(expectedAmountInPaise) !== expectedPaise) {
            throw CustomErrorHandler.badRequest('Paid amount mismatch detected! Credit blocked.');
        }
    }

    const session = await mongoose.startSession();
    let finalizedId = null;
    let alreadyProcessed = false;

    try {
        await session.withTransaction(async () => {
            // Replay Guard: Ek Razorpay Payment ID kabhi 2 alag bespoke requests par apply nahi hoga
            const duplicatePayment = await CustomArtRequest.findOne({
                razorpayPaymentId: cleanPaymentId,
                _id: { $ne: existing._id },
            })
                .select('_id')
                .session(session)
                .lean();

            if (duplicatePayment) {
                throw CustomErrorHandler.badRequest(
                    'This payment transaction has already been applied to another bespoke order.'
                );
            }

            // Atomic Claim Lock
            const updated = await CustomArtRequest.findOneAndUpdate(
                {
                    _id: existing._id,
                    paymentStatus: { $nin: ['COMPLETED', 'REFUNDED'] },
                },
                {
                    $set: {
                        status: 'PAID',
                        paymentMethod: 'RAZORPAY',
                        paymentStatus: 'COMPLETED',
                        amountPaid: payableAmount,
                        advancePaid: payableAmount,
                        finalPayableAmount: payableAmount,
                        razorpayOrderId: razorpayOrderId || existing.razorpayOrderId,
                        razorpayPaymentId: cleanPaymentId,
                        utrNumber: cleanPaymentId,
                        paidAt: new Date(),
                    },
                },
                { returnDocument: 'after', session }
            );

            if (!updated) {
                alreadyProcessed = true;
                finalizedId = existing._id;
                return;
            }

            // Atomic Sequential IST Invoice (ONLY after payment confirmed)
            if (!updated.invoiceNumber) {
                const invoiceNumber = await Counter.getNextInvoiceNumber({ session });
                await CustomArtRequest.updateOne(
                    { _id: updated._id },
                    {
                        $set: {
                            invoiceNumber,
                            invoiceGeneratedAt: new Date(),
                        },
                    },
                    { session }
                );
            }

            // Atomic Infinite-Scale Coupon Redemption Recording
            if (updated.couponCode) {
                const couponDoc = await Coupon.findOne({ code: updated.couponCode })
                    .select('_id code')
                    .session(session)
                    .lean();

                if (couponDoc) {
                    const alreadyRedeemed = await hasUserRedeemedCoupon(
                        couponDoc._id,
                        updated.user,
                        session
                    );

                    if (!alreadyRedeemed) {
                        await CouponRedemption.create(
                            [
                                {
                                    coupon: couponDoc._id,
                                    user: updated.user,
                                    customArtRequest: updated._id,
                                    code: couponDoc.code,
                                },
                            ],
                            { session }
                        );

                        await Coupon.updateOne(
                            { _id: couponDoc._id },
                            { $inc: { usedCount: 1 } },
                            { session }
                        );
                    }
                }
            }

            finalizedId = updated._id;
        });
    } finally {
        await session.endSession();
    }

    const populatedUpdated = await CustomArtRequest.findById(finalizedId).populate(
        'user',
        'full_name name email'
    );

    if (alreadyProcessed) {
        return { alreadyProcessed: true, request: populatedUpdated };
    }

    emitBespokePrivateUpdate(io, populatedUpdated);

    const safeTheme = escapeHtml(populatedUpdated.theme);
    const safeShape = escapeHtml(populatedUpdated.shape);
    const safeDimensions = escapeHtml(populatedUpdated.dimensions);
    const safePaymentId = escapeHtml(cleanPaymentId);
    const shortId = populatedUpdated._id.toString().slice(-6).toUpperCase();

    if (populatedUpdated.user?.email) {
        const safeCustomerName = escapeHtml(
            populatedUpdated.user.full_name || populatedUpdated.user.name || 'Valued Client'
        );
        dispatchEmailAsync(
            {
                email: populatedUpdated.user.email,
                subject: sanitizeSubject(
                    `LuxeResin Art Bespoke Receipt (#${shortId} - ${cleanPaymentId})`
                ),
                message: `
                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                        <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Bespoke</h2>
                        <h3>Bespoke Payment Receipt</h3>
                        <p>Hi ${safeCustomerName},</p>
                        <p>Your full payment of <strong>₹${payableAmount.toLocaleString('en-IN')}</strong> for <strong>${safeTheme} (${safeShape})</strong> has been confirmed.</p>
                        ${populatedUpdated.invoiceNumber ? `<p><strong>Invoice No:</strong> ${escapeHtml(populatedUpdated.invoiceNumber)}</p>` : ''}
                        <p><strong>Commission ID:</strong> ${populatedUpdated._id}</p>
                        <p><strong>Payment Reference:</strong> ${safePaymentId}</p>
                        <hr style="border: 0; border-top: 1px solid #eee; margin: 18px 0;">
                        <p style="font-size: 12px; color: #666;">Your handcrafted piece is now locked for studio production. As per our Bespoke Policy, confirmed custom artworks are non-cancellable and non-refundable.</p>
                    </div>
                `,
            },
            `Bespoke customer (${source})`
        );
    }

    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
    if (adminEmail) {
        const safeShipName = escapeHtml(populatedUpdated.shippingAddress?.fullName || '');
        const safeShipPhone = escapeHtml(populatedUpdated.shippingAddress?.phone || '');
        const safeShipCity = escapeHtml(populatedUpdated.shippingAddress?.city || '');
        const safeShipPincode = escapeHtml(populatedUpdated.shippingAddress?.pincode || '');

        dispatchEmailAsync(
            {
                email: adminEmail,
                subject: sanitizeSubject(
                    `NEW PAID BESPOKE ORDER - Rs. ${payableAmount} (#${shortId})`
                ),
                message: `
                    <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #D4AF37;">
                        <h2 style="color: #333;">Bespoke Full Payment Received</h2>
                        <p><strong>Verified Via:</strong> ${escapeHtml(source)}</p>
                        ${populatedUpdated.invoiceNumber ? `<p><strong>Invoice No:</strong> ${escapeHtml(populatedUpdated.invoiceNumber)}</p>` : ''}
                        <p><strong>Commission ID:</strong> ${populatedUpdated._id}</p>
                        <p><strong>Full Amount Paid:</strong> ₹${payableAmount.toLocaleString('en-IN')}</p>
                        ${populatedUpdated.couponCode ? `<p><strong>Coupon Applied:</strong> ${escapeHtml(populatedUpdated.couponCode)} (-₹${Number(populatedUpdated.discountAmount || 0).toLocaleString('en-IN')})</p>` : ''}
                        <p><strong>Razorpay Payment ID:</strong> ${safePaymentId}</p>
                        <p><strong>Theme / Shape:</strong> ${safeTheme} (${safeShape} - ${safeDimensions})</p>
                        <p><strong>Customer:</strong> ${safeShipName} (${safeShipPhone})</p>
                        <p><strong>City:</strong> ${safeShipCity} - ${safeShipPincode}</p>
                    </div>
                `,
            },
            `Bespoke admin (${source})`
        );
    }

    return { alreadyProcessed: false, request: populatedUpdated };
};

// LAYER 2 AUTO-RECONCILE: Tab-close / network-drop protection for Bespoke Razorpay Payments
export const reconcilePendingBespokePayments = async ({ userId = null, io = null } = {}) => {
    try {
        if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return;

        const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);

        const filter = {
            status: { $in: ['ACCEPTED', 'AWAITING_ADVANCE'] },
            paymentStatus: { $nin: ['COMPLETED', 'REFUNDED'] },
            razorpayOrderId: { $exists: true, $ne: null },
            updatedAt: { $gte: fortyEightHoursAgo },
        };

        if (userId) filter.user = userId;

        const pendingRequests = await CustomArtRequest.find(filter)
            .select('_id user razorpayOrderId estimatedPrice finalPayableAmount updatedAt')
            .sort({ updatedAt: -1 })
            .limit(userId ? 5 : 10)
            .lean()
            .maxTimeMS(3000);

        if (!pendingRequests.length) return;

        await Promise.allSettled(
            pendingRequests.map((reqDoc) => {
                const lockKey = reqDoc.razorpayOrderId;
                if (inFlightBespokeReconciliations.has(lockKey)) {
                    return inFlightBespokeReconciliations.get(lockKey);
                }

                const task = (async () => {
                    try {
                        const paymentsRes = await razorpayInstance.orders.fetchPayments(
                            reqDoc.razorpayOrderId
                        );
                        const items = Array.isArray(paymentsRes?.items) ? paymentsRes.items : [];
                        const capturedPayment = items.find(
                            (p) =>
                                p?.status === 'captured' &&
                                (!p.currency || String(p.currency).toUpperCase() === 'INR') &&
                                Number.isSafeInteger(Number(p.amount)) &&
                                Number(p.amount) > 0
                        );

                        if (capturedPayment) {
                            await finalizeBespokePayment({
                                customArtId: reqDoc._id,
                                razorpayOrderId: reqDoc.razorpayOrderId,
                                razorpayPaymentId: capturedPayment.id,
                                expectedAmountInPaise: Number(capturedPayment.amount),
                                io,
                                source: 'AUTO_RECONCILE',
                            });
                        }
                    } catch (err) {
                        console.error(
                            `Bespoke auto-reconcile skipped for ${reqDoc.razorpayOrderId}:`,
                            err.message
                        );
                    } finally {
                        inFlightBespokeReconciliations.delete(lockKey);
                    }
                })();

                inFlightBespokeReconciliations.set(lockKey, task);
                return task;
            })
        );
    } catch (err) {
        console.error('Bespoke auto-reconcile batch error:', err.message);
    }
};

const customArtController = {
    // 1. CUSTOMER REQUEST SUBMISSION (Zero-Trust Pricing + Anti-Bot Quota + Magic-Byte Check)
    async submitRequest(req, res, next) {
        const userIdStr = req.user._id.toString();
        let uploadedPublicId = null;

        if (!req.file) {
            return next(CustomErrorHandler.badRequest('Please upload a reference image!'));
        }

        // Synchronous per-user concurrency lock (prevents bot burst race)
        if (inFlightUserSubmissions.has(userIdStr)) {
            safeUnlink(req.file?.path);
            return next(
                CustomErrorHandler.badRequest('Your previous bespoke submission is still processing.')
            );
        }

        inFlightUserSubmissions.add(userIdStr);

        try {
            // STEP 1: Verify real binary image signature BEFORE doing any DB/Cloudinary work
            if (!isValidImageBinary(req.file.path)) {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest(
                        'Invalid or corrupted image file. Only genuine JPG, PNG, or WEBP under 5MB allowed.'
                    )
                );
            }

            const parsedAddons = parseSelectedAddons(req.body?.selectedAddons);
            const rawIdempotencyKey =
                String(req.headers['x-idempotency-key'] || req.body?.idempotencyKey || '').trim() ||
                null;

            const submitSchema = Joi.object({
                theme: Joi.string().trim().min(2).max(120).required(),
                shape: Joi.string().trim().min(2).max(60).required(),
                dimensions: Joi.string().trim().max(100).allow('').optional(),
                sizeLabel: Joi.string().trim().max(100).allow('').optional(),
                isCustomSize: Joi.boolean().default(false),
                widthInches: Joi.number().min(4).max(72).allow(null, '').optional(),
                heightInches: Joi.number().min(4).max(72).allow(null, '').optional(),
                customText: Joi.string().trim().max(40).allow('').default(''),
                textTone: Joi.string().valid('GOLD', 'WHITE').default('GOLD'),
                description: Joi.string().trim().min(10).max(1500).required(),
                neededByDate: Joi.date().iso().allow(null, '').optional(),
                noRefundPolicyAccepted: Joi.boolean().valid(true).default(true),
            });

            const { error, value } = submitSchema.validate(req.body, {
                stripUnknown: true,
                convert: true,
            });
            if (error) {
                safeUnlink(req.file?.path);
                return next(error);
            }

            // STEP 2: Idempotency Replay Check (Double-click / network-retry safe)
            if (rawIdempotencyKey && rawIdempotencyKey.length <= 100) {
                const existingReplay = await CustomArtRequest.findOne({
                    user: req.user._id,
                    idempotencyKey: rawIdempotencyKey,
                })
                    .lean()
                    .maxTimeMS(2500);

                if (existingReplay) {
                    safeUnlink(req.file?.path);
                    return res.status(200).json({
                        success: true,
                        message: 'Your bespoke request was already received!',
                        data: existingReplay,
                    });
                }
            }

            // STEP 3: Load Live Dynamic Admin Config + Anti-Bot Active Unpaid Quota Check (BEFORE Cloudinary!)
            const now = new Date();
            const [config, activeUnpaidCount] = await Promise.all([
                BespokeConfig.getActiveConfig(),
                CustomArtRequest.countDocuments({
                    user: req.user._id,
                    status: { $in: ACTIVE_UNPAID_STATUSES },
                    paymentStatus: { $nin: ['COMPLETED', 'REFUNDED'] },
                    $or: [
                        { quoteExpiresAt: null },
                        { quoteExpiresAt: { $exists: false } },
                        { quoteExpiresAt: { $gt: now } },
                    ],
                }).maxTimeMS(2500),
            ]);

            const maxAllowed = Math.max(1, Number(config.maxActiveUnpaidRequests || 2));
            if (activeUnpaidCount >= maxAllowed) {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest(
                        `You already have ${activeUnpaidCount} unpaid bespoke request(s) in progress (maximum ${maxAllowed} allowed). Please complete payment or withdraw an existing request first.`
                    )
                );
            }

            // STEP 4: Strict Zero-Trust Validation against Live BespokeConfig (Zero Client Price Trust!)
            const activeThemes = (config.themes || []).filter((t) => t.isActive !== false);
            const matchedTheme = activeThemes.find(
                (t) =>
                    t.value.toLowerCase() === value.theme.toLowerCase() ||
                    t.label.toLowerCase() === value.theme.toLowerCase()
            );
            if (!matchedTheme) {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest('Selected art theme is currently unavailable.')
                );
            }

            const activeShapes = (config.shapes || []).filter((s) => s.isActive !== false);
            const matchedShape = activeShapes.find(
                (s) => s.value.toLowerCase() === value.shape.toLowerCase()
            );
            if (!matchedShape) {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest('Selected mold shape is currently unavailable.')
                );
            }

            let resolvedDimensions = '';
            let resolvedWidth = null;
            let resolvedHeight = null;
            let sizePrice = 0;

            if (value.isCustomSize) {
                const csp = config.customSizePricing || {};
                if (!csp.enabled) {
                    safeUnlink(req.file?.path);
                    return next(
                        CustomErrorHandler.badRequest(
                            'Custom Width x Height sizing is currently disabled. Please pick a standard size.'
                        )
                    );
                }

                const w = Number(value.widthInches);
                const h = Number(value.heightInches);
                if (
                    !Number.isFinite(w) ||
                    !Number.isFinite(h) ||
                    w < Number(csp.minWidthInches || 6) ||
                    w > Number(csp.maxWidthInches || 48) ||
                    h < Number(csp.minHeightInches || 6) ||
                    h > Number(csp.maxHeightInches || 48)
                ) {
                    safeUnlink(req.file?.path);
                    return next(
                        CustomErrorHandler.badRequest(
                            `Custom dimensions must be between ${csp.minWidthInches || 6}"–${csp.maxWidthInches || 48}" (Width) and ${csp.minHeightInches || 6}"–${csp.maxHeightInches || 48}" (Height).`
                        )
                    );
                }

                resolvedWidth = Number(w.toFixed(1));
                resolvedHeight = Number(h.toFixed(1));
                resolvedDimensions = `${resolvedWidth}x${resolvedHeight} Inches (Custom)`;
                const rawAreaPrice = Math.round(
                    resolvedWidth * resolvedHeight * Number(csp.ratePerSqInch || 18)
                );
                sizePrice = Math.max(Number(csp.minCustomSizePrice || 1499), rawAreaPrice);
            } else {
                const requestedSize = String(value.sizeLabel || value.dimensions || '').trim();
                const activeSizes = (config.sizes || []).filter((s) => s.isActive !== false);
                const matchedSize = activeSizes.find(
                    (s) => s.label.toLowerCase() === requestedSize.toLowerCase()
                );

                if (!matchedSize) {
                    safeUnlink(req.file?.path);
                    return next(
                        CustomErrorHandler.badRequest(
                            'Selected size is invalid or no longer offered. Please refresh and choose a valid size.'
                        )
                    );
                }

                resolvedDimensions = matchedSize.label;
                resolvedWidth = matchedSize.widthInches;
                resolvedHeight = matchedSize.heightInches;
                sizePrice = Number(matchedSize.price) || 0;
            }

            // Validate selected add-ons strictly against active config
            const activeAddons = (config.addons || []).filter((a) => a.isActive !== false);
            const addonMap = new Map(activeAddons.map((a) => [a.name.toLowerCase(), a]));
            const verifiedAddons = [];
            let addonsTotal = 0;

            for (const addonName of parsedAddons.slice(0, 10)) {
                const matched = addonMap.get(addonName.toLowerCase());
                if (!matched) {
                    safeUnlink(req.file?.path);
                    return next(
                        CustomErrorHandler.badRequest(`Invalid or unavailable add-on: ${addonName}`)
                    );
                }
                const price = Number(matched.price) || 0;
                verifiedAddons.push({ name: matched.name, price });
                addonsTotal += price;
            }

            // Validate optional neededByDate (cannot be in the past or > 1 year out)
            let parsedNeededBy = null;
            if (value.neededByDate) {
                const dt = new Date(value.neededByDate);
                const todayStart = new Date();
                todayStart.setHours(0, 0, 0, 0);
                const oneYearLater = new Date(Date.now() + 366 * 24 * 60 * 60 * 1000);
                if (Number.isNaN(dt.getTime()) || dt < todayStart || dt > oneYearLater) {
                    safeUnlink(req.file?.path);
                    return next(
                        CustomErrorHandler.badRequest(
                            'Target event date must be between today and 1 year from now.'
                        )
                    );
                }
                parsedNeededBy = dt;
            }

            const themeBasePrice = Number(matchedTheme.basePrice) || 0;
            const shapeExtraPrice = Number(matchedShape.extraPrice) || 0;
            const systemCalculatedEstimate = Math.round(
                themeBasePrice + shapeExtraPrice + sizePrice + addonsTotal
            );

            // STEP 5: Upload verified image to Cloudinary (ONLY after every check passes!)
            const cloudResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'luxeresin_custom_requests',
                resource_type: 'image',
                transformation: [{ quality: 'auto:good', fetch_format: 'auto' }],
            });
            uploadedPublicId = cloudResult.public_id;
            safeUnlink(req.file?.path);

            const newRequest = new CustomArtRequest({
                user: req.user._id,
                theme: matchedTheme.value,
                shape: matchedShape.value,
                customText: value.customText || '',
                textTone: value.textTone || 'GOLD',
                dimensions: resolvedDimensions,
                isCustomSize: Boolean(value.isCustomSize),
                widthInches: resolvedWidth,
                heightInches: resolvedHeight,
                selectedAddons: verifiedAddons,
                neededByDate: parsedNeededBy,
                description: value.description,
                referenceImage: cloudResult.secure_url,
                referenceImagePublicId: cloudResult.public_id,
                idempotencyKey: rawIdempotencyKey,
                noRefundPolicyAccepted: true,
                noRefundPolicyAcceptedAt: new Date(),
                systemCalculatedEstimate,
                priceBreakdown: {
                    themeBasePrice,
                    shapeExtraPrice,
                    sizePrice,
                    addonsTotal,
                },
            });

            await newRequest.save();

            // Notify Admins live in private room
            const io = req.app.get('io');
            if (io) {
                const populatedForSocket = await CustomArtRequest.findById(newRequest._id)
                    .populate('user', 'full_name name email')
                    .lean();
                emitBespokePrivateUpdate(io, populatedForSocket);
            }

            // Notify Admin via non-blocking email
            const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
            if (adminEmail) {
                dispatchEmailAsync(
                    {
                        email: adminEmail,
                        subject: sanitizeSubject(
                            `NEW BESPOKE QUOTE REQUEST - ${matchedTheme.label} (Est. Rs. ${systemCalculatedEstimate})`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 1px solid #D4AF37; border-radius: 8px;">
                                <h2 style="color: #462E25;">New Bespoke Studio Request</h2>
                                <p><strong>Theme:</strong> ${escapeHtml(matchedTheme.value)}</p>
                                <p><strong>Shape &amp; Size:</strong> ${escapeHtml(matchedShape.value)} • ${escapeHtml(resolvedDimensions)}</p>
                                <p><strong>System Estimate:</strong> ₹${systemCalculatedEstimate.toLocaleString('en-IN')}</p>
                                <p><strong>Commission ID:</strong> ${newRequest._id}</p>
                                <p>Please review in the Admin Bespoke Studio Console and approve the final quote.</p>
                            </div>
                        `,
                    },
                    'New bespoke admin alert'
                );
            }

            return res.status(201).json({
                success: true,
                message:
                    'Your custom masterpiece request has been submitted! Our studio will review and send your verified quote shortly.',
                data: newRequest,
            });
        } catch (error) {
            safeUnlink(req.file?.path);
            if (uploadedPublicId) {
                cloudinary.uploader.destroy(uploadedPublicId).catch(() => {});
            }
            return next(error);
        } finally {
            inFlightUserSubmissions.delete(userIdStr);
        }
    },

    // 2. CUSTOMER APNI REQUESTS + LIVE UNPAID QUOTA DEKHEGA
    async getMyRequests(req, res, next) {
        try {
            await reconcilePendingBespokePayments({
                userId: req.user._id,
                io: req.app.get('io'),
            });

            const [requests, config] = await Promise.all([
                CustomArtRequest.find({ user: req.user._id })
                    .sort({ createdAt: -1 })
                    .lean()
                    .maxTimeMS(4000),
                BespokeConfig.getActiveConfig(),
            ]);

            const now = new Date();
            const activeUnpaidCount = requests.filter(
                (r) =>
                    UNPAID_QUOTE_STATUSES.has(r.status) &&
                    r.paymentStatus !== 'COMPLETED' &&
                    r.paymentStatus !== 'REFUNDED' &&
                    (!r.quoteExpiresAt || new Date(r.quoteExpiresAt) > now)
            ).length;

            return res.status(200).json({
                success: true,
                data: requests,
                meta: {
                    activeUnpaidCount,
                    maxActiveUnpaidRequests: Number(config.maxActiveUnpaidRequests || 2),
                    allowCoupons: Boolean(config.allowCoupons),
                },
            });
        } catch (error) {
            return next(error);
        }
    },

    // 2B. CUSTOMER WITHDRAW UNPAID REQUEST (Frees up slot — STRICTLY BLOCKED ONCE PAID!)
    async withdrawUnpaidRequest(req, res, next) {
        try {
            if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            const existing = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id,
            });

            if (!existing) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            // STRICT COMPANY RULE: Paid orders are 100% non-cancellable & non-refundable
            if (
                existing.paymentStatus === 'COMPLETED' ||
                ALLOWED_PAID_FLOW_STATUSES.has(existing.status)
            ) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Confirmed paid bespoke artworks are handcrafted to order and are strictly non-cancellable and non-refundable.'
                    )
                );
            }

            if (!UNPAID_QUOTE_STATUSES.has(existing.status)) {
                return next(
                    CustomErrorHandler.badRequest(
                        `Cannot withdraw a request that is already ${existing.status.toLowerCase()}.`
                    )
                );
            }

            // Check Razorpay agar user ne UPI pay karke tab close kar diya tha
            if (existing.razorpayOrderId) {
                try {
                    const rzpOrder = await razorpayInstance.orders.fetch(existing.razorpayOrderId);
                    if (rzpOrder?.status === 'paid') {
                        await reconcilePendingBespokePayments({
                            userId: req.user._id,
                            io: req.app.get('io'),
                        });
                        return next(
                            CustomErrorHandler.badRequest(
                                'Payment has already been captured for this order! Paid bespoke commissions cannot be cancelled.'
                            )
                        );
                    }
                } catch {
                    // Proceed with unpaid withdrawal if Razorpay lookup unavailable
                }
            }

            const updated = await CustomArtRequest.findOneAndUpdate(
                {
                    _id: existing._id,
                    user: req.user._id,
                    status: { $in: ACTIVE_UNPAID_STATUSES },
                    paymentStatus: { $nin: ['COMPLETED', 'REFUNDED'] },
                },
                {
                    $set: {
                        status: 'CANCELLED',
                        cancelledAt: new Date(),
                        razorpayOrderId: null,
                        couponCode: null,
                        discountAmount: 0,
                    },
                },
                { returnDocument: 'after' }
            ).populate('user', 'full_name name email');

            if (!updated) {
                return next(
                    CustomErrorHandler.badRequest('Request status changed. Please refresh and try again.')
                );
            }

            emitBespokePrivateUpdate(req.app.get('io'), updated);

            return res.status(200).json({
                success: true,
                message: 'Unpaid quote request withdrawn. Your active request slot is now free.',
                data: updated,
            });
        } catch (error) {
            return next(error);
        }
    },

    // 2C. PREVIEW COUPON ON AN APPROVED BESPOKE QUOTE (Zero-Trust Server Math)
    async previewCoupon(req, res, next) {
        try {
            if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
            if (!rawCode) {
                return next(CustomErrorHandler.badRequest('Please enter a coupon code.'));
            }

            const request = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id,
            })
                .select('status paymentStatus estimatedPrice quoteExpiresAt')
                .lean()
                .maxTimeMS(2500);

            if (!request) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (request.paymentStatus === 'COMPLETED' || request.paymentStatus === 'REFUNDED') {
                return next(CustomErrorHandler.badRequest('Payment is already settled for this commission.'));
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(request.status)) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Coupons can only be applied once our studio approves your quote.'
                    )
                );
            }

            if (request.quoteExpiresAt && new Date(request.quoteExpiresAt) < new Date()) {
                return next(
                    CustomErrorHandler.badRequest(
                        'This studio quote has expired. Please contact support to refresh your quote.'
                    )
                );
            }

            const baseAmount = Number(request.estimatedPrice) || 0;
            if (baseAmount < 1) {
                return next(CustomErrorHandler.badRequest('Invalid quote amount.'));
            }

            const evaluation = await evaluateBespokeCoupon({
                rawCode,
                baseAmount,
                userId: req.user._id,
            });

            return res.status(200).json({
                success: true,
                message: `Hurray! You saved ₹${evaluation.discountAmount.toLocaleString('en-IN')}.`,
                data: {
                    code: evaluation.couponCode,
                    originalTotal: baseAmount,
                    discountAmount: evaluation.discountAmount,
                    finalTotal: evaluation.finalPayableAmount,
                },
            });
        } catch (error) {
            return next(error);
        }
    },

    // 3. CREATE RAZORPAY ORDER (100% FULL PREPAID — ZERO-TRUST + COUPON + IDEMPOTENCY)
    async createRazorpayOrder(req, res, next) {
        try {
            if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const schema = Joi.object({
                couponCode: Joi.string().trim().uppercase().max(32).allow('', null).optional(),
                shippingAddress: Joi.object({
                    fullName: Joi.string().trim().min(2).max(80).required(),
                    phone: Joi.string()
                        .pattern(/^[0-9]{10}$/)
                        .required()
                        .messages({ 'string.pattern.base': 'Phone number must be exactly 10 digits.' }),
                    address: Joi.string().trim().min(5).max(250).required(),
                    city: Joi.string().trim().min(2).max(60).required(),
                    state: Joi.string().trim().max(60).allow('').optional(),
                    pincode: Joi.string()
                        .pattern(/^[0-9]{6}$/)
                        .required()
                        .messages({ 'string.pattern.base': 'Pincode must be exactly 6 digits.' }),
                }).required(),
            });

            const { error, value } = schema.validate(req.body, { stripUnknown: true });
            if (error) return next(error);

            const request = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id,
            });

            if (!request) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (
                request.paymentStatus === 'COMPLETED' ||
                request.paymentStatus === 'REFUNDED' ||
                ALLOWED_PAID_FLOW_STATUSES.has(request.status)
            ) {
                return next(
                    CustomErrorHandler.badRequest('Payment is already settled for this commission.')
                );
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(request.status)) {
                return next(CustomErrorHandler.badRequest('Quote is not ready for payment yet.'));
            }

            if (request.quoteExpiresAt && new Date(request.quoteExpiresAt) < new Date()) {
                return next(
                    CustomErrorHandler.badRequest(
                        'This studio quote has expired. Please contact our studio to renew it.'
                    )
                );
            }

            const baseAmount = Number(request.estimatedPrice) || 0;
            if (!Number.isFinite(baseAmount) || baseAmount < 1) {
                return next(CustomErrorHandler.badRequest('Invalid quotation amount for online payment.'));
            }

            // Zero-Trust Coupon Re-Evaluation
            const couponEval = await evaluateBespokeCoupon({
                rawCode: value.couponCode,
                baseAmount,
                userId: req.user._id,
            });

            const amountInPaise = Math.round(couponEval.finalPayableAmount * 100);
            if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
                return next(CustomErrorHandler.badRequest('Invalid payable amount for online payment.'));
            }

            // IDEMPOTENCY & ORPHANED UPI GUARD: Existing razorpayOrderId check karo
            if (request.razorpayOrderId) {
                try {
                    const existingRzp = await razorpayInstance.orders.fetch(request.razorpayOrderId);
                    if (existingRzp?.status === 'paid') {
                        await reconcilePendingBespokePayments({
                            userId: req.user._id,
                            io: req.app.get('io'),
                        });
                        return next(
                            CustomErrorHandler.badRequest(
                                'Payment has already been received for this commission. Please refresh your orders.'
                            )
                        );
                    }
                    if (
                        ['created', 'attempted'].includes(existingRzp?.status) &&
                        Number(existingRzp?.amount) === amountInPaise &&
                        (request.couponCode || null) === (couponEval.couponCode || null)
                    ) {
                        request.shippingAddress = {
                            fullName: value.shippingAddress.fullName,
                            phone: value.shippingAddress.phone,
                            address: value.shippingAddress.address,
                            city: value.shippingAddress.city,
                            state: value.shippingAddress.state || '',
                            pincode: value.shippingAddress.pincode,
                        };
                        await request.save();

                        return res.status(200).json({
                            success: true,
                            data: {
                                razorpayOrder: existingRzp,
                                keyId: process.env.RAZORPAY_KEY_ID,
                                payableAmount: couponEval.finalPayableAmount,
                                discountAmount: couponEval.discountAmount,
                                couponCode: couponEval.couponCode,
                            },
                        });
                    }
                } catch {
                    // Fresh Razorpay order will be created below
                }
            }

            const razorpayOrder = await razorpayInstance.orders.create({
                amount: amountInPaise,
                currency: 'INR',
                receipt: `bespoke_${request._id.toString().slice(-12)}`,
                notes: {
                    type: 'BESPOKE_COMMISSION',
                    customArtId: request._id.toString(),
                    userId: request.user.toString(),
                    couponCode: couponEval.couponCode || '',
                },
            });

            request.shippingAddress = {
                fullName: value.shippingAddress.fullName,
                phone: value.shippingAddress.phone,
                address: value.shippingAddress.address,
                city: value.shippingAddress.city,
                state: value.shippingAddress.state || '',
                pincode: value.shippingAddress.pincode,
            };
            request.couponCode = couponEval.couponCode;
            request.discountAmount = couponEval.discountAmount;
            request.finalPayableAmount = couponEval.finalPayableAmount;
            request.razorpayOrderId = razorpayOrder.id;
            await request.save();

            return res.status(200).json({
                success: true,
                data: {
                    razorpayOrder,
                    keyId: process.env.RAZORPAY_KEY_ID,
                    payableAmount: couponEval.finalPayableAmount,
                    discountAmount: couponEval.discountAmount,
                    couponCode: couponEval.couponCode,
                },
            });
        } catch (error) {
            return next(error);
        }
    },

    // 4. VERIFY RAZORPAY PAYMENT (Timing-Safe HMAC + Strict Order-ID Binding)
    async verifyRazorpayPayment(req, res, next) {
        try {
            if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            const keySecret = process.env.RAZORPAY_KEY_SECRET;
            if (!keySecret) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

            if (
                typeof razorpay_order_id !== 'string' ||
                typeof razorpay_payment_id !== 'string' ||
                typeof razorpay_signature !== 'string' ||
                !razorpay_order_id.trim() ||
                !razorpay_payment_id.trim() ||
                !razorpay_signature.trim()
            ) {
                return next(CustomErrorHandler.badRequest('Missing Razorpay verification parameters.'));
            }

            const cleanOrderId = razorpay_order_id.trim();
            const cleanPaymentId = razorpay_payment_id.trim();
            const cleanSignature = razorpay_signature.trim().toLowerCase();

            const request = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id,
            });

            if (!request) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (request.paymentStatus === 'COMPLETED') {
                return res.status(200).json({
                    success: true,
                    message: 'Payment already verified.',
                    data: request,
                });
            }

            if (request.paymentStatus === 'REFUNDED') {
                return next(
                    CustomErrorHandler.badRequest('Cannot verify payment for a refunded commission.')
                );
            }

            if (!request.razorpayOrderId || request.razorpayOrderId !== cleanOrderId) {
                return next(
                    CustomErrorHandler.badRequest('Razorpay Order ID mismatch! Verification rejected.')
                );
            }

            const body = `${cleanOrderId}|${cleanPaymentId}`;
            const expectedSignature = crypto
                .createHmac('sha256', keySecret)
                .update(body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const receivedBuf = Buffer.from(cleanSignature, 'utf8');
            const isAuthentic =
                expectedBuf.length === receivedBuf.length &&
                crypto.timingSafeEqual(expectedBuf, receivedBuf);

            if (!isAuthentic) {
                return next(CustomErrorHandler.badRequest('Invalid Payment Signature! Verification failed.'));
            }

            const result = await finalizeBespokePayment({
                customArtId: request._id,
                razorpayOrderId: cleanOrderId,
                razorpayPaymentId: cleanPaymentId,
                io: req.app.get('io'),
                source: 'FRONTEND_VERIFY',
            });

            return res.status(200).json({
                success: true,
                message: result.alreadyProcessed
                    ? 'Payment already verified.'
                    : 'Full Payment Verified! 🎉 Your bespoke masterpiece is now confirmed.',
                data: result.request,
            });
        } catch (error) {
            return next(error);
        }
    },

    // 4B. PAY BESPOKE WITH LUXERESIN PAY (1-Tap 6-Digit PIN + ACID Coupon + GST Invoice)
    async payWithWallet(req, res, next) {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
        }

        const schema = Joi.object({
            walletPin: Joi.string()
                .pattern(/^[0-9]{6}$/)
                .required()
                .messages({
                    'any.required': '6-digit LuxeResin Pay PIN is required.',
                    'string.pattern.base': 'LuxeResin Pay PIN must be exactly 6 numeric digits.',
                }),
            couponCode: Joi.string().trim().uppercase().max(32).allow('', null).optional(),
            shippingAddress: Joi.object({
                fullName: Joi.string().trim().min(2).max(80).required(),
                phone: Joi.string()
                    .pattern(/^[0-9]{10}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Phone number must be exactly 10 digits.' }),
                address: Joi.string().trim().min(5).max(250).required(),
                city: Joi.string().trim().min(2).max(60).required(),
                state: Joi.string().trim().max(60).allow('').optional(),
                pincode: Joi.string()
                    .pattern(/^[0-9]{6}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Pincode must be exactly 6 digits.' }),
            }).required(),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        try {
            const preCheck = await CustomArtRequest.findOne({
                _id: req.params.id,
                user: req.user._id,
            })
                .select('status paymentStatus estimatedPrice quoteExpiresAt')
                .lean()
                .maxTimeMS(2500);

            if (!preCheck) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (
                preCheck.paymentStatus === 'COMPLETED' ||
                preCheck.paymentStatus === 'REFUNDED' ||
                ALLOWED_PAID_FLOW_STATUSES.has(preCheck.status)
            ) {
                return next(
                    CustomErrorHandler.badRequest('Payment is already settled for this commission.')
                );
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(preCheck.status)) {
                return next(CustomErrorHandler.badRequest('Quote is not ready for payment yet.'));
            }

            if (preCheck.quoteExpiresAt && new Date(preCheck.quoteExpiresAt) < new Date()) {
                return next(
                    CustomErrorHandler.badRequest(
                        'This studio quote has expired. Please contact our studio to renew it.'
                    )
                );
            }

            // PIN verification ALWAYS outside transaction (anti-rollback brute-force lock)
            await walletService.getOrCreateWallet(req.user._id);
            await walletService.verifyPin(req.user._id, value.walletPin);

            const session = await mongoose.startSession();
            let updatedWallet = null;
            let finalPayable = 0;

            try {
                await session.withTransaction(async () => {
                    const request = await CustomArtRequest.findOne({
                        _id: req.params.id,
                        user: req.user._id,
                        paymentStatus: { $nin: ['COMPLETED', 'REFUNDED'] },
                        status: { $in: ['ACCEPTED', 'AWAITING_ADVANCE'] },
                    }).session(session);

                    if (!request) {
                        throw CustomErrorHandler.badRequest(
                            'This bespoke commission is already paid or not ready for payment.'
                        );
                    }

                    const baseAmount = Number(request.estimatedPrice) || 0;
                    if (!Number.isFinite(baseAmount) || baseAmount < 1) {
                        throw CustomErrorHandler.badRequest('Invalid quotation amount for payment.');
                    }

                    // ACID Coupon Lock inside transaction
                    const couponEval = await evaluateBespokeCoupon({
                        rawCode: value.couponCode,
                        baseAmount,
                        userId: req.user._id,
                        session,
                    });

                    finalPayable = couponEval.finalPayableAmount;
                    const amountInPaise = Math.round(finalPayable * 100);
                    if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
                        throw CustomErrorHandler.badRequest('Invalid payable amount.');
                    }

                    if (couponEval.couponDoc) {
                        try {
                            await CouponRedemption.create(
                                [
                                    {
                                        coupon: couponEval.couponDoc._id,
                                        user: req.user._id,
                                        customArtRequest: request._id,
                                        code: couponEval.couponDoc.code,
                                    },
                                ],
                                { session }
                            );
                        } catch (dupErr) {
                            if (dupErr?.code === 11000) {
                                throw CustomErrorHandler.badRequest(
                                    'You have already used this coupon code once!'
                                );
                            }
                            throw dupErr;
                        }

                        await Coupon.updateOne(
                            { _id: couponEval.couponDoc._id },
                            { $inc: { usedCount: 1 } },
                            { session }
                        );
                    }

                    const debitResult = await walletService.debitWallet({
                        userId: req.user._id,
                        amountInPaise,
                        pin: value.walletPin,
                        category: 'BESPOKE_PAYMENT',
                        idempotencyKey: `bespoke_pay_${request._id.toString()}`,
                        referenceOrderId: request._id,
                        referenceModel: 'CustomArtRequest',
                        description: `Bespoke Art #${request._id.toString().slice(-6).toUpperCase()} (${request.theme})`,
                        externalSession: session,
                        skipPinVerification: true,
                    });

                    updatedWallet = debitResult.wallet;
                    const walletRef = `LRPAY_${debitResult.transaction._id.toString().slice(-8).toUpperCase()}`;

                    // Atomic Sequential IST GST Invoice
                    if (!request.invoiceNumber) {
                        request.invoiceNumber = await Counter.getNextInvoiceNumber({ session });
                        request.invoiceGeneratedAt = new Date();
                    }

                    request.shippingAddress = {
                        fullName: value.shippingAddress.fullName,
                        phone: value.shippingAddress.phone,
                        address: value.shippingAddress.address,
                        city: value.shippingAddress.city,
                        state: value.shippingAddress.state || '',
                        pincode: value.shippingAddress.pincode,
                    };
                    request.couponCode = couponEval.couponCode;
                    request.discountAmount = couponEval.discountAmount;
                    request.finalPayableAmount = finalPayable;
                    request.status = 'PAID';
                    request.paymentMethod = 'LUXERESIN_PAY';
                    request.paymentStatus = 'COMPLETED';
                    request.amountPaid = finalPayable;
                    request.advancePaid = finalPayable;
                    request.walletTransactionId = debitResult.transaction._id;
                    request.utrNumber = walletRef;
                    request.razorpayOrderId = null;
                    request.paidAt = new Date();

                    await request.save({ session });
                });
            } finally {
                await session.endSession();
            }

            const populatedRequest = await CustomArtRequest.findById(req.params.id).populate(
                'user',
                'full_name name email'
            );

            const io = req.app.get('io');
            emitBespokePrivateUpdate(io, populatedRequest);
            if (io && updatedWallet) {
                io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                    wallet: formatSafeWalletSocketPayload(updatedWallet),
                });
            }

            const safeTheme = escapeHtml(populatedRequest?.theme || '');
            const safeShape = escapeHtml(populatedRequest?.shape || '');
            const safeDimensions = escapeHtml(populatedRequest?.dimensions || '');
            const safeWalletRef = escapeHtml(populatedRequest?.utrNumber || '');
            const shortId = populatedRequest._id.toString().slice(-6).toUpperCase();

            if (populatedRequest?.user?.email) {
                const safeCustomerName = escapeHtml(
                    populatedRequest.user.full_name || populatedRequest.user.name || 'Valued Client'
                );
                dispatchEmailAsync(
                    {
                        email: populatedRequest.user.email,
                        subject: sanitizeSubject(
                            `LuxeResin Art Bespoke Receipt (#${shortId} - ${populatedRequest.utrNumber})`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Bespoke</h2>
                                <h3>Bespoke Payment Receipt</h3>
                                <p>Hi ${safeCustomerName},</p>
                                <p>Your full payment of <strong>₹${finalPayable.toLocaleString('en-IN')}</strong> via LuxeResin Pay for <strong>${safeTheme} (${safeShape})</strong> has been confirmed.</p>
                                ${populatedRequest.invoiceNumber ? `<p><strong>Invoice No:</strong> ${escapeHtml(populatedRequest.invoiceNumber)}</p>` : ''}
                                <p><strong>Commission ID:</strong> ${populatedRequest._id}</p>
                                <p><strong>Wallet Ref:</strong> ${safeWalletRef}</p>
                                <hr style="border: 0; border-top: 1px solid #eee; margin: 18px 0;">
                                <p style="font-size: 12px; color: #666;">Your custom piece is now locked for crafting. Confirmed bespoke artworks are non-cancellable and non-refundable.</p>
                            </div>
                        `,
                    },
                    'Bespoke wallet customer'
                );
            }

            const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
            if (adminEmail) {
                const safeShipName = escapeHtml(populatedRequest?.shippingAddress?.fullName || '');
                const safeShipPhone = escapeHtml(populatedRequest?.shippingAddress?.phone || '');
                const safeShipCity = escapeHtml(populatedRequest?.shippingAddress?.city || '');
                const safeShipPincode = escapeHtml(populatedRequest?.shippingAddress?.pincode || '');

                dispatchEmailAsync(
                    {
                        email: adminEmail,
                        subject: sanitizeSubject(
                            `NEW PAID BESPOKE ORDER (LUXERESIN PAY) - Rs. ${finalPayable} (#${shortId})`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px solid #D4AF37;">
                                <h2 style="color: #333;">Bespoke Paid via LuxeResin Pay</h2>
                                ${populatedRequest.invoiceNumber ? `<p><strong>Invoice No:</strong> ${escapeHtml(populatedRequest.invoiceNumber)}</p>` : ''}
                                <p><strong>Commission ID:</strong> ${populatedRequest._id}</p>
                                <p><strong>Full Amount Paid:</strong> ₹${finalPayable.toLocaleString('en-IN')}</p>
                                ${populatedRequest.couponCode ? `<p><strong>Coupon Applied:</strong> ${escapeHtml(populatedRequest.couponCode)} (-₹${Number(populatedRequest.discountAmount || 0).toLocaleString('en-IN')})</p>` : ''}
                                <p><strong>Wallet Ref:</strong> ${safeWalletRef}</p>
                                <p><strong>Theme / Shape:</strong> ${safeTheme} (${safeShape} - ${safeDimensions})</p>
                                <p><strong>Customer:</strong> ${safeShipName} (${safeShipPhone})</p>
                                <p><strong>City:</strong> ${safeShipCity} - ${safeShipPincode}</p>
                            </div>
                        `,
                    },
                    'Bespoke wallet admin'
                );
            }

            return res.status(200).json({
                success: true,
                message: 'Full Payment Verified via LuxeResin Pay! 🎉 Your bespoke masterpiece is confirmed.',
                data: populatedRequest,
                walletBalanceInRupees: Number((updatedWallet.balanceInPaise / 100).toFixed(2)),
            });
        } catch (error) {
            return next(error);
        }
    },

    // 5. ADMIN SAARI REQUESTS DEKHEGA (With Auto-Reconcile + Atlas M0 Safe Read)
    async getAllRequests(req, res, next) {
        try {
            await reconcilePendingBespokePayments({ io: req.app.get('io') });

            const requests = await CustomArtRequest.find()
                .populate('user', 'full_name name email phone')
                .sort({ createdAt: -1 })
                .lean()
                .maxTimeMS(4500);

            return res.status(200).json({ success: true, data: requests });
        } catch (error) {
            return next(error);
        }
    },

    // 6. ADMIN STATUS, QUOTE VERIFICATION & NOTES UPDATE (Strict Non-Cancellable Paid Guard)
    async updateRequest(req, res, next) {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
        }

        const updateSchema = Joi.object({
            status: Joi.string()
                .valid(
                    'PENDING',
                    'REVIEWING',
                    'ACCEPTED',
                    'AWAITING_ADVANCE',
                    'ADVANCE_PAID',
                    'PAID',
                    'IN_MAKING',
                    'SHIPPED',
                    'DELIVERED',
                    'REJECTED',
                    'CANCELLED'
                )
                .required(),
            estimatedPrice: Joi.number().min(0).max(10000000).optional(),
            adminNotes: Joi.string().trim().max(1500).allow('').optional(),
            extendValidityDays: Joi.number().integer().min(1).max(30).optional(),
        });

        const { error, value } = updateSchema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        try {
            const existing = await CustomArtRequest.findById(req.params.id);
            if (!existing) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            const isPaymentSettled =
                existing.paymentStatus === 'COMPLETED' || existing.paymentStatus === 'REFUNDED';

            // STRICT RULE: Paid bespoke orders sirf forward crafting/delivery states mein ja sakte hain (No rollback, No cancel/reject)
            if (isPaymentSettled) {
                if (UNPAID_QUOTE_STATUSES.has(value.status)) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Cannot move a paid bespoke order back to ${value.status}.`
                        )
                    );
                }
                if (['CANCELLED', 'REJECTED'].includes(value.status)) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'Paid bespoke commissions are strictly non-cancellable and non-refundable.'
                        )
                    );
                }
            } else {
                // Unpaid order ko Admin manually PAID/IN_MAKING/SHIPPED/DELIVERED mark nahi kar sakta
                if (ALLOWED_PAID_FLOW_STATUSES.has(value.status)) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Cannot set status to ${value.status} before full customer payment is verified.`
                        )
                    );
                }
            }

            const updatePayload = {
                status: value.status,
                adminNotes: value.adminNotes ?? existing.adminNotes,
            };

            if (!isPaymentSettled) {
                const nextPrice =
                    value.estimatedPrice !== undefined
                        ? Math.round(Number(value.estimatedPrice) || 0)
                        : Number(existing.estimatedPrice || 0);

                // Quote approve karne ke liye valid verified price mandatory hai
                if (['ACCEPTED', 'AWAITING_ADVANCE'].includes(value.status)) {
                    if (nextPrice < 1) {
                        return next(
                            CustomErrorHandler.badRequest(
                                'Please enter a valid verified quote price (at least ₹1) before accepting.'
                            )
                        );
                    }
                    const config = await BespokeConfig.getActiveConfig();
                    const days = Number(value.extendValidityDays || config.quoteValidityDays || 7);
                    updatePayload.quoteApprovedAt = existing.quoteApprovedAt || new Date();
                    updatePayload.quoteExpiresAt = new Date(
                        Date.now() + days * 24 * 60 * 60 * 1000
                    );
                }

                if (value.estimatedPrice !== undefined) {
                    updatePayload.estimatedPrice = nextPrice;
                    if (nextPrice !== Number(existing.estimatedPrice || 0)) {
                        updatePayload.razorpayOrderId = null;
                        updatePayload.couponCode = null;
                        updatePayload.discountAmount = 0;
                        updatePayload.finalPayableAmount = nextPrice;
                    }
                }

                if (value.status === 'CANCELLED') {
                    updatePayload.cancelledAt = new Date();
                    updatePayload.razorpayOrderId = null;
                }
            } else if (value.status === 'DELIVERED' && !existing.shipment?.deliveredAt) {
                updatePayload['shipment.deliveredAt'] = new Date();
            }

            const request = await CustomArtRequest.findByIdAndUpdate(
                req.params.id,
                { $set: updatePayload },
                { returnDocument: 'after' }
            ).populate('user', 'full_name name email');

            emitBespokePrivateUpdate(req.app.get('io'), request);

            // Customer email when quote is newly approved for payment
            if (
                !isPaymentSettled &&
                ['ACCEPTED', 'AWAITING_ADVANCE'].includes(value.status) &&
                !['ACCEPTED', 'AWAITING_ADVANCE'].includes(existing.status) &&
                request.user?.email
            ) {
                const safeName = escapeHtml(request.user.full_name || request.user.name || 'Client');
                const approvedPrice = Number(request.estimatedPrice || 0);
                dispatchEmailAsync(
                    {
                        email: request.user.email,
                        subject: sanitizeSubject(
                            `Your Bespoke Quote is Ready! (Rs. ${approvedPrice} - ${request.theme})`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Bespoke</h2>
                                <p>Hi ${safeName},</p>
                                <p>Our studio artists have verified your custom vision for <strong>${escapeHtml(request.theme)} (${escapeHtml(request.dimensions)})</strong>.</p>
                                <p><strong>Verified Quote Price:</strong> ₹${approvedPrice.toLocaleString('en-IN')}</p>
                                ${request.adminNotes ? `<p><strong>Artist Note:</strong> ${escapeHtml(request.adminNotes)}</p>` : ''}
                                <p>Log in to <strong>My Orders</strong> to apply any eligible coupon and complete your 100% prepaid booking.</p>
                            </div>
                        `,
                    },
                    'Bespoke quote approved customer'
                );
            }

            return res.status(200).json({
                success: true,
                message: 'Request updated successfully!',
                data: request,
            });
        } catch (error) {
            return next(error);
        }
    },

    // 7. ADMIN DISPATCH & AWB SHIPMENT TRACKING (Order.js Parity)
    async updateShipment(req, res, next) {
        if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
            return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
        }

        const schema = Joi.object({
            courierName: Joi.string().trim().min(2).max(60).required(),
            awbNumber: Joi.string().trim().min(3).max(50).required(),
            trackingUrl: Joi.string().trim().max(500).allow('').default(''),
            estimatedDelivery: Joi.date().iso().allow(null, '').optional(),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        if (value.trackingUrl && !isSafeHttpUrl(value.trackingUrl)) {
            return next(
                CustomErrorHandler.badRequest('Tracking URL must be a valid http or https link.')
            );
        }

        try {
            const existing = await CustomArtRequest.findById(req.params.id);
            if (!existing) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (existing.paymentStatus !== 'COMPLETED') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Shipment details can only be added for fully paid bespoke commissions.'
                    )
                );
            }

            const nextStatus = existing.status === 'DELIVERED' ? 'DELIVERED' : 'SHIPPED';

            const updated = await CustomArtRequest.findByIdAndUpdate(
                req.params.id,
                {
                    $set: {
                        status: nextStatus,
                        shipment: {
                            courierName: value.courierName,
                            awbNumber: value.awbNumber,
                            trackingUrl: value.trackingUrl || '',
                            shippedAt: existing.shipment?.shippedAt || new Date(),
                            estimatedDelivery: value.estimatedDelivery
                                ? new Date(value.estimatedDelivery)
                                : existing.shipment?.estimatedDelivery || null,
                            deliveredAt: existing.shipment?.deliveredAt || null,
                        },
                    },
                },
                { returnDocument: 'after' }
            ).populate('user', 'full_name name email');

            emitBespokePrivateUpdate(req.app.get('io'), updated);

            if (updated.user?.email) {
                const safeName = escapeHtml(updated.user.full_name || updated.user.name || 'Client');
                dispatchEmailAsync(
                    {
                        email: updated.user.email,
                        subject: sanitizeSubject(
                            `Your Bespoke Masterpiece Has Shipped! (AWB: ${value.awbNumber})`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Dispatch</h2>
                                <p>Hi ${safeName},</p>
                                <p>Your handcrafted <strong>${escapeHtml(updated.theme)}</strong> has been dispatched safely.</p>
                                <p><strong>Courier:</strong> ${escapeHtml(value.courierName)}</p>
                                <p><strong>AWB / Tracking No:</strong> ${escapeHtml(value.awbNumber)}</p>
                                ${value.trackingUrl ? `<p><a href="${escapeHtml(value.trackingUrl)}" style="color:#2B5CA8;">Track Your Shipment ↗</a></p>` : ''}
                            </div>
                        `,
                    },
                    'Bespoke shipment dispatch'
                );
            }

            return res.status(200).json({
                success: true,
                message: 'Shipment tracking attached successfully!',
                data: updated,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 8. ADMIN UPLOAD STUDIO WIP (WORK-IN-PROGRESS) PHOTO (Max 4, Magic-Byte Protected)
    async uploadWipPhoto(req, res, next) {
        let uploadedPublicId = null;

        try {
            if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
                safeUnlink(req.file?.path);
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            if (!req.file) {
                return next(CustomErrorHandler.badRequest('Please select a studio progress photo.'));
            }

            if (!isValidImageBinary(req.file.path)) {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest('Only genuine JPG, PNG, or WEBP images under 5MB allowed.')
                );
            }

            const caption = String(req.body?.caption || '').trim().slice(0, 160);
            const existing = await CustomArtRequest.findById(req.params.id);

            if (!existing) {
                safeUnlink(req.file?.path);
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (existing.paymentStatus !== 'COMPLETED') {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest('WIP photos can only be uploaded for paid commissions.')
                );
            }

            if ((existing.wipPhotos || []).length >= 4) {
                safeUnlink(req.file?.path);
                return next(
                    CustomErrorHandler.badRequest('Maximum 4 WIP progress photos allowed per commission.')
                );
            }

            const cloudResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'luxeresin_custom_wip',
                resource_type: 'image',
                transformation: [{ quality: 'auto:good', fetch_format: 'auto' }],
            });
            uploadedPublicId = cloudResult.public_id;
            safeUnlink(req.file?.path);

            existing.wipPhotos.push({
                url: cloudResult.secure_url,
                publicId: cloudResult.public_id,
                caption,
                uploadedAt: new Date(),
            });

            if (existing.status === 'PAID') {
                existing.status = 'IN_MAKING';
            }

            await existing.save();

            const populated = await CustomArtRequest.findById(existing._id).populate(
                'user',
                'full_name name email'
            );
            emitBespokePrivateUpdate(req.app.get('io'), populated);

            return res.status(200).json({
                success: true,
                message: 'Studio WIP progress photo uploaded!',
                data: populated,
            });
        } catch (err) {
            safeUnlink(req.file?.path);
            if (uploadedPublicId) {
                cloudinary.uploader.destroy(uploadedPublicId).catch(() => {});
            }
            return next(err);
        }
    },

    // 9. ADMIN DELETE WIP PHOTO
    async deleteWipPhoto(req, res, next) {
        try {
            const { id, photoId } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(photoId)) {
                return next(CustomErrorHandler.badRequest('Invalid ID format.'));
            }

            const existing = await CustomArtRequest.findById(id);
            if (!existing) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            const target = existing.wipPhotos.id(photoId);
            if (!target) {
                return next(CustomErrorHandler.notFound('WIP photo not found.'));
            }

            const publicIdToDelete = target.publicId;
            target.deleteOne();
            await existing.save();

            if (publicIdToDelete) {
                cloudinary.uploader.destroy(publicIdToDelete).catch(() => {});
            }

            const populated = await CustomArtRequest.findById(id).populate(
                'user',
                'full_name name email'
            );
            emitBespokePrivateUpdate(req.app.get('io'), populated);

            return res.status(200).json({
                success: true,
                message: 'WIP photo removed.',
                data: populated,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default customArtController;