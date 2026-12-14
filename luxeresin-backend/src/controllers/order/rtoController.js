import mongoose from 'mongoose';
import Joi from 'joi';
import { Order, User, StoreSettings } from '../../models/index.js';
// import Order from '../../models/Order.js';
// import User from '../../models/User.js';
// import StoreSettings from '../../models/StoreSettings.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

const markRtoSchema = Joi.object({
    reason: Joi.string()
        .trim()
        .min(3)
        .max(200)
        .default('Customer refused COD delivery at doorstep'),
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

            // 2. Live COD Risk Guard Threshold Fetch (O(1) RAM Cache)
            const config = await StoreSettings.getConfig();
            const threshold = Math.max(1, Number(config.autoBlockRtoThreshold || 2));

            // 3. Atomic User RTO Increment + Threshold Auto-Block COD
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

            // 4. Live Socket Sync (Admin Room + Customer Room)
            try {
                const io = req.app?.get('io');
                if (io) {
                    io.to('admins_room').emit('order-status-updated', updatedOrder);
                    if (userId) {
                        io.to(String(userId)).emit('order-status-updated', updatedOrder);
                    }
                }
            } catch (socketErr) {
                console.error('⚠️ RTO socket emit skipped:', socketErr.message);
            }

            return res.status(200).json({
                success: true,
                message: customerRisk.autoBlockedNow
                    ? `Order marked RTO. Customer COD auto-blocked (${customerRisk.rtoCount}/${threshold} RTOs).`
                    : `Order marked RTO (Customer RTO count: ${customerRisk.rtoCount}/${threshold}).`,
                data: updatedOrder,
                customerRisk,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default rtoController;