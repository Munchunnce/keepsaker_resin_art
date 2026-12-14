import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import axiosInstance from '../../services/axiosInstance';
import toast from 'react-hot-toast';

const PAGE_LIMIT = 15;

const STAGE_META = {
    RAZORPAY_DISMISSED: {
        label: 'Popup Closed',
        badge: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    },
    PAYMENT_FAILED: {
        label: 'Payment Failed',
        badge: 'bg-red-500/15 text-red-300 border-red-500/35',
    },
    COD_BLOCKED: {
        label: 'COD Blocked',
        badge: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    },
    WALLET_INSUFFICIENT: {
        label: 'Low Wallet Bal',
        badge: 'bg-purple-500/15 text-purple-300 border-purple-500/35',
    },
    CHECKOUT_ABANDONED: {
        label: 'Abandoned',
        badge: 'bg-white/10 text-gray-300 border-white/20',
    },
    RTO: {
        label: 'RTO',
        badge: 'bg-orange-500/15 text-orange-300 border-orange-500/35',
    },
};

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const formatTimeAgo = (iso) => {
    if (!iso) return '—';
    const ts = new Date(iso).getTime();
    if (Number.isNaN(ts)) return '—';
    const diffMins = Math.max(0, Math.floor((Date.now() - ts) / 60000));
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    return `${Math.floor(diffHours / 24)}d ago`;
};

const buildWhatsAppLink = (lead) => {
    const clean10 = String(lead.customerPhone || '')
        .replace(/\D/g, '')
        .slice(-10);
    if (!/^[0-9]{10}$/.test(clean10)) return '';

    const name = lead.customerName?.split(' ')[0] || 'there';
    const amountText = lead.cartTotal
        ? ` of ₹${Number(lead.cartTotal).toLocaleString('en-IN')}`
        : '';
    const checkoutUrl =
        typeof window !== 'undefined' ? `${window.location.origin}/checkout` : '';

    let message;
    if (lead.stage === 'COD_BLOCKED') {
        message = `Hi ${name}, this is LuxeResin Art Studio. We noticed your order${amountText} couldn't go through on COD. You can complete it securely via UPI / Card with insured pan-India delivery here: ${checkoutUrl} — Need any help?`;
    } else if (lead.stage === 'CHECKOUT_ABANDONED') {
        message = `Hi ${name}, this is LuxeResin Art Studio. We noticed you left your handcrafted resin order${amountText} at checkout. Your cart is still saved here: ${checkoutUrl} — Let us know if you need any help!`;
    } else if (lead.stage === 'WALLET_INSUFFICIENT') {
        message = `Hi ${name}, this is LuxeResin Art Studio. Your LuxeResin Pay balance was slightly short for your order${amountText}. You can add funds or pay via UPI / Card here: ${checkoutUrl}`;
    } else {
        message = `Hi ${name}, this is LuxeResin Art Studio. We noticed your payment${amountText} didn't go through. Your items are still reserved — you can complete your order easily here: ${checkoutUrl} or reply if you need assistance!`;
    }

    return `https://wa.me/91${clean10}?text=${encodeURIComponent(message)}`;
};

const AdminDropoffRadar = () => {
    const { user } = useSelector((state) => state.auth);
    const userData = user?.user || user?.data || user;
    const isAdmin = userData?.role?.toLowerCase() === 'admin';

    const [statusTab, setStatusTab] = useState('open');
    const [stageFilter, setStageFilter] = useState('');
    const [days, setDays] = useState(7);
    const [page, setPage] = useState(1);

    const [leads, setLeads] = useState([]);
    const [summary, setSummary] = useState({
        openCount: 0,
        atRiskRevenue: 0,
        recoveredCount: 0,
        recoveredRevenue: 0,
        stageBreakdown: {},
    });
    const [meta, setMeta] = useState({ totalItems: 0, currentPage: 1, totalPages: 1 });
    const [loading, setLoading] = useState(true);
    const [togglingId, setTogglingId] = useState(null);
    const [refreshTick, setRefreshTick] = useState(0);


    useEffect(() => {
        if (!isAdmin) return;
        let isActive = true;

        const fetchRadar = async () => {
            try {
                const params = new URLSearchParams({
                    status: statusTab,
                    days: String(days),
                    page: String(page),
                    limit: String(PAGE_LIMIT),
                });
                if (stageFilter) params.set('stage', stageFilter);

                const res = await axiosInstance.get(`/admin/dropoffs?${params.toString()}`);
                if (!isActive) return;

                setLeads(Array.isArray(res.data?.data) ? res.data.data : []);
                if (res.data?.summary) setSummary(res.data.summary);
                if (res.data?.meta) setMeta(res.data.meta);
            } catch (err) {
                if (isActive) {
                    toast.error(getErrorMessage(err, 'Failed to load Drop-off Radar.'));
                }
            } finally {
                if (isActive) setLoading(false);
            }
        };

        fetchRadar();
        return () => {
            isActive = false;
        };
    }, [isAdmin, statusTab, stageFilter, days, page, refreshTick]);

    const handleRefresh = () => {
        setLoading(true);
        setRefreshTick((t) => t + 1);
    };

    const handleToggleContacted = async (lead) => {
        if (!lead?._id || togglingId === lead._id) return;
        try {
            setTogglingId(lead._id);
            const res = await axiosInstance.patch(`/admin/dropoffs/${lead._id}/contacted`, {
                contacted: !lead.adminContacted,
            });
            const updated = res.data?.data;
            setLeads((prev) =>
                prev.map((item) =>
                    item._id === lead._id
                        ? {
                              ...item,
                              adminContacted: Boolean(updated?.adminContacted),
                              adminContactedAt: updated?.adminContactedAt || null,
                          }
                        : item
                )
            );
            toast.success(
                updated?.adminContacted
                    ? 'Marked as followed up ✓'
                    : 'Follow-up mark removed'
            );
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to update follow-up status.'));
        } finally {
            setTogglingId(null);
        }
    };

    const handleCopyContact = async (value, label) => {
        if (!value) return;
        try {
            await navigator.clipboard.writeText(value);
            toast.success(`${label} copied!`);
        } catch {
            toast.error(`Unable to copy ${label}.`);
        }
    };

    return (
        <div>
            {/* HEADER */}
            <div className="mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.35em] mb-1.5">
                        Lost Sales Recovery
                    </p>
                    <h2 className="text-3xl font-black text-white tracking-tight">
                        Checkout Drop-off Radar
                    </h2>
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-2">
                        High-intent buyers who paused at payment
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    {[1, 7, 30].map((d) => (
                        <button
                            key={d}
                            type="button"
                            onClick={() => {
                                if (d === days && page === 1) return;
                                setDays(d);
                                setPage(1);
                                setLoading(true);
                            }}
                            className={`px-3 py-1.5 rounded-sm text-[10px] font-black uppercase tracking-widest border cursor-pointer transition-colors ${
                                days === d
                                    ? 'bg-[#D4AF37]/20 text-[#FCF6BA] border-[#D4AF37]/60'
                                    : 'bg-[#0a0a0a] text-gray-400 border-white/10 hover:text-white'
                            }`}
                        >
                            {d === 1 ? '24h' : `${d} Days`}
                        </button>
                    ))}
                    <button
                        type="button"
                        onClick={handleRefresh}
                        disabled={loading}
                        className="px-3.5 py-1.5 rounded-sm text-[10px] font-black uppercase tracking-widest bg-white/5 hover:bg-white/10 text-gray-200 border border-white/15 cursor-pointer disabled:opacity-45"
                    >
                        {loading ? '...' : '↻ Refresh'}
                    </button>
                </div>
            </div>

            {/* KPI SUMMARY CARDS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
                <div className="bg-gradient-to-b from-[#111] to-[#080808] p-5 rounded-xl border border-amber-500/25">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
                        Active At-Risk Leads
                    </p>
                    <p className="text-3xl font-black text-white mt-2">{summary.openCount}</p>
                    <p className="text-[11px] text-gray-500 mt-1">Last {days} day(s)</p>
                </div>

                <div className="bg-gradient-to-b from-[#111] to-[#080808] p-5 rounded-xl border border-red-500/25">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-red-300">
                        Revenue At Risk
                    </p>
                    <p className="text-3xl font-black text-[#FCF6BA] mt-2">
                        ₹{Number(summary.atRiskRevenue || 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1">Recoverable cart value</p>
                </div>

                <div className="bg-gradient-to-b from-[#111] to-[#080808] p-5 rounded-xl border border-emerald-500/25">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-300">
                        Recovered Orders
                    </p>
                    <p className="text-3xl font-black text-emerald-400 mt-2">
                        {summary.recoveredCount}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1">Converted after drop-off</p>
                </div>

                <div className="bg-gradient-to-b from-[#111] to-[#080808] p-5 rounded-xl border border-[#D4AF37]/30">
                    <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                        Recovered Revenue
                    </p>
                    <p className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] mt-2">
                        ₹{Number(summary.recoveredRevenue || 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-[11px] text-gray-500 mt-1">Saved checkout revenue</p>
                </div>
            </div>

            {/* FILTER BAR */}
            <div className="mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="inline-flex bg-[#0c0c0c] p-1 rounded-lg border border-white/10">
                    {[
                        { key: 'open', label: 'At-Risk Leads' },
                        { key: 'recovered', label: 'Recovered' },
                        { key: 'all', label: 'All Events' },
                    ].map((tab) => (
                        <button
                            key={tab.key}
                            type="button"
                            onClick={() => {
                                if (tab.key === statusTab && page === 1) return;
                                setStatusTab(tab.key);
                                setPage(1);
                                setLoading(true);
                            }}
                            className={`px-4 py-2 rounded-md text-[10px] font-black uppercase tracking-widest cursor-pointer transition-all ${
                                statusTab === tab.key
                                    ? 'bg-[#D4AF37] text-black'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <select
                    value={stageFilter}
                    onChange={(e) => {
                        setStageFilter(e.target.value);
                        setPage(1);
                        setLoading(true);
                    }}
                    className="px-3.5 py-2 bg-[#0a0a0a] border border-white/15 rounded-lg text-xs font-bold text-gray-200 focus:border-[#D4AF37] outline-none"
                >
                    <option value="">All Drop-off Stages</option>
                    <option value="RAZORPAY_DISMISSED">Razorpay Popup Closed</option>
                    <option value="PAYMENT_FAILED">Payment Failed</option>
                    <option value="COD_BLOCKED">COD Risk Guard Blocked</option>
                    <option value="WALLET_INSUFFICIENT">Insufficient Wallet Balance</option>
                    <option value="CHECKOUT_ABANDONED">Checkout Abandoned</option>
                </select>
            </div>

            {/* RADAR TABLE */}
            <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-gray-400">
                        <thead className="text-[10px] text-gray-500 uppercase tracking-[0.2em] bg-[#050505] border-b border-white/5">
                            <tr>
                                <th className="px-6 py-4 font-black">Customer</th>
                                <th className="px-6 py-4 font-black">Stage &amp; Reason</th>
                                <th className="px-6 py-4 font-black">Cart Value</th>
                                <th className="px-6 py-4 font-black">Last Seen</th>
                                <th className="px-6 py-4 font-black">Recovery Action</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/5">
                            {loading && leads.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-14 text-center text-xs font-bold uppercase tracking-widest text-[#D4AF37] animate-pulse"
                                    >
                                        Scanning Checkout Drop-offs...
                                    </td>
                                </tr>
                            ) : leads.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-14 text-center text-xs font-bold uppercase tracking-widest text-gray-500"
                                    >
                                        No drop-off events in this window.
                                    </td>
                                </tr>
                            ) : (
                                leads.map((lead) => {
                                    const stageInfo = STAGE_META[lead.stage] || {
                                        label: lead.stage,
                                        badge: 'bg-white/10 text-gray-300 border-white/20',
                                    };
                                    const whatsappUrl = buildWhatsAppLink(lead);

                                    return (
                                        <tr
                                            key={lead._id}
                                            className="hover:bg-white/[0.02] transition-colors align-top"
                                        >
                                            <td className="px-6 py-5 min-w-[210px]">
                                                <p className="font-bold text-white">
                                                    {lead.customerName}
                                                </p>
                                                {lead.customerPhone && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleCopyContact(
                                                                lead.customerPhone,
                                                                'Phone'
                                                            )
                                                        }
                                                        className="text-[11px] font-mono font-bold text-[#D4AF37] hover:underline mt-1 block cursor-pointer"
                                                    >
                                                        📞 {lead.customerPhone}
                                                    </button>
                                                )}
                                                {lead.customerEmail && (
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleCopyContact(
                                                                lead.customerEmail,
                                                                'Email'
                                                            )
                                                        }
                                                        className="text-[11px] text-gray-400 hover:text-white mt-0.5 block truncate max-w-[210px] cursor-pointer"
                                                    >
                                                        {lead.customerEmail}
                                                    </button>
                                                )}
                                                {lead.customerCity && (
                                                    <p className="text-[10px] text-gray-500 mt-1">
                                                        📍 {lead.customerCity}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="px-6 py-5 min-w-[240px] max-w-[330px]">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span
                                                        className={`px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded border ${stageInfo.badge}`}
                                                    >
                                                        {stageInfo.label}
                                                    </span>
                                                    <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded bg-white/5 border border-white/10 text-gray-400">
                                                        {lead.paymentMethod}
                                                    </span>
                                                    {lead.attempts > 1 && (
                                                        <span className="text-[10px] font-bold text-amber-300">
                                                            {lead.attempts}x attempts
                                                        </span>
                                                    )}
                                                </div>
                                                {lead.failureReason && (
                                                    <p className="text-xs text-gray-400 mt-2 leading-relaxed break-words">
                                                        {lead.failureReason}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="px-6 py-5 whitespace-nowrap">
                                                <p className="text-base font-black text-[#FCF6BA]">
                                                    ₹{Number(lead.cartTotal || 0).toLocaleString('en-IN')}
                                                </p>
                                                <p className="text-[10px] text-gray-500 uppercase font-bold mt-1">
                                                    {lead.itemCount}{' '}
                                                    {lead.itemCount === 1 ? 'Item' : 'Items'}
                                                </p>
                                            </td>

                                            <td className="px-6 py-5 whitespace-nowrap">
                                                <p className="text-xs font-bold text-gray-200">
                                                    {formatTimeAgo(lead.updatedAt || lead.createdAt)}
                                                </p>
                                                {lead.isRecovered ? (
                                                    <span className="inline-block mt-1.5 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                                                        ✓ Auto-Recovered
                                                    </span>
                                                ) : (
                                                    lead.adminContacted && (
                                                        <span className="inline-block mt-1.5 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider rounded bg-blue-500/15 border border-blue-500/35 text-blue-300">
                                                            ✓ Followed Up
                                                        </span>
                                                    )
                                                )}
                                            </td>

                                            <td className="px-6 py-5 whitespace-nowrap">
                                                {lead.isRecovered ? (
                                                    <span className="text-[11px] font-bold text-emerald-400">
                                                        Order Placed 🎉
                                                    </span>
                                                ) : (
                                                    <div className="flex flex-col gap-2">
                                                        {whatsappUrl && (
                                                            <a
                                                                href={whatsappUrl}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-sm bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 text-[10px] font-black uppercase tracking-wider transition-colors"
                                                            >
                                                                💬 WhatsApp ↗
                                                            </a>
                                                        )}

                                                        <button
                                                            type="button"
                                                            disabled={togglingId === lead._id}
                                                            onClick={() => handleToggleContacted(lead)}
                                                            className={`px-3 py-1.5 rounded-sm text-[10px] font-black uppercase tracking-wider border transition-colors cursor-pointer disabled:opacity-45 ${
                                                                lead.adminContacted
                                                                    ? 'bg-white/5 text-gray-400 border-white/10 hover:text-white'
                                                                    : 'bg-[#D4AF37]/15 text-[#FCF6BA] border-[#D4AF37]/40 hover:bg-[#D4AF37]/25'
                                                            }`}
                                                        >
                                                            {lead.adminContacted
                                                                ? 'Unmark Contacted'
                                                                : 'Mark Contacted'}
                                                        </button>
                                                    </div>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* PAGINATION */}
                {meta.totalPages > 1 && (
                    <div className="px-6 py-4 border-t border-white/5 bg-[#070707] flex items-center justify-between text-xs">
                        <span className="text-gray-400 font-bold">
                            Page <span className="text-white">{page}</span> of{' '}
                            <span className="text-white">{meta.totalPages}</span> ({meta.totalItems}{' '}
                            events)
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={page <= 1 || loading}
                                onClick={() => {
                                    setLoading(true)
                                    setPage((p) => Math.max(1, p - 1))
                                }}
                                className="px-3.5 py-1.5 rounded-sm border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] disabled:opacity-35 cursor-pointer font-bold uppercase tracking-wider text-[10px]"
                            >
                                ← Prev
                            </button>
                            <button
                                type="button"
                                disabled={page >= meta.totalPages || loading}
                                onClick={() => {
                                    setLoading(true);
                                    setPage((p) => Math.min(meta.totalPages, p + 1));
                                }}
                                className="px-3.5 py-1.5 rounded-sm border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] disabled:opacity-35 cursor-pointer font-bold uppercase tracking-wider text-[10px]"
                            >
                                Next →
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default AdminDropoffRadar;