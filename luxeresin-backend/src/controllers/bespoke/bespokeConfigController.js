import Joi from 'joi';
import { BespokeConfig } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

const hasCaseInsensitiveDuplicates = (items, key) => {
    const seen = new Set();
    for (const item of items) {
        const normalized = String(item[key] || '').trim().toLowerCase();
        if (!normalized || seen.has(normalized)) return true;
        seen.add(normalized);
    }
    return false;
};

const sortByOrder = (arr = []) =>
    [...arr].sort((a, b) => (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0));

const bespokeConfigController = {
    // 1. PUBLIC CONFIG (Frontend CustomArtRequest.jsx live load karega — zero hardcoded sizes/prices)
    async getPublicConfig(req, res, next) {
        try {
            const config = await BespokeConfig.getActiveConfig();

            return res.status(200).json({
                success: true,
                data: {
                    themes: sortByOrder(config.themes || []).filter((t) => t.isActive !== false),
                    shapes: sortByOrder(config.shapes || []).filter((s) => s.isActive !== false),
                    sizes: sortByOrder(config.sizes || []).filter((s) => s.isActive !== false),
                    addons: sortByOrder(config.addons || []).filter((a) => a.isActive !== false),
                    customSizePricing: config.customSizePricing,
                    maxActiveUnpaidRequests: config.maxActiveUnpaidRequests,
                    quoteValidityDays: config.quoteValidityDays,
                    allowCoupons: Boolean(config.allowCoupons),
                },
            });
        } catch (error) {
            return next(error);
        }
    },

    // 2. ADMIN CONFIG (Active + Inactive sab dikhega edit karne ke liye)
    async getAdminConfig(req, res, next) {
        try {
            const config = await BespokeConfig.getActiveConfig();

            return res.status(200).json({
                success: true,
                data: {
                    ...config,
                    themes: sortByOrder(config.themes || []),
                    shapes: sortByOrder(config.shapes || []),
                    sizes: sortByOrder(config.sizes || []),
                    addons: sortByOrder(config.addons || []),
                },
            });
        } catch (error) {
            return next(error);
        }
    },

    // 3. ADMIN UPDATE CONFIG (Sizes, Prices, Themes, Shapes, Add-ons, Unpaid Limit, Coupons)
    async updateAdminConfig(req, res, next) {
        const schema = Joi.object({
            themes: Joi.array()
                .min(1)
                .max(20)
                .items(
                    Joi.object({
                        _id: Joi.string().optional(),
                        code: Joi.string()
                            .trim()
                            .uppercase()
                            .pattern(/^[A-Z0-9_-]{2,40}$/)
                            .required(),
                        value: Joi.string().trim().min(2).max(120).required(),
                        label: Joi.string().trim().min(2).max(80).required(),
                        tag: Joi.string().trim().max(40).allow('').default('Bespoke'),
                        basePrice: Joi.number().min(0).max(1000000).required(),
                        isActive: Joi.boolean().default(true),
                        sortOrder: Joi.number().integer().min(0).max(999).default(0),
                    })
                )
                .required(),

            shapes: Joi.array()
                .min(1)
                .max(15)
                .items(
                    Joi.object({
                        _id: Joi.string().optional(),
                        value: Joi.string().trim().min(2).max(60).required(),
                        label: Joi.string().trim().min(2).max(60).required(),
                        icon: Joi.string().trim().max(10).allow('').default('◯'),
                        extraPrice: Joi.number().min(0).max(500000).default(0),
                        isActive: Joi.boolean().default(true),
                        sortOrder: Joi.number().integer().min(0).max(999).default(0),
                    })
                )
                .required(),

            sizes: Joi.array()
                .min(1)
                .max(30)
                .items(
                    Joi.object({
                        _id: Joi.string().optional(),
                        label: Joi.string().trim().min(2).max(80).required(),
                        widthInches: Joi.number().min(4).max(72).required(),
                        heightInches: Joi.number().min(4).max(72).required(),
                        price: Joi.number().min(0).max(1000000).required(),
                        isActive: Joi.boolean().default(true),
                        sortOrder: Joi.number().integer().min(0).max(999).default(0),
                    })
                )
                .required(),

            addons: Joi.array()
                .max(20)
                .items(
                    Joi.object({
                        _id: Joi.string().optional(),
                        name: Joi.string().trim().min(2).max(80).required(),
                        description: Joi.string().trim().max(160).allow('').default(''),
                        price: Joi.number().min(0).max(500000).required(),
                        isActive: Joi.boolean().default(true),
                        sortOrder: Joi.number().integer().min(0).max(999).default(0),
                    })
                )
                .default([]),

            customSizePricing: Joi.object({
                enabled: Joi.boolean().required(),
                ratePerSqInch: Joi.number().min(1).max(10000).required(),
                minWidthInches: Joi.number().min(4).max(48).required(),
                maxWidthInches: Joi.number().min(6).max(72).required(),
                minHeightInches: Joi.number().min(4).max(48).required(),
                maxHeightInches: Joi.number().min(6).max(72).required(),
                minCustomSizePrice: Joi.number().min(0).max(1000000).required(),
            }).required(),

            maxActiveUnpaidRequests: Joi.number().integer().min(1).max(10).required(),
            quoteValidityDays: Joi.number().integer().min(1).max(30).required(),
            allowCoupons: Joi.boolean().required(),
        });

        const { error, value } = schema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        // Safety Invariants: Customer page kabhi empty options se crash nahi hona chahiye
        if (!value.themes.some((t) => t.isActive)) {
            return next(CustomErrorHandler.badRequest('At least one art theme must remain active.'));
        }
        if (!value.shapes.some((s) => s.isActive)) {
            return next(CustomErrorHandler.badRequest('At least one mold shape must remain active.'));
        }
        if (!value.sizes.some((s) => s.isActive) && !value.customSizePricing.enabled) {
            return next(
                CustomErrorHandler.badRequest(
                    'At least one preset size must be active or Custom Size pricing must be enabled.'
                )
            );
        }

        if (value.customSizePricing.minWidthInches > value.customSizePricing.maxWidthInches) {
            return next(CustomErrorHandler.badRequest('Min width cannot exceed max width.'));
        }
        if (value.customSizePricing.minHeightInches > value.customSizePricing.maxHeightInches) {
            return next(CustomErrorHandler.badRequest('Min height cannot exceed max height.'));
        }

        if (hasCaseInsensitiveDuplicates(value.themes, 'value') || hasCaseInsensitiveDuplicates(value.themes, 'code')) {
            return next(CustomErrorHandler.badRequest('Duplicate theme code or value is not allowed.'));
        }
        if (hasCaseInsensitiveDuplicates(value.shapes, 'value')) {
            return next(CustomErrorHandler.badRequest('Duplicate mold shape value is not allowed.'));
        }
        if (hasCaseInsensitiveDuplicates(value.sizes, 'label')) {
            return next(CustomErrorHandler.badRequest('Duplicate size label is not allowed.'));
        }
        if (hasCaseInsensitiveDuplicates(value.addons, 'name')) {
            return next(CustomErrorHandler.badRequest('Duplicate add-on name is not allowed.'));
        }

        try {
            // Strip client-side invalid/temp _ids before saving
            const cleanSubdocs = (arr) =>
                arr.map(({ _id, ...rest }, idx) => ({
                    ...rest,
                    sortOrder: Number.isInteger(rest.sortOrder) ? rest.sortOrder : idx + 1,
                }));

            const updated = await BespokeConfig.findOneAndUpdate(
                { configKey: 'DEFAULT' },
                {
                    $set: {
                        themes: cleanSubdocs(value.themes),
                        shapes: cleanSubdocs(value.shapes),
                        sizes: cleanSubdocs(value.sizes),
                        addons: cleanSubdocs(value.addons),
                        customSizePricing: value.customSizePricing,
                        maxActiveUnpaidRequests: value.maxActiveUnpaidRequests,
                        quoteValidityDays: value.quoteValidityDays,
                        allowCoupons: value.allowCoupons,
                        updatedBy: req.user._id,
                    },
                },
                { upsert: true, returnDocument: 'after', runValidators: true }
            )
                .lean()
                .maxTimeMS(4000);

            return res.status(200).json({
                success: true,
                message: 'Bespoke studio configuration updated live!',
                data: updated,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default bespokeConfigController;