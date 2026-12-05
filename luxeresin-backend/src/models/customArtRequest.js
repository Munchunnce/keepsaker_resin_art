import mongoose from 'mongoose';

const customArtRequestSchema = new mongoose.Schema({
    user: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true
    },
    theme: { type: String, required: true },
    shape: { type: String, required: true },
    customText: { type: String, default: '' },
    dimensions: { type: String, required: true },
    description: { type: String, required: true },
    referenceImage: { type: String, required: true },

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
            'CANCELLED'
        ],
        default: 'PENDING'
    },
    estimatedPrice: { type: Number, default: 0, min: 0 },
    adminNotes: { type: String, default: '' },

    // 100% Full Prepaid Payment Details (Razorpay + LuxeResin Pay)
    paymentMethod: {
        type: String,
        enum: ['RAZORPAY', 'LUXERESIN_PAY', null],
        default: null
    },
    paymentStatus: {
        type: String,
        enum: ['PENDING', 'COMPLETED', 'FAILED', 'REFUNDED'],
        default: 'PENDING'
    },
    amountPaid: { type: Number, default: 0, min: 0 },
    advancePaid: { type: Number, default: 0, min: 0 }, // Legacy sync
    razorpayOrderId: { type: String, trim: true, default: null },
    razorpayPaymentId: { type: String, trim: true, default: null },
    walletTransactionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'WalletTransaction',
        default: null
    },
    refundTransactionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'WalletTransaction',
        default: null
    },
    refundStatus: {
        type: String,
        enum: ['NONE', 'REFUNDED_TO_WALLET', 'REFUNDED_TO_SOURCE'],
        default: 'NONE'
    },
    utrNumber: { type: String, trim: true, default: '' }, // Stores razorpayPaymentId or LRPAY ref
    paidAt: { type: Date, default: null },

    shippingAddress: {
        fullName: { type: String, default: '', trim: true },
        phone: { type: String, default: '', trim: true },
        address: { type: String, default: '', trim: true },
        city: { type: String, default: '', trim: true },
        pincode: { type: String, default: '', trim: true }
    }
}, { timestamps: true });

customArtRequestSchema.index({ user: 1, createdAt: -1 });
customArtRequestSchema.index({ razorpayOrderId: 1 });

export default mongoose.model('CustomArtRequest', customArtRequestSchema);