import mongoose from 'mongoose';

const couponRedemptionSchema = new mongoose.Schema(
    {
        coupon: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Coupon',
            required: true,
            immutable: true,
        },
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            immutable: true,
        },
        order: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Order',
            default: null,
        },
        customArtRequest: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'CustomArtRequest',
            default: null,
        },
        code: {
            type: String,
            required: true,
            trim: true,
            uppercase: true,
            immutable: true,
        },
    },
    {
        timestamps: true,
    }
);

// DB-Level Anti-Double-Use & Anti-Race Lock (1 user = 1 redemption per coupon, infinite users supported)
couponRedemptionSchema.index({ coupon: 1, user: 1 }, { unique: true });
couponRedemptionSchema.index({ order: 1 }, { sparse: true });
couponRedemptionSchema.index({ customArtRequest: 1 }, { sparse: true });
couponRedemptionSchema.index({ user: 1, createdAt: -1 });

const CouponRedemption = mongoose.model(
    'CouponRedemption',
    couponRedemptionSchema,
    'coupon_redemptions'
);

export default CouponRedemption;