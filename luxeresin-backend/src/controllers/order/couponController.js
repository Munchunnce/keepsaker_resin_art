import mongoose from 'mongoose';
import Joi from 'joi';
import { Coupon, CouponRedemption, Cart } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

const COUPON_CODE_REGEX = /^[A-Z0-9_-]{2,32}$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const CART_PRODUCT_SELECT = 'name basePrice discountPrice sizes addons stock inStock isActive';

// Date-only strings ("2026-12-30") ko IST end-of-day (23:59:59.999+05:30) mein normalize karo
const normalizeExpiryDate = (rawExpiry) => {
    if (typeof rawExpiry === 'string') {
        const trimmed = rawExpiry.trim();
        if (DATE_ONLY_REGEX.test(trimmed)) {
            return new Date(`${trimmed}T23:59:59.999+05:30`);
        }
    }
    return new Date(rawExpiry);
};

// Shared Infinite-Scale Dual Check (Transaction-Safe Sequential + Non-Tx Parallel)
export const hasUserRedeemedCoupon = async (couponId, userId, session = null) => {
    if (session) {
        const newRedemption = await CouponRedemption.exists({
            coupon: couponId,
            user: userId,
        })
            .session(session)
            .maxTimeMS(2500);
        if (newRedemption) return true;

        const legacyRedemption = await Coupon.exists({
            _id: couponId,
            usedBy: userId,
        })
            .session(session)
            .maxTimeMS(2500);
        return Boolean(legacyRedemption);
    }

    const [newRedemption, legacyRedemption] = await Promise.all([
        CouponRedemption.exists({ coupon: couponId, user: userId }).maxTimeMS(2500),
        Coupon.exists({ _id: couponId, usedBy: userId }).maxTimeMS(2500),
    ]);
    return Boolean(newRedemption || legacyRedemption);
};

// Shared Infinite-Scale Dual Check (New CouponRedemption + Legacy usedBy fallback)
// export const hasUserRedeemedCoupon = async (couponId, userId, session = null) => {
//     const redemptionQuery = CouponRedemption.exists({ coupon: couponId, user: userId }).maxTimeMS(2500);
//     const legacyQuery = Coupon.exists({ _id: couponId, usedBy: userId }).maxTimeMS(2500);

//     if (session) {
//         redemptionQuery.session(session);
//         legacyQuery.session(session);
//     }

//     const [newRedemption, legacyRedemption] = await Promise.all([redemptionQuery, legacyQuery]);
//     return Boolean(newRedemption || legacyRedemption);
// };

const couponController = {
    // 1. CREATE COUPON (Admin)
    async createCoupon(req, res, next) {
        const couponSchema = Joi.object({
            code: Joi.string()
                .trim()
                .uppercase()
                .pattern(COUPON_CODE_REGEX)
                .required()
                .messages({
                    'string.pattern.base':
                        'Coupon code must be 2-32 characters (letters, numbers, hyphen, or underscore only).',
                }),
            discountType: Joi.string().valid('PERCENTAGE', 'FLAT').required(),
            discountValue: Joi.number().min(1).max(1000000).required(),
            minCartValue: Joi.number().min(0).max(10000000).default(0),
            expiryDate: Joi.alternatives()
                .try(Joi.date().iso(), Joi.date())
                .required(),
        });

        const { error, value } = couponSchema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        if (value.discountType === 'PERCENTAGE' && value.discountValue > 100) {
            return next(CustomErrorHandler.badRequest('Percentage discount cannot exceed 100%.'));
        }

        const parsedExpiry = normalizeExpiryDate(req.body?.expiryDate ?? value.expiryDate);
        if (Number.isNaN(parsedExpiry.getTime()) || parsedExpiry <= new Date()) {
            return next(CustomErrorHandler.badRequest('Expiry date must be in the future.'));
        }

        try {
            const exist = await Coupon.exists({ code: value.code }).maxTimeMS(2500);
            if (exist) {
                return next(CustomErrorHandler.alreadyExists('This coupon code already exists.'));
            }

            const coupon = await Coupon.create({
                code: value.code,
                discountType: value.discountType,
                discountValue: value.discountValue,
                minCartValue: value.minCartValue,
                expiryDate: parsedExpiry,
                isActive: true,
                usedCount: 0,
            });

            return res.status(201).json({
                success: true,
                message: 'Coupon created successfully!',
                data: {
                    _id: coupon._id,
                    code: coupon.code,
                    discountType: coupon.discountType,
                    discountValue: coupon.discountValue,
                    minCartValue: coupon.minCartValue,
                    expiryDate: coupon.expiryDate,
                    isActive: coupon.isActive,
                    usedCount: 0,
                    createdAt: coupon.createdAt,
                    updatedAt: coupon.updatedAt,
                },
            });
        } catch (err) {
            if (err?.code === 11000) {
                return next(CustomErrorHandler.alreadyExists('This coupon code already exists.'));
            }
            return next(err);
        }
    },

    // 2. GET ALL COUPONS (Admin — Zero usedBy Array Transfer, Infinite Scale Safe)
    async getAllCoupons(req, res, next) {
        try {
            const coupons = await Coupon.aggregate([
                { $sort: { createdAt: -1 } },
                {
                    $project: {
                        code: 1,
                        discountType: 1,
                        discountValue: 1,
                        minCartValue: 1,
                        expiryDate: 1,
                        isActive: 1,
                        createdAt: 1,
                        updatedAt: 1,
                        usedCount: {
                            $add: [
                                { $ifNull: ['$usedCount', 0] },
                                { $size: { $ifNull: ['$usedBy', []] } },
                            ],
                        },
                    },
                },
            ]).option({ maxTimeMS: 4000 });

            return res.status(200).json({
                success: true,
                data: coupons,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. DELETE COUPON (Admin — Cleans Coupon + Associated Redemptions)
    async deleteCoupon(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid coupon ID format.'));
            }

            const coupon = await Coupon.findByIdAndDelete(id).maxTimeMS(3000);
            if (!coupon) return next(CustomErrorHandler.notFound('Coupon not found.'));

            // Atlas M0 storage clean rakhne ke liye orphaned redemption rows remove karein
            await CouponRedemption.deleteMany({ coupon: id }).maxTimeMS(4000);

            return res.status(200).json({
                success: true,
                message: 'Coupon deleted successfully!',
                id,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. APPLY COUPON (Customer Cart — Zero-Trust Live Math + O(1) Redemption Check)
    async applyCoupon(req, res, next) {
        const rawCode = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
        if (!rawCode) {
            return next(CustomErrorHandler.badRequest('Please enter a coupon code.'));
        }
        if (!COUPON_CODE_REGEX.test(rawCode)) {
            return next(CustomErrorHandler.badRequest('Invalid coupon code format.'));
        }

        try {
            const [cart, coupon] = await Promise.all([
                Cart.findOne({ user: req.user._id })
                    .populate({ path: 'items.product', select: CART_PRODUCT_SELECT })
                    .lean()
                    .maxTimeMS(3000),
                Coupon.findOne({ code: rawCode })
                    .select('code discountType discountValue minCartValue expiryDate isActive')
                    .lean()
                    .maxTimeMS(2500),
            ]);

            if (!cart || !Array.isArray(cart.items) || cart.items.length === 0) {
                return next(CustomErrorHandler.badRequest('Your cart is empty.'));
            }

            if (!coupon) {
                return next(CustomErrorHandler.notFound('Invalid coupon code.'));
            }
            if (!coupon.isActive) {
                return next(CustomErrorHandler.badRequest('This coupon is no longer active.'));
            }
            if (new Date(coupon.expiryDate) < new Date()) {
                return next(CustomErrorHandler.badRequest('This coupon has expired.'));
            }

            const alreadyUsed = await hasUserRedeemedCoupon(coupon._id, req.user._id);
            if (alreadyUsed) {
                return next(
                    CustomErrorHandler.badRequest('You have already used this coupon code once!')
                );
            }

            let currentCartTotal = 0;

            for (const item of cart.items) {
                const product = item?.product;
                const availableStock = Math.max(0, Number(product?.stock ?? 0));

                if (!product || !product.isActive || !product.inStock || availableStock <= 0) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'Please remove unavailable or out-of-stock items from your cart before applying a coupon.'
                        )
                    );
                }

                const basePrice = Number(product.basePrice) || 0;
                const discountPrice = Number(product.discountPrice) || 0;
                let itemPrice =
                    discountPrice > 0 && discountPrice < basePrice ? discountPrice : basePrice;

                if (item.selectedSize && Array.isArray(product.sizes) && product.sizes.length > 0) {
                    const sizeData = product.sizes.find((s) => s.sizeLabel === item.selectedSize);
                    if (sizeData) itemPrice += Number(sizeData.priceModifier) || 0;
                }

                if (
                    Array.isArray(item.selectedAddons) &&
                    item.selectedAddons.length > 0 &&
                    Array.isArray(product.addons)
                ) {
                    const addonMap = new Map(
                        product.addons.map((a) => [a.addonName, Number(a.extraPrice) || 0])
                    );
                    for (const addonEntry of item.selectedAddons) {
                        const addonName =
                            typeof addonEntry === 'string' ? addonEntry : addonEntry?.addonName;
                        if (addonName && addonMap.has(addonName)) {
                            itemPrice += addonMap.get(addonName);
                        }
                    }
                }

                const safeUnitPrice = Math.max(0, itemPrice);
                const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
                currentCartTotal += safeUnitPrice * qty;
            }

            if (currentCartTotal < coupon.minCartValue) {
                const shortfall = Math.ceil(coupon.minCartValue - currentCartTotal);
                return next(
                    CustomErrorHandler.badRequest(
                        `You need to add ₹${shortfall.toLocaleString('en-IN')} more to use this coupon.`
                    )
                );
            }

            let discountAmount = 0;
            if (coupon.discountType === 'FLAT') {
                discountAmount = Math.max(0, Math.min(coupon.discountValue, currentCartTotal));
            } else if (coupon.discountType === 'PERCENTAGE') {
                discountAmount = Math.max(
                    0,
                    Math.min(
                        Math.round((currentCartTotal * coupon.discountValue) / 100),
                        currentCartTotal
                    )
                );
            }

            const finalAmountToPay = Math.max(0, currentCartTotal - discountAmount);

            return res.status(200).json({
                success: true,
                message: `Hurray! You saved ₹${discountAmount.toLocaleString('en-IN')}.`,
                data: {
                    code: coupon.code,
                    originalTotal: currentCartTotal,
                    discountAmount,
                    finalTotal: finalAmountToPay,
                },
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default couponController;