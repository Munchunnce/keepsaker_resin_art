import mongoose from 'mongoose';
import { Cart, Product } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import Joi from 'joi';
import { reconcilePendingOnlineOrders } from '../payment/paymentController.js';

// Sizes & Addons include karna zaroori hai taaki Cart.jsx & Checkout.jsx exact price dikhayein
const CART_PRODUCT_FIELDS =
    'name images basePrice discountPrice slug sizes addons inStock isActive';

const cartController = {
    // 1. ADD ITEM TO CART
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
            const product = await Product.findById(value.productId);
            if (!product) {
                return next(CustomErrorHandler.notFound('Product not found!'));
            }
            if (!product.isActive || !product.inStock) {
                return res.status(400).json({
                    success: false,
                    message: 'Sorry, this product is currently out of stock or unavailable.',
                });
            }

            const sortedAddons = [...value.selectedAddons].sort();

            let cart = await Cart.findOne({ user: req.user._id });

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

    // 3. UPDATE QUANTITY (Anti-Negative Hack)
    async updateQuantity(req, res, next) {
        try {
            const { itemId } = req.params;
            const { action } = req.body;

            const cart = await Cart.findOne({ user: req.user._id });
            if (!cart) return next(CustomErrorHandler.notFound('Cart not found'));

            const itemIndex = cart.items.findIndex((i) => i._id.toString() === itemId);
            if (itemIndex === -1) return next(CustomErrorHandler.notFound('Item not found in cart'));

            if (action === 'increase') {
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
};

export default cartController;