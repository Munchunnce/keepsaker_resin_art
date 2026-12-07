import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import Joi from 'joi';
import { Wallet, WalletTransaction, User } from '../../models/index.js';
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';
import { finalizeStandardOrderPayment } from '../payment/paymentController.js';
import { finalizeBespokePayment } from '../order/customArtController.js';

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// RBI Closed-Loop Safe Limits (₹100 to ₹1,00,000 per top-up)
const MIN_TOPUP_RUPEES = 100;
const MAX_TOPUP_RUPEES = 100000;

const dispatchEmailAsync = (mailOptions, label) => {
    sendEmail(mailOptions).catch((err) => {
        console.error(`❌ ${label} email failed:`, err.message);
    });
};

const formatWalletResponse = (wallet) => ({
    _id: wallet._id,
    balanceInPaise: wallet.balanceInPaise,
    balanceInRupees: Number((wallet.balanceInPaise / 100).toFixed(2)),
    pinSet: wallet.pinSet,
    isFrozen: wallet.isFrozen,
    frozenReason: wallet.isFrozen ? wallet.frozenReason : '',
    isPinLocked: Boolean(wallet.pinLockedUntil && wallet.pinLockedUntil > new Date()),
    pinLockedUntil: wallet.pinLockedUntil,
    lifetimeCreditedInRupees: Number(((wallet.lifetimeCreditedInPaise || 0) / 100).toFixed(2)),
    lifetimeDebitedInRupees: Number(((wallet.lifetimeDebitedInPaise || 0) / 100).toFixed(2)),
    updatedAt: wallet.updatedAt,
});

// wallet pay tab close
const reconcileUserPendingTopups = async (userId, io) => {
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
        .lean();

    if (!pendingTxns.length) return;

    await Promise.all(
        pendingTxns.map(async (tx) => {
            try {
                const paymentsRes = await razorpayInstance.orders.fetchPayments(tx.razorpayOrderId);
                const items = paymentsRes?.items || [];
                const capturedPayment = items.find((p) => p.status === 'captured');

                if (capturedPayment) {
                    const result = await walletService.completeTopup({
                        razorpayOrderId: tx.razorpayOrderId,
                        razorpayPaymentId: capturedPayment.id,
                        expectedAmountInPaise: Number(capturedPayment.amount),
                        source: 'AUTO_RECONCILE',
                        userId,
                    });

                    if (io && !result.alreadyProcessed) {
                        io.to(`user_${userId.toString()}`).emit('wallet-balance-updated', {
                            wallet: formatWalletResponse(result.wallet),
                        });
                    }
                    return;
                }

                // 30 min se purane failed/abandoned orders ko DB mein FAILED mark karein
                const hasPendingAuth = items.some((p) =>
                    ['created', 'authorized'].includes(p.status)
                );
                if (!hasPendingAuth && new Date(tx.createdAt) < thirtyMinutesAgo) {
                    await WalletTransaction.updateOne(
                        { _id: tx._id, status: 'PENDING' },
                        {
                            $set: {
                                status: 'FAILED',
                                'metadata.failureReason': 'Payment failed or abandoned at gateway',
                            },
                        }
                    );
                }
            } catch (err) {
                console.error(`⚠️ Auto-reconcile skipped for ${tx.razorpayOrderId}:`, err.message);
            }
        })
    );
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
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
            const skip = (page - 1) * limit;

            const filter = {
                user: req.user._id,
                status: { $in: ['COMPLETED', 'FAILED'] },
            };

            if (['CREDIT', 'DEBIT'].includes(req.query.type)) {
                filter.type = req.query.type;
            }
            if (
                ['TOPUP', 'ORDER_PAYMENT', 'BESPOKE_PAYMENT', 'ORDER_REFUND', 'ADMIN_ADJUSTMENT'].includes(
                    req.query.category
                )
            ) {
                filter.category = req.query.category;
            }

            const [transactions, total] = await Promise.all([
                WalletTransaction.find(filter)
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean(),
                WalletTransaction.countDocuments(filter),
            ]);

            return res.status(200).json({
                success: true,
                data: transactions.map((tx) => ({
                    ...tx,
                    amountInRupees: Number((tx.amountInPaise / 100).toFixed(2)),
                    balanceBeforeInRupees: Number((tx.balanceBeforeInPaise / 100).toFixed(2)),
                    balanceAfterInRupees: Number((tx.balanceAfterInPaise / 100).toFixed(2)),
                })),
                meta: {
                    total,
                    currentPage: page,
                    totalPages: Math.ceil(total / limit),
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

        const { error, value } = schema.validate(req.body);
        if (error) return next(error);

        const weakPins = ['000000', '111111', '123456', '654321', '999999', '121212', '112233'];
        if (weakPins.includes(value.newPin)) {
            return next(
                CustomErrorHandler.badRequest(
                    'Please choose a stronger 6-digit PIN (avoid 123456 or repeated digits).'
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

    // 3B. FORGOT PIN STEP 1: SEND 6-DIGIT OTP TO REGISTERED EMAIL
    async requestForgotPinOtp(req, res, next) {
        try {
            const user = await User.findById(req.user._id).select('full_name name email');
            if (!user?.email) {
                return next(
                    CustomErrorHandler.badRequest('No verified email found on your account.')
                );
            }

            const { rawOtp, expiryMinutes } = await walletService.generatePinResetOtp(
                req.user._id
            );

            // Synchronous await zaroori hai: email fail hone par user ko false success nahi milna chahiye
            await sendEmail({
                email: user.email,
                subject: 'LuxeResin Pay — Your 6-Digit PIN Reset OTP',
                message: `
                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 24px; border: 1px solid #D4AF37; border-radius: 10px; background-color: #0a0a0a; color: #ffffff;">
                        <h2 style="color: #D4AF37; text-align: center; margin-bottom: 8px;">LuxeResin Pay Vault</h2>
                        <p style="color: #cccccc; font-size: 14px;">Hi ${user.full_name || user.name || 'Collector'},</p>
                        <p style="color: #cccccc; font-size: 14px;">Use this one-time verification code to reset your 6-digit LuxeResin Pay PIN:</p>
                        <div style="text-align: center; margin: 24px 0;">
                            <span style="display: inline-block; font-size: 30px; font-weight: bold; letter-spacing: 8px; color: #FCF6BA; background: #1a1508; border: 1px solid #D4AF37; padding: 12px 24px; border-radius: 8px;">
                                ${rawOtp}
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

        const { error, value } = schema.validate(req.body);
        if (error) return next(error);

        const weakPins = ['000000', '111111', '123456', '654321', '999999', '121212', '112233'];
        if (weakPins.includes(value.newPin)) {
            return next(
                CustomErrorHandler.badRequest(
                    'Please choose a stronger 6-digit PIN (avoid 123456 or repeated digits).'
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
                .then((user) => {
                    if (!user?.email) return;
                    dispatchEmailAsync(
                        {
                            email: user.email,
                            subject: 'Security Alert — Your LuxeResin Pay PIN Was Reset',
                            message: `
                                <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                    <h2 style="color: #D4AF37;">LuxeResin Pay Security Notice</h2>
                                    <p>Hi ${user.full_name || user.name || 'Collector'},</p>
                                    <p>Your 6-digit LuxeResin Pay wallet PIN was successfully reset just now.</p>
                                    <p style="font-size: 12px; color: #777;">If this wasn't you, contact LuxeResin Art support immediately to freeze your wallet.</p>
                                </div>
                            `,
                        },
                        'PIN reset alert'
                    );
                })
                .catch(() => {});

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

        const { error, value } = schema.validate(req.body);
        if (error) return next(error);

        try {
            const wallet = await walletService.getOrCreateWallet(req.user._id);

            if (wallet.isFrozen) {
                return next(
                    CustomErrorHandler.forbidden(
                        'Your LuxeResin Pay wallet is currently frozen. Top-up is disabled.'
                    )
                );
            }

            const amountInPaise = value.amountInRupees * 100;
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
                    userAgent: req.get('user-agent') || '',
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
            razorpay_order_id: Joi.string().trim().required(),
            razorpay_payment_id: Joi.string().trim().required(),
            razorpay_signature: Joi.string().trim().required(),
        });

        const { error, value } = schema.validate(req.body);
        if (error) return next(error);

        try {
            const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = value;

            const body = `${razorpay_order_id}|${razorpay_payment_id}`;
            const expectedSignature = crypto
                .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                .update(body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const receivedBuf = Buffer.from(razorpay_signature, 'utf8');
            const isAuthentic =
                expectedBuf.length === receivedBuf.length &&
                crypto.timingSafeEqual(expectedBuf, receivedBuf);

            if (!isAuthentic) {
                return next(CustomErrorHandler.badRequest('Invalid Razorpay signature! Top-up rejected.'));
            }

            const result = await walletService.completeTopup({
                razorpayOrderId: razorpay_order_id,
                razorpayPaymentId: razorpay_payment_id,
                source: 'FRONTEND_VERIFY',
                userId: req.user._id,
            });

            const formattedWallet = formatWalletResponse(result.wallet);

            // Live Private Socket Balance Sync
            const io = req.app.get('io');
            if (io && !result.alreadyProcessed) {
                io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                    wallet: formattedWallet,
                });
            }

            // Non-blocking Email Receipt
            if (!result.alreadyProcessed) {
                User.findById(req.user._id)
                    .select('full_name name email')
                    .then((user) => {
                        if (!user?.email) return;
                        const amountAdded = (result.transaction.amountInPaise / 100).toLocaleString('en-IN');
                        dispatchEmailAsync(
                            {
                                email: user.email,
                                subject: `LuxeResin Pay — ₹${amountAdded} Credited Successfully`,
                                message: `
                                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                                        <h2 style="color: #D4AF37; text-align: center;">LuxeResin Pay</h2>
                                        <h3>Wallet Top-Up Confirmed ⚡</h3>
                                        <p>Hi ${user.full_name || user.name || 'Valued Collector'},</p>
                                        <p><strong>₹${amountAdded}</strong> has been securely added to your LuxeResin Pay vault.</p>
                                        <p><strong>Updated Balance:</strong> ₹${formattedWallet.balanceInRupees.toLocaleString('en-IN')}</p>
                                        <p><strong>Payment Reference:</strong> ${razorpay_payment_id}</p>
                                        <hr style="border: 0; border-top: 1px solid #eee; margin: 18px 0;">
                                        <p style="font-size: 12px; color: #777;">Use your LuxeResin Pay balance for instant 1-tap checkout on Standard & Bespoke Resin Art orders.</p>
                                    </div>
                                `,
                            },
                            'Wallet top-up receipt'
                        );
                    })
                    .catch(() => {});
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

    // 6. UNIFIED RAZORPAY SERVER-TO-SERVER WEBHOOK (Wallet Top-Up + Standard Orders + Bespoke)
    async handleRazorpayWebhook(req, res) {
        try {
            const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
            if (!webhookSecret) {
                console.error('❌ RAZORPAY_WEBHOOK_SECRET is missing in .env');
                return res.status(500).json({ success: false });
            }

            const receivedSig = req.headers['x-razorpay-signature'];
            if (!receivedSig || !Buffer.isBuffer(req.body)) {
                return res.status(400).json({ success: false, message: 'Invalid webhook payload' });
            }

            const expectedSig = crypto
                .createHmac('sha256', webhookSecret)
                .update(req.body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSig, 'utf8');
            const receivedBuf = Buffer.from(String(receivedSig), 'utf8');
            const isValid =
                expectedBuf.length === receivedBuf.length &&
                crypto.timingSafeEqual(expectedBuf, receivedBuf);

            if (!isValid) {
                console.warn('⚠️ Rejected forged Razorpay webhook signature!');
                return res.status(400).json({ success: false, message: 'Invalid signature' });
            }

            const payload = JSON.parse(req.body.toString('utf8'));
            const event = payload?.event;
            const paymentEntity = payload?.payload?.payment?.entity;

            if (event === 'payment.captured' && paymentEntity?.order_id && paymentEntity?.id) {
                const paymentType = paymentEntity?.notes?.type;
                const io = req.app.get('io');

                if (paymentType === 'WALLET_TOPUP') {
                    const result = await walletService.completeTopup({
                        razorpayOrderId: paymentEntity.order_id,
                        razorpayPaymentId: paymentEntity.id,
                        expectedAmountInPaise: Number(paymentEntity.amount),
                        source: 'RAZORPAY_WEBHOOK',
                    });

                    if (io && !result.alreadyProcessed) {
                        io.to(`user_${result.wallet.user.toString()}`).emit(
                            'wallet-balance-updated',
                            { wallet: formatWalletResponse(result.wallet) }
                        );
                    }
                } else if (paymentType === 'STANDARD_ORDER') {
                    await finalizeStandardOrderPayment({
                        orderId: paymentEntity?.notes?.orderId || null,
                        razorpayOrderId: paymentEntity.order_id,
                        razorpayPaymentId: paymentEntity.id,
                        expectedAmountInPaise: Number(paymentEntity.amount),
                        io,
                        source: 'RAZORPAY_WEBHOOK',
                    });
                } else if (paymentType === 'BESPOKE_COMMISSION') {
                    await finalizeBespokePayment({
                        customArtId: paymentEntity?.notes?.customArtId || null,
                        razorpayOrderId: paymentEntity.order_id,
                        razorpayPaymentId: paymentEntity.id,
                        expectedAmountInPaise: Number(paymentEntity.amount),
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
                return res.status(200).json({ status: 'ignored', reason: err.message });
            }
            console.error('❌ Transient webhook processing error:', err);
            return res.status(500).json({ status: 'error' });
        }
    },

    // 7. ADMIN: FREEZE / UNFREEZE SUSPICIOUS WALLET
    async adminToggleFreeze(req, res, next) {
        const schema = Joi.object({
            isFrozen: Joi.boolean().required(),
            reason: Joi.string().trim().max(200).allow('').optional(),
        });

        const { error, value } = schema.validate(req.body);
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

            return res.status(200).json({
                success: true,
                message: value.isFrozen ? 'Wallet frozen successfully.' : 'Wallet unfrozen successfully.',
                data: formatWalletResponse(wallet),
            });
        } catch (err) {
            return next(err);
        }
    },

    // 7A. ADMIN: LIST ALL CUSTOMER WALLETS + GLOBAL VAULT FLOAT SUMMARY
    async adminGetAllWallets(req, res, next) {
        try {
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
            const skip = (page - 1) * limit;
            const search = String(req.query.search || '').trim();
            const status = String(req.query.status || 'ALL').toUpperCase();

            // Admin accounts ko vault control aur float metrics se bahar rakhein
            // const adminUsers = await User.find({ role: 'Admin' }).select('_id').lean();
            const adminUsers = await User.find({ role: { $regex: /^admin$/i } }).select('_id').lean();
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
                    .lean();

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
                    .limit(limit),
                Wallet.countDocuments(filter),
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

    // 8. ADMIN: LEDGER INTEGRITY AUDIT
    async adminAuditWallet(req, res, next) {
        try {
            const wallet = await Wallet.findOne({ user: req.params.userId }).populate(
                'user',
                'full_name name email'
            );
            if (!wallet) {
                return next(CustomErrorHandler.notFound('User wallet not found.'));
            }

            const [agg] = await WalletTransaction.aggregate([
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
            ]);

            const ledgerCredits = agg?.totalCredits || 0;
            const ledgerDebits = agg?.totalDebits || 0;
            const expectedBalanceInPaise = ledgerCredits - ledgerDebits;
            const isReconciled = expectedBalanceInPaise === wallet.balanceInPaise;

            return res.status(200).json({
                success: true,
                data: {
                    user: wallet.user,
                    wallet: formatWalletResponse(wallet),
                    audit: {
                        isReconciled,
                        ledgerBalanceInRupees: Number((expectedBalanceInPaise / 100).toFixed(2)),
                        discrepancyInPaise: wallet.balanceInPaise - expectedBalanceInPaise,
                        totalCompletedTransactions: agg?.txCount || 0,
                    },
                },
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default walletController;