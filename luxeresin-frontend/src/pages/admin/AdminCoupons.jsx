import { useEffect, useState, useRef, useMemo } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { fetchCoupons, createCoupon, deleteCoupon } from '../../features/coupon/couponSlice';
import toast from 'react-hot-toast';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const COUPON_CODE_REGEX = /^[A-Z0-9_-]{2,32}$/;
const MAX_COUPON_LENGTH = 32;
const MAX_FLAT_DISCOUNT = 1000000;
const MAX_MIN_CART_VALUE = 10000000;

const getTodayIstDateString = () => {
    const istDate = new Date(Date.now() + IST_OFFSET_MS);
    const yyyy = istDate.getUTCFullYear();
    const mm = String(istDate.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(istDate.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
};

const formatInr = (val) => {
    const num = Number(val);
    const safe = Number.isFinite(num) ? Math.max(0, num) : 0;
    return safe.toLocaleString('en-IN');
};

const formatExpiryDate = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const AdminCoupons = () => {
    const dispatch = useDispatch();
    const {
        coupons: rawCoupons,
        loading = false,
        deletingId = null,
    } = useSelector((state) => state.coupon || {});

    const coupons = useMemo(
        () => (Array.isArray(rawCoupons) ? rawCoupons : []),
        [rawCoupons]
    );

    const [minDate] = useState(() => getTodayIstDateString());
    const [nowMs, setNowMs] = useState(() => Date.now());
    const [submitting, setSubmitting] = useState(false);

    const submitLockRef = useRef(false);
    const deleteLockRef = useRef(false);
    const isMountedRef = useRef(true);

    const [formData, setFormData] = useState({
        code: '',
        discountType: 'PERCENTAGE',
        discountValue: '',
        minCartValue: '',
        expiryDate: '',
    });

    useEffect(() => {
        isMountedRef.current = true;
        dispatch(fetchCoupons());

        const timer = setInterval(() => {
            setNowMs(Date.now());
        }, 60000);

        return () => {
            isMountedRef.current = false;
            clearInterval(timer);
        };
    }, [dispatch]);

    const activeCount = useMemo(() => {
        return coupons.filter((c) => {
            const exp = new Date(c?.expiryDate).getTime();
            return c?.isActive !== false && Number.isFinite(exp) && exp >= nowMs;
        }).length;
    }, [coupons, nowMs]);

    const handleChange = (e) => {
        const { name, value } = e.target;

        if (name === 'code') {
            const cleaned = value
                .toUpperCase()
                .replace(/[^A-Z0-9_-]/g, '')
                .slice(0, MAX_COUPON_LENGTH);
            setFormData((prev) => ({ ...prev, code: cleaned }));
            return;
        }

        if (name === 'discountType') {
            setFormData((prev) => {
                let nextVal = prev.discountValue;
                if (value === 'PERCENTAGE' && Number(nextVal) > 100) {
                    nextVal = '100';
                }
                return { ...prev, discountType: value, discountValue: nextVal };
            });
            return;
        }

        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitLockRef.current || submitting) return;

        const cleanCode = formData.code.trim().toUpperCase();
        const discountValue = Number(formData.discountValue);
        const minCartValue = formData.minCartValue === '' ? 0 : Number(formData.minCartValue);

        if (!COUPON_CODE_REGEX.test(cleanCode)) {
            toast.error('Coupon code must be 2–32 characters (A–Z, 0–9, - or _).');
            return;
        }
        if (!Number.isFinite(discountValue) || discountValue < 1) {
            toast.error('Discount value must be at least 1.');
            return;
        }
        if (formData.discountType === 'PERCENTAGE' && discountValue > 100) {
            toast.error('Percentage discount cannot exceed 100%.');
            return;
        }
        if (formData.discountType === 'FLAT' && discountValue > MAX_FLAT_DISCOUNT) {
            toast.error(`Flat discount cannot exceed ₹${formatInr(MAX_FLAT_DISCOUNT)}.`);
            return;
        }
        if (
            !Number.isFinite(minCartValue) ||
            minCartValue < 0 ||
            minCartValue > MAX_MIN_CART_VALUE
        ) {
            toast.error('Enter a valid minimum cart value.');
            return;
        }
        if (!formData.expiryDate || formData.expiryDate < minDate) {
            toast.error('Expiry date must be today or a future date.');
            return;
        }

        const payload = {
            code: cleanCode,
            discountType: formData.discountType,
            discountValue,
            minCartValue,
            expiryDate: formData.expiryDate,
        };

        submitLockRef.current = true;
        setSubmitting(true);

        try {
            await dispatch(createCoupon(payload)).unwrap();
            toast.success('Coupon successfully forged! 🎟️✨');
            if (isMountedRef.current) {
                setFormData({
                    code: '',
                    discountType: 'PERCENTAGE',
                    discountValue: '',
                    minCartValue: '',
                    expiryDate: '',
                });
            }
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to forge coupon'));
        } finally {
            if (isMountedRef.current) setSubmitting(false);
            submitLockRef.current = false;
        }
    };

    const handleDelete = async (id, code) => {
        if (!id || deleteLockRef.current || deletingId === id) return;
        if (!window.confirm(`Remove coupon "${code}" from the vault?`)) return;

        deleteLockRef.current = true;
        try {
            await dispatch(deleteCoupon(id)).unwrap();
            toast.success(`Coupon ${code} removed! 🗑️`);
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to delete coupon'));
        } finally {
            deleteLockRef.current = false;
        }
    };

    const handleCopyCode = async (code) => {
        try {
            if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
                await navigator.clipboard.writeText(code);
                toast.success(`Copied "${code}" to clipboard! 📋`);
                return;
            }
            throw new Error('Clipboard unavailable');
        } catch {
            toast.error('Unable to copy automatically — please copy the code manually.');
        }
    };

    return (
        <div className="max-w-5xl mx-auto space-y-12">
            {/* HEADER */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-6">
                <div>
                    <h2 className="text-3xl font-black text-white tracking-tight">Coupons Forge</h2>
                    <p className="text-sm font-bold text-[#D4AF37] uppercase tracking-widest mt-2">
                        Create &amp; Manage Discount Codes
                    </p>
                </div>
                <div className="bg-[#111] border border-white/10 px-4 py-2 rounded-lg self-start sm:self-auto">
                    <span className="text-xs font-black text-[#D4AF37]">{activeCount}</span>
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider ml-2">
                        Active / {coupons.length} Total
                    </span>
                </div>
            </div>

            {/* FORGE FORM */}
            <form
                onSubmit={handleSubmit}
                className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-8 sm:p-10 shadow-2xl space-y-8"
            >
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-6">
                    {/* 1. Coupon Code */}
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                            Coupon Code
                        </label>
                        <input
                            type="text"
                            name="code"
                            value={formData.code}
                            onChange={handleChange}
                            maxLength={MAX_COUPON_LENGTH}
                            autoComplete="off"
                            disabled={submitting}
                            required
                            placeholder="e.g. RESIN50"
                            className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white uppercase font-black focus:outline-none focus:border-[#D4AF37]/50 transition-colors placeholder-gray-700 disabled:opacity-50"
                        />
                    </div>

                    {/* 2. Discount Type */}
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                            Discount Type
                        </label>
                        <select
                            name="discountType"
                            value={formData.discountType}
                            onChange={handleChange}
                            disabled={submitting}
                            className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold focus:outline-none focus:border-[#D4AF37]/50 transition-colors cursor-pointer disabled:opacity-50"
                        >
                            <option value="PERCENTAGE">Percentage (%)</option>
                            <option value="FLAT">Flat Off (₹)</option>
                        </select>
                    </div>

                    {/* 3. Discount Value */}
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                            {formData.discountType === 'PERCENTAGE'
                                ? 'Discount (%)'
                                : 'Flat Amount (₹)'}
                        </label>
                        <input
                            type="number"
                            name="discountValue"
                            value={formData.discountValue}
                            onChange={handleChange}
                            disabled={submitting}
                            required
                            min="1"
                            max={
                                formData.discountType === 'PERCENTAGE'
                                    ? '100'
                                    : String(MAX_FLAT_DISCOUNT)
                            }
                            placeholder={
                                formData.discountType === 'PERCENTAGE' ? 'e.g. 20' : 'e.g. 500'
                            }
                            className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-[#D4AF37] font-black focus:outline-none focus:border-[#D4AF37]/50 transition-colors placeholder-gray-700 disabled:opacity-50"
                        />
                    </div>

                    {/* 4. Minimum Cart Value */}
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                            Min Cart Value (₹)
                        </label>
                        <input
                            type="number"
                            name="minCartValue"
                            value={formData.minCartValue}
                            onChange={handleChange}
                            disabled={submitting}
                            min="0"
                            max={String(MAX_MIN_CART_VALUE)}
                            placeholder="e.g. 2000 (Optional)"
                            className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold focus:outline-none focus:border-[#D4AF37]/50 transition-colors placeholder-gray-700 disabled:opacity-50"
                        />
                    </div>

                    {/* 5. Expiry Date */}
                    <div className="space-y-2">
                        <label className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em]">
                            Expiry Date
                        </label>
                        <input
                            type="date"
                            name="expiryDate"
                            value={formData.expiryDate}
                            onChange={handleChange}
                            min={minDate}
                            disabled={submitting}
                            required
                            className="w-full bg-[#050505] border border-white/10 rounded-sm px-4 py-3 text-white font-bold focus:outline-none focus:border-[#D4AF37]/50 transition-colors disabled:opacity-50"
                        />
                    </div>
                </div>

                <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black uppercase tracking-[0.2em] text-sm rounded-sm hover:shadow-[0_0_30px_rgba(212,175,55,0.4)] transition-all disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
                >
                    {submitting ? 'Forging Coupon...' : 'Forge New Coupon'}
                </button>
            </form>

            {/* FORGED COUPONS VAULT (LIVE LIST & DELETE) */}
            <div>
                <h3 className="text-lg font-black text-white uppercase tracking-widest mb-6">
                    Forged Access Keys
                </h3>

                {loading && coupons.length === 0 ? (
                    <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-12 text-center flex flex-col items-center gap-3">
                        <div className="w-7 h-7 rounded-full border-2 border-white/15 border-t-[#D4AF37] animate-spin" />
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-widest">
                            Loading Access Keys...
                        </p>
                    </div>
                ) : coupons.length === 0 ? (
                    <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-12 text-center">
                        <span className="text-3xl block mb-3">🎟️</span>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-widest">
                            No coupons forged yet.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {coupons.map((coupon) => {
                            const expiryMs = new Date(coupon?.expiryDate).getTime();
                            const isExpired = !Number.isFinite(expiryMs) || expiryMs < nowMs;
                            const isInactive = coupon?.isActive === false;
                            const isDeleting = deletingId === coupon?._id;
                            const usedCount = Number.isFinite(Number(coupon?.usedCount))
                                ? Number(coupon.usedCount)
                                : Array.isArray(coupon?.usedBy)
                                ? coupon.usedBy.length
                                : 0;

                            const statusLabel = isExpired
                                ? 'Expired'
                                : isInactive
                                ? 'Inactive'
                                : 'Active';
                            const statusClass = isExpired
                                ? 'bg-red-500/10 text-red-400 border-red-500/30'
                                : isInactive
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                                : 'bg-green-500/10 text-green-400 border-green-500/30';

                            return (
                                <div
                                    key={coupon._id}
                                    className="bg-[#0a0a0a] border border-white/10 hover:border-[#D4AF37]/40 rounded-2xl p-6 flex flex-col justify-between transition-all shadow-lg relative overflow-hidden group"
                                >
                                    <div>
                                        <div className="flex items-center justify-between gap-2 mb-4">
                                            <button
                                                type="button"
                                                onClick={() => handleCopyCode(coupon.code)}
                                                title="Click to copy code"
                                                className="bg-[#141414] border border-dashed border-[#D4AF37]/50 px-3.5 py-1.5 rounded text-sm font-mono font-black text-[#D4AF37] tracking-widest hover:bg-[#D4AF37] hover:text-black transition-colors cursor-pointer truncate max-w-[180px]"
                                            >
                                                {coupon.code} 📋
                                            </button>

                                            <span
                                                className={`shrink-0 px-2.5 py-1 text-[9px] font-black uppercase tracking-widest rounded border ${statusClass}`}
                                            >
                                                {statusLabel}
                                            </span>
                                        </div>

                                        <div className="my-4">
                                            <p className="text-2xl font-black text-white tracking-tight">
                                                {coupon.discountType === 'PERCENTAGE'
                                                    ? `${coupon.discountValue}% OFF`
                                                    : `₹${formatInr(coupon.discountValue)} FLAT OFF`}
                                            </p>
                                            <p className="text-xs text-gray-400 font-bold mt-1">
                                                Min. Order: ₹{formatInr(coupon.minCartValue || 0)} • Used:{' '}
                                                <span className="text-gray-200">{usedCount}</span>
                                            </p>
                                        </div>
                                    </div>

                                    <div className="border-t border-white/10 pt-4 mt-4 flex items-center justify-between">
                                        <div>
                                            <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest">
                                                Valid Till
                                            </p>
                                            <p className="text-xs font-bold text-gray-300">
                                                {formatExpiryDate(coupon.expiryDate)}
                                            </p>
                                        </div>

                                        <button
                                            type="button"
                                            disabled={isDeleting}
                                            onClick={() => handleDelete(coupon._id, coupon.code)}
                                            className="text-[10px] font-black uppercase tracking-widest text-gray-500 hover:text-red-500 transition-colors cursor-pointer px-2 py-1 disabled:opacity-40 disabled:cursor-not-allowed"
                                        >
                                            {isDeleting ? 'Removing...' : 'Delete ✕'}
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

export default AdminCoupons;