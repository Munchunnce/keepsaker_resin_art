import mongoose from 'mongoose';
import Joi from 'joi';
import { Order, User, StoreSettings } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { restoreStockForOrderItems } from '../../utils/inventoryGuard.js';

const markRtoSchema = Joi.object({
    reason: Joi.string()
        .trim()
        .min(3)
        .max(200)
        .default('Customer refused COD delivery at doorstep'),
    restoreStock: Joi.boolean().default(true),
});

const unblockCodSchema = Joi.object({
    resetRtoCount: Joi.boolean().default(true),
});

const rtoController = {
    // PATCH /api/v1/auth/admin/orders/:id/rto
    async markOrderRto(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid order ID format.'));
            }

            const { error, value } = markRtoSchema.validate(req.body || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const cleanReason = String(value.reason || 'Customer refused COD delivery at doorstep')
                .replace(/[\r\n\t]+/g, ' ')
                .trim()
                .slice(0, 200);

            // 1. Atomic Conditional Transition: Double-click / race condition par sirf 1 baar chalega
            const updatedOrder = await Order.findOneAndUpdate(
                {
                    _id: id,
                    paymentMethod: 'COD',
                    orderStatus: 'SHIPPED',
                },
                {
                    $set: {
                        orderStatus: 'RTO',
                        paymentStatus: 'FAILED',
                        rtoMarkedAt: new Date(),
                        rtoReason: cleanReason,
                    },
                },
                { returnDocument: 'after' }
            )
                .populate('user', 'full_name email rtoCount codBlocked codBlockedReason')
                .lean()
                .maxTimeMS(4000);

            // Agar transition nahi hui toh exact reason return karo
            if (!updatedOrder) {
                const existing = await Order.findById(id)
                    .select('paymentMethod orderStatus')
                    .lean()
                    .maxTimeMS(2500);

                if (!existing) {
                    return next(CustomErrorHandler.notFound('Order not found.'));
                }
                if (existing.orderStatus === 'RTO') {
                    return next(
                        CustomErrorHandler.badRequest('Order is already marked as RTO.')
                    );
                }
                if (existing.paymentMethod !== 'COD') {
                    return next(
                        CustomErrorHandler.badRequest('Only COD orders can be marked as RTO.')
                    );
                }
                return next(
                    CustomErrorHandler.badRequest(
                        `Only SHIPPED COD orders can be marked as RTO (current status: ${existing.orderStatus}).`
                    )
                );
            }

            // 2. Atomic Double-Restore-Safe Stock Restoration + inStock Sync
            let stockRestoredUnits = 0;
            if (
                value.restoreStock &&
                Array.isArray(updatedOrder.orderItems) &&
                updatedOrder.orderItems.length > 0
            ) {
                const restoreClaim = await Order.findOneAndUpdate(
                    { _id: updatedOrder._id, stockRestored: { $ne: true } },
                    { $set: { stockRestored: true } },
                    { returnDocument: 'after' }
                )
                    .select('orderItems')
                    .lean()
                    .maxTimeMS(3000);

                if (restoreClaim) {
                    try {
                        stockRestoredUnits = await restoreStockForOrderItems(
                            restoreClaim.orderItems
                        );
                        updatedOrder.stockRestored = true;
                    } catch (restoreErr) {
                        await Order.updateOne(
                            { _id: updatedOrder._id },
                            { $set: { stockRestored: false } }
                        ).catch(() => {});
                        console.error('⚠️ RTO stock restore failed:', restoreErr.message);
                    }
                }
            }

            // 3. Live COD Risk Guard Threshold Fetch (O(1) RAM Cache)
            const config = await StoreSettings.getConfig();
            const threshold = Math.max(1, Number(config.autoBlockRtoThreshold || 2));

            // 4. Atomic User RTO Increment + Threshold Auto-Block COD
            const userId = updatedOrder.user?._id || updatedOrder.user;
            let customerRisk = {
                rtoCount: 0,
                codBlocked: false,
                codBlockedReason: '',
                autoBlockedNow: false,
                threshold,
            };

            if (userId) {
                const incrementedUser = await User.findByIdAndUpdate(
                    userId,
                    { $inc: { rtoCount: 1 } },
                    { returnDocument: 'after' }
                )
                    .select('full_name email rtoCount codBlocked codBlockedReason')
                    .lean()
                    .maxTimeMS(3000);

                if (incrementedUser) {
                    let finalUser = incrementedUser;
                    let autoBlockedNow = false;

                    if (
                        incrementedUser.rtoCount >= threshold &&
                        !incrementedUser.codBlocked
                    ) {
                        const autoReason = `COD auto-blocked after ${incrementedUser.rtoCount} refused/RTO deliveries. Prepaid orders only.`;
                        const blockedUser = await User.findByIdAndUpdate(
                            userId,
                            {
                                $set: {
                                    codBlocked: true,
                                    codBlockedReason: autoReason.slice(0, 200),
                                },
                            },
                            { returnDocument: 'after' }
                        )
                            .select('full_name email rtoCount codBlocked codBlockedReason')
                            .lean()
                            .maxTimeMS(3000);

                        if (blockedUser) {
                            finalUser = blockedUser;
                            autoBlockedNow = true;
                        }
                    }

                    customerRisk = {
                        rtoCount: Number(finalUser.rtoCount || 0),
                        codBlocked: Boolean(finalUser.codBlocked),
                        codBlockedReason: finalUser.codBlockedReason || '',
                        autoBlockedNow,
                        threshold,
                    };

                    if (updatedOrder.user && typeof updatedOrder.user === 'object') {
                        updatedOrder.user.rtoCount = customerRisk.rtoCount;
                        updatedOrder.user.codBlocked = customerRisk.codBlocked;
                        updatedOrder.user.codBlockedReason = customerRisk.codBlockedReason;
                    }
                }
            }

            // 5. Live Socket Sync (Admin Room + Private Customer Room)
            try {
                const io = req.app?.get('io');
                if (io) {
                    io.to('admins_room').emit('order-status-updated', updatedOrder);
                    if (userId) {
                        io.to(`user_${String(userId)}`).emit('order-status-updated', updatedOrder);
                    }
                }
            } catch (socketErr) {
                console.error('⚠️ RTO socket emit skipped:', socketErr.message);
            }

            const stockNote =
                stockRestoredUnits > 0
                    ? ` (+${stockRestoredUnits} unit${stockRestoredUnits === 1 ? '' : 's'} stock restored)`
                    : '';

            return res.status(200).json({
                success: true,
                message: customerRisk.autoBlockedNow
                    ? `Order marked RTO${stockNote}. Customer COD auto-blocked (${customerRisk.rtoCount}/${threshold} RTOs).`
                    : `Order marked RTO${stockNote} (Customer RTO count: ${customerRisk.rtoCount}/${threshold}).`,
                data: updatedOrder,
                customerRisk,
                stockRestoredUnits,
            });
        } catch (err) {
            return next(err);
        }
    },

    // GET /api/v1/auth/admin/cod-risk/blocked-users
    async getBlockedCodUsers(req, res, next) {
        try {
            const page = Math.max(1, parseInt(req.query.page, 10) || 1);
            const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
            const skip = (page - 1) * limit;

            // Hits User partial B-Tree index { codBlocked: 1 } directly (Zero full collection scan)
            const filter = { codBlocked: true };

            const [users, totalBlocked] = await Promise.all([
                User.find(filter)
                    .select(
                        'full_name email address.phone address.city address.pincode rtoCount codBlocked codBlockedReason updatedAt'
                    )
                    .sort({ updatedAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean()
                    .maxTimeMS(3000),
                User.countDocuments(filter).maxTimeMS(3000),
            ]);

            return res.status(200).json({
                success: true,
                data: users,
                meta: {
                    totalBlocked,
                    currentPage: page,
                    totalPages: Math.max(1, Math.ceil(totalBlocked / limit)),
                    limit,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // PATCH /api/v1/auth/admin/cod-risk/users/:userId/unblock
    async unblockUserCod(req, res, next) {
        try {
            const { userId } = req.params;
            if (!mongoose.Types.ObjectId.isValid(userId)) {
                return next(CustomErrorHandler.badRequest('Invalid user ID format.'));
            }

            const { error, value } = unblockCodSchema.validate(req.body || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const updatePayload = {
                codBlocked: false,
                codBlockedReason: '',
                ...(value.resetRtoCount ? { rtoCount: 0 } : {}),
            };

            // Atomic conditional unblock (double-click safe)
            const updatedUser = await User.findOneAndUpdate(
                { _id: userId, codBlocked: true },
                { $set: updatePayload },
                { returnDocument: 'after' }
            )
                .select('full_name email rtoCount codBlocked codBlockedReason')
                .lean()
                .maxTimeMS(3000);

            if (!updatedUser) {
                const existing = await User.findById(userId)
                    .select('codBlocked')
                    .lean()
                    .maxTimeMS(2500);

                if (!existing) {
                    return next(CustomErrorHandler.notFound('Customer account not found.'));
                }
                return next(
                    CustomErrorHandler.badRequest('COD is already active for this customer.')
                );
            }

            return res.status(200).json({
                success: true,
                message: value.resetRtoCount
                    ? `COD unblocked and RTO count reset for ${updatedUser.full_name}.`
                    : `COD unblocked for ${updatedUser.full_name} (RTO history kept).`,
                data: updatedUser,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default rtoController;