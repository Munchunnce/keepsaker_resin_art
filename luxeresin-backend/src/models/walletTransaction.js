import mongoose from 'mongoose';

const walletTransactionSchema = new mongoose.Schema(
    {
        wallet: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Wallet',
            required: true,
            index: true
        },
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            index: true
        },
        type: {
            type: String,
            enum: ['CREDIT', 'DEBIT'],
            required: true
        },
        category: {
            type: String,
            enum: [
                'TOPUP',
                'ORDER_PAYMENT',
                'BESPOKE_PAYMENT',
                'ORDER_REFUND',
                'ADMIN_ADJUSTMENT'
            ],
            required: true
        },
        // PROCESSING state atomic claim lock ki tarah kaam karta hai (Anti-Race Condition)
        status: {
            type: String,
            enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
            default: 'PENDING',
            index: true
        },
        amountInPaise: {
            type: Number,
            required: true,
            min: 1,
            validate: {
                validator: Number.isInteger,
                message: 'Transaction amount must be a positive integer in paise.'
            }
        },
        balanceBeforeInPaise: {
            type: Number,
            default: 0,
            min: 0
        },
        balanceAfterInPaise: {
            type: Number,
            default: 0,
            min: 0
        },
        // Har request ka unique lock -> Replay & double-click attack dead
        idempotencyKey: {
            type: String,
            required: true,
            unique: true,
            trim: true
        },
        razorpayOrderId: {
            type: String,
            trim: true,
            default: undefined
        },
        razorpayPaymentId: {
            type: String,
            trim: true,
            default: undefined
        },
        referenceOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            default: null
        },
        referenceModel: {
            type: String,
            enum: ['Order', 'CustomArtRequest', null],
            default: null
        },
        description: {
            type: String,
            required: true,
            trim: true,
            maxLength: 250
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {}
        }
    },
    { timestamps: true }
);

// Fast Passbook Queries
walletTransactionSchema.index({ user: 1, createdAt: -1 });
walletTransactionSchema.index({ wallet: 1, status: 1, createdAt: -1 });

// Zero-Trust Replay Protection (Sirf string values par unique constraint)
walletTransactionSchema.index(
    { razorpayOrderId: 1 },
    { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string' } } }
);
walletTransactionSchema.index(
    { razorpayPaymentId: 1 },
    { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string' } } }
);

const WalletTransaction = mongoose.model(
    'WalletTransaction',
    walletTransactionSchema,
    'wallet_transactions'
);
export default WalletTransaction;