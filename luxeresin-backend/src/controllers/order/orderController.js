import mongoose from 'mongoose';
import Joi from 'joi';
import {
    Order,
    Cart,
    Product,
    Coupon,
    CouponRedemption,
    User,
    Counter,
    CheckoutDropoff,
} from '../../models/index.js';
import { resolveTrackingUrl } from '../../utils/courierTracking.js';
import walletService from '../../services/walletService.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { reconcilePendingOnlineOrders } from '../payment/paymentController.js';
import { evaluateCodEligibility } from '../../utils/codRiskGuard.js';
import sendEmail from '../../utils/sendEmail.js';
import {
    createStockConflictError,
    deductStockForOrderItems,
    restoreStockForOrderItems,
} from '../../utils/inventoryGuard.js';

// Allowed Order State-Machine Transitions (Admin panel accidental rollback guard)
const ALLOWED_STATUS_TRANSITIONS = {
    PLACED: ['PLACED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    PROCESSING: ['PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED'],
    SHIPPED: ['SHIPPED', 'DELIVERED'],
    DELIVERED: ['DELIVERED'],
    CANCELLED: ['CANCELLED'],
    RTO: ['RTO'],
};

// Unpaid / failed Razorpay checkout drafts ko Customer & Admin order lists se hide rakhein
// (COD, LUXERESIN_PAY, aur COMPLETED / REFUNDED ONLINE orders 100% visible rahenge)
const VISIBLE_ORDER_FILTER = {
    $nor: [
        {
            paymentMethod: 'ONLINE',
            paymentStatus: { $in: ['PENDING', 'FAILED'] },
        },
    ],
};

const escapeHtml = (value = '') =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

const sanitizeSubject = (value = '') => String(value).replace(/[\r\n]+/g, ' ').trim();

// Infinite-Scale Dual Check (New CouponRedemption collection + legacy usedBy fallback)
const hasUserRedeemedCoupon = async (couponId, userId, session = null) => {
    const redemptionQuery = CouponRedemption.exists({ coupon: couponId, user: userId }).maxTimeMS(
        2500
    );
    const legacyQuery = Coupon.exists({ _id: couponId, usedBy: userId }).maxTimeMS(2500);

    if (session) {
        redemptionQuery.session(session);
        legacyQuery.session(session);
    }

    const [newRedemption, legacyRedemption] = await Promise.all([redemptionQuery, legacyQuery]);
    return Boolean(newRedemption || legacyRedemption);
};

// Drift-free rollback for COD coupon claim agar stock deduct ya order save fail ho jaye
const rollbackCodCouponClaim = async (redemptionId, couponId) => {
    if (!redemptionId || !couponId) return;
    try {
        const deleted = await CouponRedemption.deleteOne({ _id: redemptionId });
        if (deleted?.deletedCount === 1) {
            await Coupon.updateOne(
                { _id: couponId, usedCount: { $gt: 0 } },
                { $inc: { usedCount: -1 } }
            );
        }
    } catch (rbErr) {
        console.error('⚠️ COD coupon rollback failed:', rbErr.message);
    }
};

// Zero-leak wallet socket payload (kabhi pinHash ya OTP fields emit nahi honge)
const formatSafeWalletSocketPayload = (wallet) => {
    const balanceInPaise = Number(wallet?.balanceInPaise || 0);
    const lifetimeCreditedInPaise = Number(wallet?.lifetimeCreditedInPaise || 0);
    const lifetimeDebitedInPaise = Number(wallet?.lifetimeDebitedInPaise || 0);

    return {
        _id: wallet._id,
        balanceInPaise,
        balanceInRupees: Number((balanceInPaise / 100).toFixed(2)),
        pinSet: Boolean(wallet.pinSet),
        isFrozen: Boolean(wallet.isFrozen),
        frozenReason: wallet.isFrozen ? wallet.frozenReason || '' : '',
        isPinLocked: Boolean(wallet.pinLockedUntil && new Date(wallet.pinLockedUntil) > new Date()),
        pinLockedUntil: wallet.pinLockedUntil || null,
        lifetimeCreditedInRupees: Number((lifetimeCreditedInPaise / 100).toFixed(2)),
        lifetimeDebitedInRupees: Number((lifetimeDebitedInPaise / 100).toFixed(2)),
        updatedAt: wallet.updatedAt,
    };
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

// DSA Optimization: Single $in batch query + O(1) Map lookup + combined per-product stock check
const buildOrderItemsFromCart = async (cartItems, session = null) => {
    const productIds = [...new Set(cartItems.map((item) => item.product.toString()))];

    const productQuery = Product.find({ _id: { $in: productIds } })
        .select('name slug images basePrice discountPrice sizes addons isActive inStock stock')
        .lean()
        .maxTimeMS(3000);

    if (session) {
        productQuery.session(session);
    }

    const products = await productQuery;
    const productMap = new Map(products.map((p) => [p._id.toString(), p]));

    // Same product ke alag sizes/colors ka combined stock check
    const requestedQtyByProduct = new Map();
    for (const item of cartItems) {
        const pid = item.product.toString();
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
        requestedQtyByProduct.set(pid, (requestedQtyByProduct.get(pid) || 0) + qty);
    }

    const conflicts = [];
    for (const [pid, totalQty] of requestedQtyByProduct.entries()) {
        const product = productMap.get(pid);
        const isUnavailable = !product || !product.isActive || !product.inStock;
        const availableStock = isUnavailable ? 0 : Math.max(0, Number(product.stock ?? 0));

        if (isUnavailable || availableStock < totalQty) {
            conflicts.push({
                productId: pid,
                name: product?.name || 'Artifact',
                slug: product?.slug || '',
                image: product?.images?.[0] || '',
                requestedQty: totalQty,
                availableStock,
                isSoldOut: availableStock <= 0,
            });
        }
    }

    if (conflicts.length > 0) {
        throw createStockConflictError(conflicts);
    }

    let itemsTotal = 0;
    const orderItems = [];

    for (const item of cartItems) {
        const product = productMap.get(item.product.toString());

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
            const addonMap = new Map(
                product.addons.map((a) => [a.addonName, Number(a.extraPrice) || 0])
            );
            for (const addonEntry of item.selectedAddons) {
                const addonName =
                    typeof addonEntry === 'string' ? addonEntry : addonEntry?.addonName;
                if (addonName && addonMap.has(addonName)) {
                    extraAddonsPrice += addonMap.get(addonName);
                }
            }
        }

        const unitPrice = Math.max(0, itemBasePrice + extraSizePrice + extraAddonsPrice);
        const qty = Math.max(1, Math.floor(Number(item.quantity) || 1));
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

    return { itemsTotal, orderItems };
};

const computeCouponDiscount = (coupon, itemsTotal) => {
    if (!coupon) return 0;
    if (coupon.discountType === 'FLAT') {
        return Math.max(0, Math.min(coupon.discountValue, itemsTotal));
    }
    if (coupon.discountType === 'PERCENTAGE') {
        return Math.max(
            0,
            Math.min(Math.round((itemsTotal * coupon.discountValue) / 100), itemsTotal)
        );
    }
    return 0;
};

const orderController = {
    async placeOrder(req, res, next) {
        // 1. Strict Validation (Synced with Order.js schema limits)
        const checkoutSchema = Joi.object({
            shippingAddress: Joi.object({
                fullName: Joi.string().trim().max(80).required(),
                phone: Joi.string()
                    .regex(/^[0-9]{10}$/)
                    .required()
                    .messages({ 'string.pattern.base': 'Invalid phone number' }),
                pincode: Joi.string()
                    .regex(/^[0-9]{6}$/)
                    .required(),
                streetAddress: Joi.string().trim().max(200).required(),
                city: Joi.string().trim().max(60).required(),
                state: Joi.string().trim().max(60).required(),
            }).required(),
            paymentMethod: Joi.string().valid('COD', 'ONLINE', 'LUXERESIN_PAY').required(),
            couponCode: Joi.string().trim().uppercase().allow(null, '').optional(),
            utrNumber: Joi.string().trim().max(100).allow(null, '').optional(),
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

        const rawHeaderKey =
            typeof req.headers['x-idempotency-key'] === 'string'
                ? req.headers['x-idempotency-key'].trim()
                : '';
        const validHeaderKey =
            rawHeaderKey.length >= 8 && rawHeaderKey.length <= 100 ? rawHeaderKey : '';
        const clientIdempotencyKey = value.idempotencyKey || validHeaderKey || '';

        try {
            // ==========================================================
            // BRANCH A: LUXERESIN PAY (ACID ATOMIC 1-TAP WALLET CHECKOUT)
            // ==========================================================
            if (value.paymentMethod === 'LUXERESIN_PAY') {
                const idempotencyKey =
                    clientIdempotencyKey || `lrpay_order_${req.user._id}_${Date.now()}`;

                const existingOrder = await Order.findOne({
                    idempotencyKey,
                    user: req.user._id,
                }).lean();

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

                        const { itemsTotal, orderItems } = await buildOrderItemsFromCart(
                            cart.items,
                            session
                        );

                        const newOrderId = new mongoose.Types.ObjectId();

                        let discountAmount = 0;
                        let appliedCouponCode = null;

                        if (value.couponCode) {
                            const coupon = await Coupon.findOne({ code: value.couponCode })
                                .select(
                                    '_id code discountType discountValue minCartValue expiryDate isActive'
                                )
                                .session(session)
                                .lean();

                            if (
                                !coupon ||
                                !coupon.isActive ||
                                new Date(coupon.expiryDate) < new Date()
                            ) {
                                throw CustomErrorHandler.badRequest(
                                    'Applied coupon is invalid or expired.'
                                );
                            }

                            if (itemsTotal < coupon.minCartValue) {
                                throw CustomErrorHandler.badRequest(
                                    `Minimum cart value of ₹${coupon.minCartValue} required for this coupon.`
                                );
                            }

                            const alreadyUsed = await hasUserRedeemedCoupon(
                                coupon._id,
                                req.user._id,
                                session
                            );
                            if (alreadyUsed) {
                                throw CustomErrorHandler.badRequest(
                                    'You have already used this coupon code once!'
                                );
                            }

                            // Infinite-scale atomic redemption lock (unique { coupon, user } index)
                            try {
                                await CouponRedemption.create(
                                    [
                                        {
                                            coupon: coupon._id,
                                            user: req.user._id,
                                            order: newOrderId,
                                            code: coupon.code,
                                        },
                                    ],
                                    { session }
                                );
                            } catch (redeemErr) {
                                if (redeemErr?.code === 11000) {
                                    throw CustomErrorHandler.badRequest(
                                        'You have already used this coupon code once!'
                                    );
                                }
                                throw redeemErr;
                            }

                            await Coupon.updateOne(
                                { _id: coupon._id },
                                { $inc: { usedCount: 1 } },
                                { session }
                            );

                            discountAmount = computeCouponDiscount(coupon, itemsTotal);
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

                        // Wallet debit se PEHLE atomic stock lock (oversell hone par transaction auto-abort)
                        await deductStockForOrderItems(orderItems, { session });

                        // User-scoped debit idempotency key (zero cross-user collision risk)
                        const debitResult = await walletService.debitWallet({
                            userId: req.user._id,
                            amountInPaise,
                            pin: value.walletPin,
                            category: 'ORDER_PAYMENT',
                            idempotencyKey: `debit_${req.user._id.toString()}_${idempotencyKey}`,
                            referenceOrderId: newOrderId,
                            referenceModel: 'Order',
                            description: `Order #${newOrderId.toString().slice(-6).toUpperCase()} paid via LuxeResin Pay`,
                            externalSession: session,
                            skipPinVerification: true,
                        });

                        updatedWallet = debitResult.wallet;
                        const walletRef = `LRPAY_${debitResult.transaction._id.toString().slice(-8).toUpperCase()}`;

                        // Debit pass hone ke baad atomic IST sequential invoice number generate karein
                        const invoiceNumber = await Counter.getNextInvoiceNumber({ session });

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
                                    invoiceNumber,
                                    invoiceGeneratedAt: new Date(),
                                    orderStatus: 'PLACED',
                                    stockDeducted: true,
                                    stockRestored: false,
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

                // Non-blocking drop-off recovery update
                CheckoutDropoff.markUserRecovered(req.user._id, savedOrder._id).catch(() => {});

                // PRIVATE SOCKET ROOMS ONLY
                const io = req.app.get('io');
                if (io) {
                    io.to('admins_room').emit('new-order-placed', savedOrder);
                    if (updatedWallet) {
                        io.to(`user_${req.user._id.toString()}`).emit('wallet-balance-updated', {
                            wallet: formatSafeWalletSocketPayload(updatedWallet),
                        });
                    }
                }

                // NON-BLOCKING ADMIN EMAIL (HTML-escaped)
                const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
                if (adminEmail) {
                    const safeCity = escapeHtml(savedOrder.shippingAddress.city);
                    const safeState = escapeHtml(savedOrder.shippingAddress.state);
                    const safeName = escapeHtml(savedOrder.shippingAddress.fullName);
                    const safePhone = escapeHtml(savedOrder.shippingAddress.phone);

                    dispatchEmailAsync(
                        {
                            email: adminEmail,
                            subject: sanitizeSubject(
                                `NEW LUXERESIN PAY ORDER - ₹${savedOrder.finalTotal} from ${savedOrder.shippingAddress.city}`
                            ),
                            message: `
                                <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px solid #D4AF37;">
                                    <h2 style="color: #D4AF37;">New Prepaid Order via LuxeResin Pay ⚡</h2>
                                    <p><strong>Invoice No:</strong> ${escapeHtml(savedOrder.invoiceNumber || '')}</p>
                                    <p><strong>Order ID:</strong> ${savedOrder._id}</p>
                                    <p><strong>Amount Paid:</strong> ₹${savedOrder.finalTotal.toLocaleString('en-IN')} (100% Prepaid)</p>
                                    <p><strong>Wallet Ref:</strong> ${escapeHtml(savedOrder.utrNumber)}</p>
                                    <p><strong>Customer:</strong> ${safeName} (${safePhone})</p>
                                    <p><strong>Location:</strong> ${safeCity}, ${safeState}</p>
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

            // COD Double-Click / Retry Idempotency Guard (if client sends idempotencyKey)
            if (value.paymentMethod === 'COD' && clientIdempotencyKey) {
                const existingCodOrder = await Order.findOne({
                    idempotencyKey: clientIdempotencyKey,
                    user: req.user._id,
                }).lean();

                if (existingCodOrder) {
                    return res.status(200).json({
                        success: true,
                        message: 'Order already placed.',
                        data: existingCodOrder,
                    });
                }
            }

            // Anti-Spoofing Guard: ONLINE order par client kabhi bhi Razorpay ID (order_/pay_) inject nahi kar sakta
            let safeUtrNumber = value.utrNumber || null;
            if (value.paymentMethod === 'ONLINE' && safeUtrNumber) {
                if (/^(order_|pay_)/i.test(safeUtrNumber)) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'Invalid payment reference format for online checkout.'
                        )
                    );
                }
                const existingOrderWithUtr = await Order.findOne({ utrNumber: safeUtrNumber })
                    .select('_id')
                    .lean();
                if (existingOrderWithUtr) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'This UTR/Transaction ID has already been used for another order! Please enter a valid one.'
                        )
                    );
                }
            }

            const cart = await Cart.findOne({ user: req.user._id }).lean();
            if (!cart || cart.items.length === 0) {
                return next(CustomErrorHandler.badRequest('Your cart is empty!'));
            }

            const { itemsTotal, orderItems } = await buildOrderItemsFromCart(cart.items);

            // Step 1: Coupon READ-ONLY validate karein (claim COD Guard pass hone ke BAAD hoga)
            let discountAmount = 0;
            let validCoupon = null;

            if (value.couponCode) {
                const coupon = await Coupon.findOne({ code: value.couponCode })
                    .select('_id code discountType discountValue minCartValue expiryDate isActive')
                    .lean()
                    .maxTimeMS(2500);

                if (!coupon || !coupon.isActive || new Date(coupon.expiryDate) < new Date()) {
                    return next(CustomErrorHandler.badRequest('Applied coupon is invalid or expired.'));
                }

                if (itemsTotal < coupon.minCartValue) {
                    return next(
                        CustomErrorHandler.badRequest(
                            `Minimum cart value of ₹${coupon.minCartValue} required for this coupon.`
                        )
                    );
                }

                const alreadyUsed = await hasUserRedeemedCoupon(coupon._id, req.user._id);
                if (alreadyUsed) {
                    return next(
                        CustomErrorHandler.badRequest('You have already used this coupon code once!')
                    );
                }

                discountAmount = computeCouponDiscount(coupon, itemsTotal);
                validCoupon = coupon;
            }

            const finalSubtotal = Math.max(0, itemsTotal - discountAmount);
            const shippingCharge = finalSubtotal >= 5000 || finalSubtotal === 0 ? 0 : 250;
            const taxAmount = 0;
            const finalTotal = finalSubtotal + shippingCharge + taxAmount;

            // Step 2: BACKEND COD RISK GUARD (Coupon & Stock claim hone se PEHLE)
            const codOrderId = value.paymentMethod === 'COD' ? new mongoose.Types.ObjectId() : null;
            let claimedRedemptionId = null;
            let codStockDeducted = false;
            let invoiceNumber;
            let invoiceGeneratedAt = null;

            if (value.paymentMethod === 'COD') {
                const freshUser = await User.findById(req.user._id)
                    .select('_id rtoCount codBlocked')
                    .lean()
                    .maxTimeMS(2500);

                const codCheck = await evaluateCodEligibility({
                    user: freshUser,
                    totalAmount: finalTotal,
                    pincode: value.shippingAddress.pincode,
                    OrderModel: Order,
                });

                if (!codCheck.allowed) {
                    // Non-blocking drop-off analytics log for CEO Radar
                    CheckoutDropoff.logDropoffSafe({
                        userId: req.user._id,
                        stage: 'COD_BLOCKED',
                        paymentMethod: 'COD',
                        cartTotal: finalTotal,
                        itemCount: orderItems.length,
                        failureReason: codCheck.reason,
                    }).catch(() => {});

                    return res.status(400).json({
                        success: false,
                        code: codCheck.code,
                        message: codCheck.reason,
                    });
                }

                // COD Guard pass hone ke BAAD hi atomic infinite-scale coupon claim karein
                if (validCoupon) {
                    const legacyUsed = await Coupon.exists({
                        _id: validCoupon._id,
                        usedBy: req.user._id,
                    }).maxTimeMS(2500);

                    if (legacyUsed) {
                        return next(
                            CustomErrorHandler.badRequest('You have already used this coupon code once!')
                        );
                    }

                    try {
                        const redemptionDoc = await CouponRedemption.create({
                            coupon: validCoupon._id,
                            user: req.user._id,
                            order: codOrderId,
                            code: validCoupon.code,
                        });
                        claimedRedemptionId = redemptionDoc._id;
                    } catch (redeemErr) {
                        if (redeemErr?.code === 11000) {
                            return next(
                                CustomErrorHandler.badRequest(
                                    'You have already used this coupon code once!'
                                )
                            );
                        }
                        throw redeemErr;
                    }

                    await Coupon.updateOne(
                        { _id: validCoupon._id },
                        { $inc: { usedCount: 1 } }
                    );
                }

                // Oversell-proof atomic stock deduction (fail hone par coupon bhi release hoga)
                try {
                    await deductStockForOrderItems(orderItems);
                    codStockDeducted = true;
                } catch (stockErr) {
                    if (claimedRedemptionId && validCoupon) {
                        await rollbackCodCouponClaim(claimedRedemptionId, validCoupon._id);
                    }
                    return next(stockErr);
                }
            }

            let savedOrder;
            try {
                if (value.paymentMethod === 'COD') {
                    // COD + Stock confirm ho chuka hai -> sequential IST invoice number assign karein
                    invoiceNumber = await Counter.getNextInvoiceNumber();
                    invoiceGeneratedAt = new Date();
                }

                const newOrder = new Order({
                    ...(codOrderId ? { _id: codOrderId } : {}),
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
                    utrNumber: value.paymentMethod === 'ONLINE' ? null : safeUtrNumber,
                    stockDeducted: codStockDeducted,
                    stockRestored: false,
                    ...(value.paymentMethod === 'COD' && clientIdempotencyKey
                        ? { idempotencyKey: clientIdempotencyKey }
                        : {}),
                    ...(invoiceNumber ? { invoiceNumber, invoiceGeneratedAt } : {}),
                });

                savedOrder = await newOrder.save();
            } catch (saveErr) {
                if (codStockDeducted) {
                    await restoreStockForOrderItems(orderItems).catch((rbErr) => {
                        console.error('⚠️ COD order save rollback stock restore failed:', rbErr.message);
                    });
                }
                if (claimedRedemptionId && validCoupon) {
                    await rollbackCodCouponClaim(claimedRedemptionId, validCoupon._id);
                }
                throw saveErr;
            }

            if (value.paymentMethod === 'COD') {
                await Cart.findOneAndDelete({ user: req.user._id });

                // Non-blocking drop-off recovery update
                CheckoutDropoff.markUserRecovered(req.user._id, savedOrder._id).catch(() => {});

                // PRIVATE ADMIN ROOM ONLY
                const io = req.app.get('io');
                if (io) {
                    io.to('admins_room').emit('new-order-placed', savedOrder);
                }

                const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
                if (adminEmail) {
                    const safeCity = escapeHtml(savedOrder.shippingAddress.city);
                    const safeState = escapeHtml(savedOrder.shippingAddress.state);
                    const safeName = escapeHtml(savedOrder.shippingAddress.fullName);
                    const safePhone = escapeHtml(savedOrder.shippingAddress.phone);

                    dispatchEmailAsync(
                        {
                            email: adminEmail,
                            subject: sanitizeSubject(
                                `NEW COD ORDER - ₹${savedOrder.finalTotal} from ${savedOrder.shippingAddress.city}`
                            ),
                            message: `
                                <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #D4AF37;">
                                    <h2 style="color: #333;">New COD Order Received! 🚨</h2>
                                    <p><strong>Invoice No:</strong> ${escapeHtml(savedOrder.invoiceNumber || '')}</p>
                                    <p><strong>Order ID:</strong> ${savedOrder._id}</p>
                                    <p><strong>Order Value:</strong> ₹${savedOrder.finalTotal}</p>
                                    <p><strong>Customer:</strong> ${safeName} (${safePhone})</p>
                                    <p><strong>Location:</strong> ${safeCity}, ${safeState}</p>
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

    // 2. GET MY ORDERS (Customer — Fast .lean() Read)
    async myOrders(req, res, next) {
        try {
            await reconcilePendingOnlineOrders({
                userId: req.user._id,
                io: req.app.get('io'),
            });

            const orders = await Order.find({ user: req.user._id, ...VISIBLE_ORDER_FILTER })
                .sort({ createdAt: -1 })
                .lean()
                .maxTimeMS(4000);

            return res.status(200).json({
                success: true,
                message: 'Your order history fetched',
                data: orders,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. GET ALL ORDERS (Admin Control Room — Search, Status Filter, Counts & Pagination)
    async allOrders(req, res, next) {
        try {
            const rawPage = Number(req.query.page);
            const rawLimit = Number(req.query.limit);
            const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
            const limit = Number.isFinite(rawLimit)
                ? Math.min(100, Math.max(1, Math.floor(rawLimit)))
                : 10;
            const skip = (page - 1) * limit;

            const ALLOWED_FILTER_STATUSES = new Set([
                'PLACED',
                'PROCESSING',
                'SHIPPED',
                'DELIVERED',
                'RTO',
                'CANCELLED',
            ]);

            const rawStatus = String(req.query.status || 'ALL').trim().toUpperCase();
            const activeStatus = ALLOWED_FILTER_STATUSES.has(rawStatus) ? rawStatus : 'ALL';
            const rawSearch = String(req.query.search || '').trim().slice(0, 60);

            if (page === 1 && activeStatus === 'ALL' && !rawSearch) {
                await reconcilePendingOnlineOrders({ io: req.app.get('io') });
            }

            const escapeRegex = (val) => String(val).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

            const filter = { ...VISIBLE_ORDER_FILTER };
            if (activeStatus !== 'ALL') {
                filter.orderStatus = activeStatus;
            }

            if (rawSearch) {
                const cleanedSearch = rawSearch.replace(/^#/, '').trim();
                const safePattern = escapeRegex(cleanedSearch);
                const orConditions = [
                    { invoiceNumber: { $regex: safePattern, $options: 'i' } },
                    { 'shippingAddress.fullName': { $regex: safePattern, $options: 'i' } },
                    { 'shippingAddress.phone': { $regex: safePattern, $options: 'i' } },
                    { 'shipment.awbNumber': { $regex: safePattern, $options: 'i' } },
                ];

                if (mongoose.Types.ObjectId.isValid(cleanedSearch)) {
                    orConditions.push({ _id: new mongoose.Types.ObjectId(cleanedSearch) });
                } else if (/^[a-f0-9]{4,24}$/i.test(cleanedSearch)) {
                    orConditions.push({
                        $expr: {
                            $regexMatch: {
                                input: { $toString: '$_id' },
                                regex: `${escapeRegex(cleanedSearch)}$`,
                                options: 'i',
                            },
                        },
                    });
                }

                if (cleanedSearch.includes('@')) {
                    const matchedUsers = await User.find({
                        email: { $regex: safePattern, $options: 'i' },
                    })
                        .select('_id')
                        .limit(20)
                        .lean()
                        .maxTimeMS(2000);

                    if (matchedUsers.length > 0) {
                        orConditions.push({
                            user: { $in: matchedUsers.map((u) => u._id) },
                        });
                    }
                }

                filter.$or = orConditions;
            }

            const [orders, totalOrders, statusAgg] = await Promise.all([
                Order.find(filter)
                    .populate('user', 'full_name name email')
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean()
                    .maxTimeMS(4000),
                Order.countDocuments(filter).maxTimeMS(4000),
                Order.aggregate([
                    { $match: VISIBLE_ORDER_FILTER },
                    { $group: { _id: '$orderStatus', count: { $sum: 1 } } },
                ]).catch(() => []),
            ]);

            const statusCounts = {
                ALL: 0,
                PLACED: 0,
                PROCESSING: 0,
                SHIPPED: 0,
                DELIVERED: 0,
                RTO: 0,
                CANCELLED: 0,
            };

            for (const row of statusAgg) {
                const key = row?._id;
                const count = Number(row?.count || 0);
                statusCounts.ALL += count;
                if (key && Object.prototype.hasOwnProperty.call(statusCounts, key)) {
                    statusCounts[key] = count;
                }
            }

            return res.status(200).json({
                success: true,
                message: 'All orders fetched for admin',
                data: orders,
                meta: {
                    totalOrders,
                    currentPage: page,
                    totalPages: Math.max(1, Math.ceil(totalOrders / limit)),
                    limit,
                    statusCounts,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. UPDATE ORDER STATUS (Admin — Atomic State-Transition Guard + Auto ACID Refund & Stock Restore on Cancel)
    async updateStatus(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid order ID format.'));
            }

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

            // CANCELLED ya REFUNDED order ka paymentStatus galti se overwrite hone se rokein
            if (
                value.paymentStatus &&
                value.paymentStatus !== existingOrder.paymentStatus &&
                (existingOrder.orderStatus === 'CANCELLED' ||
                    existingOrder.paymentStatus === 'REFUNDED')
            ) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Cannot modify payment status of a cancelled or already refunded order.'
                    )
                );
            }

            let refundedWallet = null;
            let updatedOrder = null;

            // Admin cancelling a prepaid order -> ACID atomic instant wallet refund + stock restore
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

                        let needsSave = false;

                        // Double-restore-safe stock restoration
                        if (order.stockDeducted && !order.stockRestored) {
                            await restoreStockForOrderItems(order.orderItems, { session });
                            order.stockRestored = true;
                            needsSave = true;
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
                            needsSave = true;
                        }

                        if (needsSave) {
                            await order.save({ session });
                        }
                    });
                } finally {
                    await session.endSession();
                }

                updatedOrder = await Order.findById(id).populate('user', 'full_name name email');
            } else {
                const updatePayload = { ...value };

                if (updatePayload.orderStatus === 'DELIVERED') {
                    if (!updatePayload.paymentStatus) {
                        updatePayload.paymentStatus = 'COMPLETED';
                    }
                    if (!existingOrder.shipment?.deliveredAt) {
                        updatePayload['shipment.deliveredAt'] = new Date();
                    }
                }

                if (updatePayload.orderStatus === 'CANCELLED') {
                    if (!existingOrder.cancelledAt) {
                        updatePayload.cancelledAt = new Date();
                    }
                    if (!updatePayload.paymentStatus && existingOrder.paymentStatus === 'PENDING') {
                        updatePayload.paymentStatus = 'FAILED';
                    }
                }

                // Atomic precondition check: concurrent Customer Cancel vs Admin Update overwrite guard
                updatedOrder = await Order.findOneAndUpdate(
                    {
                        _id: id,
                        orderStatus: existingOrder.orderStatus,
                        paymentStatus: existingOrder.paymentStatus,
                    },
                    { $set: updatePayload },
                    { returnDocument: 'after' }
                ).populate('user', 'full_name name email');

                if (!updatedOrder) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'Order status changed concurrently. Please refresh and try again.'
                        )
                    );
                }

                // COD Admin Cancel -> Atomic double-restore-safe stock restoration
                if (updatedOrder.orderStatus === 'CANCELLED') {
                    const claimedRestore = await Order.findOneAndUpdate(
                        {
                            _id: updatedOrder._id,
                            stockDeducted: true,
                            stockRestored: { $ne: true },
                        },
                        { $set: { stockRestored: true } },
                        { returnDocument: 'after' }
                    )
                        .select('orderItems')
                        .lean();

                    if (claimedRestore) {
                        try {
                            await restoreStockForOrderItems(claimedRestore.orderItems);
                            updatedOrder.stockRestored = true;
                        } catch (restoreErr) {
                            await Order.updateOne(
                                { _id: updatedOrder._id },
                                { $set: { stockRestored: false } }
                            ).catch(() => {});
                            console.error('⚠️ Admin cancel stock restore failed:', restoreErr.message);
                        }
                    }
                }
            }

            // PRIVATE SOCKET ROOMS ONLY
            const io = req.app.get('io');
            emitOrderPrivateUpdate(io, updatedOrder, 'order-status-updated');
            if (io && refundedWallet) {
                const ownerId = updatedOrder.user?._id?.toString() || updatedOrder.user?.toString();
                if (ownerId) {
                    io.to(`user_${ownerId}`).emit('wallet-balance-updated', {
                        wallet: formatSafeWalletSocketPayload(refundedWallet),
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

    // 5. CANCEL ORDER + INSTANT ACID WALLET REFUND + STOCK RESTORE (Customer)
    async cancelOrder(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid order ID format.'));
            }

            const preCheck = await Order.findById(id).select('user orderStatus paymentStatus').lean();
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

                    let needsSave = false;

                    // Double-restore-safe stock restoration (Unpaid ONLINE orders par stockDeducted false hoga -> skip)
                    if (order.stockDeducted && !order.stockRestored) {
                        await restoreStockForOrderItems(order.orderItems, { session });
                        order.stockRestored = true;
                        needsSave = true;
                    }

                    if (order.paymentStatus === 'PENDING') {
                        order.paymentStatus = 'FAILED';
                        needsSave = true;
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
                            needsSave = true;
                        }
                    }

                    if (needsSave) {
                        await order.save({ session });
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
                        wallet: formatSafeWalletSocketPayload(refundedWallet),
                    });
                }
            }

            // NON-BLOCKING ADMIN ALERT EMAIL (HTML-escaped)
            const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
            if (adminEmail) {
                const safeName = escapeHtml(updatedOrder.shippingAddress?.fullName || '');
                const safePhone = escapeHtml(updatedOrder.shippingAddress?.phone || '');

                dispatchEmailAsync(
                    {
                        email: adminEmail,
                        subject: sanitizeSubject(
                            `ORDER CANCELLED - #${updatedOrder._id.toString().slice(-6).toUpperCase()}`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #ef4444;">
                                <h2 style="color: #ef4444;">Order Cancelled by Customer ⚠️</h2>
                                <p><strong>Order ID:</strong> ${updatedOrder._id}</p>
                                <p><strong>Customer:</strong> ${safeName} (${safePhone})</p>
                                <p><strong>Order Value:</strong> ₹${updatedOrder.finalTotal}</p>
                                <p><strong>Payment:</strong> ${escapeHtml(updatedOrder.paymentMethod)} (${escapeHtml(updatedOrder.paymentStatus)})</p>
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

    // 6. UPDATE SHIPMENT / AWB TRACKING (Admin — Atomic State Lock + Auto-Ship + Socket + Dispatch Email)
    async updateShipment(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid order ID format.'));
            }

            const shipmentSchema = Joi.object({
                courierName: Joi.string().trim().min(2).max(60).required(),
                awbNumber: Joi.string()
                    .trim()
                    .pattern(/^[A-Za-z0-9\-_]{5,50}$/)
                    .required()
                    .messages({
                        'string.pattern.base':
                            'AWB number must be 5-50 characters (letters, numbers, hyphen, or underscore only).',
                    }),
                trackingUrl: Joi.string()
                    .trim()
                    .uri({ scheme: ['https'] })
                    .max(500)
                    .allow('', null)
                    .optional()
                    .messages({
                        'string.uriCustomScheme': 'Tracking URL must start with https://',
                    }),
                estimatedDelivery: Joi.date().iso().allow('', null).optional(),
            });

            const { error, value } = shipmentSchema.validate(req.body, {
                stripUnknown: true,
            });
            if (error) return next(error);

            const existingOrder = await Order.findById(id)
                .select('orderStatus paymentMethod paymentStatus shipment shippingAddress user')
                .lean()
                .maxTimeMS(3000);

            if (!existingOrder) {
                return next(CustomErrorHandler.notFound('Order not found!'));
            }

            if (['CANCELLED', 'DELIVERED', 'RTO'].includes(existingOrder.orderStatus)) {
                return next(
                    CustomErrorHandler.badRequest(
                        `Cannot attach or update shipment on a ${existingOrder.orderStatus.toLowerCase()} order.`
                    )
                );
            }

            // Anti-Fraud Guard: Unpaid Razorpay order galti se ship hone se rokein
            if (
                existingOrder.paymentMethod === 'ONLINE' &&
                existingOrder.paymentStatus !== 'COMPLETED'
            ) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Cannot ship an unpaid Online order. Wait for payment completion first.'
                    )
                );
            }

            let finalTrackingUrl = '';
            try {
                finalTrackingUrl = resolveTrackingUrl({
                    courierName: value.courierName,
                    awbNumber: value.awbNumber,
                    customTrackingUrl: value.trackingUrl,
                });
            } catch (urlErr) {
                return next(CustomErrorHandler.badRequest(urlErr.message));
            }

            const alreadyShipped = existingOrder.orderStatus === 'SHIPPED';
            const shippedAt = existingOrder.shipment?.shippedAt || new Date();
            const estimatedDelivery = value.estimatedDelivery
                ? new Date(value.estimatedDelivery)
                : existingOrder.shipment?.estimatedDelivery || null;

            // Atomic guard: concurrent customer cancel hone par cancelled order SHIPPED na ho
            const updatedOrder = await Order.findOneAndUpdate(
                {
                    _id: id,
                    orderStatus: { $nin: ['CANCELLED', 'DELIVERED', 'RTO'] },
                },
                {
                    $set: {
                        orderStatus: 'SHIPPED',
                        'shipment.courierName': value.courierName,
                        'shipment.awbNumber': value.awbNumber,
                        'shipment.trackingUrl': finalTrackingUrl,
                        'shipment.shippedAt': shippedAt,
                        'shipment.estimatedDelivery': estimatedDelivery,
                    },
                },
                { returnDocument: 'after', runValidators: true }
            )
                .populate('user', 'full_name name email')
                .maxTimeMS(3000);

            if (!updatedOrder) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Order was cancelled or finalized before shipment could be attached.'
                    )
                );
            }

            // PRIVATE SOCKET ROOMS ONLY (Customer App.jsx + AdminOrders dono auto-sync honge)
            const io = req.app.get('io');
            emitOrderPrivateUpdate(io, updatedOrder, 'order-status-updated');

            // NON-BLOCKING CUSTOMER DISPATCH EMAIL (HTML-escaped)
            const customerEmail = updatedOrder.user?.email;
            if (customerEmail) {
                const shortOrderId = updatedOrder._id.toString().slice(-6).toUpperCase();
                const safeName = escapeHtml(
                    updatedOrder.shippingAddress?.fullName ||
                        updatedOrder.user?.full_name ||
                        'Valued Collector'
                );
                const safeCourier = escapeHtml(updatedOrder.shipment?.courierName || '');
                const safeAwb = escapeHtml(updatedOrder.shipment?.awbNumber || '');
                const safeTrackUrl = escapeHtml(updatedOrder.shipment?.trackingUrl || '');
                const formattedEta = estimatedDelivery
                    ? new Date(estimatedDelivery).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                      })
                    : '';

                dispatchEmailAsync(
                    {
                        email: customerEmail,
                        subject: sanitizeSubject(
                            alreadyShipped
                                ? `Tracking Updated for Order #${shortOrderId} — LuxeResin Art`
                                : `Your LuxeResin Art Order #${shortOrderId} Has Shipped!`
                        ),
                        message: `
                            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; background: #0a0a0a; color: #e5e5e5; padding: 28px; border: 1px solid #D4AF37; border-radius: 10px;">
                                <p style="color: #D4AF37; font-size: 11px; letter-spacing: 3px; text-transform: uppercase; margin: 0 0 8px;">LuxeResin Art Dispatch</p>
                                <h2 style="color: #FCF6BA; margin: 0 0 16px;">${alreadyShipped ? 'Shipment Tracking Updated' : 'Your Masterpiece Is On Its Way!'}</h2>
                                <p style="line-height: 1.6;">Hi ${safeName},</p>
                                <p style="line-height: 1.6;">Your handcrafted resin artifact (Order <strong>#${shortOrderId}</strong>) has been carefully packed and dispatched via insured courier.</p>
                                <div style="background: #141414; border: 1px solid #2a2a2a; padding: 16px; border-radius: 8px; margin: 20px 0;">
                                    <p style="margin: 6px 0;"><strong>Courier Partner:</strong> ${safeCourier}</p>
                                    <p style="margin: 6px 0;"><strong>AWB / Tracking No:</strong> ${safeAwb}</p>
                                    ${formattedEta ? `<p style="margin: 6px 0;"><strong>Estimated Delivery:</strong> ${escapeHtml(formattedEta)}</p>` : ''}
                                </div>
                                ${
                                    safeTrackUrl
                                        ? `<div style="margin: 24px 0;"><a href="${safeTrackUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background: #D4AF37; color: #000; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 4px;">Track Your Package ↗</a></div>`
                                        : ''
                                }
                                <p style="color: #888; font-size: 12px; margin-top: 24px;">Thank you for collecting with LuxeResin Art.</p>
                            </div>
                        `,
                    },
                    'Customer shipment dispatch'
                );
            }

            return res.status(200).json({
                success: true,
                message: alreadyShipped
                    ? 'Shipment tracking details updated.'
                    : `Order marked as SHIPPED via ${updatedOrder.shipment.courierName} (AWB: ${updatedOrder.shipment.awbNumber}).`,
                data: updatedOrder,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default orderController;