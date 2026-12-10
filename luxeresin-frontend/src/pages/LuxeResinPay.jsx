import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
// import { io } from 'socket.io-client';
import { createAuthenticatedSocket } from '../utils/socket';
import toast from 'react-hot-toast';
import axiosInstance from '../services/axiosInstance'; // Apne exact axiosInstance path se match karein
import { loadRazorpayScript } from '../utils/loadRazorpay';
import WalletPinModal from '../components/wallet/WalletPinModal';

const QUICK_AMOUNTS = [500, 1000, 2500, 5000, 10000];
const MIN_TOPUP = 100;
const MAX_TOPUP = 100000;

const CATEGORY_META = {
    TOPUP: { label: 'UPI / Card Top-Up', badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
    ORDER_PAYMENT: { label: 'Store Order', badge: 'bg-[#D4AF37]/15 text-[#FCF6BA] border-[#D4AF37]/30' },
    BESPOKE_PAYMENT: { label: 'Bespoke Commission', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/30' },
    ORDER_REFUND: { label: 'Instant Refund', badge: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
    ADMIN_ADJUSTMENT: { label: 'Studio Adjustment', badge: 'bg-white/10 text-gray-300 border-white/20' }
};

const LuxeResinPay = ({ user = null }) => {
    const [wallet, setWallet] = useState(null);
    const [loadingWallet, setLoadingWallet] = useState(true);

    // Top-up Console States
    const [topupAmount, setTopupAmount] = useState('2500');
    const [processingTopup, setProcessingTopup] = useState(false);
    const topupLockRef = useRef(false);

    // Passbook States
    const [transactions, setTransactions] = useState([]);
    const [loadingPassbook, setLoadingPassbook] = useState(true);
    const [filterType, setFilterType] = useState('ALL'); // ALL | CREDIT | DEBIT
    const filterTypeRef = useRef(filterType);
    const fetchPassbookRef = useRef(null);
    const [page, setPage] = useState(1);
    const [meta, setMeta] = useState({ total: 0, totalPages: 1, currentPage: 1 });

    // PIN Modal State
    const [pinModalOpen, setPinModalOpen] = useState(false);
    const [pinModalMode, setPinModalMode] = useState('SETUP');

    // Manual refresh ke liye (Top-up, PIN update, aur Socket sync ke baad)
    const fetchWallet = useCallback(async () => {
        try {
            const res = await axiosInstance.get('/wallet');
            setWallet(res.data?.data || null);
        } catch (err) {
            toast.error(err.response?.data?.message || 'Unable to load LuxeResin Pay vault.');
        } finally {
            setLoadingWallet(false);
        }
    }, []);

    const fetchPassbook = useCallback(async (targetPage = 1, typeFilter = filterType) => {
        setLoadingPassbook(true);
        try {
            const params = { page: targetPage, limit: 10 };
            if (typeFilter === 'CREDIT' || typeFilter === 'DEBIT') {
                params.type = typeFilter;
            }
            const res = await axiosInstance.get('/wallet/passbook', { params });
            setTransactions(res.data?.data || []);
            setMeta(res.data?.meta || { total: 0, totalPages: 1, currentPage: targetPage });
        } catch {
            toast.error('Unable to fetch passbook history.');
        } finally {
            setLoadingPassbook(false);
        }
    }, [filterType]);

    // 1. Initial Wallet Load (ESLint safe)
    useEffect(() => {
        let isMounted = true;

        const loadWallet = async () => {
            try {
                const res = await axiosInstance.get('/wallet');
                if (isMounted) setWallet(res.data?.data || null);
            } catch (err) {
                if (isMounted) {
                    toast.error(err.response?.data?.message || 'Unable to load LuxeResin Pay vault.');
                }
            } finally {
                if (isMounted) setLoadingWallet(false);
            }
        };

        loadWallet();
        return () => {
            isMounted = false;
        };
    }, []);

    // 2. Passbook Load on Page/Filter Change (ESLint safe + race-condition proof)
    useEffect(() => {
        let isMounted = true;

        const loadPassbook = async () => {
            try {
                const params = { page, limit: 10 };
                if (filterType === 'CREDIT' || filterType === 'DEBIT') {
                    params.type = filterType;
                }
                const res = await axiosInstance.get('/wallet/passbook', { params });
                if (isMounted) {
                    setTransactions(res.data?.data || []);
                    setMeta(res.data?.meta || { total: 0, totalPages: 1, currentPage: page });
                }
            } catch {
                if (isMounted) toast.error('Unable to fetch passbook history.');
            } finally {
                if (isMounted) setLoadingPassbook(false);
            }
        };

        loadPassbook();
        return () => {
            isMounted = false;
        };
    }, [page, filterType]);

    // LIVE PRIVATE SOCKET SYNC (Server ke user_<id> room se)
    useEffect(() => {
        filterTypeRef.current = filterType;
        fetchPassbookRef.current = fetchPassbook;
    }, [filterType, fetchPassbook]);

    // LIVE PRIVATE SOCKET SYNC (Sirf 1 baar connect hoga — filter tab badalne par disconnect nahi hoga)
    useEffect(() => {
        const socket = createAuthenticatedSocket();

        socket.on('wallet-balance-updated', (payload) => {
            if (payload?.wallet) {
                setWallet((prev) => ({ ...(prev || {}), ...payload.wallet }));
                fetchPassbookRef.current?.(1, filterTypeRef.current);
            }
        });

        return () => {
            socket.disconnect();
        };
    }, []);

    // RAZORPAY UPI / PHONEPE / GPAY / CARD TOP-UP FLOW
    const handleTopup = async (e) => {
        e.preventDefault();
        if (topupLockRef.current || processingTopup) return;

        if (wallet?.isFrozen) {
            return toast.error('Your LuxeResin Pay wallet is frozen. Please contact studio support.');
        }

        const parsedAmount = Number(topupAmount);
        if (!Number.isInteger(parsedAmount) || parsedAmount < MIN_TOPUP || parsedAmount > MAX_TOPUP) {
            return toast.error(
                `Enter a whole number between ₹${MIN_TOPUP} and ₹${MAX_TOPUP.toLocaleString('en-IN')}.`
            );
        }

        topupLockRef.current = true;
        setProcessingTopup(true);

        try {
            const sdkReady = await loadRazorpayScript();
            if (!sdkReady) {
                throw new Error('Razorpay payment gateway failed to load. Check your internet.');
            }

            // Step 1: Backend se signed Razorpay order create karwao
            const createRes = await axiosInstance.post('/wallet/topup/create', {
                amountInRupees: parsedAmount
            });

            const { razorpayOrder, keyId } = createRes.data?.data || {};
            if (!razorpayOrder?.id || !keyId) {
                throw new Error('Invalid payment order initialization.');
            }

            // Step 2: Open Razorpay Checkout (PhonePe, GPay, Paytm UPI, Cards, Netbanking)
            const options = {
                key: keyId,
                amount: razorpayOrder.amount,
                currency: razorpayOrder.currency || 'INR',
                name: 'LuxeResin Pay Vault',
                description: `Add ₹${parsedAmount.toLocaleString('en-IN')} to LuxeResin Pay`,
                order_id: razorpayOrder.id,
                prefill: {
                    name: user?.full_name || user?.name || '',
                    email: user?.email || '',
                    contact: user?.phone || ''
                },
                theme: {
                    color: '#D4AF37'
                },
                handler: async (response) => {
                    try {
                        const verifyRes = await axiosInstance.post('/wallet/topup/verify', {
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature
                        });

                        const updatedWallet = verifyRes.data?.data?.wallet;
                        if (updatedWallet) {
                            setWallet(updatedWallet);
                        } else {
                            fetchWallet();
                        }
                        setPage(1);
                        fetchPassbook(1, filterType);
                        toast.success(verifyRes.data?.message || 'Money added to LuxeResin Pay!');
                    } catch (verifyErr) {
                        toast.error(
                            verifyErr.response?.data?.message ||
                                'Verification pending — if deducted, your balance will auto-sync shortly.'
                        );
                    } finally {
                        setProcessingTopup(false);
                        topupLockRef.current = false;
                    }
                },
                modal: {
                    ondismiss: () => {
                        setProcessingTopup(false);
                        topupLockRef.current = false;
                    }
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', (failure) => {
                toast.error(failure?.error?.description || 'Payment failed. No amount was added.');
                setProcessingTopup(false);
                topupLockRef.current = false;
            });
            rzp.open();
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || 'Top-up failed.');
            setProcessingTopup(false);
            topupLockRef.current = false;
        }
    };

    const balanceRupees = wallet?.balanceInRupees ?? 0;

    return (
        <div className="min-h-screen bg-[#050505] text-white py-10 px-4 sm:px-6 lg:px-8">
            <div className="max-w-5xl mx-auto space-y-8">
                {/* Page Header */}
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#D4AF37]/20 pb-5">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-[#D4AF37]">
                            ✦ Closed-Loop Encrypted Store Vault
                        </p>
                        <h1 className="text-3xl sm:text-4xl font-black tracking-tight mt-1 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] bg-clip-text text-transparent">
                            LuxeResin Pay
                        </h1>
                    </div>

                    <div className="flex items-center gap-2.5 flex-wrap">
                        {wallet && (
                            <button
                                type="button"
                                onClick={() => {
                                    setPinModalMode(wallet.pinSet ? 'CHANGE' : 'SETUP');
                                    setPinModalOpen(true);
                                }}
                                className="px-4 py-2 text-[11px] font-black uppercase tracking-widest rounded-md border border-[#D4AF37]/45 bg-[#12100a] text-[#FCF6BA] hover:bg-[#D4AF37] hover:text-black transition-all cursor-pointer"
                            >
                                {wallet.pinSet ? 'Change 6-Digit PIN' : 'Set 6-Digit PIN'}
                            </button>
                        )}
                        {wallet?.pinSet && (
                            <button
                                type="button"
                                onClick={() => {
                                    setPinModalMode('FORGOT');
                                    setPinModalOpen(true);
                                }}
                                className="px-4 py-2 text-[11px] font-bold uppercase tracking-widest rounded-md border border-white/10 bg-white/5 text-gray-300 hover:border-[#D4AF37]/40 hover:text-white transition-all cursor-pointer"
                            >
                                Reset PIN
                            </button>
                        )}
                    </div>
                </div>

                {/* Frozen / PIN Alert Banners */}
                {wallet?.isFrozen && (
                    <div className="bg-red-950/50 border border-red-500/40 rounded-lg p-4 text-sm text-red-200">
                        <strong className="uppercase tracking-wider text-red-400">
                            Wallet Frozen:
                        </strong>{' '}
                        {wallet.frozenReason || 'Security review in progress.'}{' '}
                        <Link
                            to="/contact-us"
                            className="text-[#FCF6BA] font-bold underline hover:text-[#D4AF37] transition-colors"
                        >
                            Contact LuxeResin Art Support
                        </Link>
                        .
                    </div>
                )}

                {wallet && !wallet.pinSet && !wallet.isFrozen && (
                    <div className="bg-[#181307] border border-[#D4AF37]/40 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-xs sm:text-sm text-[#FCF6BA]">
                            Set your <strong>6-digit LuxeResin Pay PIN</strong> to unlock 1-tap
                            checkout on Standard & Bespoke Resin Art orders.
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                setPinModalMode('SETUP');
                                setPinModalOpen(true);
                            }}
                            className="shrink-0 px-4 py-2 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-[11px] font-black uppercase tracking-widest rounded-md cursor-pointer"
                        >
                            Setup PIN Now
                        </button>
                    </div>
                )}

                {/* TOP GRID: METALLIC GOLD CARD + INSTANT UPI TOP-UP */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                    {/* LEFT: METALLIC OBSIDIAN & 24K GOLD VIRTUAL CARD */}
                    <div className="lg:col-span-7 relative overflow-hidden rounded-2xl border border-[#D4AF37]/45 bg-gradient-to-br from-[#1b1609] via-[#0c0b09] to-[#050505] p-6 sm:p-8 shadow-[0_20px_60px_rgba(0,0,0,0.75)] flex flex-col justify-between min-h-[260px]">
                        {/* Subtle Metallic Gold Glow */}
                        <div className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full bg-[#D4AF37]/15 blur-3xl" />

                        <div className="relative flex items-start justify-between gap-4">
                            <div>
                                <span className="text-[10px] font-black uppercase tracking-[0.28em] text-[#D4AF37]">
                                    LuxeResin Art • Vault Card
                                </span>
                                <div className="mt-4">
                                    <p className="text-[11px] uppercase tracking-widest text-gray-400">
                                        Available Balance
                                    </p>
                                    {loadingWallet ? (
                                        <div className="h-11 w-44 mt-2 rounded bg-white/10 animate-pulse" />
                                    ) : (
                                        <p className="text-4xl sm:text-5xl font-black tracking-tight mt-1 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#D4AF37] bg-clip-text text-transparent">
                                            ₹{Number(balanceRupees).toLocaleString('en-IN', {
                                                minimumFractionDigits: 2,
                                                maximumFractionDigits: 2
                                            })}
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Status Pill */}
                            <div className="flex flex-col items-end gap-2">
                                <span
                                    className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${
                                        wallet?.isFrozen
                                            ? 'bg-red-500/15 text-red-400 border-red-500/35'
                                            : wallet?.isPinLocked
                                            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                                    }`}
                                >
                                    {wallet?.isFrozen
                                        ? 'Frozen'
                                        : wallet?.isPinLocked
                                        ? 'PIN Locked'
                                        : 'Active • Insured'}
                                </span>

                                {/* Metallic Chip Visual */}
                                <div className="w-11 h-8 rounded-md bg-gradient-to-br from-[#FCF6BA] via-[#D4AF37] to-[#8a661a] opacity-85 border border-[#FCF6BA]/50 mt-2" />
                            </div>
                        </div>

                        {/* Card Footer Stats */}
                        <div className="relative grid grid-cols-3 gap-4 pt-6 mt-6 border-t border-[#D4AF37]/20">
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-gray-500">
                                    Total Added
                                </p>
                                <p className="text-sm font-bold text-gray-100 mt-0.5">
                                    ₹{Number(wallet?.lifetimeCreditedInRupees || 0).toLocaleString('en-IN')}
                                </p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-gray-500">
                                    Total Spent
                                </p>
                                <p className="text-sm font-bold text-gray-100 mt-0.5">
                                    ₹{Number(wallet?.lifetimeDebitedInRupees || 0).toLocaleString('en-IN')}
                                </p>
                            </div>
                            <div>
                                <p className="text-[10px] uppercase tracking-wider text-gray-500">
                                    PIN Guard
                                </p>
                                <p className="text-sm font-bold text-[#FCF6BA] mt-0.5">
                                    {wallet?.pinSet ? '6-Digit Active' : 'Not Set'}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* RIGHT: INSTANT ADD MONEY CONSOLE */}
                    <form
                        onSubmit={handleTopup}
                        className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0c0c0c] p-6 flex flex-col justify-between space-y-5"
                    >
                        <div className="space-y-4">
                            <div>
                                <h2 className="text-sm font-black uppercase tracking-[0.2em] text-[#FCF6BA]">
                                    Add Money Instantly
                                </h2>
                                <p className="text-xs text-gray-400 mt-1">
                                    PhonePe, Google Pay, Paytm UPI, Cards & Netbanking via Razorpay.
                                </p>
                            </div>

                            {/* Amount Input */}
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-black text-[#D4AF37]">
                                    ₹
                                </span>
                                <input
                                    type="text"
                                    inputMode="numeric"
                                    value={topupAmount}
                                    onChange={(e) => {
                                        const onlyNums = e.target.value.replace(/\D/g, '').slice(0, 6);
                                        setTopupAmount(onlyNums);
                                    }}
                                    placeholder="Enter amount"
                                    disabled={processingTopup || wallet?.isFrozen}
                                    className="w-full pl-10 pr-4 py-3.5 bg-[#050505] border border-[#D4AF37]/35 focus:border-[#FCF6BA] rounded-lg text-xl font-black text-white outline-none transition-colors"
                                />
                            </div>

                            {/* Quick Amount Chips */}
                            <div className="flex flex-wrap gap-2">
                                {QUICK_AMOUNTS.map((amt) => {
                                    const active = Number(topupAmount) === amt;
                                    return (
                                        <button
                                            key={amt}
                                            type="button"
                                            disabled={processingTopup || wallet?.isFrozen}
                                            onClick={() => setTopupAmount(String(amt))}
                                            className={`px-3 py-1.5 rounded-md text-xs font-bold border transition-all cursor-pointer ${
                                                active
                                                    ? 'bg-[#D4AF37] text-black border-[#FCF6BA]'
                                                    : 'bg-[#070707] text-gray-300 border-white/10 hover:border-[#D4AF37]/50'
                                            }`}
                                        >
                                            +₹{amt.toLocaleString('en-IN')}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-2.5">
                            <button
                                type="submit"
                                disabled={processingTopup || wallet?.isFrozen || !topupAmount}
                                className="w-full py-3.5 rounded-lg bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] hover:brightness-110 transition-all shadow-[0_0_25px_rgba(212,175,55,0.2)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                                {processingTopup
                                    ? 'Opening Secure Gateway...'
                                    : `Add ₹${Number(topupAmount || 0).toLocaleString('en-IN')} via UPI / Card`}
                            </button>

                            <p className="text-[10px] text-gray-400 text-center leading-relaxed">
                                Closed-loop store credit (₹100 – ₹1,00,000), valid exclusively on
                                LuxeResin Art &amp; non-withdrawable to bank accounts. By adding money,
                                you agree to our{' '}
                                <Link
                                    to="/terms-and-conditions"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#D4AF37] font-bold hover:text-[#FCF6BA] underline transition-colors"
                                >
                                    Terms &amp; Conditions
                                </Link>
                                ,{' '}
                                <Link
                                    to="/privacy-policy"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#D4AF37] font-bold hover:text-[#FCF6BA] underline transition-colors"
                                >
                                    Privacy Policy
                                </Link>
                                , and{' '}
                                <Link
                                    to="/refund-policy"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#D4AF37] font-bold hover:text-[#FCF6BA] underline transition-colors"
                                >
                                    Refund Policy
                                </Link>
                                .
                            </p>
                        </div>
                    </form>
                </div>

                {/* IMMUTABLE AUDIT PASSBOOK */}
                <div className="rounded-2xl border border-white/10 bg-[#0b0b0b] overflow-hidden">
                    <div className="p-5 sm:p-6 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-sm font-black uppercase tracking-[0.22em] text-[#FCF6BA]">
                                Immutable Passbook Ledger
                            </h2>
                            <p className="text-xs text-gray-500 mt-0.5">
                                Every rupee movement is permanently audited with balance snapshots.
                            </p>
                        </div>

                        {/* Filter Tabs */}
                        <div className="inline-flex bg-[#050505] border border-white/10 rounded-lg p-1 self-start sm:self-auto">
                            {[
                                { id: 'ALL', label: 'All' },
                                { id: 'CREDIT', label: 'Credits' },
                                { id: 'DEBIT', label: 'Debits' }
                            ].map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => {
                                        setPage(1);
                                        setFilterType(tab.id);
                                    }}
                                    className={`px-3.5 py-1.5 rounded-md text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                                        filterType === tab.id
                                            ? 'bg-[#D4AF37] text-black'
                                            : 'text-gray-400 hover:text-white'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Transactions List */}
                    <div className="divide-y divide-white/5">
                        {loadingPassbook ? (
                            <div className="p-8 text-center text-xs text-gray-500 uppercase tracking-widest">
                                Syncing encrypted ledger...
                            </div>
                        ) : transactions.length === 0 ? (
                            <div className="p-10 text-center space-y-1.5">
                                <p className="text-sm font-bold text-gray-300">
                                    No passbook entries yet
                                </p>
                                <p className="text-xs text-gray-500">
                                    Add money via UPI or place an order to see your verified ledger.
                                </p>
                            </div>
                        ) : (
                            transactions.map((tx) => {
                                const isCredit = tx.type === 'CREDIT';
                                const cat = CATEGORY_META[tx.category] || {
                                    label: tx.category,
                                    badge: 'bg-white/10 text-gray-300 border-white/15'
                                };

                                return (
                                    <div
                                        key={tx._id}
                                        className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02] transition-colors"
                                    >
                                        <div className="space-y-1">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span
                                                    className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wider border ${cat.badge}`}
                                                >
                                                    {cat.label}
                                                </span>
                                                <span className="text-[11px] font-mono text-gray-500">
                                                    {new Date(tx.createdAt).toLocaleString('en-IN', {
                                                        day: '2-digit',
                                                        month: 'short',
                                                        year: 'numeric',
                                                        hour: '2-digit',
                                                        minute: '2-digit'
                                                    })}
                                                </span>
                                            </div>

                                            <p className="text-sm font-semibold text-gray-100">
                                                {tx.description}
                                            </p>

                                            <p className="text-[11px] font-mono text-gray-500">
                                                Ref: {tx.razorpayPaymentId || tx._id.slice(-10).toUpperCase()} •
                                                Balance: ₹{Number(tx.balanceBeforeInRupees).toLocaleString('en-IN')}{' '}
                                                to ₹{Number(tx.balanceAfterInRupees).toLocaleString('en-IN')}
                                            </p>
                                        </div>

                                        <div className="sm:text-right shrink-0">
                                            <p
                                                className={`text-lg font-black ${
                                                    isCredit ? 'text-emerald-400' : 'text-red-400'
                                                }`}
                                            >
                                                {isCredit ? '+' : '-'}₹
                                                {Number(tx.amountInRupees).toLocaleString('en-IN')}
                                            </p>
                                            <p className="text-[10px] uppercase tracking-widest text-gray-500">
                                                {tx.status}
                                            </p>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Pagination */}
                    {meta.totalPages > 1 && (
                        <div className="p-4 sm:px-6 border-t border-white/10 flex items-center justify-between text-xs">
                            <span className="text-gray-400">
                                Page {meta.currentPage} of {meta.totalPages} ({meta.total} entries)
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={page <= 1}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                    className="px-3 py-1.5 rounded border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 disabled:opacity-35 cursor-pointer"
                                >
                                    Prev
                                </button>
                                <button
                                    type="button"
                                    disabled={page >= meta.totalPages}
                                    onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                                    className="px-3 py-1.5 rounded border border-white/10 text-gray-300 hover:border-[#D4AF37]/50 disabled:opacity-35 cursor-pointer"
                                >
                                    Next
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* 6-DIGIT PIN & FORGOT OTP MODAL */}
            <WalletPinModal
                isOpen={pinModalOpen}
                onClose={() => setPinModalOpen(false)}
                mode={pinModalMode}
                onPinUpdated={fetchWallet}
            />
        </div>
    );
};

export default LuxeResinPay;