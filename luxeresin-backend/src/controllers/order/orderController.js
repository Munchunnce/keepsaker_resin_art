import mongoose from 'mongoose';
import Joi from 'joi';
import { Order, Cart, Product, Coupon } from '../../models/index.js';
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';

// Allowed Order State-Machine Transitions (Admin panel accidental rollback guard)
const ALLOWED_STATUS_TRANSITIONS = {
    PLACED: ['PLACED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    PROCESSING: ['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    SHIPPED: ['SHIPPED', 'DELIVERED'],
    DELIVERED: ['DELIVERED'],
    CANCELLED: ['CANCELLED'],
};

const dispatchEmailAsync = (mailOptions, label) => {
    sendEmail(mailOptions).catch((err) => {
        console.error(`❌ ${label} email failed:`, err.message);
    });
};

const emitOrderPrivateUpdate = (io, orderDoc, eventName = 'order-status-updated') => {
    if (!io || !orderDoc) return;
    const ownerId = orderDoc.user?._id?.toString() || orderDoc.user?.toString();
    io.to('admins_room').emit(eventName, orderDoc);
    if (ownerId && eventName === 'order-status-updated') {
        io.to(`user_${ownerId}`).emit(eventName, orderDoc);
    }
};

const orderController = {
    async placeOrder(req, res, next) {
        // 1. Strict Validation (COD, ONLINE & LUXERESIN_PAY)
        const checkoutSchema = Joi.object({
            shippingAddress: Joi.object({
                fullName: Joi.string().trim().required(),
                phone: Joi.string()
                    .regex(/^[0-9]{10}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Invalid phone number' }),
                pincode: Joi.string()
                    .regex(/^[0-9]{6}$/)
                    .required(),
                streetAddress: Joi.string().trim().required(),
                city: Joi.string().trim().required(),
                state: Joi.string().trim().required(),
            }).required(),
            paymentMethod: Joi.string().valid('COD', 'ONLINE', 'LUXERESIN_PAY').required(),
            couponCode: Joi.string().trim().uppercase().allow(null, '').optional(),
            utrNumber: Joi.string().trim().allow(null, '').optional(),
            walletPin: Joi.when('paymentMethod', {
                is: 'LUXERESIN_PAY',
                then: Joi.string()
                    .pattern(/^[0-9]{6}$/)
                    .required()
                    .messages({
                        'any.required': '6-digit LuxeResin Pay PIN is required.',
                        'string.pattern.base': 'LuxeResin Pay PIN must be exactly 6 numeric digits.',
                    }),
                otherwise: Joi.string().allow(null, '').optional(),
            }),
            idempotencyKey: Joi.string().trim().min(8).max(100).allow(null, '').optional(),
        });

        const { error, value } = checkoutSchema.validate(req.body);
        if (error) return next(error);

        try {
            // ==========================================================
            // BRANCH A: LUXERESIN PAY (ACID ATOMIC 1-TAP WALLET CHECKOUT)
            // ==========================================================
            if (value.paymentMethod === 'LUXERESIN_PAY') {
                const idempotencyKey =
                    value.idempotencyKey ||
                    req.headers['x-idempotency-key'] ||
                    `lrpay_order_${req.user._id}_${Date.now()}`;

                const existingOrder = await Order.findOne({
                    idempotencyKey,
                    user: req.user._id,
                });
                if (existingOrder) {
                    const currentWallet = await walletService.getOrCreateWallet(req.user._id);
                    return res.status(200).json({
                        success: true,
                        message: 'Order already placed via LuxeResin Pay.',
                        data: existingOrder,
                        walletBalanceInRupees: Number((currentWallet.balanceInPaise / 100).toFixed(2)),
                    });
                }

                // PIN verification hamesha ACID transaction se PEHLE
                await walletService.getOrCreateWallet(req.user._id);
                await walletService.verifyPin(req.user._id, value.walletPin);

                const session = await mongoose.startSession();
                let savedOrder = null;
                let updatedWallet = null;

                try {
                    await session.withTransaction(async () => {
                        const cart = await Cart.findOne({ user: req.user._id }).session(session);
                        if (!cart || cart.items.length === 0) {
                            throw CustomErrorHandler.badRequest('Your cart is empty!');
                        }

                        let itemsTotal = 0;
                        const orderItems = [];

                        for (const item of cart.items) {
                            const product = await Product.findById(item.product).session(session);

                            if (!product || !product.isActive || !product.inStock) {
                                throw CustomErrorHandler.badRequest(
                                    `Sorry, ${product ? product.name : 'an item'} is out of stock or unavailable.`
                                );
                            }

                            const basePrice = Number(product.basePrice) || 0;
                            const discountPrice = Number(product.discountPrice) || 0;
                            const itemBasePrice =
                                discountPrice > 0 && discountPrice < basePrice ? discountPrice : basePrice;

                            let extraSizePrice = 0;
                            let extraAddonsPrice = 0;

                            if (item.selectedSize && Array.isArray(product.sizes)) {
                                const sizeObj = product.sizes.find(
                                    (s) => s.sizeLabel === item.selectedSize
                                );
                                if (sizeObj) extraSizePrice = Number(sizeObj.priceModifier) || 0;
                            }

                            if (
                                Array.isArray(item.selectedAddons) &&
                                item.selectedAddons.length > 0 &&
                                Array.isArray(product.addons)
                            ) {
                                for (const addonEntry of item.selectedAddons) {
                                    const addonName =
                                        typeof addonEntry === 'string'
                                            ? addonEntry
                                            : addonEntry?.addonName;
                                    const addonObj = product.addons.find(
                                        (a) => a.addonName === addonName
                                    );
                                    if (addonObj) extraAddonsPrice += Number(addonObj.extraPrice) || 0;
                                }
                            }

                            const unitPrice = itemBasePrice + extraSizePrice + extraAddonsPrice;
                            const qty = Math.max(1, Number(item.quantity) || 1);
                            const itemFinalPrice = unitPrice * qty;
                            itemsTotal += itemFinalPrice;

                            orderItems.push({
                                productId: product._id,
                                name: product.name,
                                image: product.images?.[0] || '',
                                priceAtPurchase: unitPrice,
                                quantity: qty,
                                selectedSize: item.selectedSize,
                                selectedColor: item.selectedColor,
                                selectedAddons: item.selectedAddons,
                                itemFinalPrice,
                            });
                        }

                        let discountAmount = 0;
                        let appliedCouponCode = null;

                        if (value.couponCode) {
                            const coupon = await Coupon.findOne({ code: value.couponCode }).session(
                                session
                            );

                            if (!coupon || !coupon.isActive || new Date(coupon.expiryDate) < new Date()) {
                                throw CustomErrorHandler.badRequest(
                                    'Applied coupon is invalid or expired.'
                                );
                            }

                            if (itemsTotal < coupon.minCartValue) {
                                throw CustomErrorHandler.badRequest(
                                    `Minimum cart value of ₹${coupon.minCartValue} required for this coupon.`
                                );
                            }

                            const claimedCoupon = await Coupon.findOneAndUpdate(
                                { _id: coupon._id, usedBy: { $ne: req.user._id } },
                                { $addToSet: { usedBy: req.user._id } },
                                { returnDocument: 'after', session }
                            );

                            if (!claimedCoupon) {
                                throw CustomErrorHandler.badRequest(
                                    'You have already used this coupon code once!'
                                );
                            }

                            if (coupon.discountType === 'FLAT') {
                                discountAmount = Math.min(coupon.discountValue, itemsTotal);
                            } else if (coupon.discountType === 'PERCENTAGE') {
                                discountAmount = Math.min(
                                    Math.round((itemsTotal * coupon.discountValue) / 100),
                                    itemsTotal
                                );
                            }

                            appliedCouponCode = coupon.code;
                        }

                        const finalSubtotal = Math.max(0, itemsTotal - discountAmount);
                        const shippingCharge = finalSubtotal >= 5000 || finalSubtotal === 0 ? 0 : 250;
                        const taxAmount = 0;
                        const finalTotal = finalSubtotal + shippingCharge + taxAmount;
                        const amountInPaise = Math.round(finalTotal * 100);

                        if (amountInPaise <= 0) {
                            throw CustomErrorHandler.badRequest('Invalid order payable amount.');
                        }

                        const newOrderId = new mongoose.Types.ObjectId();

                        const debitResult = await walletService.debitWallet({
                            userId: req.user._id,
                            amountInPaise,
                            pin: value.walletPin,
                            category: 'ORDER_PAYMENT',
                            idempotencyKey: `debit_${idempotencyKey}`,
                            referenceOrderId: newOrderId,
                            referenceModel: 'Order',
                            description: `Order #${newOrderId.toString().slice(-6).toUpperCase()} paid via LuxeResin Pay`,
                            externalSession: session,
                            skipPinVerification: true,
                        });

                        updatedWallet = debitResult.wallet;
                        const walletRef = `LRPAY_${debitResult.transaction._id.toString().slice(-8).toUpperCase()}`;

                        const [orderDoc] = await Order.create(
                            [
                                {
                                    _id: newOrderId,
                                    user: req.user._id,
                                    orderItems,
                                    shippingAddress: value.shippingAddress,
                                    itemsTotal,
                                    shippingCharge,
                                    taxAmount,
                                    discountAmount,
                                    finalTotal,
                                    couponCode: appliedCouponCode,
                                    paymentMethod: 'LUXERESIN_PAY',
                                    paymentStatus: 'COMPLETED',
                                    transactionId: debitResult.transaction._id.toString(),
                                    utrNumber: walletRef,
                                    walletTransactionId: debitResult.transaction._id,
                                    idempotencyKey,
                                    orderStatus: 'PLACED',
                                },
                            ],
                            { session }
                        );

                        savedOrder = orderDoc;
                        await Cart.findOneAndDelete({ user: req.user._id }, { session });
                    });
                } finally {
                    await session.endSession();
                }

                // PRIVATE SOCKET ROOMS ONLY
                const io = req.app.get('io');
                if (io) {
                    io.to('admins_room').emit('new-order-placed', savedOrder);
                    if (updatedWallet) {
                        io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                            wallet: {
                                balanceInPaise: updatedWallet.balanceInPaise,
                                balanceInRupees: Number((updatedWallet.balanceInPaise / 100).toFixed(2)),
                            },
                        });
                    }
                }

                // NON-BLOCKING ADMIN EMAIL
                const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
                if (adminEmail) {
                    dispatchEmailAsync(
                        {
                            email: adminEmail,
                            subject: `NEW LUXERESIN PAY ORDER - ₹${savedOrder.finalTotal} from ${savedOrder.shippingAddress.city}`,
                            message: `
                                <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px solid #D4AF37;">
                                    <h2 style="color: #D4AF37;">New Prepaid Order via LuxeResin Pay ⚡</h2>
                                    <p><strong>Order ID:</strong> ${savedOrder._id}</p>
                                    <p><strong>Amount Paid:</strong> ₹${savedOrder.finalTotal.toLocaleString('en-IN')} (100% Prepaid)</p>
                                    <p><strong>Wallet Ref:</strong> ${savedOrder.utrNumber}</p>
                                    <p><strong>Customer:</strong> ${savedOrder.shippingAddress.fullName} (${savedOrder.shippingAddress.phone})</p>
                                    <p><strong>Location:</strong> ${savedOrder.shippingAddress.city}, ${savedOrder.shippingAddress.state}</p>
                                </div>
                            `,
                        },
                        'Admin LuxeResin Pay order'
                    );
                }

                return res.status(201).json({
                    success: true,
                    message: 'Order placed & paid instantly via LuxeResin Pay! ⚡',
                    data: savedOrder,
                    walletBalanceInRupees: Number((updatedWallet.balanceInPaise / 100).toFixed(2)),
                });
            }

            // ==========================================================
            // BRANCH B: COD & ONLINE FLOW
            // ==========================================================
            if (value.paymentMethod === 'ONLINE' && value.utrNumber) {
                const existingOrderWithUtr = await Order.findOne({ utrNumber: value.utrNumber });
                if (existingOrderWithUtr) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'This UTR/Transaction ID has already been used for another order! Please enter a valid one.'
                        )
                    );
                }
            }

            const cart = await Cart.findOne({ user: req.user._id });
            if (!cart || cart.items.length === 0) {
                return next(CustomErrorHandler.badRequest('Your cart is empty!'));
            }

            let itemsTotal = 0;
            const orderItems = [];

            for (const item of cart.items) {
                const product = await Product.findById(item.product);

                if (!product || !product.isActive || !product.inStock) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Sorry, ${product ? product.name : 'an item'} is out of stock or unavailable.`
                        )
                    );
                }

                const basePrice = Number(product.basePrice) || 0;
                const discountPrice = Number(product.discountPrice) || 0;
                const itemBasePrice =
                    discountPrice > 0 && discountPrice < basePrice ? discountPrice : basePrice;

                let extraSizePrice = 0;
                let extraAddonsPrice = 0;

                if (item.selectedSize && Array.isArray(product.sizes)) {
                    const sizeObj = product.sizes.find((s) => s.sizeLabel === item.selectedSize);
                    if (sizeObj) extraSizePrice = Number(sizeObj.priceModifier) || 0;
                }

                if (
                    Array.isArray(item.selectedAddons) &&
                    item.selectedAddons.length > 0 &&
                    Array.isArray(product.addons)
                ) {
                    for (const addonEntry of item.selectedAddons) {
                        const addonName =
                            typeof addonEntry === 'string' ? addonEntry : addonEntry?.addonName;
                        const addonObj = product.addons.find((a) => a.addonName === addonName);
                        if (addonObj) extraAddonsPrice += Number(addonObj.extraPrice) || 0;
                    }
                }

                const unitPrice = itemBasePrice + extraSizePrice + extraAddonsPrice;
                const qty = Math.max(1, Number(item.quantity) || 1);
                const itemFinalPrice = unitPrice * qty;
                itemsTotal += itemFinalPrice;

                orderItems.push({
                    productId: product._id,
                    name: product.name,
                    image: product.images?.[0] || '',
                    priceAtPurchase: unitPrice,
                    quantity: qty,
                    selectedSize: item.selectedSize,
                    selectedColor: item.selectedColor,
                    selectedAddons: item.selectedAddons,
                    itemFinalPrice,
                });
            }

            let discountAmount = 0;
            let validCoupon = null;

            if (value.couponCode) {
                const coupon = await Coupon.findOne({ code: value.couponCode });

                if (!coupon || !coupon.isActive || new Date(coupon.expiryDate) < new Date()) {
                    return next(CustomErrorHandler.badRequest('Applied coupon is invalid or expired.'));
                }

                const alreadyUsed = coupon.usedBy?.some(
                    (userId) => userId.toString() === req.user._id.toString()
                );
                if (alreadyUsed) {
                    return next(
                        CustomErrorHandler.badRequest('You have already used this coupon code once!')
                    );
                }

                if (itemsTotal < coupon.minCartValue) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Minimum cart value of ₹${coupon.minCartValue} required for this coupon.`
                        )
                    );
                }

                if (coupon.discountType === 'FLAT') {
                    discountAmount = Math.min(coupon.discountValue, itemsTotal);
                } else if (coupon.discountType === 'PERCENTAGE') {
                    discountAmount = Math.min(
                        Math.round((itemsTotal * coupon.discountValue) / 100),
                        itemsTotal
                    );
                }

                validCoupon = coupon;
            }

            const finalSubtotal = Math.max(0, itemsTotal - discountAmount);
            const shippingCharge = finalSubtotal >= 5000 || finalSubtotal === 0 ? 0 : 250;
            const taxAmount = 0;
            const finalTotal = finalSubtotal + shippingCharge + taxAmount;

            const newOrder = new Order({
                user: req.user._id,
                orderItems,
                shippingAddress: value.shippingAddress,
                itemsTotal,
                shippingCharge,
                taxAmount,
                discountAmount,
                finalTotal,
                couponCode: validCoupon ? validCoupon.code : null,
                paymentMethod: value.paymentMethod,
                orderStatus: 'PLACED',
                utrNumber: value.utrNumber || null,
            });

            const savedOrder = await newOrder.save();

            if (value.paymentMethod === 'COD') {
                if (validCoupon) {
                    await Coupon.updateOne(
                        { _id: validCoupon._id },
                        { $addToSet: { usedBy: req.user._id } }
                    );
                }

                await Cart.findOneAndDelete({ user: req.user._id });

                // PRIVATE ADMIN ROOM ONLY
                const io = req.app.get('io');
                if (io) {
                    io.to('admins_room').emit('new-order-placed', savedOrder);
                }

                const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
                if (adminEmail) {
                    dispatchEmailAsync(
                        {
                            email: adminEmail,
                            subject: `NEW COD ORDER - ₹${savedOrder.finalTotal} from ${savedOrder.shippingAddress.city}`,
                            message: `
                                <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #D4AF37;">
                                    <h2 style="color: #333;">New COD Order Received! 🚨</h2>
                                    <p><strong>Order ID:</strong> ${savedOrder._id}</p>
                                    <p><strong>Order Value:</strong> ₹${savedOrder.finalTotal}</p>
                                    <p><strong>Customer:</strong> ${savedOrder.shippingAddress.fullName} (${savedOrder.shippingAddress.phone})</p>
                                    <p><strong>Location:</strong> ${savedOrder.shippingAddress.city}, ${savedOrder.shippingAddress.state}</p>
                                </div>
                            `,
                        },
                        'Admin COD order'
                    );
                }
            }

            return res.status(201).json({
                success: true,
                message: 'Order placed successfully! We will start crafting your Resin Art soon.',
                data: savedOrder,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. GET MY ORDERS (Customer)
    async myOrders(req, res, next) {
        try {
            const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 });

            return res.status(200).json({
                success: true,
                message: 'Your order history fetched',
                data: orders,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. GET ALL ORDERS (Admin Control Room — Paginated)
    async allOrders(req, res, next) {
        try {
            const page = Math.max(1, Number(req.query.page) || 1);
            const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
            const skip = (page - 1) * limit;

            const [orders, totalOrders] = await Promise.all([
                Order.find()
                    .populate('user', 'full_name name email')
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit),
                Order.countDocuments(),
            ]);

            return res.status(200).json({
                success: true,
                message: 'All orders fetched for admin',
                data: orders,
                meta: {
                    totalOrders,
                    currentPage: page,
                    totalPages: Math.ceil(totalOrders / limit),
                    limit,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. UPDATE ORDER STATUS (Admin — State-Transition Guard + Auto ACID Refund on Cancel)
    async updateStatus(req, res, next) {
        try {
            const { id } = req.params;

            const statusSchema = Joi.object({
                orderStatus: Joi.string().valid(
                    'PLACED',
                    'PROCESSING',
                    'SHIPPED',
                    'DELIVERED',
                    'CANCELLED'
                ),
                paymentStatus: Joi.string().valid('PENDING', 'COMPLETED', 'FAILED', 'REFUNDED'),
            }).min(1);

            const { error, value } = statusSchema.validate(req.body);
            if (error) return next(error);

            const existingOrder = await Order.findById(id);
            if (!existingOrder) {
                return next(CustomErrorHandler.notFound('Order not found!'));
            }

            // State-machine transition guard
            if (value.orderStatus) {
                const allowedNext = ALLOWED_STATUS_TRANSITIONS[existingOrder.orderStatus] || [];
                if (!allowedNext.includes(value.orderStatus)) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Invalid status transition: cannot move order from ${existingOrder.orderStatus} to ${value.orderStatus}.`
                        )
                    );
                }
            }

            let refundedWallet = null;
            let updatedOrder = null;

            // Admin cancelling a prepaid order -> ACID atomic instant wallet refund
            const shouldAutoRefund =
                value.orderStatus === 'CANCELLED' &&
                existingOrder.paymentStatus === 'COMPLETED' &&
                existingOrder.refundStatus !== 'REFUNDED_TO_WALLET';

            if (shouldAutoRefund) {
                await walletService.getOrCreateWallet(existingOrder.user);
                const session = await mongoose.startSession();

                try {
                    await session.withTransaction(async () => {
                        const order = await Order.findOneAndUpdate(
                            {
                                _id: id,
                                orderStatus: { $in: ['PLACED', 'PROCESSING'] },
                                refundStatus: { $ne: 'REFUNDED_TO_WALLET' },
                            },
                            {
                                $set: {
                                    orderStatus: 'CANCELLED',
                                    cancelledAt: new Date(),
                                },
                            },
                            { returnDocument: 'after', session }
                        );

                        if (!order) {
                            throw CustomErrorHandler.badRequest(
                                'Order already cancelled, shipped, or refunded.'
                            );
                        }

                        const refundPaise = Math.round(Number(order.finalTotal) * 100);
                        if (refundPaise > 0) {
                            const refundResult = await walletService.creditRefundToWallet({
                                userId: order.user,
                                amountInPaise: refundPaise,
                                idempotencyKey: `refund_order_${order._id.toString()}`,
                                referenceOrderId: order._id,
                                referenceModel: 'Order',
                                description: `Admin cancellation refund for Order #${order._id.toString().slice(-6).toUpperCase()}`,
                                externalSession: session,
                            });

                            refundedWallet = refundResult.wallet;
                            order.paymentStatus = 'REFUNDED';
                            order.refundStatus = 'REFUNDED_TO_WALLET';
                            order.refundTransactionId = refundResult.transaction._id;
                            await order.save({ session });
                        }
                    });
                } finally {
                    await session.endSession();
                }

                updatedOrder = await Order.findById(id).populate('user', 'full_name name email');
            } else {
                if (value.orderStatus === 'DELIVERED' && !value.paymentStatus) {
                    value.paymentStatus = 'COMPLETED';
                }

                if (
                    value.orderStatus === 'CANCELLED' &&
                    !value.paymentStatus &&
                    existingOrder.paymentStatus === 'PENDING'
                ) {
                    value.paymentStatus = 'FAILED';
                    value.cancelledAt = new Date();
                }

                updatedOrder = await Order.findByIdAndUpdate(id, value, {
                    returnDocument: 'after',
                }).populate('user', 'full_name name email');
            }

            // PRIVATE SOCKET ROOMS ONLY
            const io = req.app.get('io');
            emitOrderPrivateUpdate(io, updatedOrder, 'order-status-updated');
            if (io && refundedWallet) {
                const ownerId = updatedOrder.user?._id?.toString() || updatedOrder.user?.toString();
                if (ownerId) {
                    io.to(`user_${ownerId}`).emit('wallet-balance-updated', {
                        wallet: {
                            balanceInPaise: refundedWallet.balanceInPaise,
                            balanceInRupees: Number((refundedWallet.balanceInPaise / 100).toFixed(2)),
                        },
                    });
                }
            }

            return res.status(200).json({
                success: true,
                message: refundedWallet
                    ? `Order cancelled & ₹${Number(updatedOrder.finalTotal).toLocaleString('en-IN')} refunded to customer's LuxeResin Pay wallet.`
                    : `Order status updated to ${updatedOrder.orderStatus} (Payment: ${updatedOrder.paymentStatus})`,
                data: updatedOrder,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. CANCEL ORDER + INSTANT ACID WALLET REFUND (Customer)
    async cancelOrder(req, res, next) {
        try {
            const { id } = req.params;

            const preCheck = await Order.findById(id).select('user orderStatus paymentStatus');
            if (!preCheck) {
                return next(CustomErrorHandler.notFound('Order not found!'));
            }

            // 403 Forbidden (axios retry loop rokta hai)
            if (preCheck.user.toString() !== req.user._id.toString()) {
                return next(
                    CustomErrorHandler.forbidden('You are not authorized to cancel this order.')
                );
            }

            if (preCheck.orderStatus === 'CANCELLED') {
                return next(CustomErrorHandler.badRequest('This order is already cancelled.'));
            }

            if (!['PLACED', 'PROCESSING'].includes(preCheck.orderStatus)) {
                return next(
                    CustomErrorHandler.badRequest(
                        `Order cannot be cancelled after it is ${preCheck.orderStatus.toLowerCase()}.`
                    )
                );
            }

            await walletService.getOrCreateWallet(preCheck.user);

            const session = await mongoose.startSession();
            let cancelledOrderId = null;
            let refundedWallet = null;
            let refundedAmountInRupees = 0;

            try {
                await session.withTransaction(async () => {
                    const order = await Order.findOneAndUpdate(
                        {
                            _id: id,
                            user: req.user._id,
                            orderStatus: { $in: ['PLACED', 'PROCESSING'] },
                        },
                        {
                            $set: {
                                orderStatus: 'CANCELLED',
                                cancelledAt: new Date(),
                            },
                        },
                        { returnDocument: 'after', session }
                    );

                    if (!order) {
                        throw CustomErrorHandler.badRequest(
                            'Order cannot be cancelled (already cancelled or shipped).'
                        );
                    }

                    if (order.paymentStatus === 'PENDING') {
                        order.paymentStatus = 'FAILED';
                        await order.save({ session });
                    } else if (
                        order.paymentStatus === 'COMPLETED' &&
                        order.refundStatus !== 'REFUNDED_TO_WALLET'
                    ) {
                        const refundPaise = Math.round(Number(order.finalTotal) * 100);

                        if (refundPaise > 0) {
                            const refundResult = await walletService.creditRefundToWallet({
                                userId: order.user,
                                amountInPaise: refundPaise,
                                idempotencyKey: `refund_order_${order._id.toString()}`,
                                referenceOrderId: order._id,
                                referenceModel: 'Order',
                                description: `Instant refund for cancelled Order #${order._id.toString().slice(-6).toUpperCase()}`,
                                externalSession: session,
                            });

                            refundedWallet = refundResult.wallet;
                            refundedAmountInRupees = Number((refundPaise / 100).toFixed(2));

                            order.paymentStatus = 'REFUNDED';
                            order.refundStatus = 'REFUNDED_TO_WALLET';
                            order.refundTransactionId = refundResult.transaction._id;
                            await order.save({ session });
                        }
                    }

                    cancelledOrderId = order._id;
                });
            } finally {
                await session.endSession();
            }

            const updatedOrder = await Order.findById(cancelledOrderId).populate(
                'user',
                'full_name name email'
            );

            // PRIVATE SOCKET ROOMS ONLY
            const io = req.app.get('io');
            if (io) {
                emitOrderPrivateUpdate(io, updatedOrder, 'order-status-updated');
                io.to('admins_room').emit('order-cancelled-by-customer', updatedOrder);
                if (refundedWallet) {
                    io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                        wallet: {
                            balanceInPaise: refundedWallet.balanceInPaise,
                            balanceInRupees: Number((refundedWallet.balanceInPaise / 100).toFixed(2)),
                        },
                    });
                }
            }

            // NON-BLOCKING ADMIN ALERT EMAIL
            const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
            if (adminEmail) {
                dispatchEmailAsync(
                    {
                        email: adminEmail,
                        subject: `ORDER CANCELLED - #${updatedOrder._id.toString().slice(-6).toUpperCase()}`,
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #ef4444;">
                                <h2 style="color: #ef4444;">Order Cancelled by Customer ⚠️</h2>
                                <p><strong>Order ID:</strong> ${updatedOrder._id}</p>
                                <p><strong>Customer:</strong> ${updatedOrder.shippingAddress?.fullName} (${updatedOrder.shippingAddress?.phone})</p>
                                <p><strong>Order Value:</strong> ₹${updatedOrder.finalTotal}</p>
                                <p><strong>Payment:</strong> ${updatedOrder.paymentMethod} (${updatedOrder.paymentStatus})</p>
                                ${
                                    refundedAmountInRupees > 0
                                        ? `<p style="color: #16a34a;"><strong>Auto-Refunded:</strong> ₹${refundedAmountInRupees.toLocaleString('en-IN')} has been instantly credited to the customer's LuxeResin Pay wallet.</p>`
                                        : ''
                                }
                            </div>
                        `,
                    },
                    'Admin cancel order'
                );
            }

            return res.status(200).json({
                success: true,
                message:
                    refundedAmountInRupees > 0
                        ? `Order cancelled. ₹${refundedAmountInRupees.toLocaleString('en-IN')} refunded instantly to your LuxeResin Pay wallet! ✨`
                        : 'Order cancelled successfully.',
                data: updatedOrder,
                refundedAmountInRupees,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default orderController;