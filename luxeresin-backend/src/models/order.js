import mongoose from 'mongoose';

const normalizeOptionalUniqueString = (val) => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : undefined;
};

// 1. Immutable Item Schema (Permanent Snapshot Record)
const orderItemSchema = new mongoose.Schema({
    productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true, trim: true, maxLength: 150 },
    image: { type: String, default: '' },
    priceAtPurchase: { type: Number, required: true, min: 0 },

    // Customizations
    quantity: { type: Number, required: true, min: 1 },
    selectedSize: { type: String, default: 'Standard', maxLength: 60 },
    selectedColor: { type: String, default: 'Default', maxLength: 60 },
    selectedAddons: {
        type: [String],
        default: [],
        set: (val) =>
            Array.isArray(val)
                ? val
                      .map((entry) =>
                          typeof entry === 'string'
                              ? entry.trim()
                              : String(entry?.addonName || '').trim()
                      )
                      .filter(Boolean)
                : [],
    },

    // Total price of THIS specific item (including size + addons * qty)
    itemFinalPrice: { type: Number, required: true, min: 0 },
});

// 2. Shipping Address Schema (Strict Format + Storage-Bloat Guards)
const shippingSchema = new mongoose.Schema(
    {
        fullName: { type: String, required: true, trim: true, maxLength: 80 },
        phone: { type: String, required: true, trim: true, match: /^[0-9]{10}$/ },
        pincode: { type: String, required: true, trim: true, match: /^[0-9]{6}$/ },
        streetAddress: { type: String, required: true, trim: true, maxLength: 200 },
        city: { type: String, required: true, trim: true, maxLength: 60 },
        state: { type: String, required: true, trim: true, maxLength: 60 },
    },
    { _id: false }
);

// 3. Courier & AWB Shipment Schema (XSS-Safe Tracking URL)
const shipmentSchema = new mongoose.Schema(
    {
        courierName: { type: String, trim: true, maxLength: 60, default: '' },
        awbNumber: { type: String, trim: true, maxLength: 60, default: '' },
        trackingUrl: {
            type: String,
            trim: true,
            maxLength: 500,
            default: '',
            validate: {
                validator: (val) => !val || /^https:\/\/[^\s]+$/i.test(val),
                message: 'Tracking URL must be a valid https:// link',
            },
        },
        shippedAt: { type: Date, default: null },
        estimatedDelivery: { type: Date, default: null },
        deliveredAt: { type: Date, default: null },
    },
    { _id: false }
);

// 4. Main Order Schema
const orderSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
        },
        orderItems: {
            type: [orderItemSchema],
            required: true,
            validate: {
                validator: (arr) => Array.isArray(arr) && arr.length > 0,
                message: 'Order must contain at least one item',
            },
        },
        shippingAddress: {
            type: shippingSchema,
            required: true,
        },

        // --- BILLING MATHEMATICS ---
        itemsTotal: { type: Number, required: true, default: 0, min: 0 },
        shippingCharge: { type: Number, required: true, default: 0, min: 0 },
        taxAmount: { type: Number, required: true, default: 0, min: 0 },
        discountAmount: { type: Number, required: true, default: 0, min: 0 },
        couponCode: { type: String, trim: true, uppercase: true, default: null },
        finalTotal: { type: Number, required: true, min: 0 },

        // --- PAYMENT & STATUS ---
        paymentMethod: {
            type: String,
            enum: ['COD', 'ONLINE', 'LUXERESIN_PAY'],
            required: true,
        },
        paymentStatus: {
            type: String,
            enum: ['PENDING', 'COMPLETED', 'FAILED', 'REFUNDED'],
            default: 'PENDING',
        },
        razorpayOrderId: { type: String, trim: true, default: null },
        transactionId: { type: String, trim: true, default: null },
        utrNumber: { type: String, trim: true, default: null },

        // --- LUXERESIN PAY & INSTANT REFUND AUDIT LINKS ---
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
        idempotencyKey: {
            type: String,
            trim: true,
            default: undefined,
            set: normalizeOptionalUniqueString,
        },

        // --- SEQUENTIAL PDF INVOICE METADATA ---
        invoiceNumber: {
            type: String,
            trim: true,
            default: undefined,
            set: normalizeOptionalUniqueString,
        },
        invoiceGeneratedAt: {
            type: Date,
            default: null,
        },

        // --- COURIER & AWB TRACKING ---
        shipment: {
            type: shipmentSchema,
            default: () => ({}),
        },

        orderStatus: {
            type: String,
            enum: ['PLACED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED', 'RTO'],
            default: 'PLACED',
        },
        cancelledAt: {
            type: Date,
            default: null,
        },
        rtoMarkedAt: {
            type: Date,
            default: null,
        },
        rtoReason: {
            type: String,
            trim: true,
            maxLength: 200,
            default: '',
        },
        // --- INVENTORY AUDIT FLAGS (Zero Double-Deduct / Zero Fake-Restore) ---
        stockDeducted: {
            type: Boolean,
            default: false,
        },
        stockRestored: {
            type: Boolean,
            default: false,
        },
    },
    {
        timestamps: true,
    }
);

// Production Indexes (O(log N) Lookups + Atlas M0 RAM Optimized + Zero IndexOptionsConflict)
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ orderStatus: 1, createdAt: -1 });
orderSchema.index({ utrNumber: 1 });
orderSchema.index({ razorpayOrderId: 1 });
orderSchema.index(
    { transactionId: 1 },
    { unique: true, partialFilterExpression: { transactionId: { $gt: '' } } }
);
orderSchema.index(
    { paymentStatus: 1, createdAt: -1 },
    { partialFilterExpression: { paymentMethod: 'ONLINE', paymentStatus: 'PENDING' } }
);
orderSchema.index(
    { idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
);
orderSchema.index(
    { invoiceNumber: 1 },
    { unique: true, partialFilterExpression: { invoiceNumber: { $type: 'string' } } }
);
orderSchema.index(
    { user: 1, paymentMethod: 1, orderStatus: 1 },
    { partialFilterExpression: { paymentMethod: 'COD' } }
);
orderSchema.index(
    { 'shipment.awbNumber': 1 },
    { partialFilterExpression: { 'shipment.awbNumber': { $gt: '' } } }
);

const Order = mongoose.model('Order', orderSchema, 'orders');

export default Order;