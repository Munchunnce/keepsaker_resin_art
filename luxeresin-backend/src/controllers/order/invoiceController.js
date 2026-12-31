import mongoose from 'mongoose';
import { Order, CustomArtRequest, Counter } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { streamInvoicePdf, streamBespokeInvoicePdf } from '../../utils/invoicePdfStream.js';

// Single-flight lock (prefixed by domain so Order & Bespoke IDs never collide)
const inflightInvoiceLocks = new Map();

const ensureOrderInvoiceNumber = async (order) => {
    if (order.invoiceNumber) {
        return {
            invoiceNumber: order.invoiceNumber,
            invoiceGeneratedAt: order.invoiceGeneratedAt || order.createdAt,
        };
    }

    const lockKey = `order:${String(order._id)}`;
    if (inflightInvoiceLocks.has(lockKey)) {
        return inflightInvoiceLocks.get(lockKey);
    }

    const promise = (async () => {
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

    inflightInvoiceLocks.set(lockKey, promise);
    try {
        return await promise;
    } finally {
        inflightInvoiceLocks.delete(lockKey);
    }
};

const ensureBespokeInvoiceNumber = async (request) => {
    if (request.invoiceNumber) {
        return {
            invoiceNumber: request.invoiceNumber,
            invoiceGeneratedAt:
                request.invoiceGeneratedAt || request.paidAt || request.createdAt,
        };
    }

    const lockKey = `bespoke:${String(request._id)}`;
    if (inflightInvoiceLocks.has(lockKey)) {
        return inflightInvoiceLocks.get(lockKey);
    }

    const promise = (async () => {
        const fresh = await CustomArtRequest.findById(request._id)
            .select('invoiceNumber invoiceGeneratedAt paidAt createdAt status paymentStatus')
            .lean()
            .maxTimeMS(2500);

        if (!fresh) {
            throw CustomErrorHandler.notFound('Custom art request not found.');
        }

        if (
            ['CANCELLED', 'REJECTED'].includes(fresh.status) ||
            fresh.paymentStatus !== 'COMPLETED'
        ) {
            throw CustomErrorHandler.badRequest(
                'Invoice is only available for confirmed, fully paid bespoke commissions.'
            );
        }

        if (fresh.invoiceNumber) {
            return {
                invoiceNumber: fresh.invoiceNumber,
                invoiceGeneratedAt:
                    fresh.invoiceGeneratedAt || fresh.paidAt || fresh.createdAt,
            };
        }

        const nextInvoiceNumber = await Counter.getNextInvoiceNumber({
            date: fresh.paidAt || fresh.createdAt || new Date(),
        });
        const generatedAt = new Date();

        const updated = await CustomArtRequest.findOneAndUpdate(
            {
                _id: request._id,
                paymentStatus: 'COMPLETED',
                status: { $nin: ['CANCELLED', 'REJECTED'] },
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

        const winner = await CustomArtRequest.findById(request._id)
            .select('invoiceNumber invoiceGeneratedAt status paymentStatus')
            .lean()
            .maxTimeMS(2500);

        if (
            ['CANCELLED', 'REJECTED'].includes(winner?.status) ||
            winner?.paymentStatus !== 'COMPLETED'
        ) {
            throw CustomErrorHandler.badRequest(
                'Invoice is only available for confirmed, fully paid bespoke commissions.'
            );
        }

        return {
            invoiceNumber: winner?.invoiceNumber || nextInvoiceNumber,
            invoiceGeneratedAt: winner?.invoiceGeneratedAt || generatedAt,
        };
    })();

    inflightInvoiceLocks.set(lockKey, promise);
    try {
        return await promise;
    } finally {
        inflightInvoiceLocks.delete(lockKey);
    }
};

const invoiceController = {
    // 1. GET /api/order/:id/invoice (Owner Customer OR Admin — IDOR Protected)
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

            // Fail-closed IDOR Check
            const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
            const ownerId = order.user?._id?.toString() || order.user?.toString();
            const requesterId = req.user?._id?.toString() || req.user?.id?.toString();

            if (!isAdmin && (!ownerId || !requesterId || ownerId !== requesterId)) {
                return next(
                    CustomErrorHandler.forbidden('You are not authorized to access this invoice.')
                );
            }

            // Business Compliance Guards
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
                    CustomErrorHandler.badRequest('Invoice is not available for refunded orders.')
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

            const invoiceMeta = await ensureOrderInvoiceNumber(order);
            const enrichedOrder = {
                ...order,
                invoiceNumber: invoiceMeta.invoiceNumber,
                invoiceGeneratedAt: invoiceMeta.invoiceGeneratedAt,
            };

            return streamInvoicePdf(enrichedOrder, res);
        } catch (err) {
            if (res.headersSent) {
                if (!res.writableEnded) res.end();
                return undefined;
            }
            return next(err);
        }
    },

    // 2. GET /api/custom-art/:id/invoice (Owner Customer OR Admin — Paid Bespoke Only)
    async downloadBespokeInvoice(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid custom art request ID format.'));
            }

            const request = await CustomArtRequest.findById(id)
                .populate('user', 'full_name name email')
                .lean()
                .maxTimeMS(3500);

            if (!request) {
                return next(CustomErrorHandler.notFound('Custom art request not found.'));
            }

            // Fail-closed IDOR Check
            const isAdmin = String(req.user?.role || '').toLowerCase() === 'admin';
            const ownerId = request.user?._id?.toString() || request.user?.toString();
            const requesterId = req.user?._id?.toString() || req.user?.id?.toString();

            if (!isAdmin && (!ownerId || !requesterId || ownerId !== requesterId)) {
                return next(
                    CustomErrorHandler.forbidden(
                        'You are not authorized to access this bespoke invoice.'
                    )
                );
            }

            // Strict Paid-Only Business Compliance Guards
            if (['CANCELLED', 'REJECTED'].includes(request.status)) {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice is not available for cancelled or rejected bespoke requests.'
                    )
                );
            }
            if (request.paymentStatus === 'FAILED' || request.paymentStatus === 'REFUNDED') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice is not available for failed or refunded bespoke payments.'
                    )
                );
            }
            if (request.paymentStatus !== 'COMPLETED') {
                return next(
                    CustomErrorHandler.badRequest(
                        'Invoice will be available once your 100% prepaid payment is confirmed.'
                    )
                );
            }

            const invoiceMeta = await ensureBespokeInvoiceNumber(request);
            const enrichedRequest = {
                ...request,
                invoiceNumber: invoiceMeta.invoiceNumber,
                invoiceGeneratedAt: invoiceMeta.invoiceGeneratedAt,
            };

            return streamBespokeInvoicePdf(enrichedRequest, res);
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