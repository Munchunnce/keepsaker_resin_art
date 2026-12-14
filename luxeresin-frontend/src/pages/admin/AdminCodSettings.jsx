import { useEffect, useState, useMemo } from 'react';
import { useSelector } from 'react-redux';
import axiosInstance from '../../services/axiosInstance';
import toast from 'react-hot-toast';
import BlockedCodAccountsCard from './BlockedCodAccountsCard';

const MAX_BLOCKED_PINCODES = 500;
const PINCODE_REGEX = /^[0-9]{6}$/;

const DEFAULT_SETTINGS = {
    codEnabled: true,
    codMinOrderAmount: 499,
    codMaxOrderAmount: 5000,
    maxActiveCodOrdersPerUser: 2,
    autoBlockRtoThreshold: 2,
    blockedCodPincodes: [],
    updatedAt: null,
};

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const formatTimestampIST = (value) => {
    if (!value) return 'Never updated';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
    });
};

const normalizeForCompare = (data) =>
    JSON.stringify({
        codEnabled: Boolean(data.codEnabled),
        codMinOrderAmount: Number(data.codMinOrderAmount) || 0,
        codMaxOrderAmount: Number(data.codMaxOrderAmount) || 0,
        maxActiveCodOrdersPerUser: Number(data.maxActiveCodOrdersPerUser) || 1,
        autoBlockRtoThreshold: Number(data.autoBlockRtoThreshold) || 1,
        blockedCodPincodes: [...(data.blockedCodPincodes || [])].sort(),
    });

const AdminCodSettings = () => {
    const { user } = useSelector((state) => state.auth);
    const userData = user?.user || user?.data || user;
    const isAdmin = userData?.role?.toLowerCase() === 'admin';

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [savedConfig, setSavedConfig] = useState(DEFAULT_SETTINGS);

    const [form, setForm] = useState({
        codEnabled: true,
        codMinOrderAmount: '499',
        codMaxOrderAmount: '5000',
        maxActiveCodOrdersPerUser: '2',
        autoBlockRtoThreshold: '2',
        blockedCodPincodes: [],
    });

    const [pinInput, setPinInput] = useState('');
    const [pinSearch, setPinSearch] = useState('');

    // Fetch live COD settings on mount (ESLint-safe)
    useEffect(() => {
        if (!isAdmin) return;
        let isMounted = true;

        const loadSettings = async () => {
            try {
                const res = await axiosInstance.get('/admin/settings/cod');
                const data = res.data?.data;
                if (isMounted && data) {
                    const cleanData = {
                        codEnabled: Boolean(data.codEnabled),
                        codMinOrderAmount: Number(data.codMinOrderAmount ?? 499),
                        codMaxOrderAmount: Number(data.codMaxOrderAmount ?? 5000),
                        maxActiveCodOrdersPerUser: Number(data.maxActiveCodOrdersPerUser ?? 2),
                        autoBlockRtoThreshold: Number(data.autoBlockRtoThreshold ?? 2),
                        blockedCodPincodes: Array.isArray(data.blockedCodPincodes)
                            ? data.blockedCodPincodes
                            : [],
                        updatedAt: data.updatedAt || null,
                    };
                    setSavedConfig(cleanData);
                    setForm({
                        codEnabled: cleanData.codEnabled,
                        codMinOrderAmount: String(cleanData.codMinOrderAmount),
                        codMaxOrderAmount: String(cleanData.codMaxOrderAmount),
                        maxActiveCodOrdersPerUser: String(cleanData.maxActiveCodOrdersPerUser),
                        autoBlockRtoThreshold: String(cleanData.autoBlockRtoThreshold),
                        blockedCodPincodes: cleanData.blockedCodPincodes,
                    });
                }
            } catch (err) {
                if (isMounted) {
                    toast.error(getErrorMessage(err, 'Failed to load COD Guard settings.'));
                }
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        loadSettings();
        return () => {
            isMounted = false;
        };
    }, [isAdmin]);

    const parsedMin = Number(form.codMinOrderAmount === '' ? -1 : form.codMinOrderAmount);
    const parsedMax = Number(form.codMaxOrderAmount === '' ? -1 : form.codMaxOrderAmount);
    const parsedMaxActive = Number(form.maxActiveCodOrdersPerUser || 0);
    const parsedRtoThreshold = Number(form.autoBlockRtoThreshold || 0);

    const validationError = (() => {
        if (!Number.isInteger(parsedMin) || parsedMin < 0 || parsedMin > 100000) {
            return 'Minimum COD amount must be a whole number between ₹0 and ₹1,00,000.';
        }
        if (!Number.isInteger(parsedMax) || parsedMax < 0 || parsedMax > 500000) {
            return 'Maximum COD amount must be a whole number between ₹0 and ₹5,00,000.';
        }
        if (parsedMin > parsedMax) {
            return 'Minimum COD amount cannot be greater than Maximum COD amount.';
        }
        if (!Number.isInteger(parsedMaxActive) || parsedMaxActive < 1 || parsedMaxActive > 20) {
            return 'Max active COD orders per customer must be between 1 and 20.';
        }
        if (
            !Number.isInteger(parsedRtoThreshold) ||
            parsedRtoThreshold < 1 ||
            parsedRtoThreshold > 20
        ) {
            return 'Auto-block RTO threshold must be between 1 and 20.';
        }
        return '';
    })();

    const hasUnsavedChanges = useMemo(() => {
        return normalizeForCompare(form) !== normalizeForCompare(savedConfig);
    }, [form, savedConfig]);

    const filteredPincodes = useMemo(() => {
        const q = pinSearch.trim();
        if (!q) return form.blockedCodPincodes;
        return form.blockedCodPincodes.filter((pin) => pin.includes(q));
    }, [form.blockedCodPincodes, pinSearch]);

    const handleNumericChange = (field, rawValue, maxDigits = 6) => {
        const digitsOnly = rawValue.replace(/\D/g, '').slice(0, maxDigits);
        setForm((prev) => ({ ...prev, [field]: digitsOnly }));
    };

    const handleAddPincodes = () => {
        const tokens = pinInput
            .split(/[\s,;]+/)
            .map((t) => t.trim())
            .filter(Boolean);

        if (tokens.length === 0) {
            toast.error('Enter at least one 6-digit PIN code.');
            return;
        }

        const invalid = tokens.filter((t) => !PINCODE_REGEX.test(t));
        const valid = tokens.filter((t) => PINCODE_REGEX.test(t));

        if (valid.length === 0) {
            toast.error('PIN codes must be exactly 6 numeric digits (e.g., 800001).');
            return;
        }

        const existingSet = new Set(form.blockedCodPincodes);
        const newUnique = valid.filter((pin) => !existingSet.has(pin));

        if (newUnique.length === 0) {
            toast('Entered PIN code(s) are already in the block list.', { icon: 'ℹ️' });
            setPinInput('');
            return;
        }

        const remainingSlots = MAX_BLOCKED_PINCODES - form.blockedCodPincodes.length;
        if (remainingSlots <= 0) {
            toast.error(`Maximum limit of ${MAX_BLOCKED_PINCODES} blocked PIN codes reached.`);
            return;
        }

        const toAdd = newUnique.slice(0, remainingSlots);
        setForm((prev) => ({
            ...prev,
            blockedCodPincodes: [...prev.blockedCodPincodes, ...toAdd],
        }));
        setPinInput('');

        if (invalid.length > 0) {
            toast.success(
                `Added ${toAdd.length} PIN(s). Skipped ${invalid.length} invalid entry(ies).`
            );
        } else {
            toast.success(`Added ${toAdd.length} PIN code(s) to block list.`);
        }
    };

    const handleRemovePincode = (pinToRemove) => {
        setForm((prev) => ({
            ...prev,
            blockedCodPincodes: prev.blockedCodPincodes.filter((pin) => pin !== pinToRemove),
        }));
    };

    const handleReset = () => {
        setForm({
            codEnabled: savedConfig.codEnabled,
            codMinOrderAmount: String(savedConfig.codMinOrderAmount),
            codMaxOrderAmount: String(savedConfig.codMaxOrderAmount),
            maxActiveCodOrdersPerUser: String(savedConfig.maxActiveCodOrdersPerUser),
            autoBlockRtoThreshold: String(savedConfig.autoBlockRtoThreshold),
            blockedCodPincodes: [...savedConfig.blockedCodPincodes],
        });
        setPinInput('');
        toast('Reverted to last saved COD rules.', { icon: '↩' });
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (saving) return;

        if (validationError) {
            toast.error(validationError);
            return;
        }

        try {
            setSaving(true);
            const payload = {
                codEnabled: Boolean(form.codEnabled),
                codMinOrderAmount: parsedMin,
                codMaxOrderAmount: parsedMax,
                maxActiveCodOrdersPerUser: parsedMaxActive,
                autoBlockRtoThreshold: parsedRtoThreshold,
                blockedCodPincodes: form.blockedCodPincodes,
            };

            const res = await axiosInstance.patch('/admin/settings/cod', payload);
            const updated = res.data?.data;

            if (updated) {
                const cleanUpdated = {
                    codEnabled: Boolean(updated.codEnabled),
                    codMinOrderAmount: Number(updated.codMinOrderAmount),
                    codMaxOrderAmount: Number(updated.codMaxOrderAmount),
                    maxActiveCodOrdersPerUser: Number(updated.maxActiveCodOrdersPerUser),
                    autoBlockRtoThreshold: Number(updated.autoBlockRtoThreshold),
                    blockedCodPincodes: Array.isArray(updated.blockedCodPincodes)
                        ? updated.blockedCodPincodes
                        : [],
                    updatedAt: updated.updatedAt || new Date().toISOString(),
                };
                setSavedConfig(cleanUpdated);
                setForm({
                    codEnabled: cleanUpdated.codEnabled,
                    codMinOrderAmount: String(cleanUpdated.codMinOrderAmount),
                    codMaxOrderAmount: String(cleanUpdated.codMaxOrderAmount),
                    maxActiveCodOrdersPerUser: String(cleanUpdated.maxActiveCodOrdersPerUser),
                    autoBlockRtoThreshold: String(cleanUpdated.autoBlockRtoThreshold),
                    blockedCodPincodes: cleanUpdated.blockedCodPincodes,
                });
            }

            toast.success(
                res.data?.message || 'COD Risk Guard rules updated & synced live! 🛡️'
            );
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to save COD settings.'));
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="text-[#D4AF37] font-bold tracking-widest uppercase text-sm mt-10 animate-pulse">
                Loading COD Risk Guard Configuration...
            </div>
        );
    }

    return (
        <div className="max-w-5xl">
            {/* HEADER */}
            <div className="mb-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.35em] mb-1.5">
                        Profit &amp; RTO Protection
                    </p>
                    <h2 className="text-3xl font-black text-white tracking-tight">
                        COD Risk Guard
                    </h2>
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-2">
                        Changes reflect on live checkout immediately
                    </p>
                </div>

                <div className="text-left sm:text-right">
                    <p className="text-[10px] font-black uppercase tracking-widest text-gray-500">
                        Last Synced (IST)
                    </p>
                    <p className="text-xs font-mono font-bold text-gray-300 mt-1">
                        {formatTimestampIST(savedConfig.updatedAt)}
                    </p>
                </div>
            </div>

            {/* LIVE POLICY PREVIEW STRIP */}
            <div
                className={`mb-8 p-4 sm:p-5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    form.codEnabled
                        ? 'bg-[#0e140f] border-emerald-500/30 text-emerald-200'
                        : 'bg-[#170b0b] border-red-500/35 text-red-200'
                }`}
            >
                <div className="space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-[0.25em]">
                        {form.codEnabled
                            ? '🛡️ Active Checkout Rule Preview'
                            : '🚫 Global COD Kill Switch Active'}
                    </p>
                    <p className="text-xs text-gray-200 leading-relaxed">
                        {form.codEnabled ? (
                            <>
                                COD allowed for orders between{' '}
                                <strong className="text-[#FCF6BA]">
                                    ₹{Math.max(0, parsedMin).toLocaleString('en-IN')}
                                </strong>{' '}
                                and{' '}
                                <strong className="text-[#FCF6BA]">
                                    ₹{Math.max(0, parsedMax).toLocaleString('en-IN')}
                                </strong>
                                , max{' '}
                                <strong className="text-white">{parsedMaxActive || 0}</strong>{' '}
                                active COD order(s)/account,{' '}
                                <strong className="text-white">
                                    {form.blockedCodPincodes.length}
                                </strong>{' '}
                                blocked PIN(s).
                            </>
                        ) : (
                            'All customers will only see Razorpay and LuxeResin Pay at checkout until COD is re-enabled.'
                        )}
                    </p>
                </div>

                {hasUnsavedChanges && (
                    <span className="shrink-0 px-3 py-1 rounded-sm bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase tracking-widest">
                        Unsaved Changes
                    </span>
                )}
            </div>

            <form onSubmit={handleSave} className="space-y-6">
                {/* CARD 1: MASTER COD KILL SWITCH */}
                <div className="bg-gradient-to-b from-[#0e0e0e] to-[#080808] p-6 sm:p-7 rounded-2xl border border-white/10 shadow-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                        <h3 className="text-base font-black text-white tracking-wide">
                            Enable Cash on Delivery (Storewide)
                        </h3>
                        <p className="text-xs text-gray-400 mt-1 leading-relaxed">
                            Turn this OFF during high-RTO periods or flash sales to make checkout
                            100% prepaid instantly.
                        </p>
                    </div>

                    <button
                        type="button"
                        role="switch"
                        aria-checked={form.codEnabled}
                        onClick={() =>
                            setForm((prev) => ({ ...prev, codEnabled: !prev.codEnabled }))
                        }
                        className={`shrink-0 relative inline-flex h-8 w-16 items-center rounded-full transition-colors cursor-pointer border ${
                            form.codEnabled
                                ? 'bg-emerald-500/25 border-emerald-400/60'
                                : 'bg-white/5 border-white/15'
                        }`}
                    >
                        <span
                            className={`inline-block h-6 w-6 transform rounded-full transition-transform ${
                                form.codEnabled
                                    ? 'translate-x-8 bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.7)]'
                                    : 'translate-x-1 bg-gray-400'
                            }`}
                        />
                    </button>
                </div>

                {/* CARD 2: ORDER VALUE & ABUSE GUARDRAILS */}
                <div className="bg-gradient-to-b from-[#0e0e0e] to-[#080808] p-6 sm:p-7 rounded-2xl border border-white/10 shadow-2xl space-y-6">
                    <div className="border-b border-white/10 pb-4">
                        <p className="text-[9px] font-black uppercase tracking-[0.3em] text-[#D4AF37]">
                            Thresholds
                        </p>
                        <h3 className="text-lg font-black text-white mt-0.5">
                            Order Value &amp; Account Limits
                        </h3>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block">
                                Minimum COD Order Amount (₹)
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                value={form.codMinOrderAmount}
                                onChange={(e) =>
                                    handleNumericChange('codMinOrderAmount', e.target.value, 6)
                                }
                                placeholder="e.g., 499"
                                className="w-full px-4 py-3 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg text-sm font-mono text-white outline-none"
                            />
                            <p className="text-[11px] text-gray-500">
                                Set to 0 to allow COD on low-ticket items. Recommended: ₹499.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block">
                                Maximum COD Order Cap (₹)
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                value={form.codMaxOrderAmount}
                                onChange={(e) =>
                                    handleNumericChange('codMaxOrderAmount', e.target.value, 6)
                                }
                                placeholder="e.g., 5000"
                                className="w-full px-4 py-3 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg text-sm font-mono text-white outline-none"
                            />
                            <p className="text-[11px] text-gray-500">
                                Orders above this value automatically switch to Prepaid Only.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block">
                                Max Active COD Orders / Customer
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                value={form.maxActiveCodOrdersPerUser}
                                onChange={(e) =>
                                    handleNumericChange(
                                        'maxActiveCodOrdersPerUser',
                                        e.target.value,
                                        2
                                    )
                                }
                                placeholder="1 - 20"
                                className="w-full px-4 py-3 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg text-sm font-mono text-white outline-none"
                            />
                            <p className="text-[11px] text-gray-500">
                                Blocks bulk fake COD spam while previous orders are still undelivered.
                            </p>
                        </div>

                        <div className="space-y-2">
                            <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 block">
                                Auto-Block COD After RTO Count
                            </label>
                            <input
                                type="text"
                                inputMode="numeric"
                                value={form.autoBlockRtoThreshold}
                                onChange={(e) =>
                                    handleNumericChange('autoBlockRtoThreshold', e.target.value, 2)
                                }
                                placeholder="1 - 20"
                                className="w-full px-4 py-3 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg text-sm font-mono text-white outline-none"
                            />
                            <p className="text-[11px] text-gray-500">
                                Accounts reaching this many refused COD deliveries lose COD access.
                            </p>
                        </div>
                    </div>

                    {validationError && (
                        <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/35 text-xs font-bold text-red-300">
                            ⚠️ {validationError}
                        </div>
                    )}
                </div>

                {/* CARD 3: BLOCKED COD PINCODES MANAGER */}
                <div className="bg-gradient-to-b from-[#0e0e0e] to-[#080808] p-6 sm:p-7 rounded-2xl border border-white/10 shadow-2xl space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-4">
                        <div>
                            <p className="text-[9px] font-black uppercase tracking-[0.3em] text-[#D4AF37]">
                                Geo Risk Control
                            </p>
                            <h3 className="text-lg font-black text-white mt-0.5">
                                Blocked COD PIN Codes
                            </h3>
                        </div>
                        <span className="text-[11px] font-mono font-bold text-gray-400">
                            {form.blockedCodPincodes.length} / {MAX_BLOCKED_PINCODES} PINs
                        </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-3">
                        <input
                            type="text"
                            value={pinInput}
                            onChange={(e) => setPinInput(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAddPincodes();
                                }
                            }}
                            placeholder="Enter 6-digit PIN(s), e.g., 800001, 110001"
                            className="flex-1 px-4 py-3 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-lg text-sm font-mono text-white placeholder-gray-600 outline-none"
                        />
                        <button
                            type="button"
                            onClick={handleAddPincodes}
                            className="px-5 py-3 rounded-sm bg-white/10 hover:bg-[#D4AF37]/20 text-white hover:text-[#FCF6BA] border border-white/15 hover:border-[#D4AF37]/50 text-xs font-black uppercase tracking-widest transition-colors cursor-pointer"
                        >
                            + Block PIN
                        </button>
                    </div>

                    {form.blockedCodPincodes.length > 0 ? (
                        <div className="space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <input
                                    type="text"
                                    value={pinSearch}
                                    onChange={(e) => setPinSearch(e.target.value)}
                                    placeholder="Filter blocked PINs..."
                                    className="w-full sm:w-56 px-3 py-1.5 bg-[#050505] border border-white/10 focus:border-[#D4AF37] rounded-md text-xs font-mono text-white placeholder-gray-600 outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={() =>
                                        setForm((prev) => ({ ...prev, blockedCodPincodes: [] }))
                                    }
                                    className="text-[10px] font-black uppercase tracking-widest text-red-400 hover:text-red-300 cursor-pointer self-start sm:self-auto"
                                >
                                    Clear All PINs
                                </button>
                            </div>

                            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-3 rounded-xl bg-[#050505] border border-white/5">
                                {filteredPincodes.length === 0 ? (
                                    <p className="text-xs text-gray-500">
                                        No blocked PIN matches &quot;{pinSearch}&quot;.
                                    </p>
                                ) : (
                                    filteredPincodes.map((pin) => (
                                        <span
                                            key={pin}
                                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-red-500/10 border border-red-500/30 text-xs font-mono font-bold text-red-200"
                                        >
                                            {pin}
                                            <button
                                                type="button"
                                                onClick={() => handleRemovePincode(pin)}
                                                aria-label={`Unblock PIN ${pin}`}
                                                className="text-red-400 hover:text-white cursor-pointer font-black"
                                            >
                                                ✕
                                            </button>
                                        </span>
                                    ))
                                )}
                            </div>
                        </div>
                    ) : (
                        <p className="text-xs text-gray-500">
                            No PIN codes are currently blocked. Prepaid delivery always remains
                            available even for COD-blocked PINs.
                        </p>
                    )}
                </div>

                {/* ACTION BAR */}
                <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
                    <button
                        type="button"
                        disabled={!hasUnsavedChanges || saving}
                        onClick={handleReset}
                        className="w-full sm:w-auto px-5 py-3 rounded-sm border border-white/15 text-xs font-black uppercase tracking-widest text-gray-300 hover:text-white disabled:opacity-35 cursor-pointer"
                    >
                        Reset Changes
                    </button>
                    <button
                        type="submit"
                        disabled={!hasUnsavedChanges || Boolean(validationError) || saving}
                        className="w-full sm:w-auto px-7 py-3.5 rounded-sm bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] shadow-[0_10px_28px_rgba(212,175,55,0.35)] hover:opacity-95 disabled:opacity-45 cursor-pointer"
                    >
                        {saving ? 'Syncing Live Rules...' : 'Save COD Guard Rules'}
                    </button>
                </div>
            </form>
            {/* BLOCKED COD CUSTOMERS & 1-CLICK UNBLOCK */}
            <BlockedCodAccountsCard />
        </div>
    );
};

export default AdminCodSettings;