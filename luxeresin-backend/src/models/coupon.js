import mongoose from 'mongoose';

const COUPON_CODE_REGEX = /^[A-Z0-9_-]{2,32}$/;

const couponSchema = new mongoose.Schema(
    {
        code: {
            type: String,
            required: [true, 'Coupon code is required'],
            unique: true,
            trim: true,
            uppercase: true,
            minLength: [2, 'Coupon code must be at least 2 characters'],
            maxLength: [32, 'Coupon code cannot exceed 32 characters'],
            match: [
                COUPON_CODE_REGEX,
                'Coupon code can only contain letters, numbers, hyphens, and underscores',
            ],
        },
        discountType: {
            type: String,
            enum: ['PERCENTAGE', 'FLAT'],
            required: true,
        },
        discountValue: {
            type: Number,
            required: [true, 'Discount value is required'],
            min: [1, 'Discount value must be greater than 0'],
            validate: {
                validator: function (val) {
                    if (!Number.isFinite(val)) return false;
                    if (this.discountType === 'PERCENTAGE') {
                        return val <= 100;
                    }
                    return val <= 1000000;
                },
                message: 'Invalid discount value for selected discount type',
            },
        },
        minCartValue: {
            type: Number,
            default: 0,
            min: [0, 'Minimum cart value cannot be negative'],
            max: [10000000, 'Minimum cart value exceeds maximum allowed limit'],
        },
        expiryDate: {
            type: Date,
            required: [true, 'Expiry date is required'],
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        // O(1) Atomic Counter for Infinite-Scale Redemptions (CouponRedemption collection backed)
        usedCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        // Legacy read-only fallback (kabhi default queries ya Admin API mein load nahi hoga)
        usedBy: {
            type: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'User',
                },
            ],
            default: [],
            select: false,
        },
    },
    {
        timestamps: true,
    }
);

couponSchema.index({ createdAt: -1 });
couponSchema.index({ _id: 1, usedBy: 1 });

const Coupon = mongoose.model('Coupon', couponSchema, 'coupons');

export default Coupon;