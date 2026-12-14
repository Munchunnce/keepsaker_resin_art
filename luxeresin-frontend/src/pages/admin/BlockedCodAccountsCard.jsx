import { useEffect, useState } from 'react';
import axiosInstance from '../../services/axiosInstance';
import toast from 'react-hot-toast';

const PAGE_LIMIT = 15;

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const formatShortDate = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

const BlockedCodAccountsCard = () => {
    const [users, setUsers] = useState([]);
    const [meta, setMeta] = useState({ totalBlocked: 0, currentPage: 1, totalPages: 1 });
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [unblockingId, setUnblockingId] = useState(null);
    const [resetRtoOnUnblock, setResetRtoOnUnblock] = useState(true);
    const [refreshTick, setRefreshTick] = useState(0);

    useEffect(() => {
        let isActive = true;

        const fetchBlockedUsers = async () => {
            try {
                const res = await axiosInstance.get(
                    `/admin/cod-risk/blocked-users?page=${page}&limit=${PAGE_LIMIT}`
                );
                if (!isActive) return;

                setUsers(Array.isArray(res.data?.data) ? res.data.data : []);
                if (res.data?.meta) {
                    setMeta(res.data.meta);
                }
            } catch (err) {
                if (isActive) {
                    toast.error(getErrorMessage(err, 'Failed to load blocked COD accounts.'));
                }
            } finally {
                if (isActive) setLoading(false);
            }
        };

        fetchBlockedUsers();
        return () => {
            isActive = false;
        };
    }, [page, refreshTick]);

    const handleRefresh = () => {
        setLoading(true);
        setRefreshTick((t) => t + 1);
    };

    const handleUnblock = async (customer) => {
        if (!customer?._id || unblockingId === customer._id) return;

        try {
            setUnblockingId(customer._id);
            const res = await axiosInstance.patch(
                `/admin/cod-risk/users/${customer._id}/unblock`,
                { resetRtoCount: resetRtoOnUnblock }
            );

            toast.success(
                res.data?.message || `COD unblocked for ${customer.full_name} ✓`
            );

            // Optimistic UI removal + clean count update
            setUsers((prev) => prev.filter((u) => u._id !== customer._id));
            setMeta((prev) => ({
                ...prev,
                totalBlocked: Math.max(0, Number(prev.totalBlocked || 0) - 1),
            }));
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to unblock customer COD.'));
        } finally {
            setUnblockingId(null);
        }
    };

    return (
        <div className="mt-10 bg-gradient-to-b from-[#0e0e0e] to-[#080808] border border-white/10 rounded-2xl overflow-hidden shadow-2xl">
            {/* CARD HEADER */}
            <div className="p-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <div className="flex items-center gap-2.5">
                        <p className="text-[10px] font-black text-orange-400 uppercase tracking-[0.3em]">
                            Manual Risk Override
                        </p>
                        <span className="px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-orange-500/15 text-orange-300 border border-orange-500/35">
                            {meta.totalBlocked} Blocked
                        </span>
                    </div>
                    <h3 className="text-xl font-black text-white tracking-tight mt-1">
                        Blocked COD Customers
                    </h3>
                    <p className="text-xs text-gray-400 mt-1">
                        Accounts auto-blocked due to repeat RTOs. Restore COD access in 1 click for
                        genuine buyers.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-xs text-gray-300 bg-[#050505] px-3 py-2 rounded-lg border border-white/10 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={resetRtoOnUnblock}
                            onChange={(e) => setResetRtoOnUnblock(e.target.checked)}
                            className="accent-[#D4AF37] cursor-pointer"
                        />
                        <span className="font-semibold">Reset RTO count to 0</span>
                    </label>

                    <button
                        type="button"
                        onClick={handleRefresh}
                        disabled={loading}
                        className="px-3.5 py-2 rounded-sm text-[10px] font-black uppercase tracking-widest bg-white/5 hover:bg-white/10 text-gray-200 border border-white/15 cursor-pointer disabled:opacity-45"
                    >
                        {loading ? '...' : '↻ Refresh'}
                    </button>
                </div>
            </div>

            {/* TABLE */}
            <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-gray-400">
                    <thead className="text-[10px] text-gray-500 uppercase tracking-[0.2em] bg-[#050505] border-b border-white/5">
                        <tr>
                            <th className="px-6 py-4 font-black">Customer</th>
                            <th className="px-6 py-4 font-black">RTOs &amp; Block Reason</th>
                            <th className="px-6 py-4 font-black">Blocked On</th>
                            <th className="px-6 py-4 font-black text-right">Action</th>
                        </tr>
                    </thead>

                    <tbody className="divide-y divide-white/5">
                        {loading && users.length === 0 ? (
                            <tr>
                                <td
                                    colSpan="4"
                                    className="px-6 py-12 text-center text-xs font-bold uppercase tracking-widest text-[#D4AF37] animate-pulse"
                                >
                                    Loading Blocked COD Accounts...
                                </td>
                            </tr>
                        ) : users.length === 0 ? (
                            <tr>
                                <td
                                    colSpan="4"
                                    className="px-6 py-12 text-center text-xs font-bold uppercase tracking-widest text-gray-500"
                                >
                                    No blocked COD customers — all accounts currently have COD
                                    access.
                                </td>
                            </tr>
                        ) : (
                            users.map((customer) => {
                                const isWorking = unblockingId === customer._id;
                                const phone = customer.address?.phone;
                                const city = customer.address?.city;

                                return (
                                    <tr
                                        key={customer._id}
                                        className="hover:bg-white/[0.02] transition-colors align-top"
                                    >
                                        <td className="px-6 py-4 min-w-[220px]">
                                            <p className="font-bold text-white">
                                                {customer.full_name || 'Customer'}
                                            </p>
                                            <p className="text-xs text-gray-400 mt-0.5">
                                                {customer.email}
                                            </p>
                                            <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px]">
                                                {phone && (
                                                    <span className="font-mono text-[#D4AF37]">
                                                        📞 {phone}
                                                    </span>
                                                )}
                                                {city && (
                                                    <span className="text-gray-500">📍 {city}</span>
                                                )}
                                            </div>
                                        </td>

                                        <td className="px-6 py-4 min-w-[260px] max-w-[380px]">
                                            <span className="inline-block px-2 py-0.5 text-[10px] font-black uppercase tracking-wider rounded bg-red-500/15 text-red-300 border border-red-500/30">
                                                {Number(customer.rtoCount || 0)} RTO
                                                {Number(customer.rtoCount || 0) === 1 ? '' : 's'}
                                            </span>
                                            <p className="text-xs text-gray-300 mt-2 leading-relaxed break-words">
                                                {customer.codBlockedReason ||
                                                    'COD restricted due to repeat RTO history.'}
                                            </p>
                                        </td>

                                        <td className="px-6 py-4 whitespace-nowrap text-xs font-semibold text-gray-300">
                                            {formatShortDate(customer.updatedAt)}
                                        </td>

                                        <td className="px-6 py-4 whitespace-nowrap text-right">
                                            <button
                                                type="button"
                                                disabled={isWorking}
                                                onClick={() => handleUnblock(customer)}
                                                className="px-4 py-2 rounded-sm bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/40 text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-45"
                                            >
                                                {isWorking ? 'Unblocking...' : '✓ Unblock COD'}
                                            </button>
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
                        <span className="text-white">{meta.totalPages}</span>
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={page <= 1 || loading}
                            onClick={() => {
                                setLoading(true);
                                setPage((p) => Math.max(1, p - 1));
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
    );
};

export default BlockedCodAccountsCard;