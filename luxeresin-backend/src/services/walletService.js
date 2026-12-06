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
const WEAK_PINS = new Set(['000000', '111111', '123456', '654321', '999999', '121212', '112233']);

// User-bound HMAC-SHA256 hash (DB mein kabhi plain OTP save nahi hoga)
const hashOtp = (userId, otp) => {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new Error('JWT_SECRET is required for OTP hashing.');
    return crypto
        .createHmac('sha256', secret)
        .update(`${String(userId)}:${String(otp)}`)
        .digest('hex');
};

// Reusable MongoDB Atlas ACID Transaction Wrapper
const runInTransaction = async (externalSession, work) => {
    if (externalSession) {
        return work(externalSession);
    }

    const session = await mongoose.startSession();
    try {
        let txResult;
        await session.withTransaction(async () => {
            txResult = await work(session);
        });
        return txResult;
    } finally {
        await session.endSession();
    }
};

const walletService = {
    // 1. AUTO-PROVISION WALLET (Hamesha transaction se bahar call hoga)
    async getOrCreateWallet(userId) {
        return Wallet.findOneAndUpdate(
            { user: userId },
            { $setOnInsert: { user: userId } },
            { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true }
        );
    },

    // 2. SET OR CHANGE 6-DIGIT SECURITY PIN
    async setOrChangePin({ userId, newPin, currentPin = null }) {
        if (WEAK_PINS.has(String(newPin))) {
            throw CustomErrorHandler.badRequest(
                'Please choose a stronger 6-digit PIN (avoid 123456 or repeated digits).'
            );
        }

        await this.getOrCreateWallet(userId);
        const wallet = await Wallet.findOne({ user: userId }).select('+pinHash');

        if (wallet.isFrozen) {
            throw CustomErrorHandler.forbidden(
                'Your LuxeResin Pay wallet is frozen. Please contact support.'
            );
        }

        if (wallet.pinSet) {
            if (!currentPin) {
                throw CustomErrorHandler.badRequest(
                    'Current 6-digit PIN is required to change PIN.'
                );
            }
            await this.verifyPin(userId, currentPin);
        }

        wallet.pinHash = await bcrypt.hash(String(newPin), SALT_ROUNDS);
        wallet.pinSet = true;
        wallet.failedPinAttempts = 0;
        wallet.pinLockedUntil = null;
        await wallet.save();

        return { pinSet: true };
    },

    // 3. VERIFY 6-DIGIT PIN (Outside ACID tx + Atomic $inc + 403 Forbidden so axios never retries)
    async verifyPin(userId, rawPin) {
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

        const isMatch = await bcrypt.compare(String(rawPin || ''), wallet.pinHash);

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
                    { _id: wallet._id },
                    {
                        $set: {
                            pinLockedUntil: new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000),
                            failedPinAttempts: 0
                        }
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

        if (wallet.failedPinAttempts > 0 || wallet.pinLockedUntil) {
            await Wallet.updateOne(
                { _id: wallet._id },
                { $set: { failedPinAttempts: 0, pinLockedUntil: null } }
            );
        }

        return true;
    },

    // 4. FORGOT PIN STEP 1: GENERATE & STORE HASHED EMAIL OTP
    async generatePinResetOtp(userId) {
        await this.getOrCreateWallet(userId);
        const wallet = await Wallet.findOne({ user: userId }).select(
            '+pinResetLastSentAt +pinResetOtpHash'
        );

        if (wallet.isFrozen) {
            throw CustomErrorHandler.forbidden(
                'Your LuxeResin Pay wallet is frozen. PIN reset is disabled.'
            );
        }

        if (wallet.pinResetLastSentAt) {
            const elapsedSec = Math.floor(
                (Date.now() - wallet.pinResetLastSentAt.getTime()) / 1000
            );
            if (elapsedSec < OTP_COOLDOWN_SECONDS) {
                const waitSec = OTP_COOLDOWN_SECONDS - elapsedSec;
                throw CustomErrorHandler.badRequest(
                    `Please wait ${waitSec} second(s) before requesting a new OTP.`
                );
            }
        }

        const rawOtp = crypto.randomInt(100000, 1000000).toString();
        const otpHash = hashOtp(userId, rawOtp);
        const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

        await Wallet.updateOne(
            { _id: wallet._id },
            {
                $set: {
                    pinResetOtpHash: otpHash,
                    pinResetOtpExpiresAt: expiresAt,
                    pinResetOtpAttempts: 0,
                    pinResetLastSentAt: new Date()
                }
            }
        );

        return {
            rawOtp,
            expiryMinutes: OTP_EXPIRY_MINUTES
        };
    },

    // 5. FORGOT PIN STEP 2: VERIFY OTP & RESET 6-DIGIT PIN
    async verifyOtpAndResetPin({ userId, otp, newPin }) {
        if (WEAK_PINS.has(String(newPin))) {
            throw CustomErrorHandler.badRequest(
                'Please choose a stronger 6-digit PIN (avoid 123456 or repeated digits).'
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
                { _id: wallet._id },
                {
                    $set: {
                        pinResetOtpHash: null,
                        pinResetOtpExpiresAt: null,
                        pinResetOtpAttempts: 0
                    }
                }
            );
            throw CustomErrorHandler.badRequest('OTP has expired. Please request a new one.');
        }

        const expectedBuf = Buffer.from(wallet.pinResetOtpHash, 'utf8');
        const receivedBuf = Buffer.from(hashOtp(userId, otp), 'utf8');
        const isOtpValid =
            expectedBuf.length === receivedBuf.length &&
            crypto.timingSafeEqual(expectedBuf, receivedBuf);

        if (!isOtpValid) {
            const updated = await Wallet.findOneAndUpdate(
                { _id: wallet._id },
                { $inc: { pinResetOtpAttempts: 1 } },
                { returnDocument: 'after' }
            ).select('+pinResetOtpAttempts');

            const nextAttempts = updated?.pinResetOtpAttempts || 1;

            if (nextAttempts >= MAX_OTP_ATTEMPTS) {
                await Wallet.updateOne(
                    { _id: wallet._id },
                    {
                        $set: {
                            pinResetOtpHash: null,
                            pinResetOtpExpiresAt: null,
                            pinResetOtpAttempts: 0
                        }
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

        const newPinHash = await bcrypt.hash(String(newPin), SALT_ROUNDS);

        await Wallet.updateOne(
            { _id: wallet._id },
            {
                $set: {
                    pinHash: newPinHash,
                    pinSet: true,
                    failedPinAttempts: 0,
                    pinLockedUntil: null,
                    pinResetOtpHash: null,
                    pinResetOtpExpiresAt: null,
                    pinResetOtpAttempts: 0
                }
            }
        );

        return { pinReset: true };
    },

    // 6. ACID ATOMIC TOP-UP CREDIT (Frontend Verify + Webhook dono safe -> ZERO Double-Credit)
    async completeTopup({
        razorpayOrderId,
        razorpayPaymentId,
        expectedAmountInPaise = null,
        source = 'FRONTEND_VERIFY',
        userId = null,
        externalSession = null
    }) {
        return runInTransaction(externalSession, async (session) => {
            const existingTx = await WalletTransaction.findOne({ razorpayOrderId }).session(
                session
            );

            if (!existingTx) {
                throw CustomErrorHandler.notFound('Top-up transaction record not found.');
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
                    transaction: existingTx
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
            const claimedTx = await WalletTransaction.findOneAndUpdate(
                {
                    _id: existingTx._id,
                    status: 'PENDING',
                    type: 'CREDIT',
                    category: 'TOPUP'
                },
                {
                    $set: {
                        status: 'PROCESSING',
                        razorpayPaymentId
                    }
                },
                { returnDocument: 'after', session }
            );

            if (!claimedTx) {
                const refreshedTx = await WalletTransaction.findById(existingTx._id).session(
                    session
                );
                const currentWallet = await Wallet.findById(existingTx.wallet).session(session);
                return {
                    alreadyProcessed: true,
                    wallet: currentWallet,
                    transaction: refreshedTx
                };
            }

            // Step B: Atomic Wallet Credit (Same ACID Transaction)
            const updatedWallet = await Wallet.findOneAndUpdate(
                { _id: claimedTx.wallet },
                {
                    $inc: {
                        balanceInPaise: claimedTx.amountInPaise,
                        lifetimeCreditedInPaise: claimedTx.amountInPaise
                    }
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
                        'metadata.creditedAt': new Date()
                    }
                },
                { returnDocument: 'after', session }
            );

            return {
                alreadyProcessed: false,
                wallet: updatedWallet,
                transaction: completedTx
            };
        });
    },

    // 7. ACID ATOMIC DEBIT FOR CHECKOUT (Deadlock-Free)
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
        skipPinVerification = false
    }) {
        if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
            throw CustomErrorHandler.badRequest('Invalid debit amount.');
        }

        if (!idempotencyKey) {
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
                if (existingTx?.status === 'COMPLETED') {
                    return {
                        alreadyProcessed: true,
                        wallet,
                        transaction: existingTx
                    };
                }

                const updatedWallet = await Wallet.findOneAndUpdate(
                    {
                        _id: wallet._id,
                        isFrozen: false,
                        balanceInPaise: { $gte: amountInPaise }
                    },
                    {
                        $inc: {
                            balanceInPaise: -amountInPaise,
                            lifetimeDebitedInPaise: amountInPaise
                        }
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
                            description
                        }
                    ],
                    { session }
                );

                return {
                    alreadyProcessed: false,
                    wallet: updatedWallet,
                    transaction: completedTx
                };
            });
        } catch (err) {
            if (err.code === 11000 && !externalSession) {
                const existing = await WalletTransaction.findOne({ idempotencyKey });
                if (existing?.status === 'COMPLETED') {
                    const freshWallet = await Wallet.findOne({ user: userId });
                    return { alreadyProcessed: true, wallet: freshWallet, transaction: existing };
                }
            }
            throw err;
        }
    },

    // 8. ACID INSTANT REFUND TO WALLET (Deadlock-Free)
    async creditRefundToWallet({
        userId,
        amountInPaise,
        idempotencyKey,
        referenceOrderId,
        referenceModel = 'Order',
        description = 'Instant Order Cancellation Refund',
        externalSession = null
    }) {
        if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
            throw CustomErrorHandler.badRequest('Invalid refund amount.');
        }

        if (!idempotencyKey) {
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
                if (existingTx?.status === 'COMPLETED') {
                    return {
                        alreadyProcessed: true,
                        wallet,
                        transaction: existingTx
                    };
                }

                const updatedWallet = await Wallet.findOneAndUpdate(
                    { _id: wallet._id },
                    {
                        $inc: {
                            balanceInPaise: amountInPaise,
                            lifetimeCreditedInPaise: amountInPaise
                        }
                    },
                    { returnDocument: 'after', session }
                );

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
                            description
                        }
                    ],
                    { session }
                );

                return {
                    alreadyProcessed: false,
                    wallet: updatedWallet,
                    transaction: completedTx
                };
            });
        } catch (err) {
            if (err.code === 11000 && !externalSession) {
                const existing = await WalletTransaction.findOne({ idempotencyKey });
                if (existing?.status === 'COMPLETED') {
                    const freshWallet = await Wallet.findOne({ user: userId });
                    return { alreadyProcessed: true, wallet: freshWallet, transaction: existing };
                }
            }
            throw err;
        }
    }
};

export default walletService;