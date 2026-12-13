import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Joi from 'joi';
import { CustomArtRequest } from '../../models/index.js';
// import CustomArtRequest from '../../models/customArtRequest.js';
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';
import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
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

// Concurrent GET /my-requests aur GET /all calls par duplicate Razorpay API hits rokne ke liye
const inFlightBespokeReconciliations = new Map();

const UNPAID_QUOTE_STATUSES = new Set([
    'PENDING',
    'REVIEWING',
    'ACCEPTED',
    'AWAITING_ADVANCE',
]);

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
        // Temp file already removed or inaccessible
    }
};

// Zero-leak wallet socket payload (kabhi pinHash ya OTP fields emit nahi honge)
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

// REUSABLE ATOMIC BESPOKE FINALIZER (Frontend Verify + Auto-Reconcile + Razorpay Webhook)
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

    const query = customArtId ? { _id: customArtId } : { razorpayOrderId };
    const existing = await CustomArtRequest.findOne(query);

    if (!existing) {
        throw CustomErrorHandler.notFound('Custom art request not found!');
    }

    // Paid (chahe baad mein IN_MAKING/SHIPPED ho gaya ho) ya REFUNDED order dobara process nahi hoga
    if (existing.paymentStatus === 'COMPLETED' || existing.paymentStatus === 'REFUNDED') {
        const populatedExisting = await CustomArtRequest.findById(existing._id).populate(
            'user',
            'full_name name email'
        );
        return { alreadyProcessed: true, request: populatedExisting };
    }

    const fullAmount = Number(existing.estimatedPrice) || 0;
    if (expectedAmountInPaise !== null) {
        const expectedPaise = Math.round(fullAmount * 100);
        if (Number(expectedAmountInPaise) !== expectedPaise) {
            throw CustomErrorHandler.badRequest('Paid amount mismatch detected! Credit blocked.');
        }
    }

    // Atomic Claim Lock: Concurrent verify + webhook + auto-reconcile mein sirf EK update hoga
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
                amountPaid: fullAmount,
                advancePaid: fullAmount,
                razorpayOrderId: razorpayOrderId || existing.razorpayOrderId,
                razorpayPaymentId,
                utrNumber: razorpayPaymentId,
                paidAt: new Date(),
            },
        },
        { returnDocument: 'after' }
    ).populate('user', 'full_name name email');

    if (!updated) {
        const populatedExisting = await CustomArtRequest.findById(existing._id).populate(
            'user',
            'full_name name email'
        );
        return { alreadyProcessed: true, request: populatedExisting };
    }

    // PRIVATE SOCKET ROOMS ONLY
    emitBespokePrivateUpdate(io, updated);

    const safeTheme = escapeHtml(updated.theme);
    const safeShape = escapeHtml(updated.shape);
    const safeDimensions = escapeHtml(updated.dimensions);
    const safePaymentId = escapeHtml(razorpayPaymentId);
    const shortId = updated._id.toString().slice(-6).toUpperCase();

    // NON-BLOCKING EMAILS (HTML-escaped + Inbox-friendly transactional format)
    if (updated.user?.email) {
        const safeCustomerName = escapeHtml(
            updated.user.full_name || updated.user.name || 'Valued Client'
        );
        dispatchEmailAsync(
            {
                email: updated.user.email,
                subject: sanitizeSubject(
                    `LuxeResin Art Bespoke Receipt (#${shortId} - ${razorpayPaymentId})`
                ),
                message: `
                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                        <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art Bespoke</h2>
                        <h3>Bespoke Payment Receipt</h3>
                        <p>Hi ${safeCustomerName},</p>
                        <p>Your full payment of <strong>₹${fullAmount.toLocaleString('en-IN')}</strong> for <strong>${safeTheme} (${safeShape})</strong> has been confirmed.</p>
                        <p><strong>Commission ID:</strong> ${updated._id}</p>
                        <p><strong>Payment Reference:</strong> ${safePaymentId}</p>
                        <hr style="border: 0; border-top: 1px solid #eee; margin: 18px 0;">
                        <p style="font-size: 12px; color: #666;">Our team will begin crafting your custom piece shortly. You can track live progress in your account.</p>
                    </div>
                `,
            },
            `Bespoke customer (${source})`
        );
    }

    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
    if (adminEmail) {
        const safeShipName = escapeHtml(updated.shippingAddress?.fullName || '');
        const safeShipPhone = escapeHtml(updated.shippingAddress?.phone || '');
        const safeShipCity = escapeHtml(updated.shippingAddress?.city || '');
        const safeShipPincode = escapeHtml(updated.shippingAddress?.pincode || '');

        dispatchEmailAsync(
            {
                email: adminEmail,
                subject: sanitizeSubject(
                    `NEW PAID BESPOKE ORDER - Rs. ${fullAmount} (#${shortId})`
                ),
                message: `
                    <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #D4AF37;">
                        <h2 style="color: #333;">Bespoke Full Payment Received</h2>
                        <p><strong>Verified Via:</strong> ${escapeHtml(source)}</p>
                        <p><strong>Commission ID:</strong> ${updated._id}</p>
                        <p><strong>Full Amount Paid:</strong> ₹${fullAmount.toLocaleString('en-IN')}</p>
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

    return { alreadyProcessed: false, request: updated };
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

        if (userId) {
            filter.user = userId;
        }

        const pendingRequests = await CustomArtRequest.find(filter)
            .select('_id user razorpayOrderId estimatedPrice updatedAt')
            .sort({ updatedAt: -1 })
            .limit(userId ? 5 : 10)
            .lean();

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
                            ` Bespoke auto-reconcile skipped for ${reqDoc.razorpayOrderId}:`,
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
        // Reconciliation error kabhi bhi GET /my-requests ya GET /all ko crash nahi karega
        console.error('Bespoke auto-reconcile batch error:', err.message);
    }
};

const customArtController = {
    // 1. CUSTOMER REQUEST BHEJEGA (Uploads Photo)
    async submitRequest(req, res, next) {
        let uploadedPublicId = null;

        try {
            if (!req.file) {
                return next(CustomErrorHandler.badRequest('Please upload a reference image!'));
            }

            const submitSchema = Joi.object({
                theme: Joi.string().trim().min(2).max(120).required(),
                shape: Joi.string().trim().min(2).max(60).required(),
                dimensions: Joi.string().trim().min(2).max(100).required(),
                description: Joi.string().trim().min(10).max(1000).required(),
                customText: Joi.string().trim().max(40).allow('').optional(),
            });

            const { error, value } = submitSchema.validate(req.body, { stripUnknown: true });
            if (error) {
                safeUnlink(req.file?.path);
                return next(error);
            }

            const cloudResult = await cloudinary.uploader.upload(req.file.path, {
                folder: 'luxeresin_custom_requests',
                resource_type: 'image',
            });
            uploadedPublicId = cloudResult.public_id;

            safeUnlink(req.file?.path);

            const newRequest = new CustomArtRequest({
                user: req.user._id,
                theme: value.theme,
                shape: value.shape,
                customText: value.customText || '',
                dimensions: value.dimensions,
                description: value.description,
                referenceImage: cloudResult.secure_url,
            });

            await newRequest.save();

            return res.status(201).json({
                success: true,
                message: 'Your custom masterpiece request has been submitted! Our team will review it.',
                data: newRequest,
            });
        } catch (error) {
            safeUnlink(req.file?.path);
            if (uploadedPublicId) {
                cloudinary.uploader.destroy(uploadedPublicId).catch(() => {});
            }
            return next(error);
        }
    },

    // 2. CUSTOMER APNI REQUESTS DEKHEGA (With Tab-Close Auto-Reconcile)
    async getMyRequests(req, res, next) {
        try {
            await reconcilePendingBespokePayments({
                userId: req.user._id,
                io: req.app.get('io'),
            });

            const requests = await CustomArtRequest.find({ user: req.user._id }).sort({
                createdAt: -1,
            });

            return res.status(200).json({ success: true, data: requests });
        } catch (error) {
            return next(error);
        }
    },

    // 3. CREATE RAZORPAY ORDER (100% FULL PREPAID — ZERO-TRUST)
    async createRazorpayOrder(req, res, next) {
        try {
            if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const { shippingAddress } = req.body;

            if (
                !shippingAddress ||
                !shippingAddress.fullName?.trim() ||
                !shippingAddress.address?.trim() ||
                !shippingAddress.city?.trim()
            ) {
                return next(CustomErrorHandler.badRequest('Complete delivery address is required.'));
            }
            if (!/^[0-9]{10}$/.test(String(shippingAddress.phone || '').trim())) {
                return next(CustomErrorHandler.badRequest('Phone number must be exactly 10 digits.'));
            }
            if (!/^[0-9]{6}$/.test(String(shippingAddress.pincode || '').trim())) {
                return next(CustomErrorHandler.badRequest('Pincode must be exactly 6 digits.'));
            }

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
                request.status === 'PAID'
            ) {
                return next(
                    CustomErrorHandler.badRequest('Payment is already settled for this commission.')
                );
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(request.status)) {
                return next(CustomErrorHandler.badRequest('Quote is not ready for payment yet.'));
            }

            const fullAmount = Number(request.estimatedPrice);
            const amountInPaise = Math.round(fullAmount * 100);
            if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
                return next(CustomErrorHandler.badRequest('Invalid quotation amount for online payment.'));
            }

            const razorpayOrder = await razorpayInstance.orders.create({
                amount: amountInPaise,
                currency: 'INR',
                receipt: `bespoke_${request._id.toString().slice(-12)}`,
                notes: {
                    type: 'BESPOKE_COMMISSION',
                    customArtId: request._id.toString(),
                    userId: request.user.toString(),
                },
            });

            request.shippingAddress = {
                fullName: String(shippingAddress.fullName).trim().slice(0, 120),
                phone: String(shippingAddress.phone).trim(),
                address: String(shippingAddress.address).trim().slice(0, 300),
                city: String(shippingAddress.city).trim().slice(0, 100),
                pincode: String(shippingAddress.pincode).trim(),
            };
            request.razorpayOrderId = razorpayOrder.id;
            await request.save();

            return res.status(200).json({
                success: true,
                data: {
                    razorpayOrder,
                    keyId: process.env.RAZORPAY_KEY_ID,
                },
            });
        } catch (error) {
            return next(error);
        }
    },

    // 4. VERIFY RAZORPAY PAYMENT (Timing-Safe HMAC + Order-ID Binding)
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

    // 4B. PAY BESPOKE COMMISSION WITH LUXERESIN PAY (1-Tap 6-Digit PIN + ACID Atomic)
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
            shippingAddress: Joi.object({
                fullName: Joi.string().trim().max(120).required(),
                phone: Joi.string()
                    .pattern(/^[0-9]{10}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Phone number must be exactly 10 digits.' }),
                address: Joi.string().trim().max(300).required(),
                city: Joi.string().trim().max(100).required(),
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
            }).select('status paymentStatus estimatedPrice');

            if (!preCheck) {
                return next(CustomErrorHandler.notFound('Custom art request not found!'));
            }

            if (
                preCheck.paymentStatus === 'COMPLETED' ||
                preCheck.paymentStatus === 'REFUNDED' ||
                preCheck.status === 'PAID'
            ) {
                return next(
                    CustomErrorHandler.badRequest('Payment is already settled for this commission.')
                );
            }

            if (!['ACCEPTED', 'AWAITING_ADVANCE'].includes(preCheck.status)) {
                return next(CustomErrorHandler.badRequest('Quote is not ready for payment yet.'));
            }

            // PIN verification hamesha transaction se bahar (anti-rollback brute-force lock)
            await walletService.getOrCreateWallet(req.user._id);
            await walletService.verifyPin(req.user._id, value.walletPin);

            const session = await mongoose.startSession();
            let updatedWallet = null;
            let fullAmount = 0;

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

                    fullAmount = Number(request.estimatedPrice) || 0;
                    const amountInPaise = Math.round(fullAmount * 100);
                    if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
                        throw CustomErrorHandler.badRequest('Invalid quotation amount for payment.');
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

                    request.shippingAddress = {
                        fullName: value.shippingAddress.fullName.trim(),
                        phone: value.shippingAddress.phone.trim(),
                        address: value.shippingAddress.address.trim(),
                        city: value.shippingAddress.city.trim(),
                        pincode: value.shippingAddress.pincode.trim(),
                    };
                    request.status = 'PAID';
                    request.paymentMethod = 'LUXERESIN_PAY';
                    request.paymentStatus = 'COMPLETED';
                    request.amountPaid = fullAmount;
                    request.advancePaid = fullAmount;
                    request.walletTransactionId = debitResult.transaction._id;
                    request.utrNumber = walletRef;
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

            // PRIVATE SOCKET ROOMS ONLY (Zero-leak safe payload)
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

            // NON-BLOCKING EMAILS (HTML-escaped + Inbox-friendly transactional format)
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
                                <p>Your full payment of <strong>₹${fullAmount.toLocaleString('en-IN')}</strong> via LuxeResin Pay for <strong>${safeTheme} (${safeShape})</strong> has been confirmed.</p>
                                <p><strong>Commission ID:</strong> ${populatedRequest._id}</p>
                                <p><strong>Wallet Ref:</strong> ${safeWalletRef}</p>
                                <hr style="border: 0; border-top: 1px solid #eee; margin: 18px 0;">
                                <p style="font-size: 12px; color: #666;">Our team will begin crafting your custom piece shortly. You can track live progress in your account.</p>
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
                            `NEW PAID BESPOKE ORDER (LUXERESIN PAY) - Rs. ${fullAmount} (#${shortId})`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px solid #D4AF37;">
                                <h2 style="color: #333;">Bespoke Paid via LuxeResin Pay</h2>
                                <p><strong>Commission ID:</strong> ${populatedRequest._id}</p>
                                <p><strong>Full Amount Paid:</strong> ₹${fullAmount.toLocaleString('en-IN')}</p>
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

    // 5. ADMIN SAARI REQUESTS DEKHEGA (With Tab-Close Auto-Reconcile)
    async getAllRequests(req, res, next) {
        try {
            await reconcilePendingBespokePayments({ io: req.app.get('io') });

            const requests = await CustomArtRequest.find()
                .populate('user', 'full_name email')
                .sort({ createdAt: -1 });

            return res.status(200).json({ success: true, data: requests });
        } catch (error) {
            return next(error);
        }
    },

    // 6. ADMIN STATUS AUR PRICE UPDATE KAREGA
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
            estimatedPrice: Joi.number().min(0).optional(),
            adminNotes: Joi.string().trim().max(1000).allow('').optional(),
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

            // Settled bespoke order ko galti se unpaid quote states par roll back hone se rokein
            if (isPaymentSettled && UNPAID_QUOTE_STATUSES.has(value.status)) {
                return next(
                    CustomErrorHandler.badRequest(
                        `Cannot move a settled bespoke order back to ${value.status}.`
                    )
                );
            }

            const updatePayload = {
                status: value.status,
                adminNotes: value.adminNotes ?? existing.adminNotes,
            };

            if (!isPaymentSettled && value.estimatedPrice !== undefined) {
                const newPrice = Number(value.estimatedPrice) || 0;
                updatePayload.estimatedPrice = newPrice;
                // Price badalne par purana unpaid Razorpay order invalidate karein
                if (newPrice !== Number(existing.estimatedPrice || 0)) {
                    updatePayload.razorpayOrderId = null;
                }
            }

            const request = await CustomArtRequest.findByIdAndUpdate(
                req.params.id,
                updatePayload,
                { returnDocument: 'after' }
            ).populate('user', 'full_name email');

            // PRIVATE SOCKET ROOMS ONLY
            emitBespokePrivateUpdate(req.app.get('io'), request);

            return res.status(200).json({
                success: true,
                message: 'Request updated successfully!',
                data: request,
            });
        } catch (error) {
            return next(error);
        }
    },
};

export default customArtController;