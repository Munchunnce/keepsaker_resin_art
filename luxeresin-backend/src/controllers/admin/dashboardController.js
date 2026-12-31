import Joi from 'joi';
import { Order, Product, User, CustomArtRequest } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CUSTOM_SPAN_DAYS = 400;
const MAX_EXPORT_ROWS = 10000;

const ALLOWED_RANGES = ['7d', '30d', '90d', 'fy', 'all', 'custom'];
const ALLOWED_GST_SLABS = [0, 5, 12, 18, 28];

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const dashboardQuerySchema = Joi.object({
    range: Joi.string()
        .valid(...ALLOWED_RANGES)
        .default('30d'),
    startDate: Joi.string().pattern(DATE_REGEX).allow('', null).optional(),
    endDate: Joi.string().pattern(DATE_REGEX).allow('', null).optional(),
});

const gstExportQuerySchema = Joi.object({
    range: Joi.string()
        .valid(...ALLOWED_RANGES)
        .default('30d'),
    startDate: Joi.string().pattern(DATE_REGEX).allow('', null).optional(),
    endDate: Joi.string().pattern(DATE_REGEX).allow('', null).optional(),
    gstRate: Joi.number()
        .valid(...ALLOWED_GST_SLABS)
        .default(Number(process.env.STORE_GST_RATE ?? 18)),
    storeState: Joi.string()
        .trim()
        .pattern(/^[A-Za-z\s&.-]{2,40}$/)
        .default(process.env.STORE_STATE || 'Delhi'),
    includeAuditRows: Joi.boolean().default(false),
});

const round2 = (num) => Math.round((Number(num || 0) + Number.EPSILON) * 100) / 100;

const formatIstIsoDate = (date = new Date()) => {
    const istDate = new Date(date.getTime() + IST_OFFSET_MS);
    const y = istDate.getUTCFullYear();
    const m = String(istDate.getUTCMonth() + 1).padStart(2, '0');
    const d = String(istDate.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const formatIstDisplayDate = (date) => {
    if (!date) return '';
    const d = new Date(date);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
};

// IST midnight to UTC Date boundary
const istDayStartUtc = (isoDateStr) => new Date(`${isoDateStr}T00:00:00.000+05:30`);
const istDayEndUtc = (isoDateStr) => new Date(`${isoDateStr}T23:59:59.999+05:30`);

const resolveDateWindow = ({ range = '30d', startDate = '', endDate = '' }) => {
    const now = new Date();
    const todayIstStr = formatIstIsoDate(now);
    const [istYear, istMonth] = todayIstStr.split('-').map(Number);

    if (range === 'all') {
        return {
            range: 'all',
            startUtc: null,
            endUtc: null,
            startLabel: 'ALL',
            endLabel: todayIstStr,
            dateMatch: {},
        };
    }

    if (range === 'custom') {
        if (!startDate || !endDate) {
            throw CustomErrorHandler.badRequest(
                'Both startDate and endDate (YYYY-MM-DD) are required for custom range.'
            );
        }
        const startUtc = istDayStartUtc(startDate);
        const endUtc = istDayEndUtc(endDate);

        if (Number.isNaN(startUtc.getTime()) || Number.isNaN(endUtc.getTime())) {
            throw CustomErrorHandler.badRequest('Invalid custom date format.');
        }
        if (startUtc > endUtc) {
            throw CustomErrorHandler.badRequest('Start date cannot be after end date.');
        }
        const spanDays = (endUtc.getTime() - startUtc.getTime()) / DAY_MS;
        if (spanDays > MAX_CUSTOM_SPAN_DAYS) {
            throw CustomErrorHandler.badRequest(
                `Custom date range cannot exceed ${MAX_CUSTOM_SPAN_DAYS} days.`
            );
        }

        return {
            range: 'custom',
            startUtc,
            endUtc,
            startLabel: startDate,
            endLabel: endDate,
            dateMatch: { createdAt: { $gte: startUtc, $lte: endUtc } },
        };
    }

    let startStr = todayIstStr;
    if (range === '7d') {
        startStr = formatIstIsoDate(new Date(now.getTime() - 6 * DAY_MS));
    } else if (range === '30d') {
        startStr = formatIstIsoDate(new Date(now.getTime() - 29 * DAY_MS));
    } else if (range === '90d') {
        startStr = formatIstIsoDate(new Date(now.getTime() - 89 * DAY_MS));
    } else if (range === 'fy') {
        // Indian Financial Year: 1 April to 31 March (IST)
        const fyStartYear = istMonth >= 4 ? istYear : istYear - 1;
        startStr = `${fyStartYear}-04-01`;
    }

    const startUtc = istDayStartUtc(startStr);
    const endUtc = istDayEndUtc(todayIstStr);

    return {
        range,
        startUtc,
        endUtc,
        startLabel: startStr,
        endLabel: todayIstStr,
        dateMatch: { createdAt: { $gte: startUtc, $lte: endUtc } },
    };
};

// Strictly valid billable Standard Orders (Excludes Cancelled, RTO, Failed, Refunded & Unpaid Online/Wallet drops)
const VALID_REVENUE_MATCH = {
    orderStatus: { $nin: ['CANCELLED', 'RTO'] },
    paymentStatus: { $nin: ['FAILED', 'REFUNDED'] },
    $or: [{ paymentStatus: 'COMPLETED' }, { paymentMethod: 'COD' }],
};

// Strictly valid billable Bespoke Commissions (100% Prepaid Paid Only)
const VALID_BESPOKE_REVENUE_MATCH = {
    status: { $nin: ['CANCELLED', 'REJECTED'] },
    paymentStatus: 'COMPLETED',
};

// MongoDB Expressions for Bespoke Effective GST Date & Paid Amount (Matches invoicePdfStream.js 100%)
const BESPOKE_EFFECTIVE_DATE_EXPR = {
    $ifNull: ['$invoiceGeneratedAt', { $ifNull: ['$paidAt', '$createdAt'] }],
};

const BESPOKE_PAID_AMOUNT_EXPR = {
    $cond: [
        { $gt: [{ $ifNull: ['$amountPaid', 0] }, 0] },
        '$amountPaid',
        {
            $cond: [
                { $gt: [{ $ifNull: ['$finalPayableAmount', 0] }, 0] },
                '$finalPayableAmount',
                {
                    $cond: [
                        { $gt: [{ $ifNull: ['$advancePaid', 0] }, 0] },
                        '$advancePaid',
                        { $ifNull: ['$estimatedPrice', 0] },
                    ],
                },
            ],
        },
    ],
};

// Date filter for Bespoke using GST invoice/payment timestamp (falls back to createdAt for legacy docs)
const buildBespokeDateMatch = (window) => {
    if (!window.startUtc || !window.endUtc) return {};
    const rangeCond = { $gte: window.startUtc, $lte: window.endUtc };
    return {
        $or: [
            { invoiceGeneratedAt: rangeCond },
            { invoiceGeneratedAt: null, paidAt: rangeCond },
            { invoiceGeneratedAt: { $exists: false }, paidAt: rangeCond },
            {
                $and: [
                    {
                        $or: [
                            { invoiceGeneratedAt: null },
                            { invoiceGeneratedAt: { $exists: false } },
                        ],
                    },
                    { $or: [{ paidAt: null }, { paidAt: { $exists: false } }] },
                    { createdAt: rangeCond },
                ],
            },
        ],
    };
};

// OWASP-Safe RFC-4180 CSV Cell Sanitizer (Blocks =, +, -, @ Excel formula exploits & newline injection)
const sanitizeCsvCell = (rawValue) => {
    if (rawValue === null || rawValue === undefined) return '""';
    let str = String(rawValue)
        .replace(/[\r\n]+/g, ' ')
        .replace(/\t/g, ' ')
        .trim();

    if (/^[=+\-@]/.test(str)) {
        str = `'${str}`;
    }

    return `"${str.replace(/"/g, '""')}"`;
};

const normalizeStateName = (val = '') =>
    String(val)
        .toLowerCase()
        .replace(/[^a-z]/g, '');

const computeGstSplit = ({ grossAmount, gstRate, buyerState, storeState }) => {
    const gross = round2(grossAmount);
    const rate = Number(gstRate || 0);

    if (gross <= 0 || rate <= 0) {
        return {
            supplyType:
                normalizeStateName(buyerState) &&
                normalizeStateName(buyerState) === normalizeStateName(storeState)
                    ? 'INTRA-STATE'
                    : 'INTER-STATE',
            taxableValue: gross,
            cgst: 0,
            sgst: 0,
            igst: 0,
            totalTax: 0,
        };
    }

    const taxableValue = round2(gross / (1 + rate / 100));
    const totalTax = round2(gross - taxableValue);
    const isIntraState =
        Boolean(normalizeStateName(buyerState)) &&
        normalizeStateName(buyerState) === normalizeStateName(storeState);

    if (isIntraState) {
        const cgst = round2(totalTax / 2);
        const sgst = round2(totalTax - cgst);
        return {
            supplyType: 'INTRA-STATE',
            taxableValue,
            cgst,
            sgst,
            igst: 0,
            totalTax,
        };
    }

    return {
        supplyType: 'INTER-STATE',
        taxableValue,
        cgst: 0,
        sgst: 0,
        igst: totalTax,
        totalTax,
    };
};

const getEffectiveTimestamp = (doc, isBespoke = false) => {
    const dt = isBespoke
        ? doc?.invoiceGeneratedAt || doc?.paidAt || doc?.createdAt
        : doc?.invoiceGeneratedAt || doc?.createdAt;
    const ms = dt ? new Date(dt).getTime() : 0;
    return Number.isFinite(ms) ? ms : 0;
};

const dashboardController = {
    // 1. MASTER DASHBOARD STATS (Executive Revenue [Standard + Paid Bespoke], RTO Shield, Payment Mix & Top States)
    async getDashboardStats(req, res, next) {
        try {
            const { error, value } = dashboardQuerySchema.validate(req.query || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const window = resolveDateWindow(value);

            const todayIst = formatIstIsoDate(new Date());
            const firstDayOfMonthUtc = istDayStartUtc(`${todayIst.slice(0, 7)}-01`);

            const periodValidMatch = {
                ...VALID_REVENUE_MATCH,
                ...window.dateMatch,
            };

            const bespokePeriodEffectiveMatch =
                window.startUtc && window.endUtc
                    ? { effectiveDate: { $gte: window.startUtc, $lte: window.endUtc } }
                    : {};

            const [
                totalUsers,
                totalProducts,
                lifetimeStats,
                monthlyRevenue,
                statusCounts,
                periodFacetResult,
                dailyRevenueSeries,
                topStatesAgg,
                recentOrders,
                bespokeFacetResult,
            ] = await Promise.all([
                User.countDocuments({ role: 'Customer' }).maxTimeMS(3000),
                Product.countDocuments({ isActive: true }).maxTimeMS(3000),

                // Lifetime Valid Standard Order Revenue
                Order.aggregate([
                    { $match: VALID_REVENUE_MATCH },
                    {
                        $group: {
                            _id: null,
                            totalRevenue: { $sum: '$finalTotal' },
                            validOrdersCount: { $sum: 1 },
                        },
                    },
                ]).option({ maxTimeMS: 4500 }),

                // Current IST Month Valid Standard Order Revenue
                Order.aggregate([
                    {
                        $match: {
                            ...VALID_REVENUE_MATCH,
                            createdAt: { $gte: firstDayOfMonthUtc },
                        },
                    },
                    {
                        $group: {
                            _id: null,
                            monthlyRevenue: { $sum: '$finalTotal' },
                        },
                    },
                ]).option({ maxTimeMS: 4500 }),

                // Overall Live Operations Standard Order Status Breakdown
                Order.aggregate([
                    {
                        $group: {
                            _id: '$orderStatus',
                            count: { $sum: 1 },
                        },
                    },
                ]).option({ maxTimeMS: 4500 }),

                // Single-Pass Period Financial & RTO Risk Facet (Standard Orders)
                Order.aggregate([
                    { $match: window.dateMatch },
                    {
                        $facet: {
                            validSummary: [
                                { $match: VALID_REVENUE_MATCH },
                                {
                                    $group: {
                                        _id: null,
                                        netRevenue: { $sum: '$finalTotal' },
                                        validOrdersCount: { $sum: 1 },
                                        collectedRevenue: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$paymentStatus', 'COMPLETED'] },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        codPendingValue: {
                                            $sum: {
                                                $cond: [
                                                    {
                                                        $and: [
                                                            { $eq: ['$paymentMethod', 'COD'] },
                                                            { $ne: ['$paymentStatus', 'COMPLETED'] },
                                                        ],
                                                    },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        codPendingCount: {
                                            $sum: {
                                                $cond: [
                                                    {
                                                        $and: [
                                                            { $eq: ['$paymentMethod', 'COD'] },
                                                            { $ne: ['$paymentStatus', 'COMPLETED'] },
                                                        ],
                                                    },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                        prepaidRevenue: {
                                            $sum: {
                                                $cond: [
                                                    {
                                                        $in: [
                                                            '$paymentMethod',
                                                            ['ONLINE', 'LUXERESIN_PAY'],
                                                        ],
                                                    },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        prepaidOrders: {
                                            $sum: {
                                                $cond: [
                                                    {
                                                        $in: [
                                                            '$paymentMethod',
                                                            ['ONLINE', 'LUXERESIN_PAY'],
                                                        ],
                                                    },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                        codRevenue: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$paymentMethod', 'COD'] },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        codOrders: {
                                            $sum: {
                                                $cond: [{ $eq: ['$paymentMethod', 'COD'] }, 1, 0],
                                            },
                                        },
                                        codDeliveredCount: {
                                            $sum: {
                                                $cond: [
                                                    {
                                                        $and: [
                                                            { $eq: ['$paymentMethod', 'COD'] },
                                                            { $eq: ['$orderStatus', 'DELIVERED'] },
                                                        ],
                                                    },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                    },
                                },
                            ],
                            paymentBreakdown: [
                                { $match: VALID_REVENUE_MATCH },
                                {
                                    $group: {
                                        _id: '$paymentMethod',
                                        revenue: { $sum: '$finalTotal' },
                                        orders: { $sum: 1 },
                                    },
                                },
                            ],
                            riskLoss: [
                                {
                                    $group: {
                                        _id: null,
                                        rtoCount: {
                                            $sum: { $cond: [{ $eq: ['$orderStatus', 'RTO'] }, 1, 0] },
                                        },
                                        rtoValue: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$orderStatus', 'RTO'] },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        cancelledCount: {
                                            $sum: {
                                                $cond: [{ $eq: ['$orderStatus', 'CANCELLED'] }, 1, 0],
                                            },
                                        },
                                        cancelledValue: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$orderStatus', 'CANCELLED'] },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        refundedValue: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$paymentStatus', 'REFUNDED'] },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                    },
                                },
                            ],
                        },
                    },
                ]).option({ maxTimeMS: 4500 }),

                // Daily Revenue Trajectory for Selected Range (Standard Orders)
                Order.aggregate([
                    { $match: periodValidMatch },
                    {
                        $group: {
                            _id: {
                                $dateToString: {
                                    format: '%Y-%m-%d',
                                    date: '$createdAt',
                                    timezone: 'Asia/Kolkata',
                                },
                            },
                            revenue: { $sum: '$finalTotal' },
                            orders: { $sum: 1 },
                        },
                    },
                    { $sort: { _id: 1 } },
                ]).option({ maxTimeMS: 4500 }),

                // Top States (Standard Orders)
                Order.aggregate([
                    { $match: periodValidMatch },
                    {
                        $group: {
                            _id: { $ifNull: ['$shippingAddress.state', 'Unknown'] },
                            revenue: { $sum: '$finalTotal' },
                            orders: { $sum: 1 },
                        },
                    },
                ]).option({ maxTimeMS: 4500 }),

                // Recent 6 Standard Orders
                Order.find()
                    .populate('user', 'full_name email')
                    .sort({ createdAt: -1 })
                    .limit(6)
                    .select(
                        'invoiceNumber orderStatus paymentStatus paymentMethod finalTotal shippingAddress.fullName createdAt'
                    )
                    .lean()
                    .maxTimeMS(3500),

                // Single-Pass Paid Bespoke Commissions Facet (Reconciles Dashboard 100% with GST Export)
                CustomArtRequest.aggregate([
                    {
                        $facet: {
                            pipelineCounts: [
                                {
                                    $group: {
                                        _id: null,
                                        totalRequests: { $sum: 1 },
                                        pendingReviewCount: {
                                            $sum: {
                                                $cond: [
                                                    { $in: ['$status', ['PENDING', 'REVIEWING']] },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                        awaitingPaymentCount: {
                                            $sum: {
                                                $cond: [
                                                    {
                                                        $in: [
                                                            '$status',
                                                            ['ACCEPTED', 'AWAITING_ADVANCE'],
                                                        ],
                                                    },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                    },
                                },
                            ],
                            lifetimePaid: [
                                { $match: VALID_BESPOKE_REVENUE_MATCH },
                                { $addFields: { paidVal: BESPOKE_PAID_AMOUNT_EXPR } },
                                {
                                    $group: {
                                        _id: null,
                                        revenue: { $sum: '$paidVal' },
                                        count: { $sum: 1 },
                                    },
                                },
                            ],
                            monthlyPaid: [
                                { $match: VALID_BESPOKE_REVENUE_MATCH },
                                {
                                    $addFields: {
                                        effectiveDate: BESPOKE_EFFECTIVE_DATE_EXPR,
                                        paidVal: BESPOKE_PAID_AMOUNT_EXPR,
                                    },
                                },
                                { $match: { effectiveDate: { $gte: firstDayOfMonthUtc } } },
                                {
                                    $group: {
                                        _id: null,
                                        revenue: { $sum: '$paidVal' },
                                        count: { $sum: 1 },
                                    },
                                },
                            ],
                            periodPaid: [
                                { $match: VALID_BESPOKE_REVENUE_MATCH },
                                {
                                    $addFields: {
                                        effectiveDate: BESPOKE_EFFECTIVE_DATE_EXPR,
                                        paidVal: BESPOKE_PAID_AMOUNT_EXPR,
                                    },
                                },
                                ...(Object.keys(bespokePeriodEffectiveMatch).length
                                    ? [{ $match: bespokePeriodEffectiveMatch }]
                                    : []),
                                {
                                    $group: {
                                        _id: null,
                                        revenue: { $sum: '$paidVal' },
                                        count: { $sum: 1 },
                                        walletRevenue: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$paymentMethod', 'LUXERESIN_PAY'] },
                                                    '$paidVal',
                                                    0,
                                                ],
                                            },
                                        },
                                        walletOrders: {
                                            $sum: {
                                                $cond: [
                                                    { $eq: ['$paymentMethod', 'LUXERESIN_PAY'] },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                        razorpayRevenue: {
                                            $sum: {
                                                $cond: [
                                                    { $ne: ['$paymentMethod', 'LUXERESIN_PAY'] },
                                                    '$paidVal',
                                                    0,
                                                ],
                                            },
                                        },
                                        razorpayOrders: {
                                            $sum: {
                                                $cond: [
                                                    { $ne: ['$paymentMethod', 'LUXERESIN_PAY'] },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                    },
                                },
                            ],
                            periodDaily: [
                                { $match: VALID_BESPOKE_REVENUE_MATCH },
                                {
                                    $addFields: {
                                        effectiveDate: BESPOKE_EFFECTIVE_DATE_EXPR,
                                        paidVal: BESPOKE_PAID_AMOUNT_EXPR,
                                    },
                                },
                                ...(Object.keys(bespokePeriodEffectiveMatch).length
                                    ? [{ $match: bespokePeriodEffectiveMatch }]
                                    : []),
                                {
                                    $group: {
                                        _id: {
                                            $dateToString: {
                                                format: '%Y-%m-%d',
                                                date: '$effectiveDate',
                                                timezone: 'Asia/Kolkata',
                                            },
                                        },
                                        revenue: { $sum: '$paidVal' },
                                        orders: { $sum: 1 },
                                    },
                                },
                            ],
                            periodStates: [
                                { $match: VALID_BESPOKE_REVENUE_MATCH },
                                {
                                    $addFields: {
                                        effectiveDate: BESPOKE_EFFECTIVE_DATE_EXPR,
                                        paidVal: BESPOKE_PAID_AMOUNT_EXPR,
                                    },
                                },
                                ...(Object.keys(bespokePeriodEffectiveMatch).length
                                    ? [{ $match: bespokePeriodEffectiveMatch }]
                                    : []),
                                {
                                    $group: {
                                        _id: {
                                            $cond: [
                                                {
                                                    $gt: [
                                                        {
                                                            $strLenCP: {
                                                                $ifNull: [
                                                                    '$shippingAddress.state',
                                                                    '',
                                                                ],
                                                            },
                                                        },
                                                        0,
                                                    ],
                                                },
                                                '$shippingAddress.state',
                                                'Unknown',
                                            ],
                                        },
                                        revenue: { $sum: '$paidVal' },
                                        orders: { $sum: 1 },
                                    },
                                },
                            ],
                        },
                    },
                ]).option({ maxTimeMS: 4500 }),
            ]);

            const orderStatusBreakdown = statusCounts.reduce((acc, curr) => {
                acc[curr._id] = curr.count;
                return acc;
            }, {});

            const totalOrdersAll = Object.values(orderStatusBreakdown).reduce(
                (sum, count) => sum + count,
                0
            );

            const facet = periodFacetResult?.[0] || {};
            const validSummary = facet.validSummary?.[0] || {};
            const riskLoss = facet.riskLoss?.[0] || {};

            const bFacet = bespokeFacetResult?.[0] || {};
            const bespokePipeline = bFacet.pipelineCounts?.[0] || {};
            const bespokeLifetime = bFacet.lifetimePaid?.[0] || {};
            const bespokeMonthly = bFacet.monthlyPaid?.[0] || {};
            const bespokePeriod = bFacet.periodPaid?.[0] || {};

            const bespokeLifetimeRevenue = round2(bespokeLifetime.revenue || 0);
            const bespokeLifetimeCount = Number(bespokeLifetime.count || 0);
            const bespokeMonthlyRevenue = round2(bespokeMonthly.revenue || 0);
            const bespokePeriodRevenue = round2(bespokePeriod.revenue || 0);
            const bespokePeriodCount = Number(bespokePeriod.count || 0);

            // Combined Standard + Paid Bespoke Period Metrics (100% GST Reconciled)
            const periodNetRevenue = round2(
                Number(validSummary.netRevenue || 0) + bespokePeriodRevenue
            );
            const periodValidCount =
                Number(validSummary.validOrdersCount || 0) + bespokePeriodCount;
            const collectedRevenue = round2(
                Number(validSummary.collectedRevenue || 0) + bespokePeriodRevenue
            );
            const codPendingValue = round2(validSummary.codPendingValue || 0);
            const codPendingCount = Number(validSummary.codPendingCount || 0);
            const prepaidRevenue = round2(
                Number(validSummary.prepaidRevenue || 0) + bespokePeriodRevenue
            );
            const prepaidOrders = Number(validSummary.prepaidOrders || 0) + bespokePeriodCount;
            const codRevenue = round2(validSummary.codRevenue || 0);
            const codOrders = Number(validSummary.codOrders || 0);
            const codDeliveredCount = Number(validSummary.codDeliveredCount || 0);

            const rtoCount = Number(riskLoss.rtoCount || 0);
            const rtoValue = round2(riskLoss.rtoValue || 0);
            const cancelledCount = Number(riskLoss.cancelledCount || 0);
            const cancelledValue = round2(riskLoss.cancelledValue || 0);
            const refundedValue = round2(riskLoss.refundedValue || 0);

            // COD RTO Rate = RTO / (COD Delivered + COD RTO), fallback to total COD volume
            const resolvedCodBase = codDeliveredCount + rtoCount;
            const codTotalBase = codOrders + rtoCount;
            const rtoRateDenominator = resolvedCodBase > 0 ? resolvedCodBase : codTotalBase;
            const rtoRatePercent =
                rtoRateDenominator > 0
                    ? Number(((rtoCount / rtoRateDenominator) * 100).toFixed(1))
                    : 0;

            const prepaidSharePercent =
                periodValidCount > 0
                    ? Number(((prepaidOrders / periodValidCount) * 100).toFixed(1))
                    : 0;

            const averageOrderValue =
                periodValidCount > 0 ? Math.round(periodNetRevenue / periodValidCount) : 0;

            const paymentMethodSplit = {
                ONLINE: { revenue: 0, orders: 0 },
                LUXERESIN_PAY: { revenue: 0, orders: 0 },
                COD: { revenue: 0, orders: 0 },
            };

            for (const row of facet.paymentBreakdown || []) {
                if (row?._id && Object.prototype.hasOwnProperty.call(paymentMethodSplit, row._id)) {
                    paymentMethodSplit[row._id] = {
                        revenue: round2(row.revenue || 0),
                        orders: Number(row.orders || 0),
                    };
                }
            }

            // Roll Paid Bespoke into Prepaid Payment Split (Razorpay -> ONLINE, Wallet -> LUXERESIN_PAY)
            paymentMethodSplit.ONLINE = {
                revenue: round2(
                    paymentMethodSplit.ONLINE.revenue + Number(bespokePeriod.razorpayRevenue || 0)
                ),
                orders:
                    paymentMethodSplit.ONLINE.orders + Number(bespokePeriod.razorpayOrders || 0),
            };
            paymentMethodSplit.LUXERESIN_PAY = {
                revenue: round2(
                    paymentMethodSplit.LUXERESIN_PAY.revenue +
                        Number(bespokePeriod.walletRevenue || 0)
                ),
                orders:
                    paymentMethodSplit.LUXERESIN_PAY.orders +
                    Number(bespokePeriod.walletOrders || 0),
            };

            // Merge Standard + Bespoke Daily Revenue Trajectory
            const dailyMap = new Map();
            for (const entry of dailyRevenueSeries || []) {
                if (!entry?._id) continue;
                dailyMap.set(entry._id, {
                    isoDate: entry._id,
                    revenue: round2(entry.revenue || 0),
                    orders: Number(entry.orders || 0),
                });
            }
            for (const entry of bFacet.periodDaily || []) {
                if (!entry?._id) continue;
                const existing = dailyMap.get(entry._id) || {
                    isoDate: entry._id,
                    revenue: 0,
                    orders: 0,
                };
                dailyMap.set(entry._id, {
                    isoDate: entry._id,
                    revenue: round2(existing.revenue + Number(entry.revenue || 0)),
                    orders: existing.orders + Number(entry.orders || 0),
                });
            }
            const mergedRevenueSeries = [...dailyMap.values()].sort((a, b) =>
                a.isoDate.localeCompare(b.isoDate)
            );

            // Merge Standard + Bespoke Top 5 Revenue States
            const stateMap = new Map();
            for (const st of [...(topStatesAgg || []), ...(bFacet.periodStates || [])]) {
                const stateName = String(st?._id || 'Unknown').trim() || 'Unknown';
                const existing = stateMap.get(stateName) || {
                    state: stateName,
                    revenue: 0,
                    orders: 0,
                };
                stateMap.set(stateName, {
                    state: stateName,
                    revenue: round2(existing.revenue + Number(st.revenue || 0)),
                    orders: existing.orders + Number(st.orders || 0),
                });
            }
            const mergedTopStates = [...stateMap.values()]
                .sort((a, b) => b.revenue - a.revenue)
                .slice(0, 5);

            const stats = {
                // Backward-compatible core keys (now reconciled with Paid Bespoke)
                totalCustomers: totalUsers,
                totalProducts,
                lifetimeRevenue: round2(
                    Number(lifetimeStats?.[0]?.totalRevenue || 0) + bespokeLifetimeRevenue
                ),
                totalOrdersPlaced: totalOrdersAll + bespokeLifetimeCount,
                validOrdersCount:
                    Number(lifetimeStats?.[0]?.validOrdersCount || 0) + bespokeLifetimeCount,
                thisMonthRevenue: round2(
                    Number(monthlyRevenue?.[0]?.monthlyRevenue || 0) + bespokeMonthlyRevenue
                ),
                orderStatusBreakdown,
                revenueSeries: mergedRevenueSeries,
                recentOrders,

                // Dedicated Bespoke Studio Metrics
                bespokeMetrics: {
                    totalRequests: Number(bespokePipeline.totalRequests || 0),
                    pendingReviewCount: Number(bespokePipeline.pendingReviewCount || 0),
                    awaitingPaymentCount: Number(bespokePipeline.awaitingPaymentCount || 0),
                    lifetimePaidCount: bespokeLifetimeCount,
                    lifetimePaidRevenue: bespokeLifetimeRevenue,
                    periodPaidCount: bespokePeriodCount,
                    periodPaidRevenue: bespokePeriodRevenue,
                },

                // Executive Profit-Protection & GST Intelligence
                activeRange: {
                    range: window.range,
                    startDate: window.startLabel,
                    endDate: window.endLabel,
                },
                periodMetrics: {
                    netRevenue: periodNetRevenue,
                    validOrdersCount: periodValidCount,
                    collectedRevenue,
                    codPendingValue,
                    codPendingCount,
                    averageOrderValue,
                    prepaidRevenue,
                    prepaidOrders,
                    codRevenue,
                    codOrders,
                    prepaidSharePercent,
                    rtoCount,
                    rtoValue,
                    rtoRatePercent,
                    cancelledCount,
                    cancelledValue,
                    refundedValue,
                },
                paymentMethodSplit,
                topStates: mergedTopStates,
                gstDefaults: {
                    storeState: process.env.STORE_STATE || 'Delhi',
                    gstRate: ALLOWED_GST_SLABS.includes(Number(process.env.STORE_GST_RATE))
                        ? Number(process.env.STORE_GST_RATE)
                        : 18,
                    hsnCode: process.env.STORE_HSN_CODE || '3926',
                },
            };

            return res.status(200).json({
                success: true,
                message: 'Master Dashboard Data fetched successfully!',
                data: stats,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. 1-CLICK CA / GSTR-1 READY CSV EXPORT (Standard + Paid Bespoke K-Way O(1) RAM Stream)
    async exportGstCsv(req, res, next) {
        let orderCursor = null;
        let bespokeCursor = null;

        try {
            const { error, value } = gstExportQuerySchema.validate(req.query || {}, {
                stripUnknown: true,
            });
            if (error) {
                return next(CustomErrorHandler.badRequest(error.details[0].message));
            }

            const window = resolveDateWindow(value);
            const hsnCode = String(process.env.STORE_HSN_CODE || '3926').trim();
            const storeState = value.storeState;
            const gstRate = Number(value.gstRate);

            const orderExportFilter = value.includeAuditRows
                ? { ...window.dateMatch }
                : { ...VALID_REVENUE_MATCH, ...window.dateMatch };

            // Bespoke: Free unpaid quote inquiries never pollute GST reports; audit mode includes FAILED/REFUNDED only
            const bespokeDateMatch = buildBespokeDateMatch(window);
            const bespokeExportFilter = value.includeAuditRows
                ? {
                      paymentStatus: { $in: ['COMPLETED', 'FAILED', 'REFUNDED'] },
                      ...bespokeDateMatch,
                  }
                : {
                      ...VALID_BESPOKE_REVENUE_MATCH,
                      ...bespokeDateMatch,
                  };

            const safeFilename = `LuxeResin_GST_${window.startLabel}_to_${window.endLabel}.csv`.replace(
                /[^A-Za-z0-9._-]/g,
                '_'
            );

            res.status(200);
            res.setHeader('Content-Type', 'text/csv; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
            res.setHeader('Pragma', 'no-cache');

            // UTF-8 BOM so Microsoft Excel opens ₹ and Indian names cleanly
            res.write('\uFEFF');

            const headers = [
                'Invoice Number',
                'Invoice Date (IST)',
                'Order ID',
                'Order Type',
                'Order Status',
                'Payment Method',
                'Payment Status',
                'Transaction / UTR Ref',
                'Customer Name',
                'Customer Phone',
                'Place of Supply (State)',
                'City',
                'Pincode',
                'Supply Type',
                'HSN Code',
                'Items Summary',
                'Total Qty',
                'Items Subtotal (INR)',
                'Discount (INR)',
                'Shipping (INR)',
                'Gross Invoice Value (INR)',
                'GST Rate (%)',
                'Taxable Value (INR)',
                'CGST (INR)',
                'SGST (INR)',
                'IGST (INR)',
                'Total Tax (INR)',
                'Coupon Code',
                'Courier Partner',
                'AWB Number',
                'RTO Reason',
            ];

            res.write(`${headers.map(sanitizeCsvCell).join(',')}\r\n`);

            orderCursor = Order.find(orderExportFilter)
                .sort({ createdAt: 1 })
                .limit(MAX_EXPORT_ROWS)
                .select(
                    'invoiceNumber invoiceGeneratedAt createdAt orderStatus paymentMethod paymentStatus transactionId utrNumber shippingAddress orderItems itemsTotal discountAmount shippingCharge finalTotal couponCode shipment rtoReason'
                )
                .lean()
                .cursor({ batchSize: 200 });

            bespokeCursor = CustomArtRequest.find(bespokeExportFilter)
                .sort({ paidAt: 1, createdAt: 1 })
                .limit(MAX_EXPORT_ROWS)
                .select(
                    'invoiceNumber invoiceGeneratedAt paidAt createdAt status paymentMethod paymentStatus razorpayPaymentId utrNumber shippingAddress theme shape dimensions selectedAddons estimatedPrice discountAmount finalPayableAmount amountPaid advancePaid couponCode shipment'
                )
                .lean()
                .cursor({ batchSize: 200 });

            // Node 24 Safe Abort Detection (only fires if client drops connection before res.end())
            let aborted = false;
            res.on('close', () => {
                if (!res.writableEnded) {
                    aborted = true;
                }
            });

            let rowCount = 0;
            let validRowCount = 0;
            let sumSubtotal = 0;
            let sumDiscount = 0;
            let sumShipping = 0;
            let sumGross = 0;
            let sumTaxable = 0;
            let sumCgst = 0;
            let sumSgst = 0;
            let sumIgst = 0;
            let sumTotalTax = 0;

            const emitStandardOrderRow = (order) => {
                const addr = order.shippingAddress || {};
                const items = Array.isArray(order.orderItems) ? order.orderItems : [];
                const totalQty = items.reduce((s, it) => s + Number(it?.quantity || 0), 0);
                const itemsSummary = items
                    .map((it) => `${Number(it?.quantity || 1)}x ${it?.name || 'Artifact'}`)
                    .join(' | ')
                    .slice(0, 240);

                const isNonTaxableAuditRow =
                    ['CANCELLED', 'RTO'].includes(order.orderStatus) ||
                    ['FAILED', 'REFUNDED'].includes(order.paymentStatus) ||
                    (['ONLINE', 'LUXERESIN_PAY'].includes(order.paymentMethod) &&
                        order.paymentStatus !== 'COMPLETED');

                const grossValue = round2(order.finalTotal || 0);
                const gst = isNonTaxableAuditRow
                    ? {
                          supplyType: 'EXCLUDED',
                          taxableValue: 0,
                          cgst: 0,
                          sgst: 0,
                          igst: 0,
                          totalTax: 0,
                      }
                    : computeGstSplit({
                          grossAmount: grossValue,
                          gstRate,
                          buyerState: addr.state || '',
                          storeState,
                      });

                if (!isNonTaxableAuditRow) {
                    validRowCount += 1;
                    sumSubtotal = round2(sumSubtotal + Number(order.itemsTotal || 0));
                    sumDiscount = round2(sumDiscount + Number(order.discountAmount || 0));
                    sumShipping = round2(sumShipping + Number(order.shippingCharge || 0));
                    sumGross = round2(sumGross + grossValue);
                    sumTaxable = round2(sumTaxable + gst.taxableValue);
                    sumCgst = round2(sumCgst + gst.cgst);
                    sumSgst = round2(sumSgst + gst.sgst);
                    sumIgst = round2(sumIgst + gst.igst);
                    sumTotalTax = round2(sumTotalTax + gst.totalTax);
                }

                const row = [
                    order.invoiceNumber || `UNASSIGNED-${String(order._id).slice(-6).toUpperCase()}`,
                    formatIstDisplayDate(order.invoiceGeneratedAt || order.createdAt),
                    `#${String(order._id).slice(-6).toUpperCase()}`,
                    'STANDARD',
                    order.orderStatus || 'PLACED',
                    order.paymentMethod || 'COD',
                    order.paymentStatus || 'PENDING',
                    order.transactionId || order.utrNumber || '',
                    addr.fullName || '',
                    addr.phone || '',
                    addr.state || '',
                    addr.city || '',
                    addr.pincode || '',
                    gst.supplyType,
                    hsnCode,
                    itemsSummary,
                    totalQty,
                    round2(order.itemsTotal || 0).toFixed(2),
                    round2(order.discountAmount || 0).toFixed(2),
                    round2(order.shippingCharge || 0).toFixed(2),
                    grossValue.toFixed(2),
                    isNonTaxableAuditRow ? '0' : String(gstRate),
                    gst.taxableValue.toFixed(2),
                    gst.cgst.toFixed(2),
                    gst.sgst.toFixed(2),
                    gst.igst.toFixed(2),
                    gst.totalTax.toFixed(2),
                    order.couponCode || '',
                    order.shipment?.courierName || '',
                    order.shipment?.awbNumber || '',
                    order.rtoReason || '',
                ];

                res.write(`${row.map(sanitizeCsvCell).join(',')}\r\n`);
                rowCount += 1;
            };

            const emitBespokeRow = (reqDoc) => {
                const addr = reqDoc.shippingAddress || {};
                const discountAmount = Math.max(0, round2(reqDoc.discountAmount || 0));
                const paidAmount = Math.max(
                    0,
                    round2(
                        reqDoc.amountPaid ||
                            reqDoc.finalPayableAmount ||
                            reqDoc.advancePaid ||
                            reqDoc.estimatedPrice ||
                            0
                    )
                );
                const quotedTotal = Math.max(0, round2(reqDoc.estimatedPrice || 0));
                // Exact parity with invoicePdfStream.js: Subtotal - Discount = Gross Paid
                const itemsSubtotal =
                    quotedTotal > 0 &&
                    Math.round(quotedTotal - discountAmount) === Math.round(paidAmount)
                        ? quotedTotal
                        : round2(paidAmount + discountAmount);

                const addonsList = Array.isArray(reqDoc.selectedAddons)
                    ? reqDoc.selectedAddons
                          .map((a) => (typeof a === 'string' ? a : a?.name))
                          .filter(Boolean)
                    : [];
                const addonsSuffix = addonsList.length > 0 ? ` + ${addonsList.join(', ')}` : '';
                const itemsSummary = `1x ${reqDoc.theme || 'Bespoke Resin Art'} (${reqDoc.shape || 'Custom'}, ${reqDoc.dimensions || 'Custom Size'})${addonsSuffix}`.slice(
                    0,
                    240
                );

                const isNonTaxableAuditRow =
                    ['CANCELLED', 'REJECTED'].includes(reqDoc.status) ||
                    reqDoc.paymentStatus !== 'COMPLETED';

                const gst = isNonTaxableAuditRow
                    ? {
                          supplyType: 'EXCLUDED',
                          taxableValue: 0,
                          cgst: 0,
                          sgst: 0,
                          igst: 0,
                          totalTax: 0,
                      }
                    : computeGstSplit({
                          grossAmount: paidAmount,
                          gstRate,
                          buyerState: addr.state || '',
                          storeState,
                      });

                if (!isNonTaxableAuditRow) {
                    validRowCount += 1;
                    sumSubtotal = round2(sumSubtotal + itemsSubtotal);
                    sumDiscount = round2(sumDiscount + discountAmount);
                    sumGross = round2(sumGross + paidAmount);
                    sumTaxable = round2(sumTaxable + gst.taxableValue);
                    sumCgst = round2(sumCgst + gst.cgst);
                    sumSgst = round2(sumSgst + gst.sgst);
                    sumIgst = round2(sumIgst + gst.igst);
                    sumTotalTax = round2(sumTotalTax + gst.totalTax);
                }

                const row = [
                    reqDoc.invoiceNumber || `UNASSIGNED-BSP-${String(reqDoc._id).slice(-6).toUpperCase()}`,
                    formatIstDisplayDate(
                        reqDoc.invoiceGeneratedAt || reqDoc.paidAt || reqDoc.createdAt
                    ),
                    `#${String(reqDoc._id).slice(-6).toUpperCase()}`,
                    'BESPOKE',
                    reqDoc.status || 'PAID',
                    reqDoc.paymentMethod || 'RAZORPAY',
                    reqDoc.paymentStatus || 'COMPLETED',
                    reqDoc.razorpayPaymentId || reqDoc.utrNumber || '',
                    addr.fullName || '',
                    addr.phone || '',
                    addr.state || '',
                    addr.city || '',
                    addr.pincode || '',
                    gst.supplyType,
                    hsnCode,
                    itemsSummary,
                    1,
                    itemsSubtotal.toFixed(2),
                    discountAmount.toFixed(2),
                    '0.00',
                    paidAmount.toFixed(2),
                    isNonTaxableAuditRow ? '0' : String(gstRate),
                    gst.taxableValue.toFixed(2),
                    gst.cgst.toFixed(2),
                    gst.sgst.toFixed(2),
                    gst.igst.toFixed(2),
                    gst.totalTax.toFixed(2),
                    reqDoc.couponCode || '',
                    reqDoc.shipment?.courierName || '',
                    reqDoc.shipment?.awbNumber || '',
                    '',
                ];

                res.write(`${row.map(sanitizeCsvCell).join(',')}\r\n`);
                rowCount += 1;
            };

            // Chronological 2-Way Merge Stream (O(1) RAM)
            let nextOrder = await orderCursor.next();
            let nextBespoke = await bespokeCursor.next();

            while ((nextOrder || nextBespoke) && rowCount < MAX_EXPORT_ROWS && !aborted) {
                if (nextOrder && !nextBespoke) {
                    emitStandardOrderRow(nextOrder);
                    nextOrder = await orderCursor.next();
                } else if (!nextOrder && nextBespoke) {
                    emitBespokeRow(nextBespoke);
                    nextBespoke = await bespokeCursor.next();
                } else {
                    const orderTs = getEffectiveTimestamp(nextOrder, false);
                    const bespokeTs = getEffectiveTimestamp(nextBespoke, true);

                    if (orderTs <= bespokeTs) {
                        emitStandardOrderRow(nextOrder);
                        nextOrder = await orderCursor.next();
                    } else {
                        emitBespokeRow(nextBespoke);
                        nextBespoke = await bespokeCursor.next();
                    }
                }
            }

            if (!aborted) {
                // CA Verification Summary Row at Bottom (exact 31-column alignment)
                const totalRow = [
                    `TOTAL VALID BILLABLE (${validRowCount} OF ${rowCount} ROWS)`,
                    `${window.startLabel} to ${window.endLabel}`,
                    '',
                    'STANDARD+BESPOKE',
                    '',
                    '',
                    '',
                    '',
                    '',
                    '',
                    `Dispatch State: ${storeState}`,
                    '',
                    '',
                    '',
                    hsnCode,
                    '',
                    '',
                    sumSubtotal.toFixed(2),
                    sumDiscount.toFixed(2),
                    sumShipping.toFixed(2),
                    sumGross.toFixed(2),
                    `${gstRate}%`,
                    sumTaxable.toFixed(2),
                    sumCgst.toFixed(2),
                    sumSgst.toFixed(2),
                    sumIgst.toFixed(2),
                    sumTotalTax.toFixed(2),
                    '',
                    '',
                    '',
                    '',
                ];
                res.write(`${totalRow.map(sanitizeCsvCell).join(',')}\r\n`);
                res.end();
            }
        } catch (err) {
            if (res.headersSent) {
                if (!res.writableEnded) res.end();
                return;
            }
            return next(err);
        } finally {
            await Promise.allSettled([
                orderCursor && typeof orderCursor.close === 'function'
                    ? orderCursor.close()
                    : Promise.resolve(),
                bespokeCursor && typeof bespokeCursor.close === 'function'
                    ? bespokeCursor.close()
                    : Promise.resolve(),
            ]);
        }
    },
};

export default dashboardController;