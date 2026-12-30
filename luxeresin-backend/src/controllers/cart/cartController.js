import mongoose from 'mongoose';
import { Cart, Product } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import Joi from 'joi';
import { reconcilePendingOnlineOrders } from '../payment/paymentController.js';

// Sizes, Addons & Stock include kiya hai taaki Cart.jsx & Checkout.jsx exact price aur live stock dikhayein
const CART_PRODUCT_FIELDS =
    'name images basePrice discountPrice slug sizes addons stock inStock isActive';

const MAX_ITEM_QTY = 20;
const MAX_CART_LINES = 50;
const MAX_CONCURRENCY_RETRIES = 2;

const getTotalProductQtyInCart = (cartItems = [], productId) => {
    const targetId = String(productId);
    return cartItems.reduce((sum, item) => {
        const pid = item?.product?._id ? String(item.product._id) : String(item?.product || '');
        return pid === targetId ? sum + Math.max(0, Number(item.quantity || 0)) : sum;
    }, 0);
};

const normalizeAddons = (addons = []) =>
    [...new Set((Array.isArray(addons) ? addons : []).map((a) => String(a || '').trim()).filter(Boolean))].sort();

const isRetryableCartWriteError = (err) =>
    err?.name === 'VersionError' || err?.code === 11000;

const cartController = {
    // 1. ADD ITEM TO CART (Combined Variant Stock Cap + Input Hardening + Concurrency Retry)
    async addItem(req, res, next) {
        const cartSchema = Joi.object({
            productId: Joi.string()
                .regex(/^[0-9a-fA-F]{24}$/)
                .required(),
            quantity: Joi.number().integer().min(1).max(MAX_ITEM_QTY).default(1),
            selectedSize: Joi.string().trim().max(60).allow('', null).default('Standard'),
            selectedColor: Joi.string().trim().max(60).allow('', null).default('Default'),
            selectedAddons: Joi.array()
                .items(Joi.string().trim().max(80))
                .max(15)
                .default([]),
        });

        const { error, value } = cartSchema.validate(req.body, { stripUnknown: true });
        if (error) return next(error);

        try {
            const product = await Product.findById(value.productId)
                .select('name isActive inStock stock')
                .lean()
                .maxTimeMS(3000);
            if (!product) {
                return next(CustomErrorHandler.notFound('Product not found!'));
            }

            const availableStock = Math.max(0, Number(product.stock ?? 0));
            if (!product.isActive || !product.inStock || availableStock <= 0) {
                return res.status(400).json({
                    success: false,
                    code: 'OUT_OF_STOCK',
                    availableStock: 0,
                    message: 'Sorry, this product is currently out of stock or unavailable.',
                });
            }

            const sortedAddons = normalizeAddons(value.selectedAddons);
            const normalizedSize = value.selectedSize || 'Standard';
            const normalizedColor = value.selectedColor || 'Default';

            const executeAdd = async (attempt = 0) => {
                let cart = await Cart.findOne({ user: req.user._id });

                const existingQtyForProduct = cart
                    ? getTotalProductQtyInCart(cart.items, value.productId)
                    : 0;
                const requestedTotal = existingQtyForProduct + value.quantity;

                if (requestedTotal > availableStock) {
                    const remainingCanAdd = Math.max(0, availableStock - existingQtyForProduct);
                    const msg =
                        existingQtyForProduct > 0
                            ? remainingCanAdd === 0
                                ? `You already have all ${availableStock} available unit(s) of "${product.name}" in your bag.`
                                : `Only ${availableStock} unit(s) of "${product.name}" in stock (you already have ${existingQtyForProduct} in your bag).`
                            : `Only ${availableStock} unit(s) of "${product.name}" available in stock.`;

                    return {
                        errorResponse: {
                            status: 400,
                            body: {
                                success: false,
                                code: 'INSUFFICIENT_STOCK',
                                availableStock,
                                message: msg,
                            },
                        },
                    };
                }

                if (!cart) {
                    cart = new Cart({
                        user: req.user._id,
                        items: [
                            {
                                product: value.productId,
                                quantity: value.quantity,
                                selectedSize: normalizedSize,
                                selectedColor: normalizedColor,
                                selectedAddons: sortedAddons,
                            },
                        ],
                    });
                } else {
                    const existingItemIndex = cart.items.findIndex(
                        (item) =>
                            item.product.toString() === value.productId &&
                            item.selectedSize === normalizedSize &&
                            item.selectedColor === normalizedColor &&
                            JSON.stringify(normalizeAddons(item.selectedAddons)) ===
                                JSON.stringify(sortedAddons)
                    );

                    if (existingItemIndex > -1) {
                        const nextLineQty = cart.items[existingItemIndex].quantity + value.quantity;
                        if (nextLineQty > MAX_ITEM_QTY) {
                            return {
                                errorResponse: {
                                    status: 400,
                                    body: {
                                        success: false,
                                        message: `Maximum ${MAX_ITEM_QTY} units allowed per artifact configuration.`,
                                    },
                                },
                            };
                        }
                        cart.items[existingItemIndex].quantity = nextLineQty;
                    } else {
                        if (cart.items.length >= MAX_CART_LINES) {
                            return {
                                errorResponse: {
                                    status: 400,
                                    body: {
                                        success: false,
                                        message: `Your vault bag can hold up to ${MAX_CART_LINES} items at a time.`,
                                    },
                                },
                            };
                        }
                        cart.items.push({
                            product: value.productId,
                            quantity: value.quantity,
                            selectedSize: normalizedSize,
                            selectedColor: normalizedColor,
                            selectedAddons: sortedAddons,
                        });
                    }
                }

                try {
                    const savedCart = await cart.save();
                    return { savedCart };
                } catch (saveErr) {
                    if (isRetryableCartWriteError(saveErr) && attempt < MAX_CONCURRENCY_RETRIES) {
                        return executeAdd(attempt + 1);
                    }
                    throw saveErr;
                }
            };

            const outcome = await executeAdd(0);
            if (outcome.errorResponse) {
                return res.status(outcome.errorResponse.status).json(outcome.errorResponse.body);
            }

            const populatedCart = await Cart.findById(outcome.savedCart._id)
                .populate({
                    path: 'items.product',
                    select: CART_PRODUCT_FIELDS,
                })
                .maxTimeMS(3000);

            return res.status(200).json({
                success: true,
                message: 'Item added to cart magically!',
                data: populatedCart,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. GET CART (Secure Read + Tab-Close Auto-Reconcile)
    async getCart(req, res, next) {
        try {
            await reconcilePendingOnlineOrders({
                userId: req.user._id,
                io: req.app.get('io'),
            });

            const cart = await Cart.findOne({ user: req.user._id })
                .populate({
                    path: 'items.product',
                    select: CART_PRODUCT_FIELDS,
                })
                .maxTimeMS(3000);

            if (!cart) {
                return res.status(200).json({ success: true, data: { items: [] } });
            }

            return res.status(200).json({
                success: true,
                message: 'Cart fetched successfully',
                data: cart,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. UPDATE QUANTITY (Anti-Negative Hack + Live Stock Cap + Concurrency Retry)
    async updateQuantity(req, res, next) {
        try {
            const { itemId } = req.params;
            const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';

            if (!mongoose.Types.ObjectId.isValid(itemId)) {
                return next(CustomErrorHandler.badRequest('Invalid cart item ID format.'));
            }

            if (action !== 'increase' && action !== 'decrease') {
                return res
                    .status(400)
                    .json({ success: false, message: 'Invalid action. Use increase or decrease.' });
            }

            const executeUpdate = async (attempt = 0) => {
                const cart = await Cart.findOne({ user: req.user._id });
                if (!cart) {
                    return { error: CustomErrorHandler.notFound('Cart not found') };
                }

                const itemIndex = cart.items.findIndex((i) => i._id.toString() === itemId);
                if (itemIndex === -1) {
                    return { error: CustomErrorHandler.notFound('Item not found in cart') };
                }

                if (action === 'increase') {
                    if (cart.items[itemIndex].quantity >= MAX_ITEM_QTY) {
                        return {
                            errorResponse: {
                                status: 400,
                                body: {
                                    success: false,
                                    message: `Maximum ${MAX_ITEM_QTY} units allowed per artifact configuration.`,
                                },
                            },
                        };
                    }

                    const targetProductId = cart.items[itemIndex].product;
                    const product = await Product.findById(targetProductId)
                        .select('name isActive inStock stock')
                        .lean()
                        .maxTimeMS(3000);

                    const availableStock = Math.max(0, Number(product?.stock ?? 0));
                    if (!product || !product.isActive || !product.inStock || availableStock <= 0) {
                        return {
                            errorResponse: {
                                status: 400,
                                body: {
                                    success: false,
                                    code: 'OUT_OF_STOCK',
                                    availableStock: 0,
                                    message: `Sorry, "${product?.name || 'this item'}" is currently out of stock.`,
                                },
                            },
                        };
                    }

                    const totalQtyForProduct = getTotalProductQtyInCart(cart.items, targetProductId);
                    if (totalQtyForProduct + 1 > availableStock) {
                        return {
                            errorResponse: {
                                status: 400,
                                body: {
                                    success: false,
                                    code: 'INSUFFICIENT_STOCK',
                                    availableStock,
                                    message: `Only ${availableStock} unit(s) of "${product.name}" available in stock.`,
                                },
                            },
                        };
                    }

                    cart.items[itemIndex].quantity += 1;
                } else {
                    if (cart.items[itemIndex].quantity > 1) {
                        cart.items[itemIndex].quantity -= 1;
                    } else {
                        cart.items.splice(itemIndex, 1);
                    }
                }

                try {
                    const savedCart = await cart.save();
                    return { savedCart };
                } catch (saveErr) {
                    if (isRetryableCartWriteError(saveErr) && attempt < MAX_CONCURRENCY_RETRIES) {
                        return executeUpdate(attempt + 1);
                    }
                    throw saveErr;
                }
            };

            const outcome = await executeUpdate(0);
            if (outcome.error) return next(outcome.error);
            if (outcome.errorResponse) {
                return res.status(outcome.errorResponse.status).json(outcome.errorResponse.body);
            }

            const populatedCart = await Cart.findById(outcome.savedCart._id)
                .populate({
                    path: 'items.product',
                    select: CART_PRODUCT_FIELDS,
                })
                .maxTimeMS(3000);

            return res.status(200).json({
                success: true,
                message: 'Cart updated',
                data: populatedCart,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. REMOVE ITEM COMPLETELY (Atomic $pull)
    async removeItem(req, res, next) {
        try {
            const { itemId } = req.params;
            if (!mongoose.Types.ObjectId.isValid(itemId)) {
                return next(CustomErrorHandler.badRequest('Invalid cart item ID format.'));
            }

            const cart = await Cart.findOneAndUpdate(
                { user: req.user._id },
                { $pull: { items: { _id: itemId } } },
                { returnDocument: 'after' }
            )
                .populate({
                    path: 'items.product',
                    select: CART_PRODUCT_FIELDS,
                })
                .maxTimeMS(3000);

            return res.status(200).json({
                success: true,
                message: 'Item removed from cart',
                data: cart || { items: [] },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. 1-CLICK STOCK SYNC (Over-limit qty clamp & sold-out remove + Concurrency Retry)
    async syncCartStock(req, res, next) {
        try {
            const executeSync = async (attempt = 0) => {
                const cart = await Cart.findOne({ user: req.user._id });
                if (!cart || cart.items.length === 0) {
                    return {
                        empty: true,
                        adjustedItems: [],
                        removedItems: [],
                    };
                }

                const productIds = [...new Set(cart.items.map((it) => String(it.product)))];
                const products = await Product.find({ _id: { $in: productIds } })
                    .select('name isActive inStock stock')
                    .lean()
                    .maxTimeMS(3000);

                const productMap = new Map(products.map((p) => [String(p._id), p]));
                const remainingStockMap = new Map(
                    products.map((p) => [
                        String(p._id),
                        p.isActive && p.inStock ? Math.max(0, Number(p.stock ?? 0)) : 0,
                    ])
                );

                const nextItems = [];
                const adjustedItems = [];
                const removedItems = [];

                for (const item of cart.items) {
                    const pid = String(item.product);
                    const prod = productMap.get(pid);
                    const remaining = remainingStockMap.get(pid) ?? 0;

                    if (!prod || remaining <= 0) {
                        removedItems.push({
                            productId: pid,
                            name: prod?.name || 'Artifact',
                        });
                        continue;
                    }

                    const requestedQty = Math.max(1, Math.floor(Number(item.quantity || 1)));
                    const allowedQty = Math.min(remaining, MAX_ITEM_QTY);

                    if (requestedQty > allowedQty) {
                        item.quantity = allowedQty;
                        adjustedItems.push({
                            productId: pid,
                            name: prod.name,
                            fromQty: requestedQty,
                            toQty: allowedQty,
                        });
                        remainingStockMap.set(pid, Math.max(0, remaining - allowedQty));
                        nextItems.push(item);
                    } else {
                        remainingStockMap.set(pid, remaining - requestedQty);
                        nextItems.push(item);
                    }
                }

                cart.items = nextItems;

                try {
                    const savedCart = await cart.save();
                    return { savedCart, adjustedItems, removedItems };
                } catch (saveErr) {
                    if (isRetryableCartWriteError(saveErr) && attempt < MAX_CONCURRENCY_RETRIES) {
                        return executeSync(attempt + 1);
                    }
                    throw saveErr;
                }
            };

            const outcome = await executeSync(0);
            if (outcome.empty) {
                return res.status(200).json({
                    success: true,
                    message: 'Your bag is already synced.',
                    data: { items: [] },
                    adjustedItems: [],
                    removedItems: [],
                });
            }

            const populatedCart = await Cart.findById(outcome.savedCart._id)
                .populate({
                    path: 'items.product',
                    select: CART_PRODUCT_FIELDS,
                })
                .maxTimeMS(3000);

            return res.status(200).json({
                success: true,
                message: 'Your bag has been synced with live vault availability.',
                data: populatedCart,
                adjustedItems: outcome.adjustedItems,
                removedItems: outcome.removedItems,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default cartController;