import { Order, Product, User } from '../../models/index.js';

const dashboardController = {
    // 1. MASTER DASHBOARD STATS (Real DB Aggregation — Cancelled/Failed Revenue Excluded)
    async getDashboardStats(req, res, next) {
        try {
            const today = new Date();
            const firstDayOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
            const thirtyDaysAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);

            // Sirf valid (non-cancelled, non-failed) orders hi revenue mein count honge
            const validRevenueMatch = {
                orderStatus: { $ne: 'CANCELLED' },
                paymentStatus: { $nin: ['FAILED', 'REFUNDED'] },
            };

            const [
                totalUsers,
                totalProducts,
                orderStats,
                monthlyRevenue,
                statusCounts,
                dailyRevenueSeries,
                recentOrders,
            ] = await Promise.all([
                User.countDocuments({ role: 'Customer' }),
                Product.countDocuments({ isActive: true }),

                Order.aggregate([
                    { $match: validRevenueMatch },
                    {
                        $group: {
                            _id: null,
                            totalRevenue: { $sum: '$finalTotal' },
                            validOrdersCount: { $sum: 1 },
                        },
                    },
                ]),

                Order.aggregate([
                    {
                        $match: {
                            ...validRevenueMatch,
                            createdAt: { $gte: firstDayOfMonth },
                        },
                    },
                    {
                        $group: {
                            _id: null,
                            monthlyRevenue: { $sum: '$finalTotal' },
                        },
                    },
                ]),

                Order.aggregate([
                    {
                        $group: {
                            _id: '$orderStatus',
                            count: { $sum: 1 },
                        },
                    },
                ]),

                // Last 30 days daily revenue trajectory (IST timezone aligned)
                Order.aggregate([
                    {
                        $match: {
                            ...validRevenueMatch,
                            createdAt: { $gte: thirtyDaysAgo },
                        },
                    },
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

                Order.find()
                    .populate('user', 'full_name email')
                    .sort({ createdAt: -1 })
                    .limit(6)
                    .select('orderStatus paymentStatus paymentMethod finalTotal shippingAddress.fullName createdAt')
                    .lean(),
            ]);

            const orderStatusBreakdown = statusCounts.reduce((acc, curr) => {
                acc[curr._id] = curr.count;
                return acc;
            }, {});

            const totalOrdersAll = Object.values(orderStatusBreakdown).reduce(
                (sum, count) => sum + count,
                0
            );

            const stats = {
                totalCustomers: totalUsers,
                totalProducts,
                lifetimeRevenue: orderStats.length > 0 ? orderStats[0].totalRevenue : 0,
                totalOrdersPlaced: totalOrdersAll,
                validOrdersCount: orderStats.length > 0 ? orderStats[0].validOrdersCount : 0,
                thisMonthRevenue: monthlyRevenue.length > 0 ? monthlyRevenue[0].monthlyRevenue : 0,
                orderStatusBreakdown,
                revenueSeries: dailyRevenueSeries.map((entry) => ({
                    isoDate: entry._id,
                    revenue: entry.revenue,
                    orders: entry.orders,
                })),
                recentOrders,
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
};

export default dashboardController;