import mongoose from 'mongoose';

const stripSensitiveWalletFields = (_doc, ret) => {
    delete ret.pinHash;
    delete ret.pinResetOtpHash;
    delete ret.pinResetOtpExpiresAt;
    delete ret.pinResetOtpAttempts;
    delete ret.pinResetLastSentAt;
    return ret;
};

const safeNonNegativeIntValidator = {
    validator: (v) => Number.isSafeInteger(v) && v >= 0,
    message: '{PATH} must be a non-negative safe integer in paise.',
};

const safeNonNegativeCountValidator = {
    validator: (v) => Number.isSafeInteger(v) && v >= 0,
    message: '{PATH} must be a non-negative safe integer.',
};

const walletSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
            immutable: true,
        },
        // 100% Safe Integer Paise Storage (₹500 = 50000) -> Zero JS floating-point bugs
        balanceInPaise: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
            validate: safeNonNegativeIntValidator,
        },
        // 6-Digit Security PIN (bcrypt salt rounds: 12)
        pinHash: {
            type: String,
            default: null,
            select: false, // Normal queries mein kabhi leak nahi hoga
        },
        pinSet: {
            type: Boolean,
            default: false,
        },
        failedPinAttempts: {
            type: Number,
            default: 0,
            min: 0,
            validate: safeNonNegativeCountValidator,
        },
        pinLockedUntil: {
            type: Date,
            default: null,
        },
        // Email OTP Forgot-PIN Security Fields (Zero Plaintext Storage)
        pinResetOtpHash: {
            type: String,
            default: null,
            select: false,
        },
        pinResetOtpExpiresAt: {
            type: Date,
            default: null,
            select: false,
        },
        pinResetOtpAttempts: {
            type: Number,
            default: 0,
            min: 0,
            select: false,
        },
        pinResetLastSentAt: {
            type: Date,
            default: null,
            select: false,
        },
        // Admin Kill-Switch (Suspicious activity par wallet instant freeze)
        isFrozen: {
            type: Boolean,
            default: false,
        },
        frozenReason: {
            type: String,
            trim: true,
            maxLength: 200,
            default: '',
        },
        // Audit Aggregates
        lifetimeCreditedInPaise: {
            type: Number,
            default: 0,
            min: 0,
            validate: safeNonNegativeIntValidator,
        },
        lifetimeDebitedInPaise: {
            type: Number,
            default: 0,
            min: 0,
            validate: safeNonNegativeIntValidator,
        },
    },
    {
        timestamps: true,
        toJSON: { transform: stripSensitiveWalletFields },
        toObject: { transform: stripSensitiveWalletFields },
    }
);

// Fast Admin Vault Control listing & filtering (status + balance sort)
walletSchema.index({ isFrozen: 1, balanceInPaise: -1, updatedAt: -1 });
walletSchema.index({ balanceInPaise: -1, updatedAt: -1 });

const Wallet = mongoose.model('Wallet', walletSchema, 'wallets');
export default Wallet;