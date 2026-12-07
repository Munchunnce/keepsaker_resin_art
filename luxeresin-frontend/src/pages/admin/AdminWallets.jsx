import { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import axiosInstance from '../../services/axiosInstance';
import toast from 'react-hot-toast';

const PAGE_LIMIT = 12;

const AdminWallets = () => {
    const { user } = useSelector((state) => state.auth);
    const currentAdminId = (user?.user || user?.data || user)?._id;

    const [wallets, setWallets] = useState([]);
    const [summary, setSummary] = useState({
        totalWallets: 0,
        activeWallets: 0,
        frozenWallets: 0,
        totalFloatInRupees: 0,
        totalCreditedInRupees: 0,
        totalDebitedInRupees: 0,
    });
    const [meta, setMeta] = useState({ totalWallets: 0, currentPage: 1, totalPages: 1 });
    const [loading, setLoading] = useState(true);

    // Search, Filters & Manual Refresh Trigger
    const [searchInput, setSearchInput] = useState('');
    const [activeSearch, setActiveSearch] = useState('');
    const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | ACTIVE | FROZEN
    const [page, setPage] = useState(1);
    const [refreshTick, setRefreshTick] = useState(0);

    // Freeze / Unfreeze Modal States
    const [freezeTarget, setFreezeTarget] = useState(null);
    const [freezeReason, setFreezeReason] = useState('');
    const [togglingFreeze, setTogglingFreeze] = useState(false);

    // Ledger Reconciliation Audit Modal States
    const [auditResult, setAuditResult] = useState(null);
    const [auditingUserId, setAuditingUserId] = useState(null);

    // ESLint-safe & race-condition proof data fetch (Admin rows strictly excluded)
    useEffect(() => {
        let isMounted = true;

        const isAdminWallet = (w) =>
            String(w.user?.role || '').toLowerCase() === 'admin' ||
            (currentAdminId && String(w.user?._id) === String(currentAdminId));

        const loadWallets = async () => {
            try {
                const params = { page, limit: PAGE_LIMIT };
                if (activeSearch) params.search = activeSearch;
                if (statusFilter !== 'ALL') params.status = statusFilter;

                const res = await axiosInstance.get('/admin/wallets', { params });
                if (!isMounted) return;

                const rawWallets = Array.isArray(res.data?.data) ? res.data.data : [];
                const adminWallets = rawWallets.filter(isAdminWallet);
                const customerWallets = rawWallets.filter((w) => !isAdminWallet(w));

                setWallets(customerWallets);

                if (res.data?.summary) {
                    if (adminWallets.length > 0) {
                        const adminFrozen = adminWallets.filter((w) => w.isFrozen).length;
                        const adminActive = adminWallets.length - adminFrozen;
                        const adminFloat = adminWallets.reduce(
                            (sum, w) => sum + Number(w.balanceInRupees || 0),
                            0
                        );
                        const adminCredited = adminWallets.reduce(
                            (sum, w) => sum + Number(w.lifetimeCreditedInRupees || 0),
                            0
                        );
                        const adminDebited = adminWallets.reduce(
                            (sum, w) => sum + Number(w.lifetimeDebitedInRupees || 0),
                            0
                        );

                        setSummary({
                            ...res.data.summary,
                            totalWallets: Math.max(
                                0,
                                (res.data.summary.totalWallets || 0) - adminWallets.length
                            ),
                            frozenWallets: Math.max(
                                0,
                                (res.data.summary.frozenWallets || 0) - adminFrozen
                            ),
                            activeWallets: Math.max(
                                0,
                                (res.data.summary.activeWallets || 0) - adminActive
                            ),
                            totalFloatInRupees: Math.max(
                                0,
                                Number(((res.data.summary.totalFloatInRupees || 0) - adminFloat).toFixed(2))
                            ),
                            totalCreditedInRupees: Math.max(
                                0,
                                Number(
                                    ((res.data.summary.totalCreditedInRupees || 0) - adminCredited).toFixed(2)
                                )
                            ),
                            totalDebitedInRupees: Math.max(
                                0,
                                Number(
                                    ((res.data.summary.totalDebitedInRupees || 0) - adminDebited).toFixed(2)
                                )
                            ),
                        });
                    } else {
                        setSummary(res.data.summary);
                    }
                }

                if (res.data?.meta) {
                    setMeta({
                        ...res.data.meta,
                        totalWallets: Math.max(
                            0,
                            (res.data.meta.totalWallets || 0) - adminWallets.length
                        ),
                    });
                }
            } catch (err) {
                if (isMounted) {
                    toast.error(
                        err.response?.data?.message || 'Failed to load LuxeResin Pay wallets.'
                    );
                }
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        loadWallets();
        return () => {
            isMounted = false;
        };
    }, [page, activeSearch, statusFilter, refreshTick, currentAdminId]);

    const handleManualSync = () => {
        setLoading(true);
        setRefreshTick((t) => t + 1);
    };

    const handleSearchSubmit = (e) => {
        e.preventDefault();
        setLoading(true);
        setPage(1);
        setActiveSearch(searchInput.trim());
        setRefreshTick((t) => t + 1);
    };

    const handleClearSearch = () => {
        setLoading(true);
        setSearchInput('');
        setActiveSearch('');
        setStatusFilter('ALL');
        setPage(1);
        setRefreshTick((t) => t + 1);
    };

    const handleStatusTabChange = (tab) => {
        if (statusFilter === tab) return;
        setLoading(true);
        setPage(1);
        setStatusFilter(tab);
    };

    const handlePageChange = (nextPage) => {
        setLoading(true);
        setPage(nextPage);
    };

    // 1. LEDGER INTEGRITY RECONCILIATION AUDIT
    const handleRunAudit = async (walletRow) => {
        const userId = walletRow?.user?._id;
        if (!userId || auditingUserId) return;

        try {
            setAuditingUserId(userId);
            const res = await axiosInstance.get(`/admin/wallet/${userId}/audit`);
            setAuditResult(res.data?.data || null);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Ledger audit failed.');
        } finally {
            setAuditingUserId(null);
        }
    };

    // 2. OPEN FREEZE / UNFREEZE MODAL
    const openFreezeModal = (walletRow) => {
        setFreezeTarget(walletRow);
        setFreezeReason(
            walletRow.isFrozen
                ? ''
                : 'Suspicious activity detected — temporarily frozen for security review'
        );
    };

    // 3. CONFIRM FREEZE / UNFREEZE KILL-SWITCH
    const handleConfirmToggleFreeze = async (e) => {
        e.preventDefault();
        const userId = freezeTarget?.user?._id;
        if (!userId || togglingFreeze) return;

        const nextFrozenState = !freezeTarget.isFrozen;

        try {
            setTogglingFreeze(true);
            const res = await axiosInstance.put(`/admin/wallet/${userId}/freeze`, {
                isFrozen: nextFrozenState,
                reason: nextFrozenState ? freezeReason.trim() : '',
            });

            const updatedWallet = res.data?.data;
            if (updatedWallet) {
                setWallets((prev) =>
                    prev.map((w) =>
                        w.user?._id === userId ? { ...w, ...updatedWallet, user: w.user } : w
                    )
                );
                setSummary((prev) => ({
                    ...prev,
                    frozenWallets: nextFrozenState
                        ? prev.frozenWallets + 1
                        : Math.max(0, prev.frozenWallets - 1),
                    activeWallets: nextFrozenState
                        ? Math.max(0, prev.activeWallets - 1)
                        : prev.activeWallets + 1,
                }));
            }

            toast.success(res.data?.message || 'Wallet security status updated.');
            setFreezeTarget(null);
            setFreezeReason('');
        } catch (err) {
            toast.error(err.response?.data?.message || 'Failed to update wallet status.');
        } finally {
            setTogglingFreeze(false);
        }
    };

    const kpiCards = [
        {
            title: 'Total Vault Float (Liability)',
            value: `₹${Number(summary.totalFloatInRupees || 0).toLocaleString('en-IN', {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
            })}`,
            sub: `Active across ${summary.totalWallets} user vaults`,
            accent: 'border-[#D4AF37]/45 shadow-[0_0_20px_rgba(212,175,55,0.12)]',
            highlight: true,
        },
        {
            title: 'Lifetime Top-Ups & Refunds',
            value: `₹${Number(summary.totalCreditedInRupees || 0).toLocaleString('en-IN')}`,
            sub: 'Total credited into store vaults',
            accent: 'border-emerald-500/25',
        },
        {
            title: 'Lifetime Wallet Spend',
            value: `₹${Number(summary.totalDebitedInRupees || 0).toLocaleString('en-IN')}`,
            sub: 'Redeemed on Standard & Bespoke',
            accent: 'border-white/10',
        },
        {
            title: 'Frozen Kill-Switches',
            value: summary.frozenWallets,
            sub: `${summary.activeWallets} active • ${summary.frozenWallets} frozen`,
            accent: summary.frozenWallets > 0 ? 'border-red-500/40' : 'border-white/10',
        },
    ];

    return (
        <div className="space-y-8">
            {/* HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-6">
                <div>
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.3em]">
                        ✦ Fintech Security & Reconciliation
                    </p>
                    <h2 className="text-3xl font-black text-white tracking-tight mt-1">
                        LuxeResin Pay Vault Control
                    </h2>
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-1.5">
                        Audit Ledgers, Inspect Float & Trigger Freeze Kill-Switch
                    </p>
                </div>

                <button
                    type="button"
                    onClick={handleManualSync}
                    className="px-4 py-2.5 bg-[#0a0a0a] border border-[#D4AF37]/40 text-[#FCF6BA] hover:bg-[#D4AF37] hover:text-black text-[10px] font-black uppercase tracking-widest rounded-sm transition-all cursor-pointer self-start sm:self-auto"
                >
                    ↻ Sync Vaults
                </button>
            </div>

            {/* KPI SUMMARY CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                {kpiCards.map((card, idx) => (
                    <div
                        key={idx}
                        className={`p-5 rounded-2xl bg-[#0a0a0a] border transition-all ${card.accent}`}
                    >
                        <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-2">
                            {card.title}
                        </p>
                        <h3
                            className={`text-2xl xl:text-3xl font-black tracking-tight ${
                                card.highlight
                                    ? 'text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]'
                                    : 'text-white'
                            }`}
                        >
                            {card.value}
                        </h3>
                        <p className="text-[11px] text-gray-500 font-semibold mt-1.5">{card.sub}</p>
                    </div>
                ))}
            </div>

            {/* SEARCH & FILTER BAR */}
            <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4">
                <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2">
                    <input
                        type="text"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Search by customer name, email, or 24-char User ID..."
                        className="flex-1 px-4 py-2.5 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-sm text-xs text-white placeholder-gray-600 outline-none"
                    />
                    <button
                        type="submit"
                        className="px-5 py-2.5 bg-[#D4AF37] text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-[#FCF6BA] transition-colors cursor-pointer"
                    >
                        Search
                    </button>
                    {(activeSearch || statusFilter !== 'ALL') && (
                        <button
                            type="button"
                            onClick={handleClearSearch}
                            className="px-3.5 py-2.5 bg-white/5 border border-white/10 text-gray-300 hover:text-white text-[10px] font-black uppercase tracking-widest rounded-sm cursor-pointer"
                        >
                            Reset
                        </button>
                    )}
                </form>

                {/* Status Filter Tabs */}
                <div className="inline-flex bg-[#050505] border border-white/10 rounded-md p-1 self-start lg:self-auto">
                    {['ALL', 'ACTIVE', 'FROZEN'].map((tab) => (
                        <button
                            key={tab}
                            type="button"
                            onClick={() => handleStatusTabChange(tab)}
                            className={`px-3.5 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer ${
                                statusFilter === tab
                                    ? 'bg-[#D4AF37] text-black'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            {tab}
                        </button>
                    ))}
                </div>
            </div>

            {/* WALLETS TABLE */}
            <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl overflow-hidden shadow-2xl">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm text-gray-400">
                        <thead className="text-[10px] text-gray-500 uppercase tracking-[0.2em] bg-[#050505] border-b border-white/5">
                            <tr>
                                <th className="px-6 py-4 font-black">Collector & User ID</th>
                                <th className="px-6 py-4 font-black">Live Balance</th>
                                <th className="px-6 py-4 font-black">Lifetime Flow</th>
                                <th className="px-6 py-4 font-black">Security Status</th>
                                <th className="px-6 py-4 font-black text-right">Controls</th>
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-white/5">
                            {loading && wallets.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-14 text-center text-xs font-bold uppercase tracking-widest text-[#D4AF37] animate-pulse"
                                    >
                                        Loading Encrypted Vaults...
                                    </td>
                                </tr>
                            ) : wallets.length === 0 ? (
                                <tr>
                                    <td
                                        colSpan="5"
                                        className="px-6 py-14 text-center text-xs font-bold uppercase tracking-widest text-gray-500"
                                    >
                                        No matching wallets found.
                                    </td>
                                </tr>
                            ) : (
                                wallets.map((w) => {
                                    const userId = w.user?._id;
                                    const isAuditing = auditingUserId === userId;

                                    return (
                                        <tr
                                            key={w._id}
                                            className="hover:bg-white/[0.02] transition-colors align-middle"
                                        >
                                            <td className="px-6 py-4">
                                                <p className="font-bold text-white">
                                                    {w.user?.full_name || 'Unknown User'}
                                                </p>
                                                <p className="text-xs text-gray-400">
                                                    {w.user?.email || 'No email'}
                                                </p>
                                                <p className="text-[10px] font-mono text-gray-600 mt-1 select-all">
                                                    UID: {userId || 'N/A'}
                                                </p>
                                            </td>

                                            <td className="px-6 py-4 whitespace-nowrap">
                                                <p className="text-lg font-black text-[#D4AF37]">
                                                    ₹{Number(w.balanceInRupees || 0).toLocaleString('en-IN', {
                                                        minimumFractionDigits: 2,
                                                        maximumFractionDigits: 2,
                                                    })}
                                                </p>
                                                <p className="text-[10px] font-mono text-gray-500">
                                                    {w.balanceInPaise} paise
                                                </p>
                                            </td>

                                            <td className="px-6 py-4 whitespace-nowrap text-xs">
                                                <p className="text-emerald-400 font-bold">
                                                    +₹{Number(w.lifetimeCreditedInRupees || 0).toLocaleString('en-IN')}
                                                </p>
                                                <p className="text-red-400 font-bold mt-0.5">
                                                    -₹{Number(w.lifetimeDebitedInRupees || 0).toLocaleString('en-IN')}
                                                </p>
                                            </td>

                                            <td className="px-6 py-4">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span
                                                        className={`px-2.5 py-1 rounded-sm text-[9px] font-black uppercase tracking-wider border ${
                                                            w.isFrozen
                                                                ? 'bg-red-500/15 text-red-400 border-red-500/35'
                                                                : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                                                        }`}
                                                    >
                                                        {w.isFrozen ? '❄ Frozen' : '✓ Active'}
                                                    </span>

                                                    <span
                                                        className={`px-2 py-1 rounded-sm text-[9px] font-black uppercase tracking-wider border ${
                                                            w.isPinLocked
                                                                ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                                                : w.pinSet
                                                                ? 'bg-white/5 text-gray-300 border-white/10'
                                                                : 'bg-white/5 text-gray-500 border-white/5'
                                                        }`}
                                                    >
                                                        {w.isPinLocked
                                                            ? 'PIN Locked'
                                                            : w.pinSet
                                                            ? 'PIN Set'
                                                            : 'No PIN'}
                                                    </span>
                                                </div>

                                                {w.isFrozen && w.frozenReason && (
                                                    <p className="text-[11px] text-red-300/80 mt-1.5 max-w-xs line-clamp-2">
                                                        {w.frozenReason}
                                                    </p>
                                                )}
                                            </td>

                                            <td className="px-6 py-4 whitespace-nowrap text-right">
                                                <div className="flex items-center justify-end gap-2">
                                                    <button
                                                        type="button"
                                                        disabled={isAuditing || !userId}
                                                        onClick={() => handleRunAudit(w)}
                                                        className="px-3 py-2 text-[10px] font-black uppercase tracking-widest rounded-sm border border-[#D4AF37]/40 bg-[#D4AF37]/10 text-[#FCF6BA] hover:bg-[#D4AF37] hover:text-black transition-all cursor-pointer disabled:opacity-40"
                                                    >
                                                        {isAuditing ? 'Auditing...' : '⚖ Audit Ledger'}
                                                    </button>

                                                    <button
                                                        type="button"
                                                        disabled={!userId}
                                                        onClick={() => openFreezeModal(w)}
                                                        className={`px-3 py-2 text-[10px] font-black uppercase tracking-widest rounded-sm border transition-all cursor-pointer disabled:opacity-40 ${
                                                            w.isFrozen
                                                                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500 hover:text-black'
                                                                : 'border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-600 hover:text-white'
                                                        }`}
                                                    >
                                                        {w.isFrozen ? 'Unfreeze' : 'Freeze'}
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                {/* PAGINATION FOOTER */}
                {meta.totalPages > 1 && (
                    <div className="px-6 py-4 border-t border-white/5 bg-[#070707] flex items-center justify-between text-xs">
                        <span className="text-gray-400 font-bold">
                            Page <span className="text-white">{meta.currentPage}</span> of{' '}
                            <span className="text-white">{meta.totalPages}</span> (
                            {meta.totalWallets} vaults)
                        </span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                disabled={page <= 1 || loading}
                                onClick={() => handlePageChange(Math.max(1, page - 1))}
                                className="px-3.5 py-1.5 rounded-sm border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] disabled:opacity-35 cursor-pointer font-bold uppercase tracking-wider text-[10px]"
                            >
                                ← Prev
                            </button>
                            <button
                                type="button"
                                disabled={page >= meta.totalPages || loading}
                                onClick={() =>
                                    handlePageChange(Math.min(meta.totalPages, page + 1))
                                }
                                className="px-3.5 py-1.5 rounded-sm border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 hover:text-[#D4AF37] disabled:opacity-35 cursor-pointer font-bold uppercase tracking-wider text-[10px]"
                            >
                                Next →
                            </button>
                        </div>
                    </div>
                )}
            </div>

            {/* MODAL 1: LEDGER RECONCILIATION AUDIT REPORT */}
            {auditResult && (
                <div
                    onClick={() => setAuditResult(null)}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className={`w-full max-w-lg rounded-2xl p-6 sm:p-7 bg-[#0b0b0b] border shadow-2xl space-y-5 ${
                            auditResult.audit?.isReconciled
                                ? 'border-emerald-500/45'
                                : 'border-red-500/60'
                        }`}
                    >
                        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#D4AF37]">
                                    ACID Ledger Reconciliation
                                </p>
                                <h3 className="text-xl font-black text-white mt-1">
                                    {auditResult.user?.full_name || 'Collector Vault'}
                                </h3>
                                <p className="text-xs text-gray-400">{auditResult.user?.email}</p>
                            </div>

                            <span
                                className={`px-3 py-1.5 rounded-sm text-[10px] font-black uppercase tracking-widest border ${
                                    auditResult.audit?.isReconciled
                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                                        : 'bg-red-500/15 text-red-400 border-red-500/45'
                                }`}
                            >
                                {auditResult.audit?.isReconciled
                                    ? '✓ 100% Reconciled'
                                    : '⚠ Drift Detected'}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div className="bg-[#050505] p-4 rounded-xl border border-white/10">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    Wallet Balance
                                </p>
                                <p className="text-xl font-black text-[#D4AF37] mt-1">
                                    ₹{Number(auditResult.wallet?.balanceInRupees || 0).toLocaleString('en-IN', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                    })}
                                </p>
                            </div>

                            <div className="bg-[#050505] p-4 rounded-xl border border-white/10">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    Ledger Sum (Credit - Debit)
                                </p>
                                <p className="text-xl font-black text-white mt-1">
                                    ₹{Number(auditResult.audit?.ledgerBalanceInRupees || 0).toLocaleString('en-IN', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                    })}
                                </p>
                            </div>

                            <div className="bg-[#050505] p-4 rounded-xl border border-white/10">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    Discrepancy (Paise)
                                </p>
                                <p
                                    className={`text-lg font-black font-mono mt-1 ${
                                        auditResult.audit?.discrepancyInPaise === 0
                                            ? 'text-emerald-400'
                                            : 'text-red-400'
                                    }`}
                                >
                                    {auditResult.audit?.discrepancyInPaise ?? 0} paise
                                </p>
                            </div>

                            <div className="bg-[#050505] p-4 rounded-xl border border-white/10">
                                <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                                    Completed Ledger Rows
                                </p>
                                <p className="text-lg font-black text-white font-mono mt-1">
                                    {auditResult.audit?.totalCompletedTransactions ?? 0}
                                </p>
                            </div>
                        </div>

                        <div className="flex justify-end pt-2">
                            <button
                                type="button"
                                onClick={() => setAuditResult(null)}
                                className="px-5 py-2.5 bg-[#D4AF37] text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-[#FCF6BA] cursor-pointer"
                            >
                                Close Audit
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL 2: FREEZE / UNFREEZE KILL-SWITCH CONFIRMATION */}
            {freezeTarget && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
                    <form
                        onSubmit={handleConfirmToggleFreeze}
                        className="w-full max-w-md rounded-2xl p-6 sm:p-7 bg-[#0b0b0b] border border-white/15 shadow-2xl space-y-5"
                    >
                        <div>
                            <p
                                className={`text-[10px] font-black uppercase tracking-[0.25em] ${
                                    freezeTarget.isFrozen ? 'text-emerald-400' : 'text-red-400'
                                }`}
                            >
                                {freezeTarget.isFrozen ? 'Restore Access' : 'Security Kill-Switch'}
                            </p>
                            <h3 className="text-xl font-black text-white mt-1">
                                {freezeTarget.isFrozen ? 'Unfreeze' : 'Freeze'}{' '}
                                {freezeTarget.user?.full_name || 'User'}&apos;s Wallet?
                            </h3>
                            <p className="text-xs text-gray-400 mt-1.5 leading-relaxed">
                                {freezeTarget.isFrozen
                                    ? 'Unfreeze karne par customer dobara top-up, PIN change, aur LuxeResin Pay checkout use kar sakega.'
                                    : 'Freeze karne par is wallet ke saare top-ups, debits, aur PIN reset turant block ho jayenge.'}
                            </p>
                        </div>

                        {!freezeTarget.isFrozen && (
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2">
                                    Freeze Reason (Visible to Customer)
                                </label>
                                <textarea
                                    rows="3"
                                    maxLength={200}
                                    required
                                    value={freezeReason}
                                    onChange={(e) => setFreezeReason(e.target.value)}
                                    placeholder="Reason for freezing this wallet..."
                                    className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 focus:border-red-400 rounded-sm text-xs text-white outline-none resize-none"
                                />
                            </div>
                        )}

                        <div className="flex justify-end gap-3 pt-2">
                            <button
                                type="button"
                                disabled={togglingFreeze}
                                onClick={() => setFreezeTarget(null)}
                                className="px-4 py-2.5 bg-white/5 border border-white/10 text-gray-300 text-[10px] font-black uppercase tracking-widest rounded-sm cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={togglingFreeze}
                                className={`px-5 py-2.5 text-[10px] font-black uppercase tracking-widest rounded-sm cursor-pointer disabled:opacity-50 ${
                                    freezeTarget.isFrozen
                                        ? 'bg-emerald-500 text-black hover:bg-emerald-400'
                                        : 'bg-red-600 text-white hover:bg-red-500'
                                }`}
                            >
                                {togglingFreeze
                                    ? 'Updating...'
                                    : freezeTarget.isFrozen
                                    ? 'Confirm Unfreeze'
                                    : 'Confirm Freeze'}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default AdminWallets;