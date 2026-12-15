import Joi from 'joi';
import { Order, Product, User } from '../../models/index.js';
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

// Strictly valid billable orders (Excludes Cancelled, RTO, Failed, Refunded & Unpaid Online drops)
const VALID_REVENUE_MATCH = {
    orderStatus: { $nin: ['CANCELLED', 'RTO'] },
    paymentStatus: { $nin: ['FAILED', 'REFUNDED'] },
    $or: [{ paymentStatus: 'COMPLETED' }, { paymentMethod: 'COD' }],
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

const dashboardController = {
    // 1. MASTER DASHBOARD STATS (Executive Revenue, RTO Shield, Payment Mix, Top States & Date Ranges)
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
            ] = await Promise.all([
                User.countDocuments({ role: 'Customer' }).maxTimeMS(3000),
                Product.countDocuments({ isActive: true }).maxTimeMS(3000),

                // Lifetime Valid Revenue (Unpaid Online, Cancelled & RTO excluded)
                Order.aggregate([
                    { $match: VALID_REVENUE_MATCH },
                    {
                        $group: {
                            _id: null,
                            totalRevenue: { $sum: '$finalTotal' },
                            validOrdersCount: { $sum: 1 },
                        },
                    },
                ]),

                // Current IST Month Valid Revenue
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
                ]),

                // Overall Live Operations Status Breakdown
                Order.aggregate([
                    {
                        $group: {
                            _id: '$orderStatus',
                            count: { $sum: 1 },
                        },
                    },
                ]),

                // Single-Pass Period Financial & RTO Risk Facet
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
                                                    { $in: ['$paymentMethod', ['ONLINE', 'LUXERESIN_PAY']] },
                                                    '$finalTotal',
                                                    0,
                                                ],
                                            },
                                        },
                                        prepaidOrders: {
                                            $sum: {
                                                $cond: [
                                                    { $in: ['$paymentMethod', ['ONLINE', 'LUXERESIN_PAY']] },
                                                    1,
                                                    0,
                                                ],
                                            },
                                        },
                                        codRevenue: {
                                            $sum: {
                                                $cond: [{ $eq: ['$paymentMethod', 'COD'] }, '$finalTotal', 0],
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
                                                $cond: [{ $eq: ['$orderStatus', 'RTO'] }, '$finalTotal', 0],
                                            },
                                        },
                                        cancelledCount: {
                                            $sum: { $cond: [{ $eq: ['$orderStatus', 'CANCELLED'] }, 1, 0] },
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
                ]),

                // Daily Revenue Trajectory for Selected Range (IST Aligned)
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
                ]),

                // Top 5 Revenue States (Ad Targeting & GST Inter/Intra Visibility)
                Order.aggregate([
                    { $match: periodValidMatch },
                    {
                        $group: {
                            _id: { $ifNull: ['$shippingAddress.state', 'Unknown'] },
                            revenue: { $sum: '$finalTotal' },
                            orders: { $sum: 1 },
                        },
                    },
                    { $sort: { revenue: -1 } },
                    { $limit: 5 },
                ]),

                // Recent 6 Orders
                Order.find()
                    .populate('user', 'full_name email')
                    .sort({ createdAt: -1 })
                    .limit(6)
                    .select(
                        'invoiceNumber orderStatus paymentStatus paymentMethod finalTotal shippingAddress.fullName createdAt'
                    )
                    .lean()
                    .maxTimeMS(3500),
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

            const periodNetRevenue = round2(validSummary.netRevenue || 0);
            const periodValidCount = Number(validSummary.validOrdersCount || 0);
            const collectedRevenue = round2(validSummary.collectedRevenue || 0);
            const codPendingValue = round2(validSummary.codPendingValue || 0);
            const codPendingCount = Number(validSummary.codPendingCount || 0);
            const prepaidRevenue = round2(validSummary.prepaidRevenue || 0);
            const prepaidOrders = Number(validSummary.prepaidOrders || 0);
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

            const stats = {
                // Backward-compatible core keys
                totalCustomers: totalUsers,
                totalProducts,
                lifetimeRevenue: round2(lifetimeStats?.[0]?.totalRevenue || 0),
                totalOrdersPlaced: totalOrdersAll,
                validOrdersCount: Number(lifetimeStats?.[0]?.validOrdersCount || 0),
                thisMonthRevenue: round2(monthlyRevenue?.[0]?.monthlyRevenue || 0),
                orderStatusBreakdown,
                revenueSeries: dailyRevenueSeries.map((entry) => ({
                    isoDate: entry._id,
                    revenue: round2(entry.revenue || 0),
                    orders: Number(entry.orders || 0),
                })),
                recentOrders,

                // New Executive Profit-Protection & GST Intelligence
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
                topStates: topStatesAgg.map((st) => ({
                    state: st._id || 'Unknown',
                    revenue: round2(st.revenue || 0),
                    orders: Number(st.orders || 0),
                })),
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

    // 2. 1-CLICK CA / GSTR-1 READY CSV EXPORT (Streaming O(1) RAM + Formula Injection Shield)
    async exportGstCsv(req, res, next) {
        let cursor = null;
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

            const exportFilter = value.includeAuditRows
                ? { ...window.dateMatch }
                : { ...VALID_REVENUE_MATCH, ...window.dateMatch };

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

            cursor = Order.find(exportFilter)
                .sort({ createdAt: 1 })
                .limit(MAX_EXPORT_ROWS)
                .select(
                    'invoiceNumber invoiceGeneratedAt createdAt orderStatus paymentMethod paymentStatus transactionId utrNumber shippingAddress orderItems itemsTotal discountAmount shippingCharge finalTotal couponCode shipment rtoReason'
                )
                .lean()
                .cursor({ batchSize: 200 });

            let aborted = false;
            req.on('close', () => {
                aborted = true;
            });

            let rowCount = 0;
            let sumSubtotal = 0;
            let sumDiscount = 0;
            let sumShipping = 0;
            let sumGross = 0;
            let sumTaxable = 0;
            let sumCgst = 0;
            let sumSgst = 0;
            let sumIgst = 0;
            let sumTotalTax = 0;

            for await (const order of cursor) {
                if (aborted) break;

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
                    (order.paymentMethod === 'ONLINE' && order.paymentStatus !== 'COMPLETED');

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
            }

            if (!aborted) {
                // CA Verification Summary Row at Bottom
                const totalRow = [
                    `TOTAL VALID BILLABLE (${rowCount} ROWS)`,
                    `${window.startLabel} to ${window.endLabel}`,
                    '',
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
                res.end();
                return;
            }
            return next(err);
        } finally {
            if (cursor && typeof cursor.close === 'function') {
                cursor.close().catch(() => {});
            }
        }
    },
};

export default dashboardController;