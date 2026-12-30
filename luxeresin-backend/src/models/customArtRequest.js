import mongoose from 'mongoose';

const customArtRequestSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            immutable: true,
        },
        theme: {
            type: String,
            required: true,
            trim: true,
            maxLength: 120,
        },
        shape: {
            type: String,
            required: true,
            trim: true,
            maxLength: 80,
        },
        customText: {
            type: String,
            trim: true,
            maxLength: 300,
            default: '',
        },
        dimensions: {
            type: String,
            required: true,
            trim: true,
            maxLength: 80,
        },
        description: {
            type: String,
            required: true,
            trim: true,
            maxLength: 2000,
        },
        referenceImage: {
            type: String,
            required: true,
            trim: true,
            maxLength: 1000,
        },

        // Admin Fields
        status: {
            type: String,
            enum: [
                'PENDING',
                'REVIEWING',
                'ACCEPTED',
                'AWAITING_ADVANCE', // Legacy compatibility
                'ADVANCE_PAID',     // Legacy compatibility
                'PAID',             // 100% Full Prepaid (Razorpay or LuxeResin Pay)
                'IN_MAKING',
                'SHIPPED',
                'DELIVERED',
                'REJECTED',
                'CANCELLED',
            ],
            default: 'PENDING',
        },
        estimatedPrice: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000000,
        },
        adminNotes: {
            type: String,
            trim: true,
            maxLength: 1500,
            default: '',
        },

        // 100% Full Prepaid Payment Details (Razorpay + LuxeResin Pay)
        paymentMethod: {
            type: String,
            enum: ['RAZORPAY', 'LUXERESIN_PAY', null],
            default: null,
        },
        paymentStatus: {
            type: String,
            enum: ['PENDING', 'COMPLETED', 'FAILED', 'REFUNDED'],
            default: 'PENDING',
        },
        amountPaid: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000000,
        },
        advancePaid: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000000,
        }, // Legacy sync
        razorpayOrderId: {
            type: String,
            trim: true,
            maxLength: 100,
            default: null,
        },
        razorpayPaymentId: {
            type: String,
            trim: true,
            maxLength: 100,
            default: null,
        },
        walletTransactionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'WalletTransaction',
            default: null,
        },
        refundTransactionId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'WalletTransaction',
            default: null,
        },
        refundStatus: {
            type: String,
            enum: ['NONE', 'REFUNDED_TO_WALLET', 'REFUNDED_TO_SOURCE'],
            default: 'NONE',
        },
        utrNumber: {
            type: String,
            trim: true,
            maxLength: 100,
            default: '',
        }, // Stores razorpayPaymentId or LRPAY ref
        paidAt: {
            type: Date,
            default: null,
        },

        shippingAddress: {
            fullName: { type: String, default: '', trim: true, maxLength: 80 },
            phone: { type: String, default: '', trim: true, maxLength: 15 },
            address: { type: String, default: '', trim: true, maxLength: 250 },
            city: { type: String, default: '', trim: true, maxLength: 60 },
            pincode: { type: String, default: '', trim: true, maxLength: 10 },
        },
    },
    { timestamps: true }
);

// Existing indexes (same options preserved to avoid Atlas IndexOptionsConflict)
customArtRequestSchema.index({ user: 1, createdAt: -1 });
customArtRequestSchema.index({ razorpayOrderId: 1 });

// DB-level Razorpay payment replay protection (only indexes non-empty strings)
customArtRequestSchema.index(
    { razorpayPaymentId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            razorpayPaymentId: { $type: 'string', $gt: '' },
        },
    }
);

// Fast Admin dashboard filtering & pending online payment reconciliation
customArtRequestSchema.index({ status: 1, createdAt: -1 });
customArtRequestSchema.index({ paymentMethod: 1, paymentStatus: 1, createdAt: -1 });

// Named export -> VS Code IntelliSense ab index.js mein green Model<...> dikhayega
const CustomArtRequest = mongoose.model('CustomArtRequest', customArtRequestSchema);

export default CustomArtRequest;