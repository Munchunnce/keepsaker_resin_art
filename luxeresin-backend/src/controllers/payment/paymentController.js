import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import {
    Order,
    Cart,
    Coupon,
    CouponRedemption,
    Counter,
    CheckoutDropoff,
} from '../../models/index.js';
import {
    assertStockAvailable,
    deductStockForOrderItems,
} from '../../utils/inventoryGuard.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Concurrent GET /cart + GET /my-orders calls par duplicate Razorpay API hits rokne ke liye
const inFlightReconciliations = new Map();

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

// Helper: Fire-and-forget email (HTTP response ko kabhi block nahi karega)
const dispatchEmailAsync = (mailOptions, label) => {
    sendEmail(mailOptions).catch((err) => {
        console.error(`❌ ${label} email failed:`, err.message);
    });
};

// REUSABLE ATOMIC FINALIZER (Frontend Verify + Razorpay Webhook + Auto-Reconcile)
export const finalizeStandardOrderPayment = async ({
    orderId = null,
    razorpayOrderId = null,
    razorpayPaymentId,
    expectedAmountInPaise = null,
    io = null,
    source = 'FRONTEND_VERIFY',
}) => {
    if (orderId && !mongoose.Types.ObjectId.isValid(orderId)) {
        throw CustomErrorHandler.badRequest('Invalid order ID format.');
    }
    if (!orderId && !razorpayOrderId) {
        throw CustomErrorHandler.badRequest('Missing order reference identifier.');
    }
    if (typeof razorpayPaymentId !== 'string' || !razorpayPaymentId.trim()) {
        throw CustomErrorHandler.badRequest('Missing valid Razorpay payment ID.');
    }

    const cleanPaymentId = razorpayPaymentId.trim();

    // STRICT LOOKUP: Kabhi bhi user-supplied utrNumber ko razorpayOrderId ke roop mein trust mat karein
    const query = orderId ? { _id: orderId } : { razorpayOrderId };

    const preCheck = await Order.findOne(query);
    if (!preCheck) {
        throw CustomErrorHandler.notFound('Order not found!');
    }

    if (preCheck.paymentMethod !== 'ONLINE') {
        throw CustomErrorHandler.badRequest(
            'Online payment verification is only valid for ONLINE orders.'
        );
    }

    if (preCheck.paymentStatus === 'COMPLETED' || preCheck.paymentStatus === 'REFUNDED') {
        const existingPopulated = await Order.findById(preCheck._id).populate(
            'user',
            'full_name name email'
        );
        return { alreadyProcessed: true, order: existingPopulated };
    }

    if (expectedAmountInPaise !== null) {
        const orderAmountInPaise = Math.round(Number(preCheck.finalTotal) * 100);
        if (Number(expectedAmountInPaise) !== orderAmountInPaise) {
            throw CustomErrorHandler.badRequest(
                'Paid amount mismatch detected! Verification rejected.'
            );
        }
    }

    const session = await mongoose.startSession();
    let finalizedOrderId = null;
    let alreadyProcessed = false;

    try {
        await session.withTransaction(async () => {
            // Replay Guard: Ek hi razorpayPaymentId kabhi 2 alag orders par apply na ho
            const duplicatePaymentOrder = await Order.findOne({
                transactionId: cleanPaymentId,
                _id: { $ne: preCheck._id },
            })
                .select('_id')
                .session(session)
                .lean();

            if (duplicatePaymentOrder) {
                throw CustomErrorHandler.badRequest(
                    'This payment transaction has already been applied to another order.'
                );
            }

            // Atomic Claim Lock: Concurrent verify + webhook + auto-reconcile mein sirf EK commit karega
            const updatedOrder = await Order.findOneAndUpdate(
                {
                    _id: preCheck._id,
                    paymentMethod: 'ONLINE',
                    paymentStatus: { $nin: ['COMPLETED', 'REFUNDED'] },
                },
                {
                    $set: {
                        paymentStatus: 'COMPLETED',
                        orderStatus: 'PROCESSING',
                        razorpayOrderId: razorpayOrderId || preCheck.razorpayOrderId,
                        transactionId: cleanPaymentId,
                        utrNumber: cleanPaymentId,
                        stockDeducted: true,
                    },
                    $unset: {
                        cancelledAt: 1,
                    },
                },
                { returnDocument: 'after', session }
            );

            if (!updatedOrder) {
                alreadyProcessed = true;
                finalizedOrderId = preCheck._id;
                return;
            }

            // Online paid order ke liye atomic sequential IST invoice number generate karein
            if (!updatedOrder.invoiceNumber) {
                const invoiceNumber = await Counter.getNextInvoiceNumber({ session });
                await Order.updateOne(
                    { _id: updatedOrder._id },
                    {
                        $set: {
                            invoiceNumber,
                            invoiceGeneratedAt: new Date(),
                        },
                    },
                    { session }
                );
            }

            if (!preCheck.stockDeducted) {
                await deductStockForOrderItems(updatedOrder.orderItems, {
                    session,
                    allowSoftClamp: true,
                });
            }

            // Infinite-scale atomic coupon redemption recording (captured payment kabhi fail nahi hogi)
            if (updatedOrder.couponCode) {
                const couponDoc = await Coupon.findOne({ code: updatedOrder.couponCode })
                    .select('_id code')
                    .session(session)
                    .lean();

                if (couponDoc) {
                    const alreadyRedeemed = await hasUserRedeemedCoupon(
                        couponDoc._id,
                        updatedOrder.user,
                        session
                    );

                    if (!alreadyRedeemed) {
                        await CouponRedemption.create(
                            [
                                {
                                    coupon: couponDoc._id,
                                    user: updatedOrder.user,
                                    order: updatedOrder._id,
                                    code: couponDoc.code,
                                },
                            ],
                            { session }
                        );

                        await Coupon.updateOne(
                            { _id: couponDoc._id },
                            { $inc: { usedCount: 1 } },
                            { session }
                        );
                    }
                }
            }

            await Cart.findOneAndDelete({ user: updatedOrder.user }, { session });
            finalizedOrderId = updatedOrder._id;
        });
    } finally {
        await session.endSession();
    }

    const populatedOrder = await Order.findById(finalizedOrderId).populate(
        'user',
        'full_name name email'
    );

    if (alreadyProcessed) {
        return { alreadyProcessed: true, order: populatedOrder };
    }

    // (Frontend Verify + Webhook + Auto-Reconcile teeno cover honge)
    const recoveredUserId = populatedOrder?.user?._id || populatedOrder?.user || preCheck.user;
    if (recoveredUserId && populatedOrder?._id) {
        CheckoutDropoff.markUserRecovered(recoveredUserId, populatedOrder._id).catch(() => {});
    }

    // PRIVATE SOCKET ROOMS ONLY (Zero global PII broadcast)
    if (io && populatedOrder) {
        const ownerId = populatedOrder.user?._id?.toString() || populatedOrder.user?.toString();

        io.to('admins_room').emit('new-order-placed', populatedOrder);
        io.to('admins_room').emit('order-status-updated', populatedOrder);
        if (ownerId) {
            io.to(`user_${ownerId}`).emit('order-status-updated', populatedOrder);
        }
    }

    const safePaymentId = escapeHtml(cleanPaymentId);

    // NON-BLOCKING EMAIL 1: Customer Order Confirmation
    if (populatedOrder?.user?.email) {
        const safeCustomerName = escapeHtml(
            populatedOrder.user.full_name || populatedOrder.user.name || 'Customer'
        );
        dispatchEmailAsync(
            {
                email: populatedOrder.user.email,
                subject: sanitizeSubject(
                    `LuxeResin Art Order Confirmed (#${populatedOrder._id.toString().slice(-6).toUpperCase()})`
                ),
                message: `
                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                        <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art</h2>
                        <h3>Order Confirmation</h3>
                        <p>Hi ${safeCustomerName},</p>
                        <p>Thank you for your purchase. Your payment of <strong>₹${Number(populatedOrder.finalTotal).toLocaleString('en-IN')}</strong> was successful.</p>
                        ${populatedOrder.invoiceNumber ? `<p><strong>Invoice No:</strong> ${escapeHtml(populatedOrder.invoiceNumber)}</p>` : ''}
                        <p><strong>Order ID:</strong> ${populatedOrder._id}</p>
                        <p><strong>Transaction ID:</strong> ${safePaymentId}</p>
                        <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                        <p style="font-size: 12px; color: #777;">We are preparing your order. You will receive another update once it is shipped.</p>
                    </div>
                `,
            },
            `Customer order (${source})`
        );
    }

    // NON-BLOCKING EMAIL 2: Admin Notification
    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
    if (adminEmail && populatedOrder) {
        const safeName = escapeHtml(populatedOrder.shippingAddress?.fullName || '');
        const safePhone = escapeHtml(populatedOrder.shippingAddress?.phone || '');
        const safeCity = escapeHtml(populatedOrder.shippingAddress?.city || '');
        const safeState = escapeHtml(populatedOrder.shippingAddress?.state || '');

        dispatchEmailAsync(
            {
                email: adminEmail,
                subject: sanitizeSubject(
                    `NEW PAID ORDER - Rs. ${populatedOrder.finalTotal} from ${populatedOrder.shippingAddress?.city || 'Customer'}`
                ),
                message: `
                    <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #333;">
                        <h2 style="color: #333;">New Online Order Paid</h2>
                        <p><strong>Verified Via:</strong> ${escapeHtml(source)}</p>
                        ${populatedOrder.invoiceNumber ? `<p><strong>Invoice No:</strong> ${escapeHtml(populatedOrder.invoiceNumber)}</p>` : ''}
                        <p><strong>Order ID:</strong> ${populatedOrder._id}</p>
                        <p><strong>Order Value:</strong> ₹${Number(populatedOrder.finalTotal).toLocaleString('en-IN')}</p>
                        <p><strong>Transaction ID:</strong> ${safePaymentId}</p>
                        <p><strong>Customer Name:</strong> ${safeName}</p>
                        <p><strong>Customer Phone:</strong> ${safePhone}</p>
                        <p><strong>Shipping City:</strong> ${safeCity}, ${safeState}</p>
                    </div>
                `,
            },
            `Admin order (${source})`
        );
    }

    return { alreadyProcessed: false, order: populatedOrder };
};

// LAYER 2 AUTO-RECONCILE: Tab-close / network-drop protection for Standard Online Orders
export const reconcilePendingOnlineOrders = async ({ userId = null, io = null } = {}) => {
    try {
        if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) return;

        const fortyEightHoursAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);

        const filter = {
            paymentMethod: 'ONLINE',
            paymentStatus: 'PENDING',
            orderStatus: { $ne: 'CANCELLED' },
            razorpayOrderId: { $exists: true, $ne: null },
            createdAt: { $gte: fortyEightHoursAgo },
        };

        if (userId) {
            filter.user = userId;
        }

        const pendingOrders = await Order.find(filter)
            .select('_id user razorpayOrderId finalTotal createdAt')
            .sort({ createdAt: -1 })
            .limit(userId ? 5 : 10)
            .lean();

        if (!pendingOrders.length) return;

        await Promise.allSettled(
            pendingOrders.map((order) => {
                const lockKey = order.razorpayOrderId;
                if (inFlightReconciliations.has(lockKey)) {
                    return inFlightReconciliations.get(lockKey);
                }

                const task = (async () => {
                    try {
                        const paymentsRes = await razorpayInstance.orders.fetchPayments(
                            order.razorpayOrderId
                        );
                        const items = Array.isArray(paymentsRes?.items) ? paymentsRes.items : [];
                        const capturedPayment = items.find(
                            (p) =>
                                p?.status === 'captured' &&
                                (!p.currency || String(p.currency).toUpperCase() === 'INR') &&
                                Number.isSafeInteger(Number(p.amount)) &&
                                Number(p.amount) > 0
                        );

                        if (capturedPayment) {
                            await finalizeStandardOrderPayment({
                                orderId: order._id,
                                razorpayOrderId: order.razorpayOrderId,
                                razorpayPaymentId: capturedPayment.id,
                                expectedAmountInPaise: Number(capturedPayment.amount),
                                io,
                                source: 'AUTO_RECONCILE',
                            });
                            return;
                        }

                        // 30 min se purane abandoned/unpaid online orders ko clean karein
                        const hasPendingAuth = items.some((p) =>
                            ['created', 'authorized'].includes(p?.status)
                        );
                        if (!hasPendingAuth && new Date(order.createdAt) < thirtyMinutesAgo) {
                            await Order.updateOne(
                                { _id: order._id, paymentStatus: 'PENDING' },
                                {
                                    $set: {
                                        paymentStatus: 'FAILED',
                                        orderStatus: 'CANCELLED',
                                        cancelledAt: new Date(),
                                    },
                                }
                            );
                        }
                    } catch (err) {
                        console.error(
                            `⚠️ Order auto-reconcile skipped for ${order.razorpayOrderId}:`,
                            err.message
                        );
                    } finally {
                        inFlightReconciliations.delete(lockKey);
                    }
                })();

                inFlightReconciliations.set(lockKey, task);
                return task;
            })
        );
    } catch (err) {
        // Reconciliation error kabhi bhi GET /cart ya GET /orders ko crash nahi karega
        console.error('⚠️ Order auto-reconcile batch error:', err.message);
    }
};

const paymentController = {
    // 1. GENERATE RAZORPAY ORDER
    async createRazorpayOrder(req, res, next) {
        try {
            if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const { orderId } = req.body;
            if (!orderId || !mongoose.Types.ObjectId.isValid(orderId)) {
                return next(CustomErrorHandler.badRequest('Valid Order ID is required.'));
            }

            const order = await Order.findById(orderId);
            if (!order) return next(CustomErrorHandler.notFound('Order not found!'));

            // SECURITY 1: IDOR Check (403 Forbidden taaki axios token refresh loop na chalaye)
            if (req.user && order.user.toString() !== req.user._id.toString()) {
                return next(CustomErrorHandler.forbidden('Not authorized to pay for this order.'));
            }

            // SECURITY 2: Sirf ONLINE payment method orders hi Razorpay flow mein aa sakte hain
            if (order.paymentMethod !== 'ONLINE') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Online payment is not applicable for this order payment method.'
                    )
                );
            }

            if (['CANCELLED', 'SHIPPED', 'DELIVERED', 'RTO'].includes(order.orderStatus)) {
                return next(
                    CustomErrorHandler.badRequest(
                        `Cannot initiate payment for a ${order.orderStatus.toLowerCase()} order.`
                    )
                );
            }

            if (order.paymentStatus === 'COMPLETED' || order.paymentStatus === 'REFUNDED') {
                return next(
                    CustomErrorHandler.badRequest('Payment is already finalized for this order.')
                );
            }

            // SECURITY 3: Single-use coupon multi-order reuse guard (Infinite-scale dual check)
            if (order.couponCode) {
                const coupon = await Coupon.findOne({ code: order.couponCode })
                    .select('_id isActive expiryDate')
                    .lean()
                    .maxTimeMS(2500);

                const alreadyUsed = coupon
                    ? await hasUserRedeemedCoupon(coupon._id, order.user)
                    : false;

                if (
                    !coupon ||
                    !coupon.isActive ||
                    new Date(coupon.expiryDate) < new Date() ||
                    alreadyUsed
                ) {
                    return next(
                        CustomErrorHandler.badRequest(
                            'Applied coupon is no longer valid or has already been used. Please create a fresh order.'
                        )
                    );
                }
            }

            // Razorpay checkout khulne se pehle live stock verify karein
            await assertStockAvailable(order.orderItems);

            const amountInPaise = Math.round(Number(order.finalTotal) * 100);
            if (!Number.isFinite(amountInPaise) || amountInPaise < 100) {
                return next(
                    CustomErrorHandler.badRequest('Invalid order amount for online payment.')
                );
            }

            // IDEMPOTENCY: Existing razorpayOrderId hone par overwrite mat karein (orphaned UPI guard)
            if (order.razorpayOrderId) {
                try {
                    const existingRzp = await razorpayInstance.orders.fetch(order.razorpayOrderId);
                    if (existingRzp?.status === 'paid') {
                        await reconcilePendingOnlineOrders({
                            userId: order.user,
                            io: req.app.get('io'),
                        });
                        return next(
                            CustomErrorHandler.badRequest(
                                'Payment has already been received for this order. Please check My Orders.'
                            )
                        );
                    }
                    if (
                        ['created', 'attempted'].includes(existingRzp?.status) &&
                        Number(existingRzp?.amount) === amountInPaise
                    ) {
                        return res.status(200).json({
                            success: true,
                            data: existingRzp,
                        });
                    }
                } catch {
                    // Existing order fetch fail hone par neeche fresh Razorpay order banega
                }
            }

            const razorpayOrder = await razorpayInstance.orders.create({
                amount: amountInPaise,
                currency: 'INR',
                receipt: `receipt_${order._id}`,
                notes: {
                    type: 'STANDARD_ORDER',
                    orderId: order._id.toString(),
                    userId: order.user.toString(),
                },
            });

            order.razorpayOrderId = razorpayOrder.id;
            await order.save();

            return res.status(200).json({
                success: true,
                data: razorpayOrder,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. VERIFY PAYMENT SIGNATURE (Hardened Zero-Trust Check)
    async verifyPayment(req, res, next) {
        try {
            const keySecret = process.env.RAZORPAY_KEY_SECRET;
            if (!keySecret) {
                return next(CustomErrorHandler.serverError('Payment gateway is not configured.'));
            }

            const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId } = req.body;

            if (
                typeof razorpay_order_id !== 'string' ||
                typeof razorpay_payment_id !== 'string' ||
                typeof razorpay_signature !== 'string' ||
                !razorpay_order_id.trim() ||
                !razorpay_payment_id.trim() ||
                !razorpay_signature.trim() ||
                !orderId ||
                !mongoose.Types.ObjectId.isValid(orderId)
            ) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Missing or invalid Razorpay verification parameters.'
                    )
                );
            }

            const cleanOrderId = razorpay_order_id.trim();
            const cleanPaymentId = razorpay_payment_id.trim();
            const cleanSignature = razorpay_signature.trim().toLowerCase();

            const order = await Order.findById(orderId);
            if (!order) {
                return next(CustomErrorHandler.notFound('Order not found!'));
            }

            // SECURITY 1: Ownership Check (403)
            if (req.user && order.user.toString() !== req.user._id.toString()) {
                return next(
                    CustomErrorHandler.forbidden('Not authorized to verify this order.')
                );
            }

            // SECURITY 2: Payment Method & State Guard
            if (order.paymentMethod !== 'ONLINE') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Payment verification is only allowed for ONLINE orders.'
                    )
                );
            }

            if (order.paymentStatus === 'REFUNDED') {
                return next(
                    CustomErrorHandler.badRequest('This order has already been refunded.')
                );
            }

            // SECURITY 3: Idempotency Guard
            if (order.paymentStatus === 'COMPLETED') {
                return res.status(200).json({
                    success: true,
                    message: 'Payment already verified.',
                    data: order,
                });
            }

            // SECURITY 4: STRICT Server-Generated Order-ID Binding (NO utrNumber fallback!)
            const expectedOrderId = order.razorpayOrderId;
            if (!expectedOrderId || expectedOrderId !== cleanOrderId) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Razorpay Order ID mismatch! Verification rejected.'
                    )
                );
            }

            // SECURITY 5: Timing-Safe HMAC Signature Check
            const body = `${cleanOrderId}|${cleanPaymentId}`;
            const expectedSignature = crypto
                .createHmac('sha256', keySecret)
                .update(body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const receivedBuf = Buffer.from(cleanSignature, 'utf8');
            const isAuthentic =
                expectedBuf.length === receivedBuf.length &&
                crypto.timingSafeEqual(expectedBuf, receivedBuf);

            if (!isAuthentic) {
                return next(
                    CustomErrorHandler.badRequest('Invalid Payment Signature! Payment Failed.')
                );
            }

            const result = await finalizeStandardOrderPayment({
                orderId: order._id,
                razorpayOrderId: cleanOrderId,
                razorpayPaymentId: cleanPaymentId,
                io: req.app.get('io'),
                source: 'FRONTEND_VERIFY',
            });

            return res.status(200).json({
                success: true,
                message: result.alreadyProcessed
                    ? 'Payment already verified.'
                    : 'Payment Verified Successfully! ⚡',
                data: result.order,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default paymentController;