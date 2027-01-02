import { Product, Category } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import Joi from 'joi';
import crypto from 'crypto';
import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import {
    CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET,
} from '../../config/index.js';

cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
});

const MAX_PRODUCT_IMAGES = 5;
const ALLOWED_IMAGE_MIME_TYPES = new Set([
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
]);

// ReDoS protection: user search string mein special regex characters escape karo
const escapeRegex = (str = '') => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const safeJsonParse = (val, fallback = []) => {
    if (!val) return fallback;
    if (Array.isArray(val)) return val;
    try {
        return JSON.parse(val);
    } catch {
        return fallback;
    }
};

// Supports upload.array('images', 5), upload.fields(...), and legacy upload.single('image')
const extractUploadedFiles = (req) => {
    if (Array.isArray(req.files) && req.files.length > 0) {
        return req.files;
    }
    if (req.files && typeof req.files === 'object') {
        return [
            ...(Array.isArray(req.files.images) ? req.files.images : []),
            ...(Array.isArray(req.files.image) ? req.files.image : []),
        ];
    }
    if (req.file) {
        return [req.file];
    }
    return [];
};

const cleanupLocalFiles = (files = []) => {
    for (const file of files) {
        if (file?.path && fs.existsSync(file.path)) {
            try {
                fs.unlinkSync(file.path);
            } catch {
                // Ignore temp cleanup error
            }
        }
    }
};

const productController = {
    // 1. CREATE PRODUCT (Admin — Multi-Image up to 5 photos)
    async store(req, res, next) {
        const uploadedFiles = extractUploadedFiles(req);
        const uploadedPublicIds = [];

        try {
            if (uploadedFiles.length === 0) {
                return next(
                    CustomErrorHandler.badRequest(
                        'At least one artifact image is strictly required for the vault!'
                    )
                );
            }

            if (uploadedFiles.length > MAX_PRODUCT_IMAGES) {
                return next(
                    CustomErrorHandler.badRequest(
                        `Maximum ${MAX_PRODUCT_IMAGES} images are allowed per artifact.`
                    )
                );
            }

            const invalidFile = uploadedFiles.find(
                (f) => f.mimetype && !ALLOWED_IMAGE_MIME_TYPES.has(f.mimetype.toLowerCase())
            );
            if (invalidFile) {
                return next(
                    CustomErrorHandler.badRequest('Only JPG, PNG, and WEBP images are allowed.')
                );
            }

            const stockNum = Math.max(0, Number(req.body.stock) || 0);

            const formattedBody = {
                ...req.body,
                basePrice: Number(req.body.basePrice),
                discountPrice: Number(req.body.discountPrice) || 0,
                discountPercentage: Number(req.body.discountPercentage) || 0,
                leadTimeDays: Number(req.body.leadTimeDays) || 7,
                stock: stockNum,
                inStock: stockNum > 0,
                colors: safeJsonParse(req.body.colors, []),
                sizes: safeJsonParse(req.body.sizes, []),
                addons: safeJsonParse(req.body.addons, []),
            };

            const productSchema = Joi.object({
                name: Joi.string().trim().required().max(160),
                description: Joi.string().trim().required(),
                category: Joi.string()
                    .regex(/^[0-9a-fA-F]{24}$/)
                    .required()
                    .messages({
                        'string.pattern.base': 'Invalid Category ID format.',
                    }),
                basePrice: Joi.number().min(1).required(),
                discountPrice: Joi.number().min(0).optional(),
                discountPercentage: Joi.number().min(0).max(100).optional(),
                colors: Joi.array().items(Joi.string().trim()).optional(),
                sizes: Joi.array()
                    .items(
                        Joi.object({
                            sizeLabel: Joi.string().required(),
                            priceModifier: Joi.number().min(0).default(0),
                        })
                    )
                    .optional(),
                addons: Joi.array()
                    .items(
                        Joi.object({
                            addonName: Joi.string().required(),
                            extraPrice: Joi.number().min(0).default(0),
                        })
                    )
                    .optional(),
                leadTimeDays: Joi.number().min(1).max(30).default(5),
                stock: Joi.number().integer().min(0).default(1),
                inStock: Joi.boolean().default(true),
            }).unknown();

            const { error, value } = productSchema.validate(formattedBody);
            if (error) return next(error);

            if (value.discountPrice > 0 && value.discountPrice >= value.basePrice) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Discount price must be strictly less than base price.'
                    )
                );
            }

            const categoryExists = await Category.findById(value.category);
            if (!categoryExists) {
                return next(CustomErrorHandler.notFound('Category not found!'));
            }

            // Upload all validated images to Cloudinary in parallel (order preserved)
            const cloudResults = await Promise.all(
                uploadedFiles.map((file) =>
                    cloudinary.uploader.upload(file.path, {
                        folder: 'luxeresin_artifacts',
                    })
                )
            );

            for (const result of cloudResults) {
                if (result?.public_id) {
                    uploadedPublicIds.push(result.public_id);
                }
            }

            const imageUrls = cloudResults.map((r) => r.secure_url);

            const computedDiscountPct =
                value.discountPercentage > 0
                    ? value.discountPercentage
                    : value.discountPrice > 0
                      ? Math.round(
                            ((value.basePrice - value.discountPrice) / value.basePrice) * 100
                        )
                      : 0;

            const baseSlug = value.name
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, '-')
                .replace(/(^-|-$)+/g, '');
            const randomStr = crypto.randomBytes(2).toString('hex');
            const generatedSlug = `${baseSlug}-${randomStr}`;

            const product = new Product({
                name: value.name,
                slug: generatedSlug,
                description: value.description,
                category: value.category,
                basePrice: value.basePrice,
                discountPrice: value.discountPrice || 0,
                discountPercentage: computedDiscountPct,
                images: imageUrls,
                colors: value.colors || [],
                sizes: value.sizes || [],
                addons: value.addons || [],
                leadTimeDays: value.leadTimeDays,
                stock: value.stock,
                inStock: value.inStock,
            });

            const savedProduct = await product.save();

            return res.status(201).json({
                success: true,
                message: 'Product launched successfully!',
                data: savedProduct,
            });
        } catch (err) {
            // Rollback orphan Cloudinary images if DB save failed
            if (uploadedPublicIds.length > 0) {
                await Promise.allSettled(
                    uploadedPublicIds.map((pid) => cloudinary.uploader.destroy(pid))
                );
            }
            return next(err);
        } finally {
            cleanupLocalFiles(uploadedFiles);
        }
    },

    // 2. GET ALL PRODUCTS (Paginated + Safe Search & Filter)
    async index(req, res, next) {
        try {
            const { search, category, sort, minPrice, maxPrice } = req.query;
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 12));

            const filter = { isActive: true };

            if (search && String(search).trim()) {
                filter.name = { $regex: escapeRegex(String(search).trim()), $options: 'i' };
            }

            if (category && /^[0-9a-fA-F]{24}$/.test(String(category))) {
                filter.category = category;
            }

            if (minPrice !== undefined || maxPrice !== undefined) {
                const priceFilter = {};
                if (minPrice !== undefined && minPrice !== '' && !Number.isNaN(Number(minPrice))) {
                    priceFilter.$gte = Number(minPrice);
                }
                if (maxPrice !== undefined && maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
                    priceFilter.$lte = Number(maxPrice);
                }
                if (Object.keys(priceFilter).length > 0) {
                    filter.basePrice = priceFilter;
                }
            }

            let sortOption = { createdAt: -1 };
            if (sort === 'price_low') sortOption = { basePrice: 1 };
            if (sort === 'price_high') sortOption = { basePrice: -1 };
            if (sort === 'top_rated') sortOption = { averageRating: -1 };

            const skip = (page - 1) * limit;

            const [products, totalProducts] = await Promise.all([
                Product.find(filter)
                    .populate('category', 'name slug')
                    .select('-__v')
                    .sort(sortOption)
                    .skip(skip)
                    .limit(limit),
                Product.countDocuments(filter),
            ]);

            return res.status(200).json({
                success: true,
                message: 'Products fetched successfully',
                data: products,
                meta: {
                    totalProducts,
                    currentPage: page,
                    totalPages: Math.ceil(totalProducts / limit),
                    limit,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. GET SINGLE PRODUCT
    async show(req, res, next) {
        try {
            const { slug } = req.params;

            const product = await Product.findOne({ slug, isActive: true })
                .populate('category', 'name slug')
                .select('-__v');

            if (!product) {
                return next(
                    CustomErrorHandler.notFound('Product not found or currently unavailable!')
                );
            }

            return res.status(200).json({
                success: true,
                message: 'Product details fetched successfully',
                data: product,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. UPDATE PRODUCT (Admin — Stock + InStock Synced, Zero 422 Crash)
    async update(req, res, next) {
        try {
            const { id } = req.params;

            const updateSchema = Joi.object({
                name: Joi.string().trim().max(160),
                description: Joi.string().trim(),
                category: Joi.string().regex(/^[0-9a-fA-F]{24}$/),
                basePrice: Joi.number().min(1),
                discountPrice: Joi.number().min(0),
                discountPercentage: Joi.number().min(0).max(100),
                colors: Joi.array().items(Joi.string().trim()),
                sizes: Joi.array().items(
                    Joi.object({
                        sizeLabel: Joi.string().required(),
                        priceModifier: Joi.number().min(0).default(0),
                    })
                ),
                addons: Joi.array().items(
                    Joi.object({
                        addonName: Joi.string().required(),
                        extraPrice: Joi.number().min(0).default(0),
                    })
                ),
                leadTimeDays: Joi.number().min(1).max(30),
                stock: Joi.number().integer().min(0),
                inStock: Joi.boolean(),
                isActive: Joi.boolean(),
            });

            const { error, value } = updateSchema.validate(req.body);
            if (error) return next(error);

            if (value.stock !== undefined && value.inStock === undefined) {
                value.inStock = value.stock > 0;
            }

            const updatedProduct = await Product.findByIdAndUpdate(id, value, {
                returnDocument: 'after',
                runValidators: true,
            });

            if (!updatedProduct) {
                return next(CustomErrorHandler.notFound('Product not found!'));
            }

            return res.status(200).json({
                success: true,
                message: 'Product updated successfully',
                data: updatedProduct,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. SOFT DELETE PRODUCT (Orphan Cart/Order/Review Crash Prevention)
    async destroy(req, res, next) {
        try {
            const { id } = req.params;

            const product = await Product.findByIdAndUpdate(
                id,
                { $set: { isActive: false, inStock: false } },
                { returnDocument: 'after' }
            );

            if (!product) {
                return next(CustomErrorHandler.notFound('Product not found!'));
            }

            return res.status(200).json({
                success: true,
                message: 'Product archived from vault successfully',
                data: product,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default productController;