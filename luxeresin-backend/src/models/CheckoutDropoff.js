import mongoose from 'mongoose';

const THIRTY_DAYS_SECONDS = 60 * 60 * 24 * 30;
const DEDUPE_WINDOW_MS = 2 * 60 * 1000; // 2-minute anti-spam window per user + stage

const checkoutDropoffSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },
        stage: {
            type: String,
            enum: [
                'RAZORPAY_DISMISSED',
                'PAYMENT_FAILED',
                'WALLET_INSUFFICIENT',
                'COD_BLOCKED',
                'CHECKOUT_ABANDONED'
            ],
            required: true
        },
        paymentMethod: {
            type: String,
            enum: ['ONLINE', 'LUXERESIN_PAY', 'COD'],
            required: true
        },
        cartTotal: {
            type: Number,
            required: true,
            min: 0,
            max: 10000000
        },
        itemCount: {
            type: Number,
            required: true,
            min: 1,
            max: 500
        },
        failureReason: {
            type: String,
            trim: true,
            maxLength: 250,
            default: ''
        },
        attemptCount: {
            type: Number,
            default: 1,
            min: 1
        },
        recovered: {
            type: Boolean,
            default: false
        },
        recoveredOrderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Order',
            default: null
        },
        phone: {
            type: String,
            trim: true,
            maxLength: 15,
            default: ''
        },
        adminContacted: {
            type: Boolean,
            default: false
        },
        adminContactedAt: {
            type: Date,
            default: null
        },
        createdAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        versionKey: false
    }
);

// 1. TTL Index: 30 din baad auto-delete (Atlas M0 512MB safe)
checkoutDropoffSchema.index(
    { createdAt: 1 },
    { expireAfterSeconds: THIRTY_DAYS_SECONDS }
);

// 2. Partial B-Tree Index: Admin Radar sirf unrecovered hot leads fast fetch karega
checkoutDropoffSchema.index(
    { recovered: 1, createdAt: -1 },
    { partialFilterExpression: { recovered: false } }
);

// 3. Compound Index: User dedupe + instant recovery update (O(log N))
checkoutDropoffSchema.index({ user: 1, recovered: 1, createdAt: -1 });

// Anti-Spam Deduplicated Logger (2 min ke andar repeat hits par nayi row nahi banegi)
checkoutDropoffSchema.statics.logDropoffSafe = async function ({
    userId,
    stage,
    paymentMethod,
    cartTotal,
    itemCount,
    failureReason = '',
    phone = ''
}) {
    const cleanReason = String(failureReason || '')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, 250);

    const cleanPhone = String(phone || '').replace(/\D/g, '').slice(0, 10);
    const windowStart = new Date(Date.now() - DEDUPE_WINDOW_MS);

    const setPayload = {
        paymentMethod,
        cartTotal: Math.max(0, Number(cartTotal) || 0),
        itemCount: Math.max(1, Math.min(500, Number(itemCount) || 1)),
        failureReason: cleanReason,
        createdAt: new Date()
    };

    if (cleanPhone.length === 10) {
        setPayload.phone = cleanPhone;
    }

    return this.findOneAndUpdate(
        {
            user: userId,
            stage,
            recovered: false,
            createdAt: { $gte: windowStart }
        },
        {
            $set: setPayload,
            $inc: { attemptCount: 1 },
            $setOnInsert: {
                user: userId,
                stage,
                recovered: false
            }
        },
        {
            upsert: true,
            new: true,
            runValidators: true
        }
    )
        .lean()
        .maxTimeMS(2500);
};

// Order confirm hote hi us user ki open drop-off leads ko recovered mark karo
checkoutDropoffSchema.statics.markUserRecovered = async function (userId, orderId = null) {
    if (!userId) return null;
    return this.updateMany(
        { user: userId, recovered: false },
        {
            $set: {
                recovered: true,
                recoveredOrderId: orderId || null
            }
        }
    ).maxTimeMS(2500);
};

const CheckoutDropoff = mongoose.model(
    'CheckoutDropoff',
    checkoutDropoffSchema,
    'checkout_dropoffs'
);

export default CheckoutDropoff;