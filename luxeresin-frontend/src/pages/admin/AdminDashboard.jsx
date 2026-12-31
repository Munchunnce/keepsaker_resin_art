import { useEffect, useState, useRef } from 'react';
import axiosInstance from '../../services/axiosInstance';
import { acquireSharedSocket } from '../../utils/socket';
import toast from 'react-hot-toast';
import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';

const RANGE_OPTIONS = [
    { key: '7d', label: '7D' },
    { key: '30d', label: '30D' },
    { key: '90d', label: '90D' },
    { key: 'fy', label: 'This FY' },
    { key: 'all', label: 'All Time' },
    { key: 'custom', label: 'Custom' },
];

const GST_SLABS = [
    { value: 18, label: '18% GST (Inclusive)' },
    { value: 12, label: '12% GST (Inclusive)' },
    { value: 5, label: '5% GST (Inclusive)' },
    { value: 0, label: '0% (Non-GST / Unregistered)' },
];

const INDIAN_STATES = [
    'Andhra Pradesh',
    'Arunachal Pradesh',
    'Assam',
    'Bihar',
    'Chhattisgarh',
    'Delhi',
    'Goa',
    'Gujarat',
    'Haryana',
    'Himachal Pradesh',
    'Jammu and Kashmir',
    'Jharkhand',
    'Karnataka',
    'Kerala',
    'Madhya Pradesh',
    'Maharashtra',
    'Manipur',
    'Meghalaya',
    'Mizoram',
    'Nagaland',
    'Odisha',
    'Punjab',
    'Rajasthan',
    'Sikkim',
    'Tamil Nadu',
    'Telangana',
    'Tripura',
    'Uttar Pradesh',
    'Uttarakhand',
    'West Bengal',
    'Chandigarh',
    'Puducherry',
];

const CustomTooltip = ({ active, payload, label }) => {
    if (active && payload && payload.length) {
        const ordersCount = payload[0]?.payload?.orders || 0;
        return (
            <div className="bg-[#050505]/95 backdrop-blur-md border border-[#D4AF37]/40 p-4 rounded-xl shadow-[0_0_20px_rgba(212,175,55,0.15)]">
                <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-1">
                    {label}
                </p>
                <p className="text-2xl font-black text-[#D4AF37] tracking-tight">
                    ₹{Number(payload[0].value || 0).toLocaleString('en-IN')}
                </p>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mt-1">
                    {ordersCount} {ordersCount === 1 ? 'Valid Order' : 'Valid Orders'}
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
            orders: Number(point.orders || 0),
        };
    });
};

const getOrderStatusBadgeClass = (status) => {
    switch (status) {
        case 'PLACED':
            return 'bg-[#D4AF37]/10 text-[#D4AF37] border border-[#D4AF37]/25';
        case 'PROCESSING':
            return 'bg-amber-500/10 text-amber-300 border border-amber-500/25';
        case 'SHIPPED':
            return 'bg-blue-500/10 text-blue-400 border border-blue-500/25';
        case 'RTO':
            return 'bg-orange-500/15 text-orange-300 border border-orange-500/35';
        case 'CANCELLED':
            return 'bg-red-500/10 text-red-400 border border-red-500/25';
        default:
            return 'bg-green-500/10 text-green-400 border border-green-500/25';
    }
};

const getTodayIso = () => new Date().toISOString().split('T')[0];

const AdminDashboard = () => {
    const [dashboard, setDashboard] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState(null);

    // Date Filter State
    const [range, setRange] = useState('30d');
    const [customStart, setCustomStart] = useState('');
    const [customEnd, setCustomEnd] = useState(getTodayIso());
    const [appliedQuery, setAppliedQuery] = useState({
        range: '30d',
        startDate: '',
        endDate: '',
    });

    // GST Export Vault Preferences (Persisted locally for admin convenience)
    const [gstRate, setGstRate] = useState(() => {
        const saved = localStorage.getItem('lra_admin_gst_rate');
        const parsed = Number(saved);
        return [0, 5, 12, 18, 28].includes(parsed) ? parsed : 18;
    });
    const [storeState, setStoreState] = useState(
        () => localStorage.getItem('lra_admin_store_state') || 'Bihar'
    );
    const [includeAuditRows, setIncludeAuditRows] = useState(false);
    const [exportingCsv, setExportingCsv] = useState(false);

    const appliedQueryRef = useRef(appliedQuery);

    useEffect(() => {
        appliedQueryRef.current = appliedQuery;
    }, [appliedQuery]);

    // Fetch Dashboard Stats whenever appliedQuery changes (ESLint-safe: zero sync setState before await)
    useEffect(() => {
        let isMounted = true;

        const loadStats = async () => {
            try {
                const params = { range: appliedQuery.range };
                if (appliedQuery.range === 'custom') {
                    params.startDate = appliedQuery.startDate;
                    params.endDate = appliedQuery.endDate;
                }

                const res = await axiosInstance.get('/admin/dashboard', { params });
                if (!isMounted) return;
                setDashboard(res.data?.data || null);
                setError(null);
            } catch (err) {
                if (isMounted) {
                    setError(err.response?.data?.message || 'Failed to sync Command Center.');
                }
            } finally {
                if (isMounted) {
                    setLoading(false);
                    setRefreshing(false);
                }
            }
        };

        loadStats();

        return () => {
            isMounted = false;
        };
    }, [appliedQuery]);

    // Live Socket Sync (Standard Orders + Bespoke Commissions — never reconnects on range change)
    useEffect(() => {
        let isMounted = true;
        const { socket, release } = acquireSharedSocket();

        const syncOnLiveEvent = async () => {
            try {
                const q = appliedQueryRef.current;
                const params = { range: q.range };
                if (q.range === 'custom' && q.startDate && q.endDate) {
                    params.startDate = q.startDate;
                    params.endDate = q.endDate;
                }
                const res = await axiosInstance.get('/admin/dashboard', { params });
                if (isMounted && res.data?.data) {
                    setDashboard(res.data.data);
                }
            } catch {
                // Silent background refresh
            }
        };

        socket.on('new-order-placed', syncOnLiveEvent);
        socket.on('order-status-updated', syncOnLiveEvent);
        socket.on('order-cancelled-by-customer', syncOnLiveEvent);
        socket.on('custom-art-updated', syncOnLiveEvent);

        return () => {
            isMounted = false;
            socket.off('new-order-placed', syncOnLiveEvent);
            socket.off('order-status-updated', syncOnLiveEvent);
            socket.off('order-cancelled-by-customer', syncOnLiveEvent);
            socket.off('custom-art-updated', syncOnLiveEvent);
            release();
        };
    }, []);

    const handleRangeClick = (nextRange) => {
        setRange(nextRange);
        if (nextRange !== 'custom') {
            setRefreshing(true);
            setAppliedQuery({ range: nextRange, startDate: '', endDate: '' });
        }
    };

    const handleApplyCustomRange = (e) => {
        e.preventDefault();
        if (!customStart || !customEnd) {
            toast.error('Please pick both Start Date and End Date.');
            return;
        }
        if (customStart > customEnd) {
            toast.error('Start Date cannot be after End Date.');
            return;
        }
        setRefreshing(true);
        setAppliedQuery({ range: 'custom', startDate: customStart, endDate: customEnd });
    };

    const handleGstRateChange = (val) => {
        const numeric = Number(val);
        setGstRate(numeric);
        localStorage.setItem('lra_admin_gst_rate', String(numeric));
    };

    const handleStoreStateChange = (val) => {
        setStoreState(val);
        localStorage.setItem('lra_admin_store_state', val);
    };

    const handleDownloadGstCsv = async () => {
        if (exportingCsv) return;

        if (appliedQuery.range === 'custom' && (!appliedQuery.startDate || !appliedQuery.endDate)) {
            toast.error('Please apply a valid custom date range first.');
            return;
        }

        try {
            setExportingCsv(true);
            const params = {
                range: appliedQuery.range,
                gstRate,
                storeState,
                includeAuditRows,
            };
            if (appliedQuery.range === 'custom') {
                params.startDate = appliedQuery.startDate;
                params.endDate = appliedQuery.endDate;
            }

            const res = await axiosInstance.get('/admin/dashboard/gst-export', {
                params,
                responseType: 'blob',
            });

            const disposition = res.headers?.['content-disposition'] || '';
            const match = disposition.match(/filename="?([^"]+)"?/i);
            const fallbackName = `LuxeResin_GST_${appliedQuery.range}_${getTodayIso()}.csv`;
            const filename = match?.[1] || fallbackName;

            const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', filename);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);

            toast.success(`GST Report downloaded: ${filename} 📊`);
        } catch (err) {
            let msg = 'Failed to export GST CSV report.';
            if (err?.response?.data instanceof Blob) {
                try {
                    const text = await err.response.data.text();
                    const parsed = JSON.parse(text);
                    if (parsed?.message) msg = parsed.message;
                } catch {
                    // Use fallback
                }
            } else if (err?.response?.data?.message) {
                msg = err.response.data.message;
            }
            toast.error(msg);
        } finally {
            setExportingCsv(false);
        }
    };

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
    const pm = dashboard?.periodMetrics || {};
    const bm = dashboard?.bespokeMetrics || {};
    const split = dashboard?.paymentMethodSplit || {};
    const topStates = Array.isArray(dashboard?.topStates) ? dashboard.topStates : [];
    const chartData = formatChartData(dashboard?.revenueSeries);
    const recentOrders = Array.isArray(dashboard?.recentOrders) ? dashboard.recentOrders : [];
    const activeRangeLabel =
        dashboard?.activeRange?.range === 'all'
            ? 'All Time'
            : `${dashboard?.activeRange?.startDate || ''} → ${dashboard?.activeRange?.endDate || ''}`;

    const periodNetRevenue = Number(pm.netRevenue || 0);
    const estimatedGstLiability =
        gstRate > 0 ? Math.round(periodNetRevenue - periodNetRevenue / (1 + gstRate / 100)) : 0;

    const rtoRate = Number(pm.rtoRatePercent || 0);
    const isHighRto = rtoRate >= 12;

    const pendingBespokeReview = Number(bm.pendingReviewCount || 0);

    const paymentChannels = [
        {
            key: 'ONLINE',
            label: 'Razorpay Prepaid',
            revenue: Number(split.ONLINE?.revenue || 0),
            orders: Number(split.ONLINE?.orders || 0),
            barClass: 'bg-gradient-to-r from-blue-600 to-cyan-400',
            textClass: 'text-blue-300',
        },
        {
            key: 'LUXERESIN_PAY',
            label: 'LuxeResin Pay Wallet',
            revenue: Number(split.LUXERESIN_PAY?.revenue || 0),
            orders: Number(split.LUXERESIN_PAY?.orders || 0),
            barClass: 'bg-gradient-to-r from-[#BF953F] to-[#FCF6BA]',
            textClass: 'text-[#FCF6BA]',
        },
        {
            key: 'COD',
            label: 'Cash on Delivery (COD)',
            revenue: Number(split.COD?.revenue || 0),
            orders: Number(split.COD?.orders || 0),
            barClass: 'bg-gradient-to-r from-amber-600 to-orange-400',
            textClass: 'text-amber-300',
        },
    ];

    const totalChannelRevenue = paymentChannels.reduce((s, c) => s + c.revenue, 0);

    return (
        <div>
            {/* TOP COMMAND HEADER + RANGE FILTER */}
            <div className="mb-8 flex flex-col xl:flex-row xl:items-end justify-between gap-5">
                <div>
                    <div className="flex items-center gap-3">
                        <h2 className="text-3xl font-black text-white tracking-tight">
                            Command Center
                        </h2>
                        <div className="flex items-center gap-2 px-2.5 py-1 bg-[#0a0a0a] border border-[#D4AF37]/30 rounded-sm">
                            <span
                                className={`w-1.5 h-1.5 rounded-full bg-[#E5C158] ${
                                    refreshing ? 'animate-ping' : 'animate-pulse'
                                } shadow-[0_0_8px_#E5C158]`}
                            />
                            <span className="text-[9px] text-[#D4AF37] uppercase font-black tracking-widest">
                                {refreshing ? 'Updating...' : 'Live Sync'}
                            </span>
                        </div>
                    </div>
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-2">
                        Revenue Intelligence, Bespoke Pulse, RTO Shield &amp; GST Vault •{' '}
                        <span className="text-gray-300 font-mono">{activeRangeLabel}</span>
                    </p>
                </div>

                {/* DATE RANGE PILLS */}
                <div className="flex flex-wrap items-center gap-1.5 bg-[#0a0a0a] border border-white/10 p-1.5 rounded-xl">
                    {RANGE_OPTIONS.map((opt) => {
                        const active = range === opt.key;
                        return (
                            <button
                                key={opt.key}
                                type="button"
                                onClick={() => handleRangeClick(opt.key)}
                                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer ${
                                    active
                                        ? 'bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black shadow-[0_4px_14px_rgba(212,175,55,0.3)]'
                                        : 'text-gray-400 hover:text-white hover:bg-white/5'
                                }`}
                            >
                                {opt.label}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* CUSTOM DATE RANGE BAR */}
            {range === 'custom' && (
                <form
                    onSubmit={handleApplyCustomRange}
                    className="mb-8 p-4 rounded-2xl bg-[#0a0a0a] border border-[#D4AF37]/30 flex flex-wrap items-end gap-4"
                >
                    <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">
                            From Date (IST)
                        </label>
                        <input
                            type="date"
                            required
                            value={customStart}
                            max={customEnd || getTodayIso()}
                            onChange={(e) => setCustomStart(e.target.value)}
                            className="px-3.5 py-2 bg-[#050505] border border-white/15 rounded-lg text-xs text-white focus:border-[#D4AF37] outline-none"
                        />
                    </div>
                    <div>
                        <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">
                            To Date (IST)
                        </label>
                        <input
                            type="date"
                            required
                            value={customEnd}
                            min={customStart || undefined}
                            max={getTodayIso()}
                            onChange={(e) => setCustomEnd(e.target.value)}
                            className="px-3.5 py-2 bg-[#050505] border border-white/15 rounded-lg text-xs text-white focus:border-[#D4AF37] outline-none"
                        />
                    </div>
                    <button
                        type="submit"
                        disabled={refreshing}
                        className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#FCF6BA] text-black text-[11px] font-black uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-50"
                    >
                        Apply Range
                    </button>
                </form>
            )}

            {/* ROW 1: EXECUTIVE FINANCIAL & RTO KPI CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5 mb-6">
                {/* KPI 1: NET REVENUE */}
                <div className="relative p-6 rounded-2xl bg-[#0a0a0a] border border-[#D4AF37]/35 shadow-[0_0_24px_rgba(212,175,55,0.08)]">
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.2em] mb-2">
                        Net Billable Revenue
                    </p>
                    <h3 className="text-3xl xl:text-4xl font-black tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#D4AF37]">
                        ₹{periodNetRevenue.toLocaleString('en-IN')}
                    </h3>
                    <p className="text-[11px] font-bold text-gray-400 mt-2">
                        {pm.validOrdersCount || 0} valid orders • Lifetime: ₹
                        {Number(dashboard?.lifetimeRevenue || 0).toLocaleString('en-IN')}
                    </p>
                </div>

                {/* KPI 2: COLLECTED CASH vs COD PENDING */}
                <div className="p-6 rounded-2xl bg-[#0a0a0a] border border-green-500/25">
                    <p className="text-[10px] font-black text-green-400 uppercase tracking-[0.2em] mb-2">
                        Collected Cash
                    </p>
                    <h3 className="text-3xl xl:text-4xl font-black tracking-tighter text-white">
                        ₹{Number(pm.collectedRevenue || 0).toLocaleString('en-IN')}
                    </h3>
                    <p className="text-[11px] font-bold text-amber-300/90 mt-2">
                        COD Pending: ₹{Number(pm.codPendingValue || 0).toLocaleString('en-IN')} (
                        {pm.codPendingCount || 0} orders)
                    </p>
                </div>

                {/* KPI 3: COD RTO SHIELD */}
                <div
                    className={`p-6 rounded-2xl bg-[#0a0a0a] border ${
                        isHighRto
                            ? 'border-orange-500/50 shadow-[0_0_20px_rgba(249,115,22,0.14)]'
                            : 'border-white/10'
                    }`}
                >
                    <div className="flex items-center justify-between mb-2">
                        <p className="text-[10px] font-black text-orange-400 uppercase tracking-[0.2em]">
                            COD RTO Rate
                        </p>
                        <span
                            className={`text-[9px] font-black uppercase px-2 py-0.5 rounded border ${
                                isHighRto
                                    ? 'bg-orange-500/15 text-orange-300 border-orange-500/40'
                                    : 'bg-green-500/10 text-green-400 border-green-500/30'
                            }`}
                        >
                            {isHighRto ? 'Watch Risk' : 'Healthy'}
                        </span>
                    </div>
                    <h3 className="text-3xl xl:text-4xl font-black tracking-tighter text-white">
                        {rtoRate}%
                    </h3>
                    <p className="text-[11px] font-bold text-gray-400 mt-2">
                        {pm.rtoCount || 0} RTOs (₹{Number(pm.rtoValue || 0).toLocaleString('en-IN')})
                        {' • '}
                        {pm.cancelledCount || 0} Cancelled
                    </p>
                </div>

                {/* KPI 4: PREPAID MIX & AOV */}
                <div className="p-6 rounded-2xl bg-[#0a0a0a] border border-blue-500/25">
                    <p className="text-[10px] font-black text-blue-400 uppercase tracking-[0.2em] mb-2">
                        Prepaid Share &amp; AOV
                    </p>
                    <h3 className="text-3xl xl:text-4xl font-black tracking-tighter text-white">
                        {Number(pm.prepaidSharePercent || 0)}%
                        <span className="text-xs font-black text-gray-500 ml-2 uppercase tracking-wider">
                            Prepaid
                        </span>
                    </h3>
                    <p className="text-[11px] font-bold text-gray-400 mt-2">
                        Avg Order Value:{' '}
                        <span className="text-[#FCF6BA]">
                            ₹{Number(pm.averageOrderValue || 0).toLocaleString('en-IN')}
                        </span>
                    </p>
                </div>
            </div>

            {/* ROW 2: LIVE OPERATIONS PULSE STRIP */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-6">
                {[
                    {
                        label: 'Placed (To Pack)',
                        value: breakdown.PLACED || 0,
                        accent: 'text-[#FCF6BA] border-[#D4AF37]/30',
                    },
                    {
                        label: 'Crafting',
                        value: breakdown.PROCESSING || 0,
                        accent: 'text-amber-300 border-white/10',
                    },
                    {
                        label: 'In Transit',
                        value: breakdown.SHIPPED || 0,
                        accent: 'text-blue-300 border-white/10',
                    },
                    {
                        label: 'Delivered',
                        value: breakdown.DELIVERED || 0,
                        accent: 'text-green-400 border-white/10',
                    },
                    {
                        label: 'Active Artifacts',
                        value: dashboard?.totalProducts || 0,
                        accent: 'text-white border-white/10',
                    },
                    {
                        label: 'Collectors',
                        value: dashboard?.totalCustomers || 0,
                        accent: 'text-white border-white/10',
                    },
                ].map((item) => (
                    <div
                        key={item.label}
                        className={`px-4 py-3.5 rounded-xl bg-[#0a0a0a] border ${item.accent}`}
                    >
                        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-gray-500">
                            {item.label}
                        </p>
                        <p className="text-xl font-black mt-1">{item.value}</p>
                    </div>
                ))}
            </div>

            {/* ROW 2B: BESPOKE STUDIO LIVE PULSE */}
            <div className="mb-8 p-5 rounded-2xl bg-[#0a0a0a] border border-[#D4AF37]/25 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                    <div className="flex items-center gap-2.5">
                        <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#D4AF37]">
                            ✦ Bespoke Studio Pulse
                        </span>
                        {pendingBespokeReview > 0 && (
                            <span className="px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider bg-amber-500/15 text-amber-300 border border-amber-500/35 animate-pulse">
                                {pendingBespokeReview} Quote{pendingBespokeReview > 1 ? 's' : ''} Pending
                            </span>
                        )}
                    </div>
                    <span className="text-[10px] font-mono text-gray-500">
                        Included in Net Revenue &amp; GST CSV
                    </span>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#050505] border border-[#D4AF37]/20">
                        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-gray-500">
                            Period Bespoke Revenue
                        </p>
                        <p className="text-xl font-black text-[#FCF6BA] font-mono mt-1">
                            ₹{Number(bm.periodPaidRevenue || 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-[10px] text-gray-400 font-bold mt-0.5">
                            {bm.periodPaidCount || 0} paid in selected range
                        </p>
                    </div>

                    <div
                        className={`p-3.5 rounded-xl bg-[#050505] border ${
                            pendingBespokeReview > 0
                                ? 'border-amber-500/40'
                                : 'border-white/10'
                        }`}
                    >
                        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-gray-500">
                            Needs Quote Review
                        </p>
                        <p
                            className={`text-xl font-black font-mono mt-1 ${
                                pendingBespokeReview > 0 ? 'text-amber-300' : 'text-white'
                            }`}
                        >
                            {pendingBespokeReview}
                        </p>
                        <p className="text-[10px] text-gray-500 font-bold mt-0.5">
                            Pending / Reviewing
                        </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#050505] border border-white/10">
                        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-gray-500">
                            Awaiting Payment
                        </p>
                        <p className="text-xl font-black text-blue-300 font-mono mt-1">
                            {bm.awaitingPaymentCount || 0}
                        </p>
                        <p className="text-[10px] text-gray-500 font-bold mt-0.5">
                            Approved quotes unpaid
                        </p>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#050505] border border-green-500/20">
                        <p className="text-[9px] font-black uppercase tracking-[0.18em] text-gray-500">
                            Lifetime Bespoke Paid
                        </p>
                        <p className="text-xl font-black text-green-400 font-mono mt-1">
                            ₹{Number(bm.lifetimePaidRevenue || 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-[10px] text-gray-400 font-bold mt-0.5">
                            {bm.lifetimePaidCount || 0} paid of {bm.totalRequests || 0} total
                        </p>
                    </div>
                </div>
            </div>

            {/* ROW 3: REVENUE GRAPH + PAYMENT MIX & TOP STATES */}
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 mb-8">
                {/* REVENUE TRAJECTORY CHART */}
                <div className="xl:col-span-2 bg-[#0a0a0a] border border-white/5 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-b from-[#D4AF37]/5 to-transparent opacity-50 pointer-events-none" />
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-2 relative z-10">
                        <div>
                            <h3 className="text-lg font-bold text-white tracking-wide">
                                Revenue Trajectory
                            </h3>
                            <p className="text-[10px] text-gray-500 uppercase font-black tracking-widest mt-0.5">
                                Standard + Paid Bespoke • Excludes Cancelled, RTO &amp; Unpaid Drops
                            </p>
                        </div>
                        <span className="text-[10px] font-mono text-[#D4AF37] bg-[#D4AF37]/10 border border-[#D4AF37]/25 px-2.5 py-1 rounded">
                            This Month: ₹
                            {Number(dashboard?.thisMonthRevenue || 0).toLocaleString('en-IN')}
                        </span>
                    </div>

                    {chartData.length === 0 ? (
                        <div className="h-[280px] flex items-center justify-center text-xs font-bold uppercase tracking-widest text-gray-500 relative z-10">
                            No valid billable revenue in this date range.
                        </div>
                    ) : (
                        <div className="h-[310px] w-full relative z-10">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart
                                    data={chartData}
                                    margin={{ top: 10, right: 10, left: -16, bottom: 0 }}
                                >
                                    <defs>
                                        <linearGradient
                                            id="goldGradient"
                                            x1="0"
                                            y1="0"
                                            x2="0"
                                            y2="1"
                                        >
                                            <stop
                                                offset="5%"
                                                stopColor="#D4AF37"
                                                stopOpacity={0.6}
                                            />
                                            <stop
                                                offset="95%"
                                                stopColor="#D4AF37"
                                                stopOpacity={0}
                                            />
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
                                        cursor={{
                                            stroke: '#D4AF37',
                                            strokeWidth: 1,
                                            strokeDasharray: '5 5',
                                        }}
                                    />
                                    <Area
                                        type="monotone"
                                        dataKey="revenue"
                                        stroke="#D4AF37"
                                        strokeWidth={3.5}
                                        fillOpacity={1}
                                        fill="url(#goldGradient)"
                                        activeDot={{
                                            r: 6,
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

                {/* RIGHT COLUMN: PAYMENT CHANNELS + TOP STATES */}
                <div className="space-y-6">
                    {/* PAYMENT CHANNEL SPLIT */}
                    <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-5 shadow-2xl">
                        <h3 className="text-sm font-black uppercase tracking-widest text-white mb-4">
                            Payment Channel Mix
                        </h3>
                        <div className="space-y-4">
                            {paymentChannels.map((ch) => {
                                const pct =
                                    totalChannelRevenue > 0
                                        ? Math.round((ch.revenue / totalChannelRevenue) * 100)
                                        : 0;
                                return (
                                    <div key={ch.key}>
                                        <div className="flex items-center justify-between text-xs mb-1.5">
                                            <span className="font-bold text-gray-300">
                                                {ch.label}{' '}
                                                <span className="text-[10px] text-gray-500">
                                                    ({ch.orders})
                                                </span>
                                            </span>
                                            <span className={`font-mono font-bold ${ch.textClass}`}>
                                                ₹{ch.revenue.toLocaleString('en-IN')} ({pct}%)
                                            </span>
                                        </div>
                                        <div className="h-2 w-full bg-white/5 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full transition-all duration-500 ${ch.barClass}`}
                                                style={{ width: `${pct}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* TOP 5 REVENUE STATES */}
                    <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-5 shadow-2xl">
                        <h3 className="text-sm font-black uppercase tracking-widest text-white mb-3.5">
                            Top Revenue States
                        </h3>
                        {topStates.length === 0 ? (
                            <p className="text-xs text-gray-500">No state data in this range.</p>
                        ) : (
                            <div className="space-y-2.5">
                                {topStates.map((st, idx) => (
                                    <div
                                        key={st.state}
                                        className="flex items-center justify-between text-xs py-1.5 border-b border-white/5 last:border-b-0"
                                    >
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <span className="w-5 h-5 rounded bg-white/5 text-[10px] font-black text-[#D4AF37] flex items-center justify-center shrink-0">
                                                {idx + 1}
                                            </span>
                                            <span className="text-gray-200 font-semibold truncate">
                                                {st.state}
                                            </span>
                                            <span className="text-[10px] text-gray-500 shrink-0">
                                                {st.orders} ord
                                            </span>
                                        </div>
                                        <span className="font-mono font-bold text-white shrink-0">
                                            ₹{st.revenue.toLocaleString('en-IN')}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* ROW 4: 1-CLICK GST / CA ACCOUNTING EXPORT VAULT */}
            <div className="mb-10 p-6 rounded-2xl bg-gradient-to-br from-[#101010] via-[#0a0a0a] to-[#070707] border border-[#D4AF37]/35 shadow-[0_15px_45px_rgba(0,0,0,0.6)]">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 mb-5 pb-5 border-b border-white/10">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#D4AF37]">
                            CA &amp; GSTR-1 Compliance Vault
                        </p>
                        <h3 className="text-xl font-black text-white mt-1">
                            1-Click GST Sales Register Export (CSV / Excel)
                        </h3>
                        <p className="text-xs text-gray-400 mt-1">
                            Includes Standard &amp; Paid Bespoke invoices, auto-splits Intra-State
                            (CGST + SGST) vs. Inter-State (IGST), excludes RTO/Cancelled by default,
                            and shields Excel against formula exploits.
                        </p>
                    </div>
                    <div className="flex items-center gap-4 bg-[#050505] border border-white/10 rounded-xl px-4 py-3 shrink-0">
                        <div>
                            <p className="text-[9px] font-black uppercase tracking-widest text-gray-500">
                                Eligible Invoices
                            </p>
                            <p className="text-lg font-black text-white font-mono">
                                {pm.validOrdersCount || 0}
                            </p>
                        </div>
                        <div className="h-8 w-px bg-white/10" />
                        <div>
                            <p className="text-[9px] font-black uppercase tracking-widest text-gray-500">
                                Est. GST ({gstRate}%)
                            </p>
                            <p className="text-lg font-black text-[#D4AF37] font-mono">
                                ₹{estimatedGstLiability.toLocaleString('en-IN')}
                            </p>
                        </div>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                    <div>
                        <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 mb-1.5">
                            GST Tax Slab
                        </label>
                        <select
                            value={gstRate}
                            onChange={(e) => handleGstRateChange(e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-xs font-bold text-white focus:border-[#D4AF37] outline-none"
                        >
                            {GST_SLABS.map((slab) => (
                                <option
                                    key={slab.value}
                                    value={slab.value}
                                    className="bg-[#050505]"
                                >
                                    {slab.label}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 mb-1.5">
                            Store Dispatch State (CGST/SGST Base)
                        </label>
                        <select
                            value={storeState}
                            onChange={(e) => handleStoreStateChange(e.target.value)}
                            className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-xs font-bold text-white focus:border-[#D4AF37] outline-none"
                        >
                            {INDIAN_STATES.map((st) => (
                                <option key={st} value={st} className="bg-[#050505]">
                                    {st}
                                </option>
                            ))}
                        </select>
                    </div>

                    <button
                        type="button"
                        disabled={exportingCsv}
                        onClick={handleDownloadGstCsv}
                        className="w-full py-2.5 px-5 rounded-lg bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest shadow-[0_8px_25px_rgba(212,175,55,0.3)] hover:opacity-95 disabled:opacity-50 cursor-pointer transition-all"
                    >
                        {exportingCsv ? 'Streaming Secure CSV...' : '⬇ Export GST CSV Report'}
                    </button>
                </div>

                <label className="mt-4 inline-flex items-center gap-2.5 text-xs text-gray-400 cursor-pointer select-none">
                    <input
                        type="checkbox"
                        checked={includeAuditRows}
                        onChange={(e) => setIncludeAuditRows(e.target.checked)}
                        className="accent-[#D4AF37] cursor-pointer"
                    />
                    <span>
                        Audit Mode: Also include Cancelled &amp; RTO rows (marked{' '}
                        <span className="font-mono text-gray-300">EXCLUDED</span> with ₹0 tax)
                    </span>
                </label>
            </div>

            {/* ROW 5: RECENT TRANSACTIONS TABLE */}
            <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="p-6 border-b border-white/5 bg-[#0d0d0d] flex justify-between items-center">
                    <h3 className="text-lg font-bold text-white tracking-wide">
                        Live Order Stream
                    </h3>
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
                                <th className="px-6 py-4 font-black">Mode</th>
                                <th className="px-6 py-4 font-black">Amount</th>
                                <th className="px-6 py-4 font-black">Status</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-white/5">
                            {recentOrders.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-10 text-center text-xs font-bold uppercase tracking-widest text-gray-500"
                                    >
                                        No recent orders yet.
                                    </td>
                                </tr>
                            ) : (
                                recentOrders.map((order) => (
                                    <tr
                                        key={order._id}
                                        className="hover:bg-white/[0.02] transition-colors"
                                    >
                                        <td className="px-6 py-4">
                                            <p className="font-bold text-white font-mono">
                                                #{order._id.slice(-6).toUpperCase()}
                                            </p>
                                            {order.invoiceNumber && (
                                                <p className="text-[10px] font-mono text-[#D4AF37]/80">
                                                    {order.invoiceNumber}
                                                </p>
                                            )}
                                        </td>
                                        <td className="px-6 py-4 text-gray-200 font-medium">
                                            {order.shippingAddress?.fullName ||
                                                order.user?.full_name ||
                                                'Guest'}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-white/5 text-gray-300 border border-white/10">
                                                {order.paymentMethod || 'COD'}
                                            </span>
                                        </td>
                                        <td className="px-6 py-4 font-bold text-[#D4AF37]">
                                            ₹{Number(order.finalTotal || 0).toLocaleString('en-IN')}
                                        </td>
                                        <td className="px-6 py-4">
                                            <span
                                                className={`px-3 py-1 rounded-sm text-[10px] font-black uppercase tracking-wider ${getOrderStatusBadgeClass(
                                                    order.orderStatus
                                                )}`}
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