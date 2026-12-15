import crypto from 'crypto';
import mongoose from 'mongoose';
import Joi from 'joi';
import { Wishlist, Product } from '../../models/index.js';
import { WISHLIST_COLLECTION_TAGS } from '../../models/Wishlist.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

const MAX_WISHLIST_ITEMS = 50;
const SHARE_TOKEN_REGEX = /^[a-f0-9]{32}$/i;

const PRODUCT_PUBLIC_FIELDS =
    'name slug description images basePrice discountPrice discountPercentage colors sizes addons stock inStock isActive averageRating totalReviews leadTimeDays';

const sanitizePlainText = (value = '', maxLen = 140) =>
    String(value)
        .replace(/<[^>]*>/g, '')
        .replace(/[\r\n\t]+/g, ' ')
        .trim()
        .slice(0, maxLen);

const getEffectivePrice = (product) => {
    const base = Math.max(0, Number(product?.basePrice || 0));
    const disc = Math.max(0, Number(product?.discountPrice || 0));
    return disc > 0 && disc < base ? disc : base;
};

// Concurrency-safe getOrCreate (parallel first-clicks par E11000 duplicate crash rokta hai)
const getOrCreateWishlist = async (userId) => {
    let doc = await Wishlist.findOne({ user: userId });
    if (doc) return doc;

    try {
        doc = await Wishlist.create({ user: userId, items: [] });
        return doc;
    } catch (err) {
        if (err?.code === 11000) {
            return Wishlist.findOne({ user: userId });
        }
        throw err;
    }
};

const loadPopulatedWishlist = async (userId) => {
    const doc = await Wishlist.findOne({ user: userId })
        .populate({
            path: 'items.product',
            select: PRODUCT_PUBLIC_FIELDS,
        })
        .lean()
        .maxTimeMS(4000);

    return formatWishlistPayload(doc);
};

// Enriches saved items with live Price-Drop Radar & Back-in-Stock alerts
const formatWishlistPayload = (wishlistDoc, { publicMode = false } = {}) => {
    const rawItems = Array.isArray(wishlistDoc?.items) ? wishlistDoc.items : [];

    const items = [];
    const tagCounts = WISHLIST_COLLECTION_TAGS.reduce((acc, tag) => {
        acc[tag] = 0;
        return acc;
    }, {});

    let totalValue = 0;
    let totalSavingsFromDrops = 0;
    let priceDropsCount = 0;
    let backInStockCount = 0;

    for (const entry of rawItems) {
        const product = entry?.product;
        // Deleted ya inactive products ko gracefully skip karein
        if (!product || !product._id || product.isActive === false) continue;

        const currentPrice = getEffectivePrice(product);
        const priceAtAdded = Math.max(0, Number(entry.priceAtAdded ?? currentPrice));
        const priceDropAmount = Math.max(0, Math.round(priceAtAdded - currentPrice));
        const priceDropPercent =
            priceDropAmount > 0 && priceAtAdded > 0
                ? Math.round((priceDropAmount / priceAtAdded) * 100)
                : 0;
        const isBackInStock = Boolean(entry.inStockAtAdded === false && product.inStock === true);

        const tag = WISHLIST_COLLECTION_TAGS.includes(entry.collectionTag)
            ? entry.collectionTag
            : 'Favorites';

        tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        totalValue += currentPrice;

        if (priceDropAmount > 0) {
            priceDropsCount += 1;
            totalSavingsFromDrops += priceDropAmount;
        }
        if (isBackInStock) {
            backInStockCount += 1;
        }

        items.push({
            productId: String(product._id),
            product: {
                _id: product._id,
                name: product.name,
                slug: product.slug,
                description: product.description,
                images: Array.isArray(product.images) ? product.images : [],
                basePrice: Number(product.basePrice || 0),
                discountPrice: Number(product.discountPrice || 0),
                discountPercentage: Number(product.discountPercentage || 0),
                colors: Array.isArray(product.colors) ? product.colors : [],
                sizes: Array.isArray(product.sizes) ? product.sizes : [],
                addons: Array.isArray(product.addons) ? product.addons : [],
                stock: Number(product.stock ?? 0),
                inStock: Boolean(product.inStock),
                averageRating: Number(product.averageRating || 0),
                totalReviews: Number(product.totalReviews || 0),
                leadTimeDays: Number(product.leadTimeDays || 5),
            },
            currentPrice,
            priceAtAdded,
            priceDropAmount,
            priceDropPercent,
            isBackInStock,
            collectionTag: tag,
            note: publicMode ? entry.note || '' : entry.note || '',
            addedAt: entry.addedAt || wishlistDoc?.createdAt || null,
        });
    }

    const summary = {
        totalItems: items.length,
        maxItems: MAX_WISHLIST_ITEMS,
        totalValue: Math.round(totalValue),
        totalSavingsFromDrops: Math.round(totalSavingsFromDrops),
        priceDropsCount,
        backInStockCount,
        tagCounts,
    };

    if (publicMode) {
        return {
            shareTitle: wishlistDoc?.shareTitle || 'Curated Resin Art Vault',
            shareViewCount: Number(wishlistDoc?.shareViewCount || 0),
            items,
            summary,
        };
    }

    return {
        items,
        itemIds: items.map((i) => i.productId),
        summary,
        share: {
            isShareEnabled: Boolean(wishlistDoc?.isShareEnabled && wishlistDoc?.shareToken),
            shareToken: wishlistDoc?.isShareEnabled ? wishlistDoc?.shareToken || null : null,
            shareTitle: wishlistDoc?.shareTitle || 'My Curated Resin Art Vault',
            shareViewCount: Number(wishlistDoc?.shareViewCount || 0),
            shareCreatedAt: wishlistDoc?.shareCreatedAt || null,
        },
        availableTags: WISHLIST_COLLECTION_TAGS,
    };
};

// Multi-Device Private Socket Sync (Sirf usi user ke logged-in devices update honge)
const emitPrivateWishlistSync = (req, userId, payload) => {
    try {
        const io = req.app?.get('io');
        if (io && userId) {
            io.to(`user_${String(userId)}`).emit('wishlist-updated', payload);
        }
    } catch (err) {
        console.error('⚠️ Wishlist socket sync skipped:', err.message);
    }
};

// --- STRICT JOI SCHEMAS ---
const toggleSchema = Joi.object({
    productId: Joi.string()
        .trim()
        .pattern(/^[a-fA-F0-9]{24}$/)
        .required()
        .messages({ 'string.pattern.base': 'Invalid product ID format.' }),
    collectionTag: Joi.string()
        .valid(...WISHLIST_COLLECTION_TAGS)
        .default('Favorites'),
    note: Joi.string().trim().max(140).allow('', null).optional(),
});

const syncGuestSchema = Joi.object({
    productIds: Joi.array()
        .items(Joi.string().trim().pattern(/^[a-fA-F0-9]{24}$/))
        .max(MAX_WISHLIST_ITEMS)
        .required(),
});

const updateItemMetaSchema = Joi.object({
    collectionTag: Joi.string()
        .valid(...WISHLIST_COLLECTION_TAGS)
        .optional(),
    note: Joi.string().trim().max(140).allow('').optional(),
}).min(1);

const manageShareSchema = Joi.object({
    action: Joi.string().valid('enable', 'disable', 'regenerate').required(),
    shareTitle: Joi.string().trim().min(2).max(80).optional(),
});

const wishlistController = {
    // 1. GET MY COLLECTOR'S VAULT (GET /api/wishlist)
    async getMyWishlist(req, res, next) {
        try {
            const payload = await loadPopulatedWishlist(req.user._id);
            return res.status(200).json({
                success: true,
                data: payload,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. TOGGLE HEART / SAVE OR REMOVE ITEM (POST /api/wishlist/toggle)
    async toggleItem(req, res, next) {
        try {
            const { error, value } = toggleSchema.validate(req.body || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const { productId, collectionTag } = value;
            const cleanNote = value.note ? sanitizePlainText(value.note, 140) : '';

            const wishlist = await getOrCreateWishlist(req.user._id);
            const existingIndex = wishlist.items.findIndex(
                (it) => String(it.product) === productId
            );

            let action = 'added';

            if (existingIndex !== -1) {
                // Remove from vault
                wishlist.items.splice(existingIndex, 1);
                action = 'removed';
                await wishlist.save();
            } else {
                // Anti-DoS Cap check
                if (wishlist.items.length >= MAX_WISHLIST_ITEMS) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Your Collector's Vault can hold up to ${MAX_WISHLIST_ITEMS} artifacts. Remove one to save a new piece.`
                        )
                    );
                }

                // Verify genuine active product in DB
                const product = await Product.findOne({ _id: productId, isActive: true })
                    .select('basePrice discountPrice inStock')
                    .lean()
                    .maxTimeMS(3000);

                if (!product) {
                    return next(
                        CustomErrorHandler.notFound('This artifact is no longer available.')
                    );
                }

                wishlist.items.unshift({
                    product: product._id,
                    priceAtAdded: getEffectivePrice(product),
                    inStockAtAdded: Boolean(product.inStock),
                    collectionTag,
                    note: cleanNote,
                    addedAt: new Date(),
                });

                await wishlist.save();
            }

            const payload = await loadPopulatedWishlist(req.user._id);
            emitPrivateWishlistSync(req, req.user._id, payload);

            return res.status(200).json({
                success: true,
                action,
                message:
                    action === 'added'
                        ? "Saved to your Collector's Vault ♥"
                        : "Removed from your Collector's Vault",
                data: payload,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. GUEST-TO-USER AUTO-MERGE ON LOGIN (POST /api/wishlist/sync)
    async syncGuestItems(req, res, next) {
        try {
            const { error, value } = syncGuestSchema.validate(req.body || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const uniqueIds = [...new Set(value.productIds)];
            if (uniqueIds.length === 0) {
                const payload = await loadPopulatedWishlist(req.user._id);
                return res.status(200).json({ success: true, mergedCount: 0, data: payload });
            }

            const wishlist = await getOrCreateWishlist(req.user._id);
            const existingSet = new Set(wishlist.items.map((it) => String(it.product)));

            const slotsLeft = Math.max(0, MAX_WISHLIST_ITEMS - wishlist.items.length);
            const candidateIds = uniqueIds
                .filter((id) => !existingSet.has(id))
                .slice(0, slotsLeft);

            let mergedCount = 0;

            if (candidateIds.length > 0) {
                // Single $in batch query (Zero N+1)
                const validProducts = await Product.find({
                    _id: { $in: candidateIds },
                    isActive: true,
                })
                    .select('_id basePrice discountPrice inStock')
                    .lean()
                    .maxTimeMS(3500);

                const productMap = new Map(validProducts.map((p) => [String(p._id), p]));

                for (const pid of candidateIds) {
                    const product = productMap.get(pid);
                    if (!product) continue;

                    wishlist.items.unshift({
                        product: product._id,
                        priceAtAdded: getEffectivePrice(product),
                        inStockAtAdded: Boolean(product.inStock),
                        collectionTag: 'Favorites',
                        note: '',
                        addedAt: new Date(),
                    });
                    mergedCount += 1;
                }

                if (mergedCount > 0) {
                    await wishlist.save();
                }
            }

            const payload = await loadPopulatedWishlist(req.user._id);
            if (mergedCount > 0) {
                emitPrivateWishlistSync(req, req.user._id, payload);
            }

            return res.status(200).json({
                success: true,
                mergedCount,
                message:
                    mergedCount > 0
                        ? `${mergedCount} saved artifact(s) synced to your Collector's Vault ✨`
                        : "Collector's Vault synced.",
                data: payload,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. UPDATE COLLECTION TAG OR GIFT NOTE (PATCH /api/wishlist/items/:productId)
    async updateItemMeta(req, res, next) {
        try {
            const { productId } = req.params;
            if (!mongoose.Types.ObjectId.isValid(productId)) {
                return next(CustomErrorHandler.badRequest('Invalid product ID format.'));
            }

            const { error, value } = updateItemMetaSchema.validate(req.body || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const setUpdate = {};
            if (value.collectionTag !== undefined) {
                setUpdate['items.$.collectionTag'] = value.collectionTag;
            }
            if (value.note !== undefined) {
                setUpdate['items.$.note'] = sanitizePlainText(value.note, 140);
            }

            const updated = await Wishlist.findOneAndUpdate(
                { user: req.user._id, 'items.product': productId },
                { $set: setUpdate },
                { returnDocument: 'after' }
            )
                .select('_id')
                .lean()
                .maxTimeMS(3000);

            if (!updated) {
                return next(
                    CustomErrorHandler.notFound("Artifact not found in your Collector's Vault.")
                );
            }

            const payload = await loadPopulatedWishlist(req.user._id);
            emitPrivateWishlistSync(req, req.user._id, payload);

            return res.status(200).json({
                success: true,
                message: 'Vault note & collection updated ✨',
                data: payload,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. CLEAR ENTIRE VAULT (DELETE /api/wishlist/clear)
    async clearWishlist(req, res, next) {
        try {
            await Wishlist.updateOne({ user: req.user._id }, { $set: { items: [] } });
            const payload = await loadPopulatedWishlist(req.user._id);
            emitPrivateWishlistSync(req, req.user._id, payload);

            return res.status(200).json({
                success: true,
                message: "Collector's Vault cleared.",
                data: payload,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 6. ENABLE / DISABLE / REGENERATE CRYPTOGRAPHIC GIFT-HINT SHARE LINK (PATCH /api/wishlist/share)
    async manageShareLink(req, res, next) {
        try {
            const { error, value } = manageShareSchema.validate(req.body || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const wishlist = await getOrCreateWishlist(req.user._id);
            const cleanTitle = value.shareTitle
                ? sanitizePlainText(value.shareTitle, 80)
                : wishlist.shareTitle || 'My Curated Resin Art Vault';

            if (value.action === 'disable') {
                // Token permanently unset — purana shared link turant dead ho jayega
                await Wishlist.updateOne(
                    { _id: wishlist._id },
                    {
                        $set: {
                            isShareEnabled: false,
                            shareTitle: cleanTitle,
                        },
                        $unset: { shareToken: '' },
                    }
                );
            } else {
                const needsNewToken = value.action === 'regenerate' || !wishlist.shareToken;
                const nextToken = needsNewToken
                    ? crypto.randomBytes(16).toString('hex')
                    : wishlist.shareToken;

                await Wishlist.updateOne(
                    { _id: wishlist._id },
                    {
                        $set: {
                            isShareEnabled: true,
                            shareToken: nextToken,
                            shareTitle: cleanTitle,
                            ...(needsNewToken
                                ? { shareCreatedAt: new Date(), shareViewCount: 0 }
                                : {}),
                        },
                    }
                );
            }

            const payload = await loadPopulatedWishlist(req.user._id);
            emitPrivateWishlistSync(req, req.user._id, payload);

            return res.status(200).json({
                success: true,
                message:
                    value.action === 'disable'
                        ? 'Public share link revoked & disabled 🔒'
                        : value.action === 'regenerate'
                        ? 'New private share link generated (old link expired) 🔑'
                        : 'Shareable Gift-Hint Vault link activated ✨',
                data: payload,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 7. PUBLIC READ-ONLY SHARED VAULT (GET /api/wishlist/shared/:token — ZERO PII EXPOSED)
    async getSharedWishlist(req, res, next) {
        try {
            const rawToken = String(req.params.token || '').trim();
            if (!SHARE_TOKEN_REGEX.test(rawToken)) {
                return next(CustomErrorHandler.notFound('This shared vault link is invalid or expired.'));
            }

            const wishlistDoc = await Wishlist.findOne({
                shareToken: rawToken,
                isShareEnabled: true,
            })
                .populate('user', 'full_name')
                .populate({
                    path: 'items.product',
                    select: PRODUCT_PUBLIC_FIELDS,
                })
                .lean()
                .maxTimeMS(4000);

            if (!wishlistDoc) {
                return next(
                    CustomErrorHandler.notFound('This shared vault link is invalid or has been revoked.')
                );
            }

            // Non-blocking view counter increment
            Wishlist.updateOne({ _id: wishlistDoc._id }, { $inc: { shareViewCount: 1 } }).catch(
                () => {}
            );

            // ZERO PII: Sirf first name expose hoga — email, phone, address, userId kabhi nahi
            const firstName = String(wishlistDoc.user?.full_name || '')
                .trim()
                .split(/\s+/)[0] || 'A Collector';

            const formatted = formatWishlistPayload(wishlistDoc, { publicMode: true });

            return res.status(200).json({
                success: true,
                data: {
                    curatorName: firstName,
                    ...formatted,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 8. ADMIN DEMAND INTELLIGENCE (GET /api/admin/wishlist-insights — Top Most Wishlisted Artifacts)
    async getAdminWishlistInsights(req, res, next) {
        try {
            const topWishlisted = await Wishlist.aggregate([
                { $unwind: '$items' },
                {
                    $group: {
                        _id: '$items.product',
                        wishlistCount: { $sum: 1 },
                        latestSavedAt: { $max: '$items.addedAt' },
                    },
                },
                { $sort: { wishlistCount: -1, latestSavedAt: -1 } },
                { $limit: 10 },
                {
                    $lookup: {
                        from: 'products',
                        localField: '_id',
                        foreignField: '_id',
                        as: 'product',
                    },
                },
                { $unwind: '$product' },
                {
                    $project: {
                        _id: 0,
                        productId: '$_id',
                        name: '$product.name',
                        slug: '$product.slug',
                        image: { $arrayElemAt: ['$product.images', 0] },
                        basePrice: '$product.basePrice',
                        discountPrice: '$product.discountPrice',
                        inStock: '$product.inStock',
                        stock: '$product.stock',
                        wishlistCount: 1,
                        latestSavedAt: 1,
                    },
                },
            ]);

            return res.status(200).json({
                success: true,
                data: topWishlisted,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default wishlistController;