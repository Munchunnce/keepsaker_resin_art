import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Joi from 'joi';
import { Wallet, WalletTransaction, User, Order } from '../../models/index.js';
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';
import { finalizeStandardOrderPayment } from '../payment/paymentController.js';
import { finalizeBespokePayment } from '../bespoke/customArtController.js';

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Concurrent GET /wallet calls par duplicate Razorpay API hits & ACID conflicts rokne ke liye
const inFlightTopupReconciliations = new Map();

// RBI Closed-Loop Safe Limits (₹100 to ₹1,00,000 per top-up, ₹2,00,000 max wallet balance)
const MIN_TOPUP_RUPEES = 100;
const MAX_TOPUP_RUPEES = 100000;
const MAX_WALLET_BALANCE_RUPEES = 200000;

const WEAK_PINS = new Set([
    '000000', '111111', '222222', '333333', '444444',
    '555555', '666666', '777777', '888888', '999999',
    '123456', '654321', '012345', '543210', '987654',
    '121212', '112233', '111222', '123123', '000111',
]);

const isWeakPin = (pin) =>
    WEAK_PINS.has(pin) ||
    /^(\d)\1{5}$/.test(pin) ||
    '0123456789'.includes(pin) ||
    '9876543210'.includes(pin);

const escapeHtml = (value = '') =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const sanitizeSubject = (value = '') => String(value).replace(/[\r\n]+/g, ' ').trim();

const safeTimingEqual = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
};

const dispatchEmailAsync = (mailOptions, label) => {
    sendEmail(mailOptions).catch((err) => {
        console.error(`❌ ${label} email failed:`, err.message);
    });
};

const formatWalletResponse = (wallet) => {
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

// Shared Non-Blocking Top-Up Receipt Email (FRONTEND_VERIFY + RAZORPAY_WEBHOOK + AUTO_RECONCILE)
const dispatchTopupReceipt = ({
    userId,
    amountInPaise,
    balanceInRupees,
    razorpayPaymentId,
}) => {
    if (!userId || !Number.isFinite(Number(amountInPaise))) return;

    User.findById(userId)
        .select('full_name name email')
        .lean()
        .then((user) => {
            if (!user?.email) return;

            const safeName = escapeHtml(user.full_name || user.name || 'Valued Collector');
            const safePaymentId = escapeHtml(razorpayPaymentId || 'N/A');
            const amountAdded = (Number(amountInPaise) / 100).toLocaleString('en-IN');
            const updatedBalance = Number(balanceInRupees || 0).toLocaleString('en-IN');

            dispatchEmailAsync(
                {
                    email: user.email,
                    subject: sanitizeSubject(
                        `LuxeResin Pay Receipt: Rs. ${amountAdded} Credited (${razorpayPaymentId || 'N/A'})`
                    ),
                    message: `
                        <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                            <h2 style="color: #D4AF37; text-align: center;">LuxeResin Pay</h2>
                            <h3>Wallet Top-Up Receipt</h3>
                            <p>Hi ${safeName},</p>
                            <p><strong>₹${amountAdded}</strong> has been added to your LuxeResin Pay wallet.</p>
                            <p><strong>Updated Balance:</strong> ₹${updatedBalance}</p>
                            <p><strong>Payment Reference:</strong> ${safePaymentId}</p>
                            <hr style="border: 0; border-top: 1px solid #eee; margin: 18px 0;">
                            <p style="font-size: 12px; color: #777;">You can use your LuxeResin Pay balance while checking out on Standard &amp; Bespoke Resin Art orders.</p>
                        </div>
                    `,
                },
                'Wallet top-up receipt'
            );
        })
        .catch((err) => {
            console.error('❌ Top-up receipt lookup failed:', err.message);
        });
};

// Auto-Reconcile Pending Top-Ups (Single-Flight Protected — Tab close / network drop recovery)
const reconcileUserPendingTopups = async (userId, io) => {
    try {
        if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return;

        const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);

        const pendingTxns = await WalletTransaction.find({
            user: userId,
            category: 'TOPUP',
            status: 'PENDING',
            razorpayOrderId: { $exists: true, $ne: null },
            createdAt: { $gte: twentyFourHoursAgo },
        })
            .sort({ createdAt: -1 })
            .limit(5)
            .lean()
            .maxTimeMS(3000);

        if (!pendingTxns.length) return;

        await Promise.allSettled(
            pendingTxns.map((tx) => {
                const lockKey = tx.razorpayOrderId;
                if (inFlightTopupReconciliations.has(lockKey)) {
                    return inFlightTopupReconciliations.get(lockKey);
                }

                const task = (async () => {
                    try {
                        const paymentsRes = await razorpayInstance.orders.fetchPayments(
                            tx.razorpayOrderId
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
                            const result = await walletService.completeTopup({
                                razorpayOrderId: tx.razorpayOrderId,
                                razorpayPaymentId: capturedPayment.id,
                                expectedAmountInPaise: Number(capturedPayment.amount),
                                source: 'AUTO_RECONCILE',
                                userId,
                            });

                            if (!result.alreadyProcessed) {
                                const formattedWallet = formatWalletResponse(result.wallet);

                                if (io) {
                                    io.to(`user_${userId.toString()}`).emit(
                                        'wallet-balance-updated',
                                        {
                                            wallet: formattedWallet,
                                        }
                                    );
                                }

                                dispatchTopupReceipt({
                                    userId,
                                    amountInPaise: result.transaction.amountInPaise,
                                    balanceInRupees: formattedWallet.balanceInRupees,
                                    razorpayPaymentId: capturedPayment.id,
                                });
                            }
                            return;
                        }

                        // 30 min se purane failed/abandoned orders ko DB mein FAILED mark karein
                        const hasPendingAuth = items.some((p) =>
                            ['created', 'authorized'].includes(p?.status)
                        );
                        if (!hasPendingAuth && new Date(tx.createdAt) < thirtyMinutesAgo) {
                            await WalletTransaction.updateOne(
                                { _id: tx._id, status: 'PENDING' },
                                {
                                    $set: {
                                        status: 'FAILED',
                                        'metadata.failureReason':
                                            'Payment failed or abandoned at gateway',
                                    },
                                }
                            );
                        }
                    } catch (err) {
                        console.error(
                            `⚠️ Auto-reconcile skipped for ${tx.razorpayOrderId}:`,
                            err.message
                        );
                    } finally {
                        inFlightTopupReconciliations.delete(lockKey);
                    }
                })();

                inFlightTopupReconciliations.set(lockKey, task);
                return task;
            })
        );
    } catch (err) {
        // Reconciliation failure kabhi bhi GET /wallet ko crash nahi karna chahiye
        console.error('⚠️ Auto-reconcile batch error:', err.message);
    }
};

const maskEmail = (email = '') => {
    const [localPart, domain] = String(email).split('@');
    if (!localPart || !domain) return 'your registered email';
    const visible = localPart.slice(0, Math.min(2, localPart.length));
    return `${visible}***@${domain}`;
};

const walletController = {
    // 1. GET MY WALLET SUMMARY
    async getMyWallet(req, res, next) {
        try {
            await reconcileUserPendingTopups(req.user._id, req.app.get('io'));
            const wallet = await walletService.getOrCreateWallet(req.user._id);
            return res.status(200).json({
                success: true,
                data: formatWalletResponse(wallet),
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. GET PASSBOOK / TRANSACTION LEDGER (Paginated + Filterable)
    async getPassbook(req, res, next) {
        try {
            const rawPage = Number(req.query.page);
            const rawLimit = Number(req.query.limit);
            const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
            const limit = Number.isFinite(rawLimit)
                ? Math.min(50, Math.max(1, Math.floor(rawLimit)))
                : 15;
            const skip = (page - 1) * limit;

            const filter = {
                user: req.user._id,
                status: { $in: ['COMPLETED', 'FAILED'] },
            };

            if (['CREDIT', 'DEBIT'].includes(req.query.type)) {
                filter.type = req.query.type;
            }
            if (
                [
                    'TOPUP',
                    'ORDER_PAYMENT',
                    'BESPOKE_PAYMENT',
                    'ORDER_REFUND',
                    'ADMIN_ADJUSTMENT',
                ].includes(req.query.category)
            ) {
                filter.category = req.query.category;
            }

            const [transactions, total] = await Promise.all([
                WalletTransaction.find(filter)
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean()
                    .maxTimeMS(4000),
                WalletTransaction.countDocuments(filter).maxTimeMS(4000),
            ]);

            return res.status(200).json({
                success: true,
                data: transactions.map((tx) => {
                    const amountInPaise = Number(tx.amountInPaise || 0);
                    const balanceBeforeInPaise = Number(tx.balanceBeforeInPaise || 0);
                    const balanceAfterInPaise = Number(tx.balanceAfterInPaise || 0);

                    return {
                        ...tx,
                        amountInRupees: Number((amountInPaise / 100).toFixed(2)),
                        balanceBeforeInRupees: Number((balanceBeforeInPaise / 100).toFixed(2)),
                        balanceAfterInRupees: Number((balanceAfterInPaise / 100).toFixed(2)),
                    };
                }),
                meta: {
                    total,
                    currentPage: page,
                    totalPages: Math.max(1, Math.ceil(total / limit)),
                    limit,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. SETUP OR CHANGE 6-DIGIT WALLET PIN
    async setupPin(req, res, next) {
        const schema = Joi.object({
            newPin: Joi.string()
                .pattern(/^[0-9]{6}$/)
                .required()
                .messages({ 'string.pattern.base': 'PIN must be exactly 6 numeric digits.' }),
            currentPin: Joi.string()
                .pattern(/^[0-9]{6}$/)
                .allow(null, '')
                .optional(),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        if (isWeakPin(value.newPin)) {
            return next(
                CustomErrorHandler.badRequest(
                    'Please choose a stronger 6-digit PIN (avoid sequential or repeated digits).'
                )
            );
        }

        try {
            await walletService.setOrChangePin({
                userId: req.user._id,
                newPin: value.newPin,
                currentPin: value.currentPin || null,
            });

            return res.status(200).json({
                success: true,
                message: 'LuxeResin Pay 6-digit PIN secured successfully! 🔐',
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3B. FORGOT PIN STEP 1: SEND 6-DIGIT OTP TO REGISTERED EMAIL (Rollback on Send Failure)
    async requestForgotPinOtp(req, res, next) {
        let generatedRawOtp = null;
        try {
            const user = await User.findById(req.user._id).select('full_name name email').lean();
            if (!user?.email) {
                return next(
                    CustomErrorHandler.badRequest('No verified email found on your account.')
                );
            }

            const { rawOtp, expiryMinutes } = await walletService.generatePinResetOtp(
                req.user._id
            );
            generatedRawOtp = rawOtp;

            const safeName = escapeHtml(user.full_name || user.name || 'Collector');
            const safeOtp = escapeHtml(rawOtp);

            // Synchronous await zaroori hai: email fail hone par user ko false success nahi milna chahiye
            await sendEmail({
                email: user.email,
                subject: 'LuxeResin Pay — Your 6-Digit PIN Reset OTP',
                message: `
                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 24px; border: 1px solid #D4AF37; border-radius: 10px; background-color: #0a0a0a; color: #ffffff;">
                        <h2 style="color: #D4AF37; text-align: center; margin-bottom: 8px;">LuxeResin Pay Vault</h2>
                        <p style="color: #cccccc; font-size: 14px;">Hi ${safeName},</p>
                        <p style="color: #cccccc; font-size: 14px;">Use this one-time verification code to reset your 6-digit LuxeResin Pay PIN:</p>
                        <div style="text-align: center; margin: 24px 0;">
                            <span style="display: inline-block; font-size: 30px; font-weight: bold; letter-spacing: 8px; color: #FCF6BA; background: #1a1508; border: 1px solid #D4AF37; padding: 12px 24px; border-radius: 8px;">
                                ${safeOtp}
                            </span>
                        </div>
                        <p style="color: #999999; font-size: 12px;">This OTP expires in <strong>${expiryMinutes} minutes</strong> and can only be used once. Never share this code with anyone.</p>
                        <p style="color: #ff6b6b; font-size: 12px; margin-top: 16px;">If you did not request a PIN reset, please secure your account immediately.</p>
                    </div>
                `,
            });

            return res.status(200).json({
                success: true,
                message: `6-digit OTP sent to ${maskEmail(user.email)}. Valid for ${expiryMinutes} minutes.`,
            });
        } catch (err) {
            // Email fail hone par unsent OTP + 60s cooldown cleanly roll back karein
            if (generatedRawOtp) {
                await walletService.clearPinResetOtp({
                    userId: req.user._id,
                    expectedOtp: generatedRawOtp,
                });
            }
            return next(err);
        }
    },

    // 3C. FORGOT PIN STEP 2: VERIFY EMAIL OTP & SET NEW 6-DIGIT PIN
    async resetPinWithOtp(req, res, next) {
        const schema = Joi.object({
            otp: Joi.string()
                .pattern(/^[0-9]{6}$/)
                .required()
                .messages({ 'string.pattern.base': 'OTP must be exactly 6 numeric digits.' }),
            newPin: Joi.string()
                .pattern(/^[0-9]{6}$/)
                .required()
                .messages({ 'string.pattern.base': 'New PIN must be exactly 6 numeric digits.' }),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        if (isWeakPin(value.newPin)) {
            return next(
                CustomErrorHandler.badRequest(
                    'Please choose a stronger 6-digit PIN (avoid sequential or repeated digits).'
                )
            );
        }

        try {
            await walletService.verifyOtpAndResetPin({
                userId: req.user._id,
                otp: value.otp,
                newPin: value.newPin,
            });

            // Non-blocking security alert email
            User.findById(req.user._id)
                .select('full_name name email')
                .lean()
                .then((user) => {
                    if (!user?.email) return;
                    const safeName = escapeHtml(user.full_name || user.name || 'Collector');
                    dispatchEmailAsync(
                        {
                            email: user.email,
                            subject: 'Security Alert — Your LuxeResin Pay PIN Was Reset',
                            message: `
                                <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                    <h2 style="color: #D4AF37;">LuxeResin Pay Security Notice</h2>
                                    <p>Hi ${safeName},</p>
                                    <p>Your 6-digit LuxeResin Pay wallet PIN was successfully reset just now.</p>
                                    <p style="font-size: 12px; color: #777;">If this wasn't you, contact LuxeResin Art support immediately to freeze your wallet.</p>
                                </div>
                            `,
                        },
                        'PIN reset alert'
                    );
                })
                .catch((err) => {
                    console.error('❌ PIN reset alert lookup failed:', err.message);
                });

            return res.status(200).json({
                success: true,
                message: 'LuxeResin Pay PIN reset successfully! 🔐',
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. CREATE RAZORPAY TOP-UP ORDER
    async createTopupOrder(req, res, next) {
        const schema = Joi.object({
            amountInRupees: Joi.number()
                .integer()
                .min(MIN_TOPUP_RUPEES)
                .max(MAX_TOPUP_RUPEES)
                .required()
                .messages({
                    'number.base': 'Amount must be a whole number in Rupees.',
                    'number.min': `Minimum top-up amount is ₹${MIN_TOPUP_RUPEES}.`,
                    'number.max': `Maximum single top-up limit is ₹${MAX_TOPUP_RUPEES.toLocaleString('en-IN')}.`,
                }),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        try {
            if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const wallet = await walletService.getOrCreateWallet(req.user._id);

            if (wallet.isFrozen) {
                return next(
                    CustomErrorHandler.forbidden(
                        'Your LuxeResin Pay wallet is currently frozen. Top-up is disabled.'
                    )
                );
            }

            const amountInPaise = value.amountInRupees * 100;
            const maxBalanceInPaise = MAX_WALLET_BALANCE_RUPEES * 100;

            if (Number(wallet.balanceInPaise || 0) + amountInPaise > maxBalanceInPaise) {
                const maxAllowedAdd = Math.max(
                    0,
                    Math.floor((maxBalanceInPaise - Number(wallet.balanceInPaise || 0)) / 100)
                );
                return next(
                    CustomErrorHandler.badRequest(
                        `Wallet balance cannot exceed ₹${MAX_WALLET_BALANCE_RUPEES.toLocaleString('en-IN')}. Maximum you can add right now is ₹${maxAllowedAdd.toLocaleString('en-IN')}.`
                    )
                );
            }

            const receiptId = `lrpay_${req.user._id.toString().slice(-6)}_${Date.now().toString().slice(-8)}`;

            const razorpayOrder = await razorpayInstance.orders.create({
                amount: amountInPaise,
                currency: 'INR',
                receipt: receiptId,
                notes: {
                    type: 'WALLET_TOPUP',
                    userId: req.user._id.toString(),
                    walletId: wallet._id.toString(),
                },
            });

            await WalletTransaction.create({
                wallet: wallet._id,
                user: req.user._id,
                type: 'CREDIT',
                category: 'TOPUP',
                status: 'PENDING',
                amountInPaise,
                idempotencyKey: `topup_${razorpayOrder.id}`,
                razorpayOrderId: razorpayOrder.id,
                description: `Added ₹${value.amountInRupees.toLocaleString('en-IN')} to LuxeResin Pay`,
                metadata: {
                    ip: req.ip,
                    userAgent: String(req.get('user-agent') || '').slice(0, 300),
                },
            });

            return res.status(200).json({
                success: true,
                data: {
                    razorpayOrder,
                    keyId: process.env.RAZORPAY_KEY_ID,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. VERIFY TOP-UP SIGNATURE (Zero-Trust Timing-Safe HMAC)
    async verifyTopup(req, res, next) {
        const schema = Joi.object({
            razorpay_order_id: Joi.string()
                .trim()
                .pattern(/^order_[A-Za-z0-9]+$/)
                .required(),
            razorpay_payment_id: Joi.string()
                .trim()
                .pattern(/^pay_[A-Za-z0-9]+$/)
                .required(),
            razorpay_signature: Joi.string()
                .trim()
                .pattern(/^[a-fA-F0-9]{64}$/)
                .required(),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        try {
            const keySecret = process.env.RAZORPAY_KEY_SECRET;
            if (!keySecret) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = value;

            const body = `${razorpay_order_id}|${razorpay_payment_id}`;
            const expectedSignature = crypto
                .createHmac('sha256', keySecret)
                .update(body)
                .digest('hex');

            if (!safeTimingEqual(expectedSignature, razorpay_signature.toLowerCase())) {
                return next(
                    CustomErrorHandler.badRequest('Invalid Razorpay signature! Top-up rejected.')
                );
            }

            const result = await walletService.completeTopup({
                razorpayOrderId: razorpay_order_id,
                razorpayPaymentId: razorpay_payment_id,
                source: 'FRONTEND_VERIFY',
                userId: req.user._id,
            });

            const formattedWallet = formatWalletResponse(result.wallet);

            // Live Private Socket Balance Sync + Receipt Email (sirf tab jab pehli baar credit ho)
            if (!result.alreadyProcessed) {
                const io = req.app.get('io');
                if (io) {
                    io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                        wallet: formattedWallet,
                    });
                }

                dispatchTopupReceipt({
                    userId: req.user._id,
                    amountInPaise: result.transaction.amountInPaise,
                    balanceInRupees: formattedWallet.balanceInRupees,
                    razorpayPaymentId: razorpay_payment_id,
                });
            }

            return res.status(200).json({
                success: true,
                message: result.alreadyProcessed
                    ? 'Top-up already credited to your wallet.'
                    : `₹${(result.transaction.amountInPaise / 100).toLocaleString('en-IN')} added to LuxeResin Pay! ✨`,
                data: {
                    wallet: formattedWallet,
                    transaction: result.transaction,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 6. UNIFIED RAZORPAY SERVER-TO-SERVER WEBHOOK (DB-Bound Anti-Notes-Spoofing Routing)
    async handleRazorpayWebhook(req, res) {
        try {
            const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
            if (!webhookSecret) {
                console.error('❌ RAZORPAY_WEBHOOK_SECRET is missing in .env');
                return res.status(500).json({ success: false });
            }

            const receivedSig = req.headers['x-razorpay-signature'];
            if (typeof receivedSig !== 'string' || !receivedSig || !Buffer.isBuffer(req.body)) {
                return res.status(400).json({ success: false, message: 'Invalid webhook payload' });
            }

            const expectedSig = crypto
                .createHmac('sha256', webhookSecret)
                .update(req.body)
                .digest('hex');

            if (!safeTimingEqual(expectedSig, receivedSig.trim().toLowerCase())) {
                console.warn('⚠️ Rejected forged Razorpay webhook signature!');
                return res.status(400).json({ success: false, message: 'Invalid signature' });
            }

            let payload;
            try {
                payload = JSON.parse(req.body.toString('utf8'));
            } catch {
                return res.status(400).json({ success: false, message: 'Malformed JSON payload' });
            }

            const event = payload?.event;
            const paymentEntity = payload?.payload?.payment?.entity;
            const orderEntity = payload?.payload?.order?.entity;

            const isSupportedPaidEvent = event === 'payment.captured' || event === 'order.paid';
            if (!isSupportedPaidEvent) {
                return res.status(200).json({ status: 'ok' });
            }

            // Integrity checks: payment captured hona chahiye aur currency INR honi chahiye
            if (paymentEntity?.status && paymentEntity.status !== 'captured') {
                return res.status(200).json({ status: 'ignored' });
            }
            if (event === 'order.paid' && orderEntity?.status && orderEntity.status !== 'paid') {
                return res.status(200).json({ status: 'ignored' });
            }

            const currency = paymentEntity?.currency || orderEntity?.currency;
            if (currency && String(currency).toUpperCase() !== 'INR') {
                console.warn('⚠️ Ignored non-INR Razorpay webhook currency:', currency);
                return res.status(200).json({ status: 'ignored' });
            }

            // Cross-check payment.order_id vs order.id agar dono present hain
            if (
                paymentEntity?.order_id &&
                orderEntity?.id &&
                paymentEntity.order_id !== orderEntity.id
            ) {
                console.warn('⚠️ Webhook order_id mismatch between payment and order entity');
                return res.status(200).json({ status: 'ignored' });
            }

            const razorpayOrderId = paymentEntity?.order_id || orderEntity?.id;
            const razorpayPaymentId = paymentEntity?.id;
            const expectedAmountInPaise = Number(paymentEntity?.amount ?? orderEntity?.amount_paid);

            if (
                !razorpayOrderId ||
                !razorpayPaymentId ||
                !Number.isSafeInteger(expectedAmountInPaise) ||
                expectedAmountInPaise <= 0
            ) {
                return res.status(200).json({ status: 'ignored' });
            }

            const io = req.app.get('io');

            // SECURITY: Client-mutable paymentEntity.notes par blindly trust mat karein —
            // pehle server-generated razorpayOrderId se exact DB record verify karein
            const [isWalletTopup, isStandardOrder] = await Promise.all([
                WalletTransaction.exists({ razorpayOrderId }).maxTimeMS(2500),
                Order.exists({ razorpayOrderId }).maxTimeMS(2500),
            ]);

            if (isWalletTopup) {
                const result = await walletService.completeTopup({
                    razorpayOrderId,
                    razorpayPaymentId,
                    expectedAmountInPaise,
                    source: 'RAZORPAY_WEBHOOK',
                });

                if (!result.alreadyProcessed) {
                    const formattedWallet = formatWalletResponse(result.wallet);
                    const walletUserId = result.wallet.user.toString();

                    if (io) {
                        io.to(`user_${walletUserId}`).emit('wallet-balance-updated', {
                            wallet: formattedWallet,
                        });
                    }

                    dispatchTopupReceipt({
                        userId: walletUserId,
                        amountInPaise: result.transaction.amountInPaise,
                        balanceInRupees: formattedWallet.balanceInRupees,
                        razorpayPaymentId,
                    });
                }
            } else if (isStandardOrder) {
                // Strictly bind via server-stored razorpayOrderId (orderId: null prevents notes.orderId spoofing)
                await finalizeStandardOrderPayment({
                    orderId: null,
                    razorpayOrderId,
                    razorpayPaymentId,
                    expectedAmountInPaise,
                    io,
                    source: 'RAZORPAY_WEBHOOK',
                });
            } else {
                // Prefer server-created orderEntity.notes over client-mutable paymentEntity.notes
                const trustedNotes =
                    orderEntity?.notes &&
                    typeof orderEntity.notes === 'object' &&
                    Object.keys(orderEntity.notes).length > 0
                        ? orderEntity.notes
                        : paymentEntity?.notes || {};

                if (trustedNotes?.type === 'BESPOKE_COMMISSION') {
                    await finalizeBespokePayment({
                        customArtId: null,
                        razorpayOrderId,
                        razorpayPaymentId,
                        expectedAmountInPaise,
                        io,
                        source: 'RAZORPAY_WEBHOOK',
                    });
                }
            }

            return res.status(200).json({ status: 'ok' });
        } catch (err) {
            // Non-retryable business error (e.g. 404/400) par 200 bhejo taaki Razorpay 24h retry spam na kare
            if (err instanceof CustomErrorHandler && err.status >= 400 && err.status < 500) {
                console.warn('⚠️ Non-retryable webhook event skipped:', err.message);
                return res.status(200).json({ status: 'ignored' });
            }
            console.error('❌ Transient webhook processing error:', err);
            return res.status(500).json({ status: 'error' });
        }
    },

    // 7. ADMIN: FREEZE / UNFREEZE SUSPICIOUS WALLET (With Live Socket Sync)
    async adminToggleFreeze(req, res, next) {
        if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
            return next(CustomErrorHandler.badRequest('Invalid user ID format.'));
        }

        const schema = Joi.object({
            isFrozen: Joi.boolean().required(),
            reason: Joi.string().trim().max(200).allow('').optional(),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        try {
            const wallet = await Wallet.findOneAndUpdate(
                { user: req.params.userId },
                {
                    $set: {
                        isFrozen: value.isFrozen,
                        frozenReason: value.isFrozen
                            ? value.reason || 'Frozen by Admin security review'
                            : '',
                    },
                },
                { returnDocument: 'after' }
            );

            if (!wallet) {
                return next(CustomErrorHandler.notFound('User wallet not found.'));
            }

            const formattedWallet = formatWalletResponse(wallet);

            // Customer ke live session par turant freeze/unfreeze status sync karein
            const io = req.app.get('io');
            if (io) {
                io.to(`user_${wallet.user.toString()}`).emit('wallet-balance-updated', {
                    wallet: formattedWallet,
                });
            }

            return res.status(200).json({
                success: true,
                message: value.isFrozen
                    ? 'Wallet frozen successfully.'
                    : 'Wallet unfrozen successfully.',
                data: formattedWallet,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 7A. ADMIN: LIST ALL CUSTOMER WALLETS + GLOBAL VAULT FLOAT SUMMARY
    async adminGetAllWallets(req, res, next) {
        try {
            const rawPage = Number(req.query.page);
            const rawLimit = Number(req.query.limit);
            const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
            const limit = Number.isFinite(rawLimit)
                ? Math.min(50, Math.max(1, Math.floor(rawLimit)))
                : 12;
            const skip = (page - 1) * limit;
            const search = String(req.query.search || '').trim().slice(0, 100);
            const status = String(req.query.status || 'ALL').toUpperCase();

            // Admin accounts ko vault control aur float metrics se bahar rakhein
            const adminUsers = await User.find({ role: { $regex: /^admin$/i } })
                .select('_id')
                .lean()
                .maxTimeMS(2500);
            const adminIds = adminUsers.map((u) => u._id);
            const adminIdSet = new Set(adminIds.map((id) => id.toString()));

            const baseCustomerMatch = { user: { $nin: adminIds } };
            const filter = { ...baseCustomerMatch };

            if (status === 'FROZEN') filter.isFrozen = true;
            if (status === 'ACTIVE') filter.isFrozen = false;

            if (search) {
                const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const matchedUsers = await User.find({
                    role: { $not: /^admin$/i },
                    $or: [
                        { full_name: { $regex: escaped, $options: 'i' } },
                        { email: { $regex: escaped, $options: 'i' } },
                    ],
                })
                    .select('_id')
                    .limit(500)
                    .lean()
                    .maxTimeMS(3000);

                const userIds = matchedUsers.map((u) => u._id);
                if (mongoose.Types.ObjectId.isValid(search) && !adminIdSet.has(search)) {
                    userIds.push(new mongoose.Types.ObjectId(search));
                }
                filter.user = { $in: userIds };
            }

            const [wallets, totalWallets, globalSummary] = await Promise.all([
                Wallet.find(filter)
                    .populate('user', 'full_name email role')
                    .sort({ balanceInPaise: -1, updatedAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean()
                    .maxTimeMS(4000),
                Wallet.countDocuments(filter).maxTimeMS(4000),
                Wallet.aggregate([
                    { $match: baseCustomerMatch },
                    {
                        $group: {
                            _id: null,
                            totalWallets: { $sum: 1 },
                            frozenWallets: { $sum: { $cond: ['$isFrozen', 1, 0] } },
                            totalFloatInPaise: { $sum: '$balanceInPaise' },
                            totalCreditedInPaise: { $sum: '$lifetimeCreditedInPaise' },
                            totalDebitedInPaise: { $sum: '$lifetimeDebitedInPaise' },
                        },
                    },
                ]),
            ]);

            const agg = globalSummary[0] || {};

            return res.status(200).json({
                success: true,
                data: wallets.map((w) => ({
                    ...formatWalletResponse(w),
                    user: w.user,
                })),
                summary: {
                    totalWallets: agg.totalWallets || 0,
                    frozenWallets: agg.frozenWallets || 0,
                    activeWallets: (agg.totalWallets || 0) - (agg.frozenWallets || 0),
                    totalFloatInRupees: Number(((agg.totalFloatInPaise || 0) / 100).toFixed(2)),
                    totalCreditedInRupees: Number(((agg.totalCreditedInPaise || 0) / 100).toFixed(2)),
                    totalDebitedInRupees: Number(((agg.totalDebitedInPaise || 0) / 100).toFixed(2)),
                },
                meta: {
                    totalWallets,
                    currentPage: page,
                    totalPages: Math.max(1, Math.ceil(totalWallets / limit)),
                    limit,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 8. ADMIN: FULL 3-WAY LEDGER INTEGRITY & STUCK-LOCK AUDIT
    async adminAuditWallet(req, res, next) {
        if (!mongoose.Types.ObjectId.isValid(req.params.userId)) {
            return next(CustomErrorHandler.badRequest('Invalid user ID format.'));
        }

        try {
            const wallet = await Wallet.findOne({ user: req.params.userId })
                .populate('user', 'full_name name email')
                .lean()
                .maxTimeMS(3000);
            if (!wallet) {
                return next(CustomErrorHandler.notFound('User wallet not found.'));
            }

            const fifteenMinutesAgo = new Date(Date.now() - 15 * 60 * 1000);

            const [aggResult, stuckTransactions, pendingCount] = await Promise.all([
                WalletTransaction.aggregate([
                    { $match: { wallet: wallet._id, status: 'COMPLETED' } },
                    {
                        $group: {
                            _id: null,
                            totalCredits: {
                                $sum: { $cond: [{ $eq: ['$type', 'CREDIT'] }, '$amountInPaise', 0] },
                            },
                            totalDebits: {
                                $sum: { $cond: [{ $eq: ['$type', 'DEBIT'] }, '$amountInPaise', 0] },
                            },
                            txCount: { $sum: 1 },
                        },
                    },
                ]),
                WalletTransaction.find({
                    wallet: wallet._id,
                    status: 'PROCESSING',
                    updatedAt: { $lt: fifteenMinutesAgo },
                })
                    .select('_id category amountInPaise razorpayOrderId idempotencyKey updatedAt')
                    .sort({ updatedAt: 1 })
                    .limit(20)
                    .lean()
                    .maxTimeMS(3000),
                WalletTransaction.countDocuments({
                    wallet: wallet._id,
                    status: 'PENDING',
                }).maxTimeMS(3000),
            ]);

            const agg = aggResult[0] || {};
            const ledgerCredits = agg.totalCredits || 0;
            const ledgerDebits = agg.totalDebits || 0;
            const expectedBalanceInPaise = ledgerCredits - ledgerDebits;

            const discrepancyInPaise = wallet.balanceInPaise - expectedBalanceInPaise;
            const creditDiscrepancyInPaise = wallet.lifetimeCreditedInPaise - ledgerCredits;
            const debitDiscrepancyInPaise = wallet.lifetimeDebitedInPaise - ledgerDebits;

            const isReconciled =
                discrepancyInPaise === 0 &&
                creditDiscrepancyInPaise === 0 &&
                debitDiscrepancyInPaise === 0;
            const isHealthy = isReconciled && stuckTransactions.length === 0;

            return res.status(200).json({
                success: true,
                data: {
                    user: wallet.user,
                    wallet: formatWalletResponse(wallet),
                    audit: {
                        isReconciled,
                        isHealthy,
                        ledgerBalanceInRupees: Number((expectedBalanceInPaise / 100).toFixed(2)),
                        ledgerCreditedInRupees: Number((ledgerCredits / 100).toFixed(2)),
                        ledgerDebitedInRupees: Number((ledgerDebits / 100).toFixed(2)),
                        discrepancyInPaise,
                        creditDiscrepancyInPaise,
                        debitDiscrepancyInPaise,
                        totalCompletedTransactions: agg.txCount || 0,
                        pendingTransactionsCount: pendingCount,
                        stuckProcessingCount: stuckTransactions.length,
                        stuckTransactions,
                    },
                },
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default walletController;