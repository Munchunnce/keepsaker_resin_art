import mongoose from 'mongoose';
import Razorpay from 'razorpay';
import crypto from 'crypto';
import { Order, Cart, Coupon } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import sendEmail from '../../utils/sendEmail.js';

const razorpayInstance = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Helper: Fire-and-forget email (HTTP response ko kabhi block nahi karega)
const dispatchEmailAsync = (mailOptions, label) => {
    sendEmail(mailOptions).catch((err) => {
        console.error(`❌ ${label} email failed:`, err.message);
    });
};

// REUSABLE ATOMIC FINALIZER (Frontend Verify + Razorpay Webhook dono isse call karenge)
export const finalizeStandardOrderPayment = async ({
    orderId = null,
    razorpayOrderId = null,
    razorpayPaymentId,
    expectedAmountInPaise = null,
    io = null,
    source = 'FRONTEND_VERIFY',
}) => {
    const query = orderId
        ? { _id: orderId }
        : { $or: [{ razorpayOrderId }, { utrNumber: razorpayOrderId }] };

    const preCheck = await Order.findOne(query);
    if (!preCheck) {
        throw CustomErrorHandler.notFound('Order not found!');
    }

    if (preCheck.paymentStatus === 'COMPLETED') {
        const existingPopulated = await Order.findById(preCheck._id).populate(
            'user',
            'full_name name email'
        );
        return { alreadyProcessed: true, order: existingPopulated };
    }

    if (expectedAmountInPaise !== null) {
        const orderAmountInPaise = Math.round(Number(preCheck.finalTotal) * 100);
        if (Number(expectedAmountInPaise) !== orderAmountInPaise) {
            throw CustomErrorHandler.badRequest('Paid amount mismatch detected! Verification rejected.');
        }
    }

    const session = await mongoose.startSession();
    let finalizedOrderId = null;
    let alreadyProcessed = false;

    try {
        await session.withTransaction(async () => {
            // Atomic Claim Lock: Concurrent verify + webhook mein sirf EK commit karega
            const updatedOrder = await Order.findOneAndUpdate(
                {
                    _id: preCheck._id,
                    paymentStatus: { $ne: 'COMPLETED' },
                },
                {
                    $set: {
                        paymentStatus: 'COMPLETED',
                        orderStatus: 'PROCESSING',
                        razorpayOrderId: razorpayOrderId || preCheck.razorpayOrderId,
                        transactionId: razorpayPaymentId,
                        utrNumber: razorpayPaymentId,
                    },
                },
                { returnDocument: 'after', session }
            );

            if (!updatedOrder) {
                alreadyProcessed = true;
                finalizedOrderId = preCheck._id;
                return;
            }

            if (updatedOrder.couponCode) {
                await Coupon.updateOne(
                    { code: updatedOrder.couponCode },
                    { $addToSet: { usedBy: updatedOrder.user } },
                    { session }
                );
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

    // PRIVATE SOCKET ROOMS ONLY (Zero global PII broadcast)
    if (io && populatedOrder) {
        const ownerId =
            populatedOrder.user?._id?.toString() || populatedOrder.user?.toString();

        io.to('admins_room').emit('new-order-placed', populatedOrder);
        io.to('admins_room').emit('order-status-updated', populatedOrder);
        if (ownerId) {
            io.to(`user_${ownerId}`).emit('order-status-updated', populatedOrder);
        }
    }

    // NON-BLOCKING EMAIL 1: Customer Order Confirmation
    if (populatedOrder?.user?.email) {
        const customerName =
            populatedOrder.user.full_name || populatedOrder.user.name || 'Customer';
        dispatchEmailAsync(
            {
                email: populatedOrder.user.email,
                subject: `LuxeResin Art - Order Confirmed! (ID: ${populatedOrder._id})`,
                message: `
                    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: auto; padding: 20px; border: 1px solid #D4AF37; border-radius: 10px;">
                        <h2 style="color: #D4AF37; text-align: center;">LuxeResin Art</h2>
                        <h3>Order Confirmation 🚀</h3>
                        <p>Hi ${customerName},</p>
                        <p>Thank you for your premium purchase! Your payment of <strong>₹${populatedOrder.finalTotal}</strong> was successful.</p>
                        <p><strong>Order ID:</strong> ${populatedOrder._id}</p>
                        <p><strong>Transaction ID:</strong> ${razorpayPaymentId}</p>
                        <hr style="border: 0; border-top: 1px solid #eee; margin: 20px 0;">
                        <p style="font-size: 12px; color: #777;">We are preparing your masterpiece. You will receive another update once it is shipped.</p>
                    </div>
                `,
            },
            `Customer order (${source})`
        );
    }

    // NON-BLOCKING EMAIL 2: Admin Notification
    const adminEmail = process.env.ADMIN_EMAIL || process.env.SMTP_MAIL;
    if (adminEmail && populatedOrder) {
        dispatchEmailAsync(
            {
                email: adminEmail,
                subject: `NEW PAID ORDER - ₹${populatedOrder.finalTotal} from ${populatedOrder.shippingAddress.city}`,
                message: `
                    <div style="font-family: Arial, sans-serif; padding: 20px; border: 2px dashed #333;">
                        <h2 style="color: #333;">New Online Order Paid! 🚨</h2>
                        <p><strong>Verified Via:</strong> ${source}</p>
                        <p><strong>Order ID:</strong> ${populatedOrder._id}</p>
                        <p><strong>Order Value:</strong> ₹${populatedOrder.finalTotal}</p>
                        <p><strong>Transaction ID:</strong> ${razorpayPaymentId}</p>
                        <p><strong>Customer Name:</strong> ${populatedOrder.shippingAddress.fullName}</p>
                        <p><strong>Customer Phone:</strong> ${populatedOrder.shippingAddress.phone}</p>
                        <p><strong>Shipping City:</strong> ${populatedOrder.shippingAddress.city}, ${populatedOrder.shippingAddress.state}</p>
                    </div>
                `,
            },
            `Admin order (${source})`
        );
    }

    return { alreadyProcessed: false, order: populatedOrder };
};

const paymentController = {
    // 1. GENERATE RAZORPAY ORDER
    async createRazorpayOrder(req, res, next) {
        try {
            const { orderId } = req.body;
            if (!orderId) {
                return next(CustomErrorHandler.badRequest('Order ID is required.'));
            }

            const order = await Order.findById(orderId);
            if (!order) return next(CustomErrorHandler.notFound('Order not found!'));

            // SECURITY: IDOR Check (403 Forbidden taaki axios token refresh loop na chalaye)
            if (req.user && order.user.toString() !== req.user._id.toString()) {
                return next(CustomErrorHandler.forbidden('Not authorized to pay for this order.'));
            }

            if (order.orderStatus === 'CANCELLED') {
                return next(CustomErrorHandler.badRequest('Cannot pay for a cancelled order.'));
            }

            if (order.paymentStatus === 'COMPLETED') {
                return next(
                    CustomErrorHandler.badRequest('Payment is already completed for this order.')
                );
            }

            const amountInPaise = Math.round(Number(order.finalTotal) * 100);
            if (!amountInPaise || amountInPaise < 100) {
                return next(
                    CustomErrorHandler.badRequest('Invalid order amount for online payment.')
                );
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
            const { razorpay_order_id, razorpay_payment_id, razorpay_signature, orderId } = req.body;

            if (!razorpay_order_id || !razorpay_payment_id || !razorpay_signature || !orderId) {
                return next(
                    CustomErrorHandler.badRequest('Missing Razorpay verification parameters.')
                );
            }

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

            // SECURITY 2: Idempotency Guard
            if (order.paymentStatus === 'COMPLETED') {
                return res.status(200).json({
                    success: true,
                    message: 'Payment already verified.',
                    data: order,
                });
            }

            // SECURITY 3: Order-ID Binding Check (Dedicated field + legacy fallback)
            const expectedOrderId = order.razorpayOrderId || order.utrNumber;
            if (!expectedOrderId || expectedOrderId !== razorpay_order_id) {
                return next(
                    CustomErrorHandler.badRequest('Razorpay Order ID mismatch! Verification rejected.')
                );
            }

            // SECURITY 4: Timing-Safe HMAC Signature Check
            const body = `${razorpay_order_id}|${razorpay_payment_id}`;
            const expectedSignature = crypto
                .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                .update(body)
                .digest('hex');

            const expectedBuf = Buffer.from(expectedSignature, 'utf8');
            const receivedBuf = Buffer.from(String(razorpay_signature), 'utf8');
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
                razorpayOrderId: razorpay_order_id,
                razorpayPaymentId: razorpay_payment_id,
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