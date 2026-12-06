import { useEffect, useState } from 'react';
import axiosInstance from '../../services/axiosInstance';
import { createAuthenticatedSocket } from '../../utils/socket';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';

const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
        return (
            <div className="bg-[#050505]/95 backdrop-blur-md border border-[#D4AF37]/40 p-4 rounded-xl shadow-[0_0_20px_rgba(212,175,55,0.15)]">
                <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-1">
                    {label}
                </p>
                <p className="text-2xl font-black text-[#D4AF37] tracking-tight">
                    ₹{Number(payload[0].value || 0).toLocaleString('en-IN')}
                </p>
            </div>
        );
    }
    return null;
};

const formatChartData = (series = []) => {
    if (!Array.isArray(series) || series.length === 0) return [];
    return series.map((point) => {
        const dt = new Date(`${point.isoDate}T00:00:00`);
        const label = Number.isNaN(dt.getTime())
            ? point.isoDate
            : dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
        return {
            date: label,
            revenue: Number(point.revenue || 0),
        };
    });
};

const AdminDashboard = () => {
    const [dashboard, setDashboard] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);

    // ESLint-safe: zero synchronous setState before await + unmount guard
    useEffect(() => {
        let isMounted = true;

        const loadDashboardStats = async () => {
            try {
                const res = await axiosInstance.get('/admin/dashboard');
                if (!isMounted) return;
                setDashboard(res.data?.data || null);
                setError(null);
            } catch (err) {
                if (isMounted) {
                    setError(err.response?.data?.message || 'Failed to sync Command Center.');
                }
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        loadDashboardStats();

        const socket = createAuthenticatedSocket();
        socket.on('new-order-placed', loadDashboardStats);
        socket.on('order-status-updated', loadDashboardStats);
        socket.on('order-cancelled-by-customer', loadDashboardStats);

        return () => {
            isMounted = false;
            socket.disconnect();
        };
    }, []);

    if (loading && !dashboard) {
        return (
            <div className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mt-10 animate-pulse">
                Syncing Command Center...
            </div>
        );
    }

    if (error && !dashboard) {
        return (
            <div className="p-6 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-xs font-black uppercase tracking-widest">
                {error}
            </div>
        );
    }

    const breakdown = dashboard?.orderStatusBreakdown || {};
    const newOrdersCount = breakdown.PLACED || 0;
    const processingCount = breakdown.PROCESSING || 0;
    const deliveredCount = breakdown.DELIVERED || 0;
    const chartData = formatChartData(dashboard?.revenueSeries);
    const recentOrders = Array.isArray(dashboard?.recentOrders) ? dashboard.recentOrders : [];

    const stats = [
        {
            title: 'Net Lifetime Revenue',
            value: `₹${Number(dashboard?.lifetimeRevenue || 0).toLocaleString('en-IN')}`,
            sub: `This Month: ₹${Number(dashboard?.thisMonthRevenue || 0).toLocaleString('en-IN')}`,
            isGlow: false,
        },
        {
            title: 'New Orders (Placed)',
            value: newOrdersCount,
            sub: `${dashboard?.totalOrdersPlaced || 0} total orders`,
            isGlow: newOrdersCount > 0,
        },
        {
            title: 'Processing',
            value: processingCount,
            sub: `${dashboard?.totalProducts || 0} active artifacts`,
            isGlow: false,
        },
        {
            title: 'Successfully Delivered',
            value: deliveredCount,
            sub: `${dashboard?.totalCustomers || 0} registered collectors`,
            isGlow: false,
            isSuccess: true,
        },
    ];

    return (
        <div>
            <div className="mb-10 flex justify-between items-end">
                <div>
                    <h2 className="text-3xl font-black text-white tracking-tight">Command Center</h2>
                    <p className="text-sm font-bold text-gray-500 uppercase tracking-widest mt-2">
                        Live Store Aggregation Overview
                    </p>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 bg-[#0a0a0a] border border-[#D4AF37]/30 rounded-sm">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#E5C158] animate-pulse shadow-[0_0_8px_#E5C158]" />
                    <span className="text-[10px] text-[#D4AF37] uppercase font-black tracking-widest">
                        Live Sync
                    </span>
                </div>
            </div>

            {/* GLOWING METRIC CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
                {stats.map((stat, idx) => (
                    <div
                        key={idx}
                        className={`relative p-6 rounded-2xl bg-[#0a0a0a] border transition-all duration-300 hover:-translate-y-1 ${
                            stat.isGlow
                                ? 'border-[#D4AF37]/50 shadow-[0_0_20px_rgba(212,175,55,0.15)]'
                                : stat.isSuccess
                                ? 'border-green-500/30'
                                : 'border-white/5'
                        }`}
                    >
                        <div className="absolute top-6 right-6">
                            {stat.isGlow && (
                                <span className="flex w-2.5 h-2.5 rounded-full bg-[#E5C158] animate-pulse shadow-[0_0_8px_#E5C158]" />
                            )}
                        </div>
                        <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-3">
                            {stat.title}
                        </p>
                        <h3
                            className={`text-3xl xl:text-4xl font-black tracking-tighter ${
                                stat.isGlow
                                    ? 'text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] to-[#FCF6BA]'
                                    : 'text-white'
                            }`}
                        >
                            {stat.value}
                        </h3>
                        {stat.sub && (
                            <p className="text-[11px] font-bold text-gray-500 mt-2">{stat.sub}</p>
                        )}
                    </div>
                ))}
            </div>

            {/* REVENUE GRAPH (Last 30 Days Net Revenue) */}
            <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-6 shadow-2xl mb-12 relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-b from-[#D4AF37]/5 to-transparent opacity-50 pointer-events-none" />
                <div className="mb-8 flex items-center justify-between relative z-10">
                    <h3 className="text-lg font-bold text-white tracking-wide">
                        Revenue Trajectory (Last 30 Days)
                    </h3>
                    <span className="text-[10px] text-gray-500 uppercase font-black tracking-widest">
                        Excludes Cancelled & Refunded
                    </span>
                </div>

                {chartData.length === 0 ? (
                    <div className="h-[260px] flex items-center justify-center text-xs font-bold uppercase tracking-widest text-gray-500 relative z-10">
                        No completed revenue data in the last 30 days.
                    </div>
                ) : (
                    <div className="h-[320px] w-full relative z-10">
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="goldGradient" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#D4AF37" stopOpacity={0.6} />
                                        <stop offset="95%" stopColor="#D4AF37" stopOpacity={0} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid
                                    strokeDasharray="3 3"
                                    stroke="#ffffff"
                                    strokeOpacity={0.03}
                                    vertical={false}
                                />
                                <XAxis
                                    dataKey="date"
                                    stroke="#666"
                                    fontSize={10}
                                    tickLine={false}
                                    axisLine={false}
                                    dy={10}
                                    fontWeight="bold"
                                />
                                <YAxis
                                    stroke="#666"
                                    fontSize={10}
                                    tickLine={false}
                                    axisLine={false}
                                    tickFormatter={(value) =>
                                        `₹${value >= 1000 ? `${(value / 1000).toFixed(1)}k` : value}`
                                    }
                                    fontWeight="bold"
                                />
                                <Tooltip
                                    content={<CustomTooltip />}
                                    cursor={{ stroke: '#D4AF37', strokeWidth: 1, strokeDasharray: '5 5' }}
                                />
                                <Area
                                    type="monotone"
                                    dataKey="revenue"
                                    stroke="#D4AF37"
                                    strokeWidth={4}
                                    fillOpacity={1}
                                    fill="url(#goldGradient)"
                                    activeDot={{
                                        r: 7,
                                        fill: '#050505',
                                        stroke: '#D4AF37',
                                        strokeWidth: 3,
                                    }}
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                )}
            </div>

            {/* RECENT TRANSACTIONS TABLE */}
            <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="p-6 border-b border-white/5 bg-[#0d0d0d] flex justify-between items-center">
                    <h3 className="text-lg font-bold text-white tracking-wide">Live Order Stream</h3>
                    <span className="text-[10px] text-gray-500 tracking-[0.2em] uppercase font-black">
                        Recent 6 Transactions
                    </span>
                </div>
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-gray-400">
                        <thead className="text-[10px] text-gray-500 uppercase tracking-[0.2em] bg-[#050505]">
                            <tr>
                                <th className="px-6 py-4 font-black">Order ID</th>
                                <th className="px-6 py-4 font-black">Customer</th>
                                <th className="px-6 py-4 font-black">Amount</th>
                                <th className="px-6 py-4 font-black">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                            {recentOrders.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="4"
                                        className="px-6 py-10 text-center text-xs font-bold uppercase tracking-widest text-gray-500"
                                    >
                                        No recent orders yet.
                                    </td>
                                </tr>
                            ) : (
                                recentOrders.map((order) => (
                                    <tr key={order._id} className="hover:bg-white/[0.02] transition-colors">
                                        <td className="px-6 py-4 font-bold text-white font-mono">
                                            #{order._id.slice(-6).toUpperCase()}
                                        </td>
                                        <td className="px-6 py-4">
                                            {order.shippingAddress?.fullName ||
                                                order.user?.full_name ||
                                                'Guest'}
                                        </td>
                                        <td className="px-6 py-4 font-bold text-[#D4AF37]">
                                            ₹{Number(order.finalTotal || 0).toLocaleString('en-IN')}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span
                                                className={`px-3 py-1 rounded-sm text-[10px] font-black uppercase tracking-wider ${
                                                    order.orderStatus === 'PLACED'
                                                        ? 'bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/20'
                                                        : order.orderStatus === 'PROCESSING'
                                                        ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20'
                                                        : order.orderStatus === 'CANCELLED'
                                                        ? 'bg-red-500/10 text-red-400 border border-red-500/20'
                                                        : 'bg-green-500/10 text-green-400 border border-green-500/20'
                                                }`}
                                            >
                                                {order.orderStatus}
                                            </span>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
};

export default AdminDashboard;