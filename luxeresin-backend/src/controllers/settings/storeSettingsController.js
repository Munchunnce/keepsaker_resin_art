import Joi from 'joi';
import { Order, User, StoreSettings } from '../../models/index.js';
// import StoreSettings from '../../models/StoreSettings.js';
// import Order from '../../models/Order.js';
// import User from '../../models/User.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { evaluateCodEligibility } from '../../utils/codRiskGuard.js';

const updateCodSchema = Joi.object({
    codEnabled: Joi.boolean().optional(),
    codMinOrderAmount: Joi.number().integer().min(0).max(100000).optional(),
    codMaxOrderAmount: Joi.number().integer().min(0).max(500000).optional(),
    maxActiveCodOrdersPerUser: Joi.number().integer().min(1).max(20).optional(),
    autoBlockRtoThreshold: Joi.number().integer().min(1).max(20).optional(),
    blockedCodPincodes: Joi.array()
        .items(Joi.string().trim().pattern(/^[0-9]{6}$/))
        .max(500)
        .optional(),
}).min(1);

const storeSettingsController = {
    // 1. GET /api/store/cod-policy (Authenticated Customer Checkout)
    async getCodPolicy(req, res, next) {
        try {
            const userId = req.user?._id || req.user?.id;
            const user = userId
                ? await User.findById(userId)
                      .select('_id rtoCount codBlocked')
                      .lean()
                      .maxTimeMS(2500)
                : null;

            const result = await evaluateCodEligibility({
                user,
                totalAmount: 0,
                OrderModel: Order,
            });

            return res.status(200).json({
                success: true,
                data: {
                    ...result.policy,
                    accountCodAllowed: result.allowed,
                    accountBlockReason: result.allowed ? '' : result.reason,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. GET /api/admin/settings/cod (Admin Dashboard Settings Read)
    async getAdminCodSettings(_req, res, next) {
        try {
            const config = await StoreSettings.getConfig();
            return res.status(200).json({
                success: true,
                data: {
                    codEnabled: config.codEnabled,
                    codMinOrderAmount: config.codMinOrderAmount,
                    codMaxOrderAmount: config.codMaxOrderAmount,
                    maxActiveCodOrdersPerUser: config.maxActiveCodOrdersPerUser,
                    autoBlockRtoThreshold: config.autoBlockRtoThreshold,
                    blockedCodPincodes: config.blockedCodPincodes,
                    updatedAt: config.updatedAt,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. PATCH /api/admin/settings/cod (Admin Live Update + Instant Cache Refresh)
    async updateCodSettings(req, res, next) {
        try {
            const { error, value } = updateCodSchema.validate(req.body, {
                stripUnknown: true,
            });
            if (error) return next(error);

            const current = await StoreSettings.getConfig();
            const nextMin =
                value.codMinOrderAmount !== undefined
                    ? value.codMinOrderAmount
                    : current.codMinOrderAmount;
            const nextMax =
                value.codMaxOrderAmount !== undefined
                    ? value.codMaxOrderAmount
                    : current.codMaxOrderAmount;

            if (nextMin > nextMax) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Minimum COD order amount cannot be greater than Maximum COD order amount.'
                    )
                );
            }

            const updates = { ...value };
            if (Array.isArray(updates.blockedCodPincodes)) {
                updates.blockedCodPincodes = [...new Set(updates.blockedCodPincodes)];
            }

            const updated = await StoreSettings.updateConfig(updates);

            return res.status(200).json({
                success: true,
                message: 'COD Risk Guard settings updated successfully.',
                data: {
                    codEnabled: updated.codEnabled,
                    codMinOrderAmount: updated.codMinOrderAmount,
                    codMaxOrderAmount: updated.codMaxOrderAmount,
                    maxActiveCodOrdersPerUser: updated.maxActiveCodOrdersPerUser,
                    autoBlockRtoThreshold: updated.autoBlockRtoThreshold,
                    blockedCodPincodes: updated.blockedCodPincodes,
                    updatedAt: updated.updatedAt,
                },
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default storeSettingsController;