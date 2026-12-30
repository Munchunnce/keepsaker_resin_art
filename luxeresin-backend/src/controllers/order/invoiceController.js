import mongoose from 'mongoose';
import { Order, Counter } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { streamInvoicePdf } from '../../utils/invoicePdfStream.js';

// Single-flight lock so parallel clicks on an unnumbered legacy/Razorpay order never double-allocate a sequence
const inflightInvoiceLocks = new Map();

const ensureInvoiceNumber = async (order) => {
    if (order.invoiceNumber) {
        return {
            invoiceNumber: order.invoiceNumber,
            invoiceGeneratedAt: order.invoiceGeneratedAt || order.createdAt,
        };
    }

    const orderKey = String(order._id);
    if (inflightInvoiceLocks.has(orderKey)) {
        return inflightInvoiceLocks.get(orderKey);
    }

    const promise = (async () => {
        // Re-check fresh DB state inside lock
        const fresh = await Order.findById(order._id)
            .select('invoiceNumber invoiceGeneratedAt createdAt orderStatus')
            .lean()
            .maxTimeMS(2500);

        if (!fresh) {
            throw CustomErrorHandler.notFound('Order not found.');
        }

        if (['CANCELLED', 'RTO'].includes(fresh.orderStatus)) {
            throw CustomErrorHandler.badRequest(
                'Invoice is not available for cancelled or RTO orders.'
            );
        }

        if (fresh.invoiceNumber) {
            return {
                invoiceNumber: fresh.invoiceNumber,
                invoiceGeneratedAt: fresh.invoiceGeneratedAt || fresh.createdAt,
            };
        }

        const nextInvoiceNumber = await Counter.getNextInvoiceNumber({
            date: fresh.createdAt || order.createdAt || new Date(),
        });
        const generatedAt = new Date();

        const updated = await Order.findOneAndUpdate(
            {
                _id: order._id,
                orderStatus: { $nin: ['CANCELLED', 'RTO'] },
                $or: [
                    { invoiceNumber: { $exists: false } },
                    { invoiceNumber: null },
                    { invoiceNumber: '' },
                ],
            },
            {
                $set: {
                    invoiceNumber: nextInvoiceNumber,
                    invoiceGeneratedAt: generatedAt,
                },
            },
            { returnDocument: 'after' }
        )
            .select('invoiceNumber invoiceGeneratedAt')
            .lean()
            .maxTimeMS(2500);

        if (updated?.invoiceNumber) {
            return {
                invoiceNumber: updated.invoiceNumber,
                invoiceGeneratedAt: updated.invoiceGeneratedAt || generatedAt,
            };
        }

        // Another worker assigned it first or order was concurrently cancelled
        const winner = await Order.findById(order._id)
            .select('invoiceNumber invoiceGeneratedAt orderStatus')
            .lean()
            .maxTimeMS(2500);

        if (['CANCELLED', 'RTO'].includes(winner?.orderStatus)) {
            throw CustomErrorHandler.badRequest(
                'Invoice is not available for cancelled or RTO orders.'
            );
        }

        return {
            invoiceNumber: winner?.invoiceNumber || nextInvoiceNumber,
            invoiceGeneratedAt: winner?.invoiceGeneratedAt || generatedAt,
        };
    })();

    inflightInvoiceLocks.set(orderKey, promise);
    try {
        return await promise;
    } finally {
        inflightInvoiceLocks.delete(orderKey);
    }
};

const invoiceController = {
    // GET /api/order/:id/invoice (Owner Customer OR Admin — IDOR Protected)
    async downloadOrderInvoice(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid order ID format.'));
            }

            const order = await Order.findById(id)
                .populate('user', 'full_name email')
                .lean()
                .maxTimeMS(3500);

            if (!order) {
                return next(CustomErrorHandler.notFound('Order not found.'));
            }

            // IDOR Security Check: Only order owner or Admin allowed (fail-closed)
            const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
            const ownerId = order.user?._id?.toString() || order.user?.toString();
            const requesterId = req.user?._id?.toString() || req.user?.id?.toString();

            if (!isAdmin && (!ownerId || !requesterId || ownerId !== requesterId)) {
                return next(
                    CustomErrorHandler.forbidden('You are not authorized to access this invoice.')
                );
            }

            // Business Compliance Guards: No valid invoice on Cancelled, RTO, Refunded, or Unpaid Prepaid orders
            if (order.orderStatus === 'CANCELLED') {
                return next(
                    CustomErrorHandler.badRequest('Invoice is not available for cancelled orders.')
                );
            }

            if (order.orderStatus === 'RTO') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice is not available for Return to Origin (RTO) orders.'
                    )
                );
            }

            if (order.paymentStatus === 'FAILED') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice is not available for orders with failed payment.'
                    )
                );
            }

            if (order.paymentStatus === 'REFUNDED') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice is not available for refunded orders.'
                    )
                );
            }

            if (
                (order.paymentMethod === 'ONLINE' || order.paymentMethod === 'LUXERESIN_PAY') &&
                order.paymentStatus !== 'COMPLETED'
            ) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice will be available once your payment is confirmed.'
                    )
                );
            }

            // Ensure GST-compliant sequential invoice number exists
            const invoiceMeta = await ensureInvoiceNumber(order);
            const enrichedOrder = {
                ...order,
                invoiceNumber: invoiceMeta.invoiceNumber,
                invoiceGeneratedAt: invoiceMeta.invoiceGeneratedAt,
            };

            // Private PII Cache Guard (shared browser/proxy par invoice cache na ho)
            res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');

            // Zero-buffer PDF stream directly to HTTP response
            return await streamInvoicePdf(enrichedOrder, res);
        } catch (err) {
            if (res.headersSent) {
                if (!res.writableEnded) res.end();
                return undefined;
            }
            return next(err);
        }
    },
};

export default invoiceController;