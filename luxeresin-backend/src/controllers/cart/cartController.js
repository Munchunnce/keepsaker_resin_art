import mongoose from 'mongoose';
import { Cart, Product } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import Joi from 'joi';
import { reconcilePendingOnlineOrders } from '../payment/paymentController.js';

// Sizes, Addons & Stock include kiya hai taaki Cart.jsx & Checkout.jsx exact price aur live stock dikhayein
const CART_PRODUCT_FIELDS =
    'name images basePrice discountPrice slug sizes addons stock inStock isActive';

const getTotalProductQtyInCart = (cartItems = [], productId) => {
    const targetId = String(productId);
    return cartItems.reduce((sum, item) => {
        const pid = item?.product?._id ? String(item.product._id) : String(item?.product || '');
        return pid === targetId ? sum + Math.max(0, Number(item.quantity || 0)) : sum;
    }, 0);
};

const cartController = {
    // 1. ADD ITEM TO CART (Combined Variant Stock Cap Protected)
    async addItem(req, res, next) {
        const cartSchema = Joi.object({
            productId: Joi.string()
                .regex(/^[0-9a-fA-F]{24}$/)
                .required(),
            quantity: Joi.number().integer().min(1).max(20).default(1),
            selectedSize: Joi.string().default('Standard'),
            selectedColor: Joi.string().default('Default'),
            selectedAddons: Joi.array().items(Joi.string()).default([]),
        });

        const { error, value } = cartSchema.validate(req.body);
        if (error) return next(error);

        try {
            const product = await Product.findById(value.productId)
                .select('name isActive inStock stock')
                .lean();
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

            const sortedAddons = [...value.selectedAddons].sort();

            let cart = await Cart.findOne({ user: req.user._id });

            // Existing bag quantity + new quantity live stock se zyada nahi honi chahiye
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

                return res.status(400).json({
                    success: false,
                    code: 'INSUFFICIENT_STOCK',
                    availableStock,
                    message: msg,
                });
            }

            if (!cart) {
                cart = new Cart({
                    user: req.user._id,
                    items: [
                        {
                            product: value.productId,
                            quantity: value.quantity,
                            selectedSize: value.selectedSize,
                            selectedColor: value.selectedColor,
                            selectedAddons: sortedAddons,
                        },
                    ],
                });
            } else {
                const existingItemIndex = cart.items.findIndex(
                    (item) =>
                        item.product.toString() === value.productId &&
                        item.selectedSize === value.selectedSize &&
                        item.selectedColor === value.selectedColor &&
                        JSON.stringify([...(item.selectedAddons || [])].sort()) ===
                            JSON.stringify(sortedAddons)
                );

                if (existingItemIndex > -1) {
                    cart.items[existingItemIndex].quantity += value.quantity;
                } else {
                    cart.items.push({
                        product: value.productId,
                        quantity: value.quantity,
                        selectedSize: value.selectedSize,
                        selectedColor: value.selectedColor,
                        selectedAddons: sortedAddons,
                    });
                }
            }

            const savedCart = await cart.save();
            const populatedCart = await Cart.findById(savedCart._id).populate({
                path: 'items.product',
                select: CART_PRODUCT_FIELDS,
            });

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

            const cart = await Cart.findOne({ user: req.user._id }).populate({
                path: 'items.product',
                select: CART_PRODUCT_FIELDS,
            });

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

    // 3. UPDATE QUANTITY (Anti-Negative Hack + Live Stock Cap on Increase)
    async updateQuantity(req, res, next) {
        try {
            const { itemId } = req.params;
            const { action } = req.body;

            if (!mongoose.Types.ObjectId.isValid(itemId)) {
                return next(CustomErrorHandler.badRequest('Invalid cart item ID format.'));
            }

            const cart = await Cart.findOne({ user: req.user._id });
            if (!cart) return next(CustomErrorHandler.notFound('Cart not found'));

            const itemIndex = cart.items.findIndex((i) => i._id.toString() === itemId);
            if (itemIndex === -1) return next(CustomErrorHandler.notFound('Item not found in cart'));

            if (action === 'increase') {
                const targetProductId = cart.items[itemIndex].product;
                const product = await Product.findById(targetProductId)
                    .select('name isActive inStock stock')
                    .lean();

                const availableStock = Math.max(0, Number(product?.stock ?? 0));
                if (!product || !product.isActive || !product.inStock || availableStock <= 0) {
                    return res.status(400).json({
                        success: false,
                        code: 'OUT_OF_STOCK',
                        availableStock: 0,
                        message: `Sorry, "${product?.name || 'this item'}" is currently out of stock.`,
                    });
                }

                const totalQtyForProduct = getTotalProductQtyInCart(cart.items, targetProductId);
                if (totalQtyForProduct + 1 > availableStock) {
                    return res.status(400).json({
                        success: false,
                        code: 'INSUFFICIENT_STOCK',
                        availableStock,
                        message: `Only ${availableStock} unit(s) of "${product.name}" available in stock.`,
                    });
                }

                cart.items[itemIndex].quantity += 1;
            } else if (action === 'decrease') {
                if (cart.items[itemIndex].quantity > 1) {
                    cart.items[itemIndex].quantity -= 1;
                } else {
                    cart.items.splice(itemIndex, 1);
                }
            } else {
                return res
                    .status(400)
                    .json({ success: false, message: 'Invalid action. Use increase or decrease.' });
            }

            const savedCart = await cart.save();
            const populatedCart = await Cart.findById(savedCart._id).populate({
                path: 'items.product',
                select: CART_PRODUCT_FIELDS,
            });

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
            ).populate({
                path: 'items.product',
                select: CART_PRODUCT_FIELDS,
            });

            return res.status(200).json({
                success: true,
                message: 'Item removed from cart',
                data: cart || { items: [] },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. 1-CLICK STOCK SYNC (Checkout Inventory Popup se over-limit qty clamp & sold-out remove karta hai)
    async syncCartStock(req, res, next) {
        try {
            const cart = await Cart.findOne({ user: req.user._id });
            if (!cart || cart.items.length === 0) {
                return res.status(200).json({
                    success: true,
                    message: 'Your bag is already synced.',
                    data: { items: [] },
                    adjustedItems: [],
                    removedItems: [],
                });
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
                if (requestedQty > remaining) {
                    item.quantity = remaining;
                    adjustedItems.push({
                        productId: pid,
                        name: prod.name,
                        fromQty: requestedQty,
                        toQty: remaining,
                    });
                    remainingStockMap.set(pid, 0);
                    nextItems.push(item);
                } else {
                    remainingStockMap.set(pid, remaining - requestedQty);
                    nextItems.push(item);
                }
            }

            cart.items = nextItems;
            const savedCart = await cart.save();
            const populatedCart = await Cart.findById(savedCart._id).populate({
                path: 'items.product',
                select: CART_PRODUCT_FIELDS,
            });

            return res.status(200).json({
                success: true,
                message: 'Your bag has been synced with live vault availability.',
                data: populatedCart,
                adjustedItems,
                removedItems,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default cartController;