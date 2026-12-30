import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { Wallet, WalletTransaction } from '../models/index.js';
import CustomErrorHandler from './CustomErrorHandler.js';

const SALT_ROUNDS = 12;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;

// Forgot-PIN OTP Security Limits
const OTP_EXPIRY_MINUTES = 10;
const OTP_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

const PIN_REGEX = /^[0-9]{6}$/;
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

const assertValidPinFormat = (pin, label = 'PIN') => {
    const normalized = String(pin ?? '');
    if (!PIN_REGEX.test(normalized)) {
        throw CustomErrorHandler.badRequest(`${label} must be exactly 6 numeric digits.`);
    }
    return normalized;
};

const safeTimingEqual = (a, b) => {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
};

// Domain-separated, user-bound HMAC-SHA256 hash (DB mein kabhi plain OTP save nahi hoga)
const hashOtp = (userId, otp) => {
    const secret = process.env.WALLET_OTP_SECRET || process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET or WALLET_OTP_SECRET is required for OTP hashing.');
    return crypto
        .createHmac('sha256', secret)
        .update(`luxeresin:wallet-pin-otp:v1:${String(userId)}:${String(otp)}`)
        .digest('hex');
};

// Reusable MongoDB Atlas ACID Transaction Wrapper (Strict Snapshot + Majority Write)
const runInTransaction = async (externalSession, work) => {
    if (externalSession) {
        return work(externalSession);
    }

    const session = await mongoose.startSession();
    try {
        let txResult;
        await session.withTransaction(
            async () => {
                txResult = await work(session);
            },
            {
                readConcern: { level: 'snapshot' },
                writeConcern: { w: 'majority' },
            }
        );
        return txResult;
    } finally {
        await session.endSession();
    }
};

const walletService = {
    // 1. AUTO-PROVISION WALLET (Concurrent first-login E11000 race-proof)
    async getOrCreateWallet(userId) {
        if (!userId) {
            throw CustomErrorHandler.badRequest('User ID is required.');
        }

        try {
            return await Wallet.findOneAndUpdate(
                { user: userId },
                { $setOnInsert: { user: userId } },
                { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
            );
        } catch (err) {
            if (err?.code === 11000) {
                const existing = await Wallet.findOne({ user: userId });
                if (existing) return existing;
            }
            throw err;
        }
    },

    // 2. SET OR CHANGE 6-DIGIT SECURITY PIN
    async setOrChangePin({ userId, newPin, currentPin = null }) {
        const cleanNewPin = assertValidPinFormat(newPin, 'New PIN');

        if (isWeakPin(cleanNewPin)) {
            throw CustomErrorHandler.badRequest(
                'Please choose a stronger 6-digit PIN (avoid sequential or repeated digits).'
            );
        }

        await this.getOrCreateWallet(userId);
        const wallet = await Wallet.findOne({ user: userId }).select('+pinHash');

        if (!wallet) {
            throw CustomErrorHandler.notFound('Wallet not found.');
        }

        if (wallet.isFrozen) {
            throw CustomErrorHandler.forbidden(
                'Your LuxeResin Pay wallet is frozen. Please contact support.'
            );
        }

        const expectedPinSetState = Boolean(wallet.pinSet);

        if (expectedPinSetState) {
            if (!currentPin) {
                throw CustomErrorHandler.badRequest(
                    'Current 6-digit PIN is required to change PIN.'
                );
            }
            const cleanCurrentPin = assertValidPinFormat(currentPin, 'Current PIN');
            if (cleanCurrentPin === cleanNewPin) {
                throw CustomErrorHandler.badRequest(
                    'New PIN must be different from your current PIN.'
                );
            }
            await this.verifyPin(userId, cleanCurrentPin);
        }

        const newPinHash = await bcrypt.hash(cleanNewPin, SALT_ROUNDS);

        // Atomic update: concurrent first-time setup overwrite aur freeze race dono se safe
        const updated = await Wallet.findOneAndUpdate(
            { _id: wallet._id, isFrozen: false, pinSet: expectedPinSetState },
            {
                $set: {
                    pinHash: newPinHash,
                    pinSet: true,
                    failedPinAttempts: 0,
                    pinLockedUntil: null,
                },
            },
            { returnDocument: 'after' }
        );

        if (!updated) {
            throw CustomErrorHandler.forbidden(
                'Wallet state changed or wallet is frozen. Please refresh and try again.'
            );
        }

        return { pinSet: true };
    },

    // 3. VERIFY 6-DIGIT PIN (Outside ACID tx + Atomic Lockout + Concurrent Unlock Guard)
    async verifyPin(userId, rawPin) {
        const cleanPin = assertValidPinFormat(rawPin, 'Wallet PIN');

        const wallet = await Wallet.findOne({ user: userId }).select('+pinHash');

        if (!wallet || !wallet.pinSet || !wallet.pinHash) {
            throw CustomErrorHandler.badRequest(
                'Please set up your 6-digit LuxeResin Pay PIN first.'
            );
        }

        if (wallet.isFrozen) {
            throw CustomErrorHandler.forbidden(
                'Your LuxeResin Pay wallet is frozen. Please contact support.'
            );
        }

        if (wallet.pinLockedUntil && wallet.pinLockedUntil > new Date()) {
            const minsLeft = Math.ceil((wallet.pinLockedUntil.getTime() - Date.now()) / 60000);
            throw CustomErrorHandler.forbidden(
                `Too many wrong PIN attempts. Wallet PIN locked for ${minsLeft} minute(s).`
            );
        }

        const isMatch = await bcrypt.compare(cleanPin, wallet.pinHash);

        if (!isMatch) {
            // Atomic $inc: Concurrent brute-force requests 5-attempt lock bypass nahi kar sakti
            const updatedWallet = await Wallet.findOneAndUpdate(
                { _id: wallet._id },
                { $inc: { failedPinAttempts: 1 } },
                { returnDocument: 'after' }
            );

            const attempts = updatedWallet?.failedPinAttempts || 1;

            if (attempts >= MAX_PIN_ATTEMPTS) {
                await Wallet.updateOne(
                    { _id: wallet._id, failedPinAttempts: { $gte: MAX_PIN_ATTEMPTS } },
                    {
                        $set: {
                            pinLockedUntil: new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000),
                            failedPinAttempts: 0,
                        },
                    }
                );
                throw CustomErrorHandler.forbidden(
                    `Wallet PIN locked for ${PIN_LOCK_MINUTES} minutes due to multiple failed attempts.`
                );
            }

            const remaining = MAX_PIN_ATTEMPTS - attempts;
            throw CustomErrorHandler.forbidden(
                `Invalid Wallet PIN. ${remaining} attempt(s) remaining.`
            );
        }

        // Atomic post-verify check: agar bcrypt chalte waqt wallet freeze/lock ho gaya ho toh reject karo
        const now = new Date();
        const clearedWallet = await Wallet.findOneAndUpdate(
            {
                _id: wallet._id,
                isFrozen: false,
                $or: [{ pinLockedUntil: null }, { pinLockedUntil: { $lte: now } }],
            },
            { $set: { failedPinAttempts: 0, pinLockedUntil: null } },
            { returnDocument: 'after' }
        );

        if (!clearedWallet) {
            throw CustomErrorHandler.forbidden(
                'Wallet is frozen or temporarily locked due to failed PIN attempts.'
            );
        }

        return true;
    },

    // 4. FORGOT PIN STEP 1: ATOMIC COOLDOWN + HASHED EMAIL OTP
    async generatePinResetOtp(userId) {
        await this.getOrCreateWallet(userId);

        const now = new Date();
        const cooldownCutoff = new Date(now.getTime() - OTP_COOLDOWN_SECONDS * 1000);
        const rawOtp = crypto.randomInt(100000, 1000000).toString();
        const otpHash = hashOtp(userId, rawOtp);
        const expiresAt = new Date(now.getTime() + OTP_EXPIRY_MINUTES * 60 * 1000);

        // Atomic cooldown lock: 10 parallel requests aane par bhi sirf 1 OTP generate hoga
        const lockedWallet = await Wallet.findOneAndUpdate(
            {
                user: userId,
                isFrozen: false,
                $or: [
                    { pinResetLastSentAt: null },
                    { pinResetLastSentAt: { $exists: false } },
                    { pinResetLastSentAt: { $lte: cooldownCutoff } },
                ],
            },
            {
                $set: {
                    pinResetOtpHash: otpHash,
                    pinResetOtpExpiresAt: expiresAt,
                    pinResetOtpAttempts: 0,
                    pinResetLastSentAt: now,
                },
            },
            { returnDocument: 'after' }
        );

        if (!lockedWallet) {
            const current = await Wallet.findOne({ user: userId }).select(
                'isFrozen +pinResetLastSentAt'
            );
            if (!current) {
                throw CustomErrorHandler.notFound('Wallet not found.');
            }
            if (current.isFrozen) {
                throw CustomErrorHandler.forbidden(
                    'Your LuxeResin Pay wallet is frozen. PIN reset is disabled.'
                );
            }
            const elapsedSec = current.pinResetLastSentAt
                ? Math.floor((Date.now() - current.pinResetLastSentAt.getTime()) / 1000)
                : 0;
            const waitSec = Math.max(1, OTP_COOLDOWN_SECONDS - elapsedSec);
            throw CustomErrorHandler.badRequest(
                `Please wait ${waitSec} second(s) before requesting a new OTP.`
            );
        }

        return {
            rawOtp,
            expiryMinutes: OTP_EXPIRY_MINUTES,
        };
    },

    // 4B. ROLLBACK UNSENT OTP (Email delivery fail hone par false 60s cooldown & stale OTP clear karein)
    async clearPinResetOtp({ userId, expectedOtp }) {
        if (!userId || !expectedOtp) return;
        const expectedHash = hashOtp(userId, expectedOtp);
        await Wallet.updateOne(
            { user: userId, pinResetOtpHash: expectedHash },
            {
                $set: {
                    pinResetOtpHash: null,
                    pinResetOtpExpiresAt: null,
                    pinResetOtpAttempts: 0,
                    pinResetLastSentAt: null,
                },
            }
        ).catch(() => {});
    },

    // 5. FORGOT PIN STEP 2: VERIFY OTP & ATOMIC ONE-TIME PIN RESET
    async verifyOtpAndResetPin({ userId, otp, newPin }) {
        const cleanOtp = assertValidPinFormat(otp, 'OTP');
        const cleanNewPin = assertValidPinFormat(newPin, 'New PIN');

        if (isWeakPin(cleanNewPin)) {
            throw CustomErrorHandler.badRequest(
                'Please choose a stronger 6-digit PIN (avoid sequential or repeated digits).'
            );
        }

        const wallet = await Wallet.findOne({ user: userId }).select(
            '+pinResetOtpHash +pinResetOtpExpiresAt +pinResetOtpAttempts'
        );

        if (!wallet) {
            throw CustomErrorHandler.notFound('Wallet not found.');
        }

        if (wallet.isFrozen) {
            throw CustomErrorHandler.forbidden(
                'Your LuxeResin Pay wallet is frozen. PIN reset is disabled.'
            );
        }

        if (!wallet.pinResetOtpHash || !wallet.pinResetOtpExpiresAt) {
            throw CustomErrorHandler.badRequest(
                'No active OTP found. Please request a fresh PIN reset OTP.'
            );
        }

        if (wallet.pinResetOtpExpiresAt < new Date()) {
            await Wallet.updateOne(
                { _id: wallet._id, pinResetOtpHash: wallet.pinResetOtpHash },
                {
                    $set: {
                        pinResetOtpHash: null,
                        pinResetOtpExpiresAt: null,
                        pinResetOtpAttempts: 0,
                    },
                }
            );
            throw CustomErrorHandler.badRequest('OTP has expired. Please request a new one.');
        }

        if ((wallet.pinResetOtpAttempts || 0) >= MAX_OTP_ATTEMPTS) {
            await Wallet.updateOne(
                { _id: wallet._id, pinResetOtpHash: wallet.pinResetOtpHash },
                {
                    $set: {
                        pinResetOtpHash: null,
                        pinResetOtpExpiresAt: null,
                        pinResetOtpAttempts: 0,
                    },
                }
            );
            throw CustomErrorHandler.forbidden(
                'Too many invalid OTP attempts. OTP invalidated — please request a new one.'
            );
        }

        const receivedHash = hashOtp(userId, cleanOtp);
        const isOtpValid = safeTimingEqual(wallet.pinResetOtpHash, receivedHash);

        if (!isOtpValid) {
            const updated = await Wallet.findOneAndUpdate(
                { _id: wallet._id, pinResetOtpHash: wallet.pinResetOtpHash },
                { $inc: { pinResetOtpAttempts: 1 } },
                { returnDocument: 'after' }
            ).select('+pinResetOtpAttempts');

            const nextAttempts = updated?.pinResetOtpAttempts || MAX_OTP_ATTEMPTS;

            if (nextAttempts >= MAX_OTP_ATTEMPTS) {
                await Wallet.updateOne(
                    { _id: wallet._id, pinResetOtpHash: wallet.pinResetOtpHash },
                    {
                        $set: {
                            pinResetOtpHash: null,
                            pinResetOtpExpiresAt: null,
                            pinResetOtpAttempts: 0,
                        },
                    }
                );
                throw CustomErrorHandler.forbidden(
                    'Too many invalid OTP attempts. OTP invalidated — please request a new one.'
                );
            }

            throw CustomErrorHandler.badRequest(
                `Invalid OTP. ${MAX_OTP_ATTEMPTS - nextAttempts} attempt(s) left.`
            );
        }

        const newPinHash = await bcrypt.hash(cleanNewPin, SALT_ROUNDS);

        // Atomic single-use consumption: concurrent replay requests reject hongi
        const consumed = await Wallet.findOneAndUpdate(
            {
                _id: wallet._id,
                isFrozen: false,
                pinResetOtpHash: receivedHash,
                pinResetOtpExpiresAt: { $gt: new Date() },
            },
            {
                $set: {
                    pinHash: newPinHash,
                    pinSet: true,
                    failedPinAttempts: 0,
                    pinLockedUntil: null,
                    pinResetOtpHash: null,
                    pinResetOtpExpiresAt: null,
                    pinResetOtpAttempts: 0,
                },
            },
            { returnDocument: 'after' }
        );

        if (!consumed) {
            throw CustomErrorHandler.badRequest(
                'OTP already used, expired, or wallet is frozen. Please request a fresh OTP.'
            );
        }

        return { pinReset: true };
    },

    // 6. ACID ATOMIC TOP-UP CREDIT (Frontend Verify + Webhook + Late-Settlement Safe -> ZERO Loss & ZERO Double-Credit)
    async completeTopup({
        razorpayOrderId,
        razorpayPaymentId,
        expectedAmountInPaise = null,
        source = 'FRONTEND_VERIFY',
        userId = null,
        externalSession = null,
    }) {
        if (!razorpayOrderId || !razorpayPaymentId) {
            throw CustomErrorHandler.badRequest('Razorpay order ID and payment ID are required.');
        }

        if (
            expectedAmountInPaise !== null &&
            (!Number.isSafeInteger(Number(expectedAmountInPaise)) ||
                Number(expectedAmountInPaise) <= 0)
        ) {
            throw CustomErrorHandler.badRequest('Invalid expected top-up amount.');
        }

        return runInTransaction(externalSession, async (session) => {
            const existingTx = await WalletTransaction.findOne({ razorpayOrderId }).session(
                session
            );

            if (!existingTx) {
                throw CustomErrorHandler.notFound('Top-up transaction record not found.');
            }

            if (existingTx.type !== 'CREDIT' || existingTx.category !== 'TOPUP') {
                throw CustomErrorHandler.badRequest('Invalid transaction type for wallet top-up.');
            }

            if (userId && existingTx.user.toString() !== userId.toString()) {
                throw CustomErrorHandler.forbidden(
                    'Not authorized to verify this wallet top-up.'
                );
            }

            if (existingTx.status === 'COMPLETED') {
                const currentWallet = await Wallet.findById(existingTx.wallet).session(session);
                return {
                    alreadyProcessed: true,
                    wallet: currentWallet,
                    transaction: existingTx,
                };
            }

            if (
                expectedAmountInPaise !== null &&
                Number(expectedAmountInPaise) !== existingTx.amountInPaise
            ) {
                throw CustomErrorHandler.badRequest(
                    'Paid amount mismatch detected! Credit blocked.'
                );
            }

            // Step A: Atomic Claim Lock inside ACID Transaction
            // PENDING + FAILED dono allow hain taaki 30-min baad aane wala genuine late webhook/UPI settlement credit ho sake
            const claimedTx = await WalletTransaction.findOneAndUpdate(
                {
                    _id: existingTx._id,
                    status: { $in: ['PENDING', 'FAILED'] },
                    type: 'CREDIT',
                    category: 'TOPUP',
                },
                {
                    $set: {
                        status: 'PROCESSING',
                        razorpayPaymentId,
                    },
                    $unset: {
                        'metadata.failureReason': '',
                    },
                },
                { returnDocument: 'after', session }
            );

            if (!claimedTx) {
                const refreshedTx = await WalletTransaction.findById(existingTx._id).session(
                    session
                );
                if (refreshedTx?.status === 'COMPLETED') {
                    const currentWallet = await Wallet.findById(existingTx.wallet).session(session);
                    return {
                        alreadyProcessed: true,
                        wallet: currentWallet,
                        transaction: refreshedTx,
                    };
                }
                throw new Error(
                    `Top-up transaction ${razorpayOrderId} is currently in ${refreshedTx?.status || 'UNKNOWN'} state.`
                );
            }

            // Step B: Atomic Wallet Credit (Same ACID Transaction)
            const updatedWallet = await Wallet.findOneAndUpdate(
                { _id: claimedTx.wallet },
                {
                    $inc: {
                        balanceInPaise: claimedTx.amountInPaise,
                        lifetimeCreditedInPaise: claimedTx.amountInPaise,
                    },
                },
                { returnDocument: 'after', session }
            );

            if (!updatedWallet) {
                throw new Error('Wallet record missing during ACID credit.');
            }

            const balanceAfterInPaise = updatedWallet.balanceInPaise;
            const balanceBeforeInPaise = balanceAfterInPaise - claimedTx.amountInPaise;

            // Step C: Finalize Immutable Passbook Row
            const completedTx = await WalletTransaction.findByIdAndUpdate(
                claimedTx._id,
                {
                    $set: {
                        status: 'COMPLETED',
                        balanceBeforeInPaise,
                        balanceAfterInPaise,
                        'metadata.verifiedBy': source,
                        'metadata.creditedAt': new Date(),
                    },
                },
                { returnDocument: 'after', session }
            );

            return {
                alreadyProcessed: false,
                wallet: updatedWallet,
                transaction: completedTx,
            };
        });
    },

    // 7. ACID ATOMIC DEBIT FOR CHECKOUT (Deadlock-Free + Cross-User & Cross-Type IDOR Protected)
    async debitWallet({
        userId,
        amountInPaise,
        pin,
        category = 'ORDER_PAYMENT',
        idempotencyKey,
        referenceOrderId = null,
        referenceModel = null,
        description = 'Order Payment via LuxeResin Pay',
        externalSession = null,
        skipPinVerification = false,
    }) {
        if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
            throw CustomErrorHandler.badRequest('Invalid debit amount.');
        }

        if (!idempotencyKey || typeof idempotencyKey !== 'string') {
            throw CustomErrorHandler.badRequest('Idempotency key is required for wallet debit.');
        }

        if (!skipPinVerification) {
            await this.verifyPin(userId, pin);
        }

        if (!externalSession) {
            await this.getOrCreateWallet(userId);
        }

        try {
            return await runInTransaction(externalSession, async (session) => {
                const wallet = await Wallet.findOne({ user: userId }).session(session);
                if (!wallet) {
                    throw CustomErrorHandler.notFound('LuxeResin Pay wallet not found.');
                }
                if (wallet.isFrozen) {
                    throw CustomErrorHandler.forbidden(
                        'Your LuxeResin Pay wallet is frozen. Please contact support.'
                    );
                }

                const existingTx = await WalletTransaction.findOne({ idempotencyKey }).session(
                    session
                );
                if (existingTx) {
                    if (existingTx.user.toString() !== userId.toString()) {
                        throw CustomErrorHandler.forbidden('Idempotency key conflict.');
                    }
                    if (existingTx.type !== 'DEBIT') {
                        throw CustomErrorHandler.badRequest(
                            'Idempotency key already bound to a different transaction type.'
                        );
                    }
                    if (existingTx.status === 'COMPLETED') {
                        if (existingTx.amountInPaise !== amountInPaise) {
                            throw CustomErrorHandler.badRequest(
                                'Idempotency key reused with a different debit amount.'
                            );
                        }
                        return {
                            alreadyProcessed: true,
                            wallet,
                            transaction: existingTx,
                        };
                    }
                    throw CustomErrorHandler.badRequest(
                        'A transaction with this idempotency key is already in progress.'
                    );
                }

                const updatedWallet = await Wallet.findOneAndUpdate(
                    {
                        _id: wallet._id,
                        isFrozen: false,
                        balanceInPaise: { $gte: amountInPaise },
                    },
                    {
                        $inc: {
                            balanceInPaise: -amountInPaise,
                            lifetimeDebitedInPaise: amountInPaise,
                        },
                    },
                    { returnDocument: 'after', session }
                );

                if (!updatedWallet) {
                    throw CustomErrorHandler.badRequest(
                        'Insufficient LuxeResin Pay balance or wallet is frozen.'
                    );
                }

                const balanceAfterInPaise = updatedWallet.balanceInPaise;
                const balanceBeforeInPaise = balanceAfterInPaise + amountInPaise;

                const [completedTx] = await WalletTransaction.create(
                    [
                        {
                            wallet: wallet._id,
                            user: userId,
                            type: 'DEBIT',
                            category,
                            status: 'COMPLETED',
                            amountInPaise,
                            balanceBeforeInPaise,
                            balanceAfterInPaise,
                            idempotencyKey,
                            referenceOrderId,
                            referenceModel,
                            description,
                        },
                    ],
                    { session }
                );

                return {
                    alreadyProcessed: false,
                    wallet: updatedWallet,
                    transaction: completedTx,
                };
            });
        } catch (err) {
            if (err?.code === 11000 && !externalSession) {
                const existing = await WalletTransaction.findOne({ idempotencyKey });
                if (
                    existing?.status === 'COMPLETED' &&
                    existing.type === 'DEBIT' &&
                    existing.user.toString() === userId.toString() &&
                    existing.amountInPaise === amountInPaise
                ) {
                    const freshWallet = await Wallet.findOne({ user: userId });
                    return { alreadyProcessed: true, wallet: freshWallet, transaction: existing };
                }
            }
            throw err;
        }
    },

    // 8. ACID INSTANT REFUND TO WALLET (Deadlock-Free + Cross-User & Cross-Type IDOR Protected)
    async creditRefundToWallet({
        userId,
        amountInPaise,
        idempotencyKey,
        referenceOrderId,
        referenceModel = 'Order',
        description = 'Instant Order Cancellation Refund',
        externalSession = null,
    }) {
        if (!Number.isSafeInteger(amountInPaise) || amountInPaise <= 0) {
            throw CustomErrorHandler.badRequest('Invalid refund amount.');
        }

        if (!idempotencyKey || typeof idempotencyKey !== 'string') {
            throw CustomErrorHandler.badRequest('Idempotency key is required for refund.');
        }

        if (!externalSession) {
            await this.getOrCreateWallet(userId);
        }

        try {
            return await runInTransaction(externalSession, async (session) => {
                const wallet = await Wallet.findOne({ user: userId }).session(session);
                if (!wallet) {
                    throw CustomErrorHandler.notFound('LuxeResin Pay wallet not found.');
                }

                const existingTx = await WalletTransaction.findOne({ idempotencyKey }).session(
                    session
                );
                if (existingTx) {
                    if (existingTx.user.toString() !== userId.toString()) {
                        throw CustomErrorHandler.forbidden('Idempotency key conflict.');
                    }
                    if (existingTx.type !== 'CREDIT' || existingTx.category !== 'ORDER_REFUND') {
                        throw CustomErrorHandler.badRequest(
                            'Idempotency key already bound to a different transaction type.'
                        );
                    }
                    if (existingTx.status === 'COMPLETED') {
                        if (existingTx.amountInPaise !== amountInPaise) {
                            throw CustomErrorHandler.badRequest(
                                'Refund idempotency key reused with a different amount.'
                            );
                        }
                        return {
                            alreadyProcessed: true,
                            wallet,
                            transaction: existingTx,
                        };
                    }
                    throw CustomErrorHandler.badRequest(
                        'A refund with this idempotency key is already in progress.'
                    );
                }

                const updatedWallet = await Wallet.findOneAndUpdate(
                    { _id: wallet._id },
                    {
                        $inc: {
                            balanceInPaise: amountInPaise,
                            lifetimeCreditedInPaise: amountInPaise,
                        },
                    },
                    { returnDocument: 'after', session }
                );

                if (!updatedWallet) {
                    throw new Error('Wallet record missing during ACID refund.');
                }

                const balanceAfterInPaise = updatedWallet.balanceInPaise;
                const balanceBeforeInPaise = balanceAfterInPaise - amountInPaise;

                const [completedTx] = await WalletTransaction.create(
                    [
                        {
                            wallet: wallet._id,
                            user: userId,
                            type: 'CREDIT',
                            category: 'ORDER_REFUND',
                            status: 'COMPLETED',
                            amountInPaise,
                            balanceBeforeInPaise,
                            balanceAfterInPaise,
                            idempotencyKey,
                            referenceOrderId,
                            referenceModel,
                            description,
                        },
                    ],
                    { session }
                );

                return {
                    alreadyProcessed: false,
                    wallet: updatedWallet,
                    transaction: completedTx,
                };
            });
        } catch (err) {
            if (err?.code === 11000 && !externalSession) {
                const existing = await WalletTransaction.findOne({ idempotencyKey });
                if (
                    existing?.status === 'COMPLETED' &&
                    existing.type === 'CREDIT' &&
                    existing.category === 'ORDER_REFUND' &&
                    existing.user.toString() === userId.toString() &&
                    existing.amountInPaise === amountInPaise
                ) {
                    const freshWallet = await Wallet.findOne({ user: userId });
                    return { alreadyProcessed: true, wallet: freshWallet, transaction: existing };
                }
            }
            throw err;
        }
    },
};

export default walletService;