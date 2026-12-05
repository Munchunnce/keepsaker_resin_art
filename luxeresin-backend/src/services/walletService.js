import bcrypt from 'bcrypt';
import { Wallet, WalletTransaction } from '../models/index.js';
import CustomErrorHandler from './CustomErrorHandler.js';

const SALT_ROUNDS = 12;
const MAX_PIN_ATTEMPTS = 5;
const PIN_LOCK_MINUTES = 15;

const walletService = {
    // 1. AUTO-PROVISION WALLET (Race-safe upsert)
    async getOrCreateWallet(userId) {
        return Wallet.findOneAndUpdate(
            { user: userId },
            { $setOnInsert: { user: userId } },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );
    },

    // 2. SET OR CHANGE 6-DIGIT SECURITY PIN
    async setOrChangePin({ userId, newPin, currentPin = null }) {
        await this.getOrCreateWallet(userId);
        const wallet = await Wallet.findOne({ user: userId }).select('+pinHash');

        if (wallet.isFrozen) {
            throw CustomErrorHandler.unAuthorized(
                'Your LuxeResin Pay wallet is frozen. Please contact support.'
            );
        }

        if (wallet.pinSet) {
            if (!currentPin) {
                throw CustomErrorHandler.badRequest('Current 6-digit PIN is required to change PIN.');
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

    // 3. VERIFY 6-DIGIT PIN (Brute-force Auto-Lock: 5 tries -> 15 min freeze)
    async verifyPin(userId, rawPin) {
        const wallet = await Wallet.findOne({ user: userId }).select('+pinHash');

        if (!wallet || !wallet.pinSet || !wallet.pinHash) {
            throw CustomErrorHandler.badRequest(
                'Please set up your 6-digit LuxeResin Pay PIN first.'
            );
        }

        if (wallet.isFrozen) {
            throw CustomErrorHandler.unAuthorized(
                'Your LuxeResin Pay wallet is frozen. Please contact support.'
            );
        }

        if (wallet.pinLockedUntil && wallet.pinLockedUntil > new Date()) {
            const minsLeft = Math.ceil((wallet.pinLockedUntil.getTime() - Date.now()) / 60000);
            throw CustomErrorHandler.unAuthorized(
                `Too many wrong PIN attempts. Wallet PIN locked for ${minsLeft} minute(s).`
            );
        }

        const isMatch = await bcrypt.compare(String(rawPin || ''), wallet.pinHash);

        if (!isMatch) {
            const nextAttempts = (wallet.failedPinAttempts || 0) + 1;
            const update = { failedPinAttempts: nextAttempts };

            if (nextAttempts >= MAX_PIN_ATTEMPTS) {
                update.pinLockedUntil = new Date(Date.now() + PIN_LOCK_MINUTES * 60 * 1000);
                update.failedPinAttempts = 0;
            }

            await Wallet.updateOne({ _id: wallet._id }, { $set: update });

            const remaining = MAX_PIN_ATTEMPTS - nextAttempts;
            throw CustomErrorHandler.unAuthorized(
                remaining > 0
                    ? `Invalid Wallet PIN. ${remaining} attempt(s) remaining.`
                    : `Wallet PIN locked for ${PIN_LOCK_MINUTES} minutes due to multiple failed attempts.`
            );
        }

        // Reset failure counter on valid PIN
        if (wallet.failedPinAttempts > 0 || wallet.pinLockedUntil) {
            await Wallet.updateOne(
                { _id: wallet._id },
                { $set: { failedPinAttempts: 0, pinLockedUntil: null } }
            );
        }

        return true;
    },

    // 4. ATOMIC TOP-UP CREDIT (Frontend Verify + Webhook dono yehi call karenge -> ZERO Double-Credit)
    async completeTopup({
        razorpayOrderId,
        razorpayPaymentId,
        expectedAmountInPaise = null,
        source = 'FRONTEND_VERIFY',
        userId = null
    }) {
        // Step A: Pehle check karo kahin yeh payment already credit toh nahi ho chuka (Idempotency)
        const existingTx = await WalletTransaction.findOne({ razorpayOrderId });
        if (!existingTx) {
            throw CustomErrorHandler.notFound('Top-up transaction record not found.');
        }

        // IDOR Check (sirf user-initiated verify par; webhook mein userId null hota hai)
        if (userId && existingTx.user.toString() !== userId.toString()) {
            throw CustomErrorHandler.unAuthorized('Not authorized to verify this wallet top-up.');
        }

        if (existingTx.status === 'COMPLETED') {
            const currentWallet = await Wallet.findById(existingTx.wallet);
            return {
                alreadyProcessed: true,
                wallet: currentWallet,
                transaction: existingTx
            };
        }

        // Amount cross-verification (Webhook ke actual paid paise se match)
        if (
            expectedAmountInPaise !== null &&
            Number(expectedAmountInPaise) !== existingTx.amountInPaise
        ) {
            throw CustomErrorHandler.badRequest('Paid amount mismatch detected! Credit blocked.');
        }

        // Step B (CRITICAL): Atomic Claim Lock (PENDING -> PROCESSING)
        // Agar frontend aur webhook 1ms mein saath aaye, toh sirf EK ko yeh doc milega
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
                    razorpayPaymentId,
                    'metadata.verifiedBy': source
                }
            },
            { new: true }
        );

        if (!claimedTx) {
            // Doosra concurrent call already process kar raha hai ya complete kar chuka hai
            const refreshedTx = await WalletTransaction.findById(existingTx._id);
            const currentWallet = await Wallet.findById(existingTx.wallet);
            return {
                alreadyProcessed: true,
                wallet: currentWallet,
                transaction: refreshedTx
            };
        }

        // Step C: Atomic Wallet Balance Increment
        try {
            const updatedWallet = await Wallet.findOneAndUpdate(
                { _id: claimedTx.wallet },
                {
                    $inc: {
                        balanceInPaise: claimedTx.amountInPaise,
                        lifetimeCreditedInPaise: claimedTx.amountInPaise
                    }
                },
                { new: true }
            );

            if (!updatedWallet) {
                throw new Error('Wallet record missing during credit.');
            }

            const balanceAfterInPaise = updatedWallet.balanceInPaise;
            const balanceBeforeInPaise = balanceAfterInPaise - claimedTx.amountInPaise;

            const completedTx = await WalletTransaction.findByIdAndUpdate(
                claimedTx._id,
                {
                    $set: {
                        status: 'COMPLETED',
                        balanceBeforeInPaise,
                        balanceAfterInPaise,
                        'metadata.creditedAt': new Date()
                    }
                },
                { new: true }
            );

            return {
                alreadyProcessed: false,
                wallet: updatedWallet,
                transaction: completedTx
            };
        } catch (err) {
            // Rollback claim lock agar wallet update fail hua
            await WalletTransaction.updateOne(
                { _id: claimedTx._id, status: 'PROCESSING' },
                { $set: { status: 'PENDING' }, $unset: { razorpayPaymentId: '' } }
            );
            throw err;
        }
    },

    // 5. ATOMIC DEBIT FOR CHECKOUT (Race-Condition / Burp Suite Proof — Phase 2 Ready)
    async debitWallet({
        userId,
        amountInPaise,
        pin,
        category = 'ORDER_PAYMENT',
        idempotencyKey,
        referenceOrderId = null,
        referenceModel = null,
        description = 'Order Payment via LuxeResin Pay'
    }) {
        if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
            throw CustomErrorHandler.badRequest('Invalid debit amount.');
        }

        if (!idempotencyKey) {
            throw CustomErrorHandler.badRequest('Idempotency key is required for wallet debit.');
        }

        // 1. Verify 6-Digit PIN pehle
        await this.verifyPin(userId, pin);

        const wallet = await this.getOrCreateWallet(userId);
        if (wallet.isFrozen) {
            throw CustomErrorHandler.unAuthorized(
                'Your LuxeResin Pay wallet is frozen. Please contact support.'
            );
        }

        // 2. Idempotency Lock: Duplicate order-debit request ko DB level par roko
        let ledgerTx;
        try {
            ledgerTx = await WalletTransaction.create({
                wallet: wallet._id,
                user: userId,
                type: 'DEBIT',
                category,
                status: 'PROCESSING',
                amountInPaise,
                idempotencyKey,
                referenceOrderId,
                referenceModel,
                description
            });
        } catch (err) {
            if (err.code === 11000) {
                const existing = await WalletTransaction.findOne({ idempotencyKey });
                if (existing?.status === 'COMPLETED') {
                    const freshWallet = await Wallet.findById(wallet._id);
                    return { alreadyProcessed: true, wallet: freshWallet, transaction: existing };
                }
                throw CustomErrorHandler.badRequest('Duplicate payment request in progress.');
            }
            throw err;
        }

        // 3. CRITICAL ATOMIC CONDITIONAL DEBIT
        // MongoDB single-document write lock guarantee karta hai ki balance kabhi negative nahi hoga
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
            { new: true }
        );

        if (!updatedWallet) {
            await WalletTransaction.updateOne(
                { _id: ledgerTx._id },
                { $set: { status: 'FAILED', 'metadata.failureReason': 'INSUFFICIENT_BALANCE_OR_FROZEN' } }
            );
            throw CustomErrorHandler.badRequest(
                'Insufficient LuxeResin Pay balance or wallet is frozen.'
            );
        }

        const balanceAfterInPaise = updatedWallet.balanceInPaise;
        const balanceBeforeInPaise = balanceAfterInPaise + amountInPaise;

        const completedTx = await WalletTransaction.findByIdAndUpdate(
            ledgerTx._id,
            {
                $set: {
                    status: 'COMPLETED',
                    balanceBeforeInPaise,
                    balanceAfterInPaise
                }
            },
            { new: true }
        );

        return {
            alreadyProcessed: false,
            wallet: updatedWallet,
            transaction: completedTx
        };
    },

    // 6. INSTANT REFUND TO WALLET (Idempotent — Cancel Order ke liye Phase 2 Ready)
    async creditRefundToWallet({
        userId,
        amountInPaise,
        idempotencyKey,
        referenceOrderId,
        referenceModel = 'Order',
        description = 'Instant Order Cancellation Refund'
    }) {
        if (!Number.isInteger(amountInPaise) || amountInPaise <= 0) {
            throw CustomErrorHandler.badRequest('Invalid refund amount.');
        }

        const wallet = await this.getOrCreateWallet(userId);

        let ledgerTx;
        try {
            ledgerTx = await WalletTransaction.create({
                wallet: wallet._id,
                user: userId,
                type: 'CREDIT',
                category: 'ORDER_REFUND',
                status: 'PROCESSING',
                amountInPaise,
                idempotencyKey,
                referenceOrderId,
                referenceModel,
                description
            });
        } catch (err) {
            if (err.code === 11000) {
                const existing = await WalletTransaction.findOne({ idempotencyKey });
                const freshWallet = await Wallet.findById(wallet._id);
                return { alreadyProcessed: true, wallet: freshWallet, transaction: existing };
            }
            throw err;
        }

        const updatedWallet = await Wallet.findOneAndUpdate(
            { _id: wallet._id },
            {
                $inc: {
                    balanceInPaise: amountInPaise,
                    lifetimeCreditedInPaise: amountInPaise
                }
            },
            { new: true }
        );

        const balanceAfterInPaise = updatedWallet.balanceInPaise;
        const balanceBeforeInPaise = balanceAfterInPaise - amountInPaise;

        const completedTx = await WalletTransaction.findByIdAndUpdate(
            ledgerTx._id,
            {
                $set: {
                    status: 'COMPLETED',
                    balanceBeforeInPaise,
                    balanceAfterInPaise
                }
            },
            { new: true }
        );

        return {
            alreadyProcessed: false,
            wallet: updatedWallet,
            transaction: completedTx
        };
    }
};

export default walletService;