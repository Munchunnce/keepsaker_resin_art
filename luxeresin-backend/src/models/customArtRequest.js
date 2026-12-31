import mongoose from 'mongoose';

const bespokeAddonSnapshotSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxLength: 80 },
        price: { type: Number, required: true, min: 0, max: 500000 },
    },
    { _id: false }
);

const wipPhotoSchema = new mongoose.Schema(
    {
        url: { type: String, required: true, trim: true, maxLength: 1000 },
        publicId: { type: String, trim: true, maxLength: 300, default: '' },
        caption: { type: String, trim: true, maxLength: 160, default: '' },
        uploadedAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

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
            maxLength: 60,
        },
        customText: {
            type: String,
            trim: true,
            maxLength: 40,
            default: '',
        },
        textTone: {
            type: String,
            enum: ['GOLD', 'WHITE'],
            default: 'GOLD',
        },

        // Dynamic Size Snapshot (Preset ya Custom Width x Height)
        dimensions: {
            type: String,
            required: true,
            trim: true,
            maxLength: 100,
        },
        isCustomSize: {
            type: Boolean,
            default: false,
        },
        widthInches: {
            type: Number,
            min: 4,
            max: 72,
            default: null,
        },
        heightInches: {
            type: Number,
            min: 4,
            max: 72,
            default: null,
        },

        // Selected Studio Add-ons Snapshot (Server-verified prices from BespokeConfig)
        selectedAddons: {
            type: [bespokeAddonSnapshotSchema],
            default: [],
        },
        neededByDate: {
            type: Date,
            default: null,
        },

        description: {
            type: String,
            required: true,
            trim: true,
            maxLength: 1500,
        },
        referenceImage: {
            type: String,
            required: true,
            trim: true,
            maxLength: 1000,
        },
        referenceImagePublicId: {
            type: String,
            trim: true,
            maxLength: 300,
            default: '',
        },

        // Anti-Duplicate Submission Guard (Client/Idempotency protection)
        idempotencyKey: {
            type: String,
            trim: true,
            maxLength: 100,
            default: null,
        },

        // Legal Chargeback Protection (Strict No-Cancel / No-Refund Consent Audit)
        noRefundPolicyAccepted: {
            type: Boolean,
            default: true,
        },
        noRefundPolicyAcceptedAt: {
            type: Date,
            default: Date.now,
        },

        // Pricing Breakdown (100% Server-Calculated)
        systemCalculatedEstimate: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000000,
        },
        priceBreakdown: {
            themeBasePrice: { type: Number, default: 0, min: 0 },
            shapeExtraPrice: { type: Number, default: 0, min: 0 },
            sizePrice: { type: Number, default: 0, min: 0 },
            addonsTotal: { type: Number, default: 0, min: 0 },
        },

        // Admin Quote & Workflow State Machine
        status: {
            type: String,
            enum: [
                'PENDING',
                'REVIEWING',
                'ACCEPTED',
                'AWAITING_ADVANCE', // Legacy compatibility
                'ADVANCE_PAID',     // Legacy compatibility
                'PAID',             // 100% Full Prepaid (Strict Non-Cancellable & Non-Refundable)
                'IN_MAKING',
                'SHIPPED',
                'DELIVERED',
                'REJECTED',
                'CANCELLED',        // Only allowed BEFORE payment (Unpaid withdrawal / expiry)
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
        quoteApprovedAt: {
            type: Date,
            default: null,
        },
        quoteExpiresAt: {
            type: Date,
            default: null,
        },

        // Coupon Offer Applied at Payment Step (Validated against Coupon + CouponRedemption)
        couponCode: {
            type: String,
            trim: true,
            uppercase: true,
            maxLength: 40,
            default: null,
        },
        discountAmount: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000000,
        },
        finalPayableAmount: {
            type: Number,
            default: 0,
            min: 0,
            max: 10000000,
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
        },
        paidAt: {
            type: Date,
            default: null,
        },
        cancelledAt: {
            type: Date,
            default: null,
        },

        // Sequential GST Invoice (Assigned atomically ONLY after payment COMPLETED)
        invoiceNumber: {
            type: String,
            trim: true,
            maxLength: 32,
        },
        invoiceGeneratedAt: {
            type: Date,
            default: null,
        },

        // Studio Work-In-Progress Proof Photos (Max 4)
        wipPhotos: {
            type: [wipPhotoSchema],
            default: [],
        },

        // Insured Dispatch & Courier Tracking (100% Parity with Order.js)
        shipment: {
            courierName: { type: String, trim: true, maxLength: 60, default: '' },
            awbNumber: { type: String, trim: true, maxLength: 50, default: '' },
            trackingUrl: { type: String, trim: true, maxLength: 500, default: '' },
            shippedAt: { type: Date, default: null },
            estimatedDelivery: { type: Date, default: null },
            deliveredAt: { type: Date, default: null },
        },

        shippingAddress: {
            fullName: { type: String, default: '', trim: true, maxLength: 80 },
            phone: { type: String, default: '', trim: true, maxLength: 15 },
            address: { type: String, default: '', trim: true, maxLength: 250 },
            city: { type: String, default: '', trim: true, maxLength: 60 },
            state: { type: String, default: '', trim: true, maxLength: 60 },
            pincode: { type: String, default: '', trim: true, maxLength: 10 },
        },
    },
    { timestamps: true }
);

// Existing indexes (exact match preserved -> zero Atlas IndexOptionsConflict)
customArtRequestSchema.index({ user: 1, createdAt: -1 });
customArtRequestSchema.index({ razorpayOrderId: 1 });

// Fast active unpaid-limit check per user (Anti-bot O(log n) index)
customArtRequestSchema.index({ user: 1, status: 1, paymentStatus: 1 });

// DB-level Razorpay payment replay protection
customArtRequestSchema.index(
    { razorpayPaymentId: 1 },
    {
        unique: true,
        partialFilterExpression: {
            razorpayPaymentId: { $type: 'string', $gt: '' },
        },
    }
);

// Per-user idempotency lock (prevents double-click duplicate bespoke requests)
customArtRequestSchema.index(
    { user: 1, idempotencyKey: 1 },
    {
        unique: true,
        partialFilterExpression: {
            idempotencyKey: { $type: 'string', $gt: '' },
        },
    }
);

// Sequential invoice uniqueness
customArtRequestSchema.index(
    { invoiceNumber: 1 },
    {
        unique: true,
        partialFilterExpression: {
            invoiceNumber: { $type: 'string', $gt: '' },
        },
    }
);

// Fast Admin filtering & pending Razorpay auto-reconciliation
customArtRequestSchema.index({ status: 1, createdAt: -1 });
customArtRequestSchema.index({ paymentMethod: 1, paymentStatus: 1, updatedAt: -1 });

// Named export -> VS Code IntelliSense green Model<...>
const CustomArtRequest = mongoose.model('CustomArtRequest', customArtRequestSchema);

export default CustomArtRequest;