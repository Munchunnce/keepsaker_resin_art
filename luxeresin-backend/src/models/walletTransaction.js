import mongoose from 'mongoose';

const normalizeOptionalString = (value) => {
    if (typeof value !== 'string') return undefined;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
};

const safeNonNegativeIntValidator = {
    validator: (v) => Number.isSafeInteger(v) && v >= 0,
    message: '{PATH} must be a non-negative safe integer in paise.'
};

const walletTransactionSchema = new mongoose.Schema(
    {
        wallet: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Wallet',
            required: true,
            immutable: true
        },
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            immutable: true
        },
        type: {
            type: String,
            enum: ['CREDIT', 'DEBIT'],
            required: true,
            immutable: true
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
            required: true,
            immutable: true
        },
        // PROCESSING state atomic claim lock ki tarah kaam karta hai (Anti-Race Condition)
        status: {
            type: String,
            enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
            default: 'PENDING'
        },
        amountInPaise: {
            type: Number,
            required: true,
            min: 1,
            immutable: true,
            validate: {
                validator: (v) => Number.isSafeInteger(v) && v >= 1,
                message: 'Transaction amount must be a positive safe integer in paise.'
            }
        },
        balanceBeforeInPaise: {
            type: Number,
            default: 0,
            min: 0,
            validate: safeNonNegativeIntValidator
        },
        balanceAfterInPaise: {
            type: Number,
            default: 0,
            min: 0,
            validate: safeNonNegativeIntValidator
        },
        // Har request ka unique lock -> Replay & double-click attack dead
        idempotencyKey: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            immutable: true
        },
        razorpayOrderId: {
            type: String,
            set: normalizeOptionalString,
            default: undefined,
            immutable: true
        },
        razorpayPaymentId: {
            type: String,
            set: normalizeOptionalString,
            default: undefined
        },
        referenceOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            refPath: 'referenceModel',
            default: null,
            immutable: true
        },
        referenceModel: {
            type: String,
            enum: ['Order', 'CustomArtRequest', null],
            default: null,
            immutable: true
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

// Ledger Math Integrity Guard (COMPLETED transactions par exact accounting check)
walletTransactionSchema.pre('validate', function () {
    if (this.status !== 'COMPLETED') return;

    const expectedAfter =
        this.type === 'CREDIT'
            ? this.balanceBeforeInPaise + this.amountInPaise
            : this.balanceBeforeInPaise - this.amountInPaise;

    if (this.balanceAfterInPaise !== expectedAfter) {
        this.invalidate(
            'balanceAfterInPaise',
            `Ledger mismatch: expected ${expectedAfter}, got ${this.balanceAfterInPaise}`
        );
    }
});

// Fast Passbook Queries + Auto-Reconciliation Queries
walletTransactionSchema.index({ user: 1, status: 1, createdAt: -1 });
walletTransactionSchema.index({ user: 1, status: 1, category: 1, createdAt: -1 });
walletTransactionSchema.index({ wallet: 1, status: 1, createdAt: -1 });
walletTransactionSchema.index({ referenceOrderId: 1 }, { sparse: true });

// Zero-Trust Replay Protection (Sirf non-empty string values par unique constraint)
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