import mongoose from 'mongoose';

const walletSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
            index: true
        },
        // 100% Integer Paise Storage (₹500 = 50000) -> Zero JS floating-point bugs
        balanceInPaise: {
            type: Number,
            required: true,
            default: 0,
            min: 0,
            validate: {
                validator: Number.isInteger,
                message: 'Wallet balance must be an integer in paise.'
            }
        },
        // 6-Digit Security PIN (bcrypt salt rounds: 12)
        pinHash: {
            type: String,
            default: null,
            select: false // Normal queries mein kabhi leak nahi hoga
        },
        pinSet: {
            type: Boolean,
            default: false
        },
        failedPinAttempts: {
            type: Number,
            default: 0,
            min: 0
        },
        pinLockedUntil: {
            type: Date,
            default: null
        },
        // Email OTP Forgot-PIN Security Fields (Zero Plaintext Storage)
        pinResetOtpHash: {
            type: String,
            default: null,
            select: false
        },
        pinResetOtpExpiresAt: {
            type: Date,
            default: null,
            select: false
        },
        pinResetOtpAttempts: {
            type: Number,
            default: 0,
            select: false
        },
        pinResetLastSentAt: {
            type: Date,
            default: null,
            select: false
        },
        // Admin Kill-Switch (Suspicious activity par wallet instant freeze)
        isFrozen: {
            type: Boolean,
            default: false
        },
        frozenReason: {
            type: String,
            trim: true,
            default: ''
        },
        // Audit Aggregates
        lifetimeCreditedInPaise: {
            type: Number,
            default: 0,
            min: 0
        },
        lifetimeDebitedInPaise: {
            type: Number,
            default: 0,
            min: 0
        }
    },
    { timestamps: true }
);

const Wallet = mongoose.model('Wallet', walletSchema, 'wallets');
export default Wallet;