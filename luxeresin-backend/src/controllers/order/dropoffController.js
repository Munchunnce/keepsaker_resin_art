import mongoose from 'mongoose';
import Joi from 'joi';
import CheckoutDropoff from '../../models/CheckoutDropoff.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

// Bounded O(1) in-memory rate limiter for customer telemetry (VPS RAM-safe)
const TELEMETRY_WINDOW_MS = 60 * 1000;
const TELEMETRY_MAX_HITS = 15;
const MAX_TRACKED_USERS = 5000;
const telemetryHits = new Map();

const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - TELEMETRY_WINDOW_MS;
    for (const [key, timestamps] of telemetryHits.entries()) {
        const recent = timestamps.filter((ts) => ts > cutoff);
        if (recent.length === 0) telemetryHits.delete(key);
        else telemetryHits.set(key, recent);
    }
}, 5 * 60 * 1000);

if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
}

const isTelemetryRateLimited = (userId) => {
    const key = String(userId || 'anon');
    const now = Date.now();
    const cutoff = now - TELEMETRY_WINDOW_MS;

    const recent = (telemetryHits.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= TELEMETRY_MAX_HITS) {
        telemetryHits.set(key, recent);
        return true;
    }

    if (!telemetryHits.has(key) && telemetryHits.size >= MAX_TRACKED_USERS) {
        const oldestKey = telemetryHits.keys().next().value;
        if (oldestKey) telemetryHits.delete(oldestKey);
    }

    recent.push(now);
    telemetryHits.set(key, recent);
    return false;
};

const ALLOWED_STAGES = [
    'RAZORPAY_DISMISSED',
    'PAYMENT_FAILED',
    'WALLET_INSUFFICIENT',
    'COD_BLOCKED',
    'CHECKOUT_ABANDONED'
];

const logDropoffSchema = Joi.object({
    stage: Joi.string()
        .valid(...ALLOWED_STAGES)
        .required(),
    paymentMethod: Joi.string().valid('COD', 'ONLINE', 'LUXERESIN_PAY').default('ONLINE'),
    cartTotal: Joi.number().min(0).max(10000000).default(0),
    itemCount: Joi.number().integer().min(1).max(500).default(1),
    failureReason: Joi.string().trim().max(250).allow('', null).optional(),
    phone: Joi.string()
        .trim()
        .pattern(/^[0-9]{10}$/)
        .allow('', null)
        .optional(),
});

const dropoffController = {
    // 1. POST /api/v1/auth/checkout/dropoff (Authenticated Customer — Silent Telemetry)
    async logDropoff(req, res) {
        try {
            const userId = req.user?._id || req.user?.id;
            if (!userId || isTelemetryRateLimited(userId)) {
                return res.status(200).json({ success: true, logged: false });
            }

            const { error, value } = logDropoffSchema.validate(req.body, {
                stripUnknown: true,
            });
            if (error) {
                return res.status(200).json({ success: true, logged: false });
            }

            await CheckoutDropoff.logDropoffSafe({
                userId,
                stage: value.stage,
                paymentMethod: value.paymentMethod,
                cartTotal: value.cartTotal,
                itemCount: value.itemCount,
                failureReason: value.failureReason || '',
                phone: value.phone || '',
            });

            return res.status(200).json({ success: true, logged: true });
        } catch (err) {
            // Telemetry must never break customer checkout UX
            console.error('⚠️ Dropoff telemetry skipped:', err.message);
            return res.status(200).json({ success: true, logged: false });
        }
    },

    // 2. GET /api/v1/auth/admin/dropoffs (Admin CEO Radar — Paginated + KPI Summary)
    async getAdminDropoffs(req, res, next) {
        try {
            const statusTab = ['open', 'recovered', 'all'].includes(req.query.status)
                ? req.query.status
                : 'open';
            const stageFilter = ALLOWED_STAGES.includes(req.query.stage) ? req.query.stage : '';

            const rawDays = Number(req.query.days);
            const days = [1, 7, 30].includes(rawDays) ? rawDays : 7;

            const rawPage = Number(req.query.page);
            const rawLimit = Number(req.query.limit);
            const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
            const limit = Number.isFinite(rawLimit)
                ? Math.min(50, Math.max(1, Math.floor(rawLimit)))
                : 15;
            const skip = (page - 1) * limit;

            const sinceDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
            const baseDateFilter = { createdAt: { $gte: sinceDate } };

            const filter = { ...baseDateFilter };
            if (stageFilter) {
                filter.stage = stageFilter;
            }

            // Exact boolean match hits Partial B-Tree Index { recovered: 1, createdAt: -1 }
            if (statusTab === 'open') {
                filter.recovered = false;
            } else if (statusTab === 'recovered') {
                filter.recovered = true;
            }

            const [rows, totalItems, windowDocs] = await Promise.all([
                CheckoutDropoff.find(filter)
                    .populate('user', 'full_name name email phone address')
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean()
                    .maxTimeMS(4000),
                CheckoutDropoff.countDocuments(filter).maxTimeMS(4000),
                CheckoutDropoff.find(baseDateFilter)
                    .select('stage cartTotal recovered')
                    .lean()
                    .maxTimeMS(4000),
            ]);

            // Compute Radar KPI summary in O(N) over bounded window
            let openCount = 0;
            let atRiskRevenue = 0;
            let recoveredCount = 0;
            let recoveredRevenue = 0;
            const stageBreakdown = {};

            for (const doc of windowDocs) {
                const amount = Number(doc.cartTotal) || 0;
                if (doc.recovered === true) {
                    recoveredCount += 1;
                    recoveredRevenue += amount;
                } else {
                    openCount += 1;
                    atRiskRevenue += amount;
                    const st = doc.stage || 'UNKNOWN';
                    stageBreakdown[st] = (stageBreakdown[st] || 0) + 1;
                }
            }

            const normalizedRows = rows.map((doc) => {
                const userObj = doc.user && typeof doc.user === 'object' ? doc.user : null;

                return {
                    _id: doc._id,
                    customerName:
                        userObj?.full_name ||
                        userObj?.name ||
                        userObj?.address?.fullName ||
                        'Guest Collector',
                    customerEmail: userObj?.email || '',
                    customerPhone: doc.phone || userObj?.phone || userObj?.address?.phone || '',
                    customerCity: userObj?.address?.city || '',
                    stage: doc.stage || 'PAYMENT_FAILED',
                    paymentMethod: doc.paymentMethod || 'ONLINE',
                    cartTotal: Number(doc.cartTotal) || 0,
                    itemCount: Number(doc.itemCount) || 1,
                    failureReason: doc.failureReason || '',
                    attempts: Number(doc.attemptCount || 1),
                    isRecovered: Boolean(doc.recovered),
                    recoveredOrderId: doc.recoveredOrderId || null,
                    adminContacted: Boolean(doc.adminContacted),
                    adminContactedAt: doc.adminContactedAt || null,
                    createdAt: doc.createdAt,
                    updatedAt: doc.createdAt,
                };
            });

            return res.status(200).json({
                success: true,
                data: normalizedRows,
                summary: {
                    days,
                    openCount,
                    atRiskRevenue,
                    recoveredCount,
                    recoveredRevenue,
                    stageBreakdown,
                },
                meta: {
                    totalItems,
                    currentPage: page,
                    totalPages: Math.max(1, Math.ceil(totalItems / limit)),
                    limit,
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. PATCH /api/v1/auth/admin/dropoffs/:id/contacted (Admin Follow-Up Tracker)
    async toggleContacted(req, res, next) {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return next(CustomErrorHandler.badRequest('Invalid drop-off ID format.'));
            }

            const existing = await CheckoutDropoff.findById(id)
                .select('_id adminContacted')
                .lean()
                .maxTimeMS(2500);

            if (!existing) {
                return next(CustomErrorHandler.notFound('Drop-off record not found.'));
            }

            const nextContacted =
                typeof req.body?.contacted === 'boolean'
                    ? req.body.contacted
                    : !existing.adminContacted;

            const updated = await CheckoutDropoff.findByIdAndUpdate(
                id,
                {
                    $set: {
                        adminContacted: nextContacted,
                        adminContactedAt: nextContacted ? new Date() : null,
                    },
                },
                { returnDocument: 'after', strict: false }
            )
                .lean()
                .maxTimeMS(2500);

            return res.status(200).json({
                success: true,
                message: nextContacted
                    ? 'Marked as contacted.'
                    : 'Unmarked contacted status.',
                data: {
                    _id: updated._id,
                    adminContacted: Boolean(updated.adminContacted),
                    adminContactedAt: updated.adminContactedAt || null,
                },
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default dropoffController;