import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { createAuthenticatedSocket } from '../utils/socket';
import toast from 'react-hot-toast';
import axiosInstance from '../services/axiosInstance';
import { loadRazorpayScript } from '../utils/loadRazorpay';
import WalletPinModal from '../components/wallet/WalletPinModal';

const QUICK_AMOUNTS = [500, 1000, 2500, 5000, 10000];
const MIN_TOPUP = 100;
const MAX_TOPUP = 100000;

const CATEGORY_META = {
    TOPUP: {
        label: 'UPI / Card Top-Up',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200'
    },
    ORDER_PAYMENT: {
        label: 'Store Order',
        badge: 'bg-[#462E25]/10 text-[#462E25] border-[#462E25]/25'
    },
    BESPOKE_PAYMENT: {
        label: 'Bespoke Commission',
        badge: 'bg-purple-50 text-purple-700 border-purple-200'
    },
    ORDER_REFUND: {
        label: 'Instant Refund',
        badge: 'bg-[#E5EFFA] text-[#1B4B9C] border-[#2B5CA8]/30'
    },
    ADMIN_ADJUSTMENT: {
        label: 'Studio Adjustment',
        badge: 'bg-slate-100 text-slate-700 border-slate-200'
    }
};

// SCULPTED 3D CLOUD PUFF CLUSTER (Unified LuxeResin Sky Theme)
const CloudCluster = ({ className = '', scale = 1 }) => (
    <div
        className={`relative pointer-events-none ${className}`}
        style={{ transform: `scale(${scale})` }}
    >
        <div className="w-64 h-16 rounded-full bg-white/35 blur-[18px]" />
        <div className="absolute -top-7 left-10 w-36 h-20 rounded-full bg-white/45 blur-[16px]" />
        <div className="absolute -top-10 left-24 w-32 h-24 rounded-full bg-[#FFFDFB]/48 blur-[18px]" />
        <div className="absolute -top-4 right-8 w-28 h-16 rounded-full bg-[#E8F2FF]/38 blur-[16px]" />
        <div className="absolute top-5 left-6 w-52 h-10 rounded-full bg-[#1C468C]/25 blur-[18px]" />
    </div>
);

const formatDateTime = (value) => {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    });
};

const formatRupees = (val, decimals = 0) => {
    const num = Number(val);
    const safe = Number.isFinite(num) ? num : 0;
    return safe.toLocaleString('en-IN', {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals
    });
};

const LuxeResinPay = ({ user = null }) => {
    const [wallet, setWallet] = useState(null);
    const [loadingWallet, setLoadingWallet] = useState(true);
    const [cardTilt, setCardTilt] = useState({ rx: 0, ry: 0 });

    // Top-up Console States
    const [topupAmount, setTopupAmount] = useState('2500');
    const [processingTopup, setProcessingTopup] = useState(false);
    const topupLockRef = useRef(false);
    const isMountedRef = useRef(true);

    // Passbook States
    const [transactions, setTransactions] = useState([]);
    const [loadingPassbook, setLoadingPassbook] = useState(true);
    const [filterType, setFilterType] = useState('ALL'); // ALL | CREDIT | DEBIT
    const [page, setPage] = useState(1);
    const [meta, setMeta] = useState({ total: 0, totalPages: 1, currentPage: 1 });

    const filterTypeRef = useRef(filterType);
    const pageRef = useRef(page);
    const fetchPassbookRef = useRef(null);

    // PIN Modal State
    const [pinModalOpen, setPinModalOpen] = useState(false);
    const [pinModalMode, setPinModalMode] = useState('SETUP');

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    // Manual refresh ke liye (Top-up, PIN update, aur Socket sync ke baad)
    const fetchWallet = useCallback(async () => {
        try {
            const res = await axiosInstance.get('/wallet');
            if (isMountedRef.current) {
                setWallet(res.data?.data || null);
            }
        } catch (err) {
            if (isMountedRef.current) {
                toast.error(err.response?.data?.message || 'Unable to load LuxeResin Pay vault.');
            }
        } finally {
            if (isMountedRef.current) setLoadingWallet(false);
        }
    }, []);

    const fetchPassbook = useCallback(async (targetPage = 1, typeFilter = filterType) => {
        if (isMountedRef.current) setLoadingPassbook(true);
        try {
            const params = { page: targetPage, limit: 10 };
            if (typeFilter === 'CREDIT' || typeFilter === 'DEBIT') {
                params.type = typeFilter;
            }
            const res = await axiosInstance.get('/wallet/passbook', { params });
            if (isMountedRef.current) {
                const list = Array.isArray(res.data?.data) ? res.data.data : [];
                setTransactions(list);
                setMeta(res.data?.meta || { total: 0, totalPages: 1, currentPage: targetPage });
            }
        } catch {
            if (isMountedRef.current) {
                toast.error('Unable to fetch passbook history.');
            }
        } finally {
            if (isMountedRef.current) setLoadingPassbook(false);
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
                    const list = Array.isArray(res.data?.data) ? res.data.data : [];
                    setTransactions(list);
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

    // Sync refs for Socket listener
    useEffect(() => {
        filterTypeRef.current = filterType;
        pageRef.current = page;
        fetchPassbookRef.current = fetchPassbook;
    }, [filterType, page, fetchPassbook]);

    // 3. LIVE PRIVATE SOCKET SYNC (Sirf 1 baar connect hoga — filter tab badalne par disconnect nahi hoga)
    useEffect(() => {
        const socket = createAuthenticatedSocket();

        socket.on('wallet-balance-updated', (payload) => {
            if (payload?.wallet) {
                setWallet((prev) => ({ ...(prev || {}), ...payload.wallet }));
                if (pageRef.current !== 1) {
                    setLoadingPassbook(true);
                    setPage(1);
                } else {
                    fetchPassbookRef.current?.(1, filterTypeRef.current);
                }
            }
        });

        return () => {
            socket.disconnect();
        };
    }, []);

    // 3D Desktop Tilt for Virtual Vault Card
    const handleCardMouseMove = (e) => {
        if (window.innerWidth < 1024) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width - 0.5;
        const y = (e.clientY - rect.top) / rect.height - 0.5;
        setCardTilt({ rx: -y * 8, ry: x * 10 });
    };

    const handleCardMouseLeave = () => {
        setCardTilt({ rx: 0, ry: 0 });
    };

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
            if (!sdkReady || typeof window.Razorpay !== 'function') {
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
                    color: '#1B4B9C'
                },
                handler: async (response) => {
                    try {
                        const verifyRes = await axiosInstance.post('/wallet/topup/verify', {
                            razorpay_order_id: response.razorpay_order_id,
                            razorpay_payment_id: response.razorpay_payment_id,
                            razorpay_signature: response.razorpay_signature
                        });

                        if (isMountedRef.current) {
                            const updatedWallet = verifyRes.data?.data?.wallet;
                            if (updatedWallet) {
                                setWallet(updatedWallet);
                            } else {
                                fetchWallet();
                            }

                            if (pageRef.current !== 1) {
                                setLoadingPassbook(true);
                                setPage(1);
                            } else {
                                fetchPassbookRef.current?.(1, filterTypeRef.current);
                            }
                        }

                        toast.success(verifyRes.data?.message || 'Money added to LuxeResin Pay!');
                    } catch (verifyErr) {
                        toast.error(
                            verifyErr.response?.data?.message ||
                                'Verification pending — if deducted, your balance will auto-sync shortly.'
                        );
                    } finally {
                        if (isMountedRef.current) setProcessingTopup(false);
                        topupLockRef.current = false;
                    }
                },
                modal: {
                    ondismiss: () => {
                        if (isMountedRef.current) setProcessingTopup(false);
                        topupLockRef.current = false;
                    }
                }
            };

            const rzp = new window.Razorpay(options);
            rzp.on('payment.failed', (failure) => {
                toast.error(failure?.error?.description || 'Payment failed. No amount was added.');
                if (isMountedRef.current) setProcessingTopup(false);
                topupLockRef.current = false;
            });
            rzp.open();
        } catch (err) {
            toast.error(err.response?.data?.message || err.message || 'Top-up failed.');
            if (isMountedRef.current) setProcessingTopup(false);
            topupLockRef.current = false;
        }
    };

    const balanceRupees = wallet?.balanceInRupees ?? 0;
    const safeTransactions = Array.isArray(transactions) ? transactions : [];

    return (
        <div className="relative min-h-screen bg-[#2C64BC] text-[#462E25] py-12 md:py-20 px-4 sm:px-6 lg:px-8 overflow-x-clip selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
            <style>{`
                @keyframes cloudGlideLeft {
                    0% { transform: translate3d(0%, 0, 0); }
                    100% { transform: translate3d(-50%, 0, 0); }
                }
                @keyframes cloudGlideRight {
                    0% { transform: translate3d(-50%, 0, 0); }
                    100% { transform: translate3d(0%, 0, 0); }
                }
                @keyframes sheenSweep {
                    0% { transform: translateX(-140%) skewX(-20deg); }
                    100% { transform: translateX(240%) skewX(-20deg); }
                }
                @keyframes letterPop3D {
                    0% {
                        opacity: 0;
                        transform: translate3d(0, 26px, 0) scale(0.75) rotateX(-55deg);
                        filter: blur(6px);
                    }
                    65% {
                        opacity: 1;
                        transform: translate3d(0, -4px, 0) scale(1.06) rotateX(8deg);
                        filter: blur(0px);
                    }
                    100% {
                        opacity: 1;
                        transform: translate3d(0, 0, 0) scale(1) rotateX(0deg);
                        filter: blur(0px);
                    }
                }

                .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
                .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
                .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }

                .text-3d-sky {
                    color: #FFFDFB;
                    text-shadow:
                        0 1px 0 #DCE9FA,
                        0 2px 0 #A8C6F0,
                        0 3px 0 #6D9BDF,
                        0 4px 0 #3767B4,
                        0 5px 0 #214789,
                        0 14px 28px rgba(10, 29, 68, 0.62);
                }
                .text-3d-sky-accent {
                    color: #F7ECE6;
                    text-shadow:
                        0 1px 0 #E7D2C6,
                        0 2px 0 #C59F8B,
                        0 3px 0 #8F644F,
                        0 4px 0 #5C3D30,
                        0 12px 24px rgba(24, 18, 36, 0.58);
                }

                .letter-3d-pop {
                    display: inline-block;
                    opacity: 0;
                    transform-origin: bottom center;
                    will-change: transform, opacity;
                    animation: letterPop3D 0.6s cubic-bezier(0.22, 1, 0.36, 1) forwards;
                }

                .btn-sheen::after {
                    content: "";
                    position: absolute;
                    inset: 0;
                    width: 45%;
                    background: linear-gradient(90deg, transparent, rgba(255,255,255,0.38), transparent);
                    transform: translateX(-140%) skewX(-20deg);
                }
                .btn-sheen:hover::after {
                    animation: sheenSweep 0.85s ease-out;
                }
            `}</style>

            {/* FULL-HEIGHT UNIFIED SKY BLUE & FLOWING CLOUDS BACKDROP */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] via-50% to-[#508AD9]"
            >
                <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[780px] h-[340px] rounded-full bg-[#B9D8FF]/28 blur-[120px]" />

                <div className="absolute inset-x-0 top-[2%] h-52 flex w-[200%] will-change-transform animate-cloud-band-slow">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-6 left-[5%]" scale={1.15} />
                            <CloudCluster className="absolute top-20 left-[38%]" scale={0.85} />
                            <CloudCluster className="absolute top-6 left-[72%]" scale={1.1} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 top-[30%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
                            <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
                            <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 top-[62%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-10 left-[8%]" scale={1.2} />
                            <CloudCluster className="absolute top-22 left-[46%]" scale={0.95} />
                            <CloudCluster className="absolute top-8 left-[78%]" scale={1.15} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 bottom-[2%] h-48 flex w-[200%] will-change-transform animate-cloud-band-slow">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-10 left-[6%]" scale={1.25} />
                            <CloudCluster className="absolute top-6 left-[44%]" scale={1.05} />
                            <CloudCluster className="absolute top-14 left-[76%]" scale={1.2} />
                        </div>
                    ))}
                </div>
            </div>

            <div className="relative z-10 max-w-5xl mx-auto space-y-8">
                {/* Page Header */}
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-5 border-b border-white/25 pb-7">
                    <div className="space-y-3">
                        <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
                            <span className="relative flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-extrabold uppercase tracking-[0.24em] text-[#462E25]">
                                Closed-Loop Encrypted Store Vault
                            </span>
                        </div>

                        <h1
                            aria-label="LuxeResin Pay"
                            className="text-4xl sm:text-5xl font-black tracking-tight leading-[1.08]"
                            style={{ perspective: '900px' }}
                        >
                            <span aria-hidden="true" className="inline-flex flex-wrap gap-x-[0.26em]">
                                {[
                                    { word: 'LuxeResin', cls: 'text-3d-sky', offset: 0 },
                                    { word: 'Pay', cls: 'text-3d-sky-accent', offset: 10 }
                                ].map(({ word, cls, offset }) => (
                                    <span key={word} className="inline-block whitespace-nowrap">
                                        {word.split('').map((char, idx) => (
                                            <span
                                                key={`${word}-${idx}`}
                                                className={`letter-3d-pop ${cls}`}
                                                style={{ animationDelay: `${(offset + idx) * 55}ms` }}
                                            >
                                                {char}
                                            </span>
                                        ))}
                                    </span>
                                ))}
                            </span>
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
                                className="px-5 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.16em] rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer"
                            >
                                {wallet.pinSet ? '🔐 Change 6-Digit PIN' : '🔐 Set 6-Digit PIN'}
                            </button>
                        )}
                        {wallet?.pinSet && (
                            <button
                                type="button"
                                onClick={() => {
                                    setPinModalMode('FORGOT');
                                    setPinModalOpen(true);
                                }}
                                className="px-5 py-2.5 text-[11px] font-extrabold uppercase tracking-[0.16em] rounded-full bg-[#FFFDFB]/92 hover:bg-[#FFFDFB] border border-white text-[#462E25] hover:text-[#2B5CA8] shadow-[0_12px_26px_-10px_rgba(16,42,92,0.42)] hover:-translate-y-0.5 transition-all cursor-pointer"
                            >
                                Reset PIN
                            </button>
                        )}
                    </div>
                </div>

                {/* Frozen / PIN Alert Banners */}
                {wallet?.isFrozen && (
                    <div className="bg-red-50/95 backdrop-blur-xl border border-red-200 rounded-2xl p-4 sm:p-5 text-sm text-red-800 shadow-lg">
                        <strong className="uppercase tracking-wider text-red-600">
                            Wallet Frozen:
                        </strong>{' '}
                        {wallet.frozenReason || 'Security review in progress.'}{' '}
                        <Link
                            to="/contact-us"
                            className="text-[#1B4B9C] font-extrabold underline hover:text-[#462E25] transition-colors"
                        >
                            Contact LuxeResin Art Support
                        </Link>
                        .
                    </div>
                )}

                {wallet && !wallet.pinSet && !wallet.isFrozen && (
                    <div className="bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-2xl p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[0_18px_38px_-14px_rgba(16,42,92,0.45)]">
                        <p className="text-xs sm:text-sm font-semibold text-[#462E25]">
                            🔒 Set your <strong className="text-[#1B4B9C]">6-digit LuxeResin Pay PIN</strong> to unlock 1-tap
                            checkout on Standard &amp; Bespoke Resin Art orders.
                        </p>
                        <button
                            type="button"
                            onClick={() => {
                                setPinModalMode('SETUP');
                                setPinModalOpen(true);
                            }}
                            className="shrink-0 px-5 py-2.5 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] rounded-full shadow-md transition-all cursor-pointer"
                        >
                            Setup PIN Now
                        </button>
                    </div>
                )}

                {/* TOP GRID: 3D LUXURY VAULT CARD + INSTANT UPI TOP-UP */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                    {/* LEFT: 3D INTERACTIVE ESPRESSO & ROYAL AZURE VIRTUAL VAULT CARD */}
                    <div
                        className="lg:col-span-7 flex"
                        style={{ perspective: '1400px' }}
                        onMouseMove={handleCardMouseMove}
                        onMouseLeave={handleCardMouseLeave}
                    >
                        <div
                            style={{
                                transform: `rotateX(${cardTilt.rx}deg) rotateY(${cardTilt.ry}deg)`,
                                transformStyle: 'preserve-3d',
                                transition: 'transform 220ms ease-out'
                            }}
                            className="w-full rounded-[30px] p-2.5 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.22)] flex"
                        >
                            <div className="relative w-full overflow-hidden rounded-[22px] bg-gradient-to-br from-[#462E25] via-[#2C3E6E] to-[#1B4B9C] text-[#FFFDFB] p-6 sm:p-8 flex flex-col justify-between min-h-[275px]">
                                {/* Ambient Luxury Sheen Blobs */}
                                <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-[#9EC0F0]/25 blur-3xl" />
                                <div className="pointer-events-none absolute -bottom-24 -left-16 w-64 h-64 rounded-full bg-[#FCF6BA]/15 blur-3xl" />

                                <div className="relative flex items-start justify-between gap-4">
                                    <div>
                                        <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.28em] text-[#DCE9FA]">
                                            <span className="text-[#FCF6BA]">✦</span> LuxeResin Art • Vault Card
                                        </span>
                                        <div className="mt-5">
                                            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#DCE9FA]/80">
                                                Available Balance
                                            </p>
                                            {loadingWallet ? (
                                                <div className="h-12 w-48 mt-2 rounded-xl bg-white/15 animate-pulse" />
                                            ) : (
                                                <p className="text-4xl sm:text-5xl font-black tracking-tight mt-1 text-[#FFFDFB] drop-shadow-[0_4px_16px_rgba(10,25,60,0.45)]">
                                                    ₹{formatRupees(balanceRupees, 2)}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    {/* Status Pill & Metallic EMV Chip */}
                                    <div className="flex flex-col items-end gap-3 shrink-0">
                                        <span
                                            className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border backdrop-blur-md ${
                                                wallet?.isFrozen
                                                    ? 'bg-red-500/25 text-red-100 border-red-300/45'
                                                    : wallet?.isPinLocked
                                                    ? 'bg-amber-500/25 text-amber-100 border-amber-300/45'
                                                    : 'bg-emerald-400/20 text-emerald-100 border-emerald-300/40'
                                            }`}
                                        >
                                            {wallet?.isFrozen
                                                ? 'Frozen'
                                                : wallet?.isPinLocked
                                                ? 'PIN Locked'
                                                : 'Active • Insured'}
                                        </span>

                                        {/* Metallic Champagne Chip */}
                                        <div className="w-12 h-9 rounded-lg bg-gradient-to-br from-[#FFF6C8] via-[#D4AF37] to-[#8C6422] border border-white/50 shadow-md relative overflow-hidden mt-1">
                                            <div className="absolute inset-x-0 top-1/2 h-px bg-[#462E25]/30" />
                                            <div className="absolute inset-y-0 left-1/3 w-px bg-[#462E25]/30" />
                                            <div className="absolute inset-y-0 right-1/3 w-px bg-[#462E25]/30" />
                                        </div>
                                    </div>
                                </div>

                                {/* Card Footer Stats */}
                                <div className="relative grid grid-cols-3 gap-3 sm:gap-4 pt-5 mt-7 border-t border-white/20">
                                    <div className="bg-white/10 backdrop-blur-md rounded-xl px-3 py-2.5 border border-white/15">
                                        <p className="text-[9px] font-bold uppercase tracking-wider text-[#DCE9FA]/80">
                                            Total Added
                                        </p>
                                        <p className="text-sm font-black text-[#FFFDFB] mt-0.5">
                                            ₹{formatRupees(wallet?.lifetimeCreditedInRupees || 0)}
                                        </p>
                                    </div>
                                    <div className="bg-white/10 backdrop-blur-md rounded-xl px-3 py-2.5 border border-white/15">
                                        <p className="text-[9px] font-bold uppercase tracking-wider text-[#DCE9FA]/80">
                                            Total Spent
                                        </p>
                                        <p className="text-sm font-black text-[#FFFDFB] mt-0.5">
                                            ₹{formatRupees(wallet?.lifetimeDebitedInRupees || 0)}
                                        </p>
                                    </div>
                                    <div className="bg-white/10 backdrop-blur-md rounded-xl px-3 py-2.5 border border-white/15">
                                        <p className="text-[9px] font-bold uppercase tracking-wider text-[#DCE9FA]/80">
                                            PIN Guard
                                        </p>
                                        <p className="text-sm font-black text-[#FCF6BA] mt-0.5">
                                            {wallet?.pinSet ? '6-Digit Active' : 'Not Set'}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* RIGHT: INSTANT ADD MONEY CONSOLE */}
                    <form
                        onSubmit={handleTopup}
                        className="lg:col-span-5 relative overflow-hidden rounded-[28px] border border-white bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-7 shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)] flex flex-col justify-between space-y-5"
                    >
                        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                        <div className="space-y-4">
                            <div>
                                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                                    Razorpay Instant Reload
                                </p>
                                <h2 className="text-lg font-black tracking-tight text-[#462E25] mt-0.5">
                                    Add Money Instantly
                                </h2>
                                <p className="text-xs font-medium text-[#462E25]/70 mt-1">
                                    PhonePe, Google Pay, Paytm UPI, Cards &amp; Netbanking.
                                </p>
                            </div>

                            {/* Amount Input */}
                            <div className="relative">
                                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-xl font-black text-[#2B5CA8]">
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
                                    className="w-full pl-10 pr-4 py-3.5 bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl text-2xl font-black text-[#462E25] placeholder-[#462E25]/35 outline-none transition-all disabled:opacity-50"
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
                                            className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold border transition-all cursor-pointer disabled:opacity-45 ${
                                                active
                                                    ? 'bg-[#462E25] text-[#F7ECE6] border-[#462E25] shadow-sm'
                                                    : 'bg-[#F4F8FD] text-[#462E25] border-[#462E25]/12 hover:border-[#2B5CA8]/45 hover:bg-[#E5EFFA]'
                                            }`}
                                        >
                                            +₹{amt.toLocaleString('en-IN')}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="space-y-3 pt-1">
                            <button
                                type="submit"
                                disabled={processingTopup || wallet?.isFrozen || !topupAmount}
                                className="btn-sheen relative overflow-hidden w-full py-4 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] transition-all shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0 disabled:cursor-not-allowed"
                            >
                                {processingTopup
                                    ? 'Opening Secure Gateway...'
                                    : `Add ₹${formatRupees(topupAmount || 0)} via UPI / Card`}
                            </button>

                            <p className="text-[10px] font-medium text-[#462E25]/65 text-center leading-relaxed">
                                Closed-loop store credit (₹100 – ₹1,00,000), valid exclusively on
                                LuxeResin Art &amp; non-withdrawable to bank accounts. By adding money,
                                you agree to our{' '}
                                <Link
                                    to="/terms-and-conditions"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                >
                                    Terms &amp; Conditions
                                </Link>
                                ,{' '}
                                <Link
                                    to="/privacy-policy"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                >
                                    Privacy Policy
                                </Link>
                                , and{' '}
                                <Link
                                    to="/refund-policy"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                >
                                    Refund Policy
                                </Link>
                                .
                            </p>
                        </div>
                    </form>
                </div>

                {/* IMMUTABLE AUDIT PASSBOOK */}
                <div className="relative rounded-[28px] border border-white bg-[#FFFDFB]/94 backdrop-blur-xl shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)] overflow-hidden">
                    <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                    <div className="p-5 sm:p-7 border-b border-[#462E25]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                                Verified Transaction Audit
                            </p>
                            <h2 className="text-lg sm:text-xl font-black tracking-tight text-[#462E25] mt-0.5">
                                Immutable Passbook Ledger
                            </h2>
                            <p className="text-xs font-medium text-[#462E25]/65 mt-0.5">
                                Every rupee movement is permanently audited with balance snapshots.
                            </p>
                        </div>

                        {/* Filter Tabs */}
                        <div className="inline-flex bg-[#F4F8FD] border border-[#2B5CA8]/20 rounded-xl p-1 self-start sm:self-auto">
                            {[
                                { id: 'ALL', label: 'All' },
                                { id: 'CREDIT', label: 'Credits' },
                                { id: 'DEBIT', label: 'Debits' }
                            ].map((tab) => (
                                <button
                                    key={tab.id}
                                    type="button"
                                    onClick={() => {
                                        if (filterType !== tab.id || page !== 1) {
                                            setLoadingPassbook(true);
                                        }
                                        setPage(1);
                                        setFilterType(tab.id);
                                    }}
                                    className={`px-4 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                                        filterType === tab.id
                                            ? 'bg-[#462E25] text-[#F7ECE6] shadow-sm'
                                            : 'text-[#462E25]/70 hover:text-[#2B5CA8]'
                                    }`}
                                >
                                    {tab.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Transactions List */}
                    <div className="divide-y divide-[#462E25]/10">
                        {loadingPassbook ? (
                            <div className="p-10 text-center flex flex-col items-center gap-3">
                                <div className="w-7 h-7 rounded-full border-2 border-[#DCE9FA] border-t-[#1B4B9C] animate-spin" />
                                <p className="text-xs font-extrabold text-[#2B5CA8] uppercase tracking-widest">
                                    Syncing encrypted ledger...
                                </p>
                            </div>
                        ) : safeTransactions.length === 0 ? (
                            <div className="p-12 text-center space-y-2">
                                <div className="w-14 h-14 mx-auto rounded-full bg-[#E5EFFA] flex items-center justify-center text-2xl mb-3">
                                    📒
                                </div>
                                <p className="text-base font-black text-[#462E25]">
                                    No passbook entries yet
                                </p>
                                <p className="text-xs font-medium text-[#462E25]/65">
                                    Add money via UPI or place an order to see your verified ledger.
                                </p>
                            </div>
                        ) : (
                            safeTransactions.map((tx, idx) => {
                                const isCredit = tx?.type === 'CREDIT';
                                const cat = CATEGORY_META[tx?.category] || {
                                    label: tx?.category || 'Transaction',
                                    badge: 'bg-slate-100 text-slate-700 border-slate-200'
                                };
                                const safeRef =
                                    tx?.razorpayPaymentId ||
                                    String(tx?._id || '').slice(-10).toUpperCase() ||
                                    'N/A';

                                return (
                                    <div
                                        key={tx?._id || `tx-${idx}`}
                                        className="p-4 sm:px-7 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F4F8FD]/75 transition-colors"
                                    >
                                        <div className="space-y-1.5 min-w-0">
                                            <div className="flex items-center gap-2.5 flex-wrap">
                                                <span
                                                    className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${cat.badge}`}
                                                >
                                                    {cat.label}
                                                </span>
                                                <span className="text-[11px] font-mono font-semibold text-[#462E25]/55">
                                                    {formatDateTime(tx?.createdAt)}
                                                </span>
                                            </div>

                                            <p className="text-sm font-extrabold text-[#462E25] leading-snug">
                                                {tx?.description || 'Wallet Ledger Entry'}
                                            </p>

                                            <p className="text-[11px] font-mono font-medium text-[#462E25]/65 break-all">
                                                Ref: <span className="text-[#2B5CA8] font-bold">{safeRef}</span> •
                                                Balance: ₹{formatRupees(tx?.balanceBeforeInRupees)} → ₹
                                                {formatRupees(tx?.balanceAfterInRupees)}
                                            </p>
                                        </div>

                                        <div className="sm:text-right shrink-0 flex sm:flex-col items-center sm:items-end justify-between gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-[#462E25]/10">
                                            <p
                                                className={`text-lg sm:text-xl font-black ${
                                                    isCredit ? 'text-emerald-700' : 'text-red-600'
                                                }`}
                                            >
                                                {isCredit ? '+' : '-'}₹{formatRupees(tx?.amountInRupees)}
                                            </p>
                                            <span className="px-2.5 py-0.5 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/15 text-[9px] font-black uppercase tracking-widest text-[#462E25]/65">
                                                {tx?.status || 'COMPLETED'}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* Pagination */}
                    {meta.totalPages > 1 && (
                        <div className="p-4 sm:px-7 border-t border-[#462E25]/10 bg-[#F4F8FD]/60 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
                            <span className="font-bold text-[#462E25]/70">
                                Page {meta.currentPage} of {meta.totalPages} ({meta.total} entries)
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    disabled={page <= 1}
                                    onClick={() => {
                                        setLoadingPassbook(true);
                                        setPage((p) => Math.max(1, p - 1));
                                    }}
                                    className="px-4 py-1.5 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/25 text-[#462E25] font-extrabold hover:bg-[#462E25] hover:text-[#F7ECE6] transition-colors disabled:opacity-40 cursor-pointer"
                                >
                                    ← Prev
                                </button>
                                <button
                                    type="button"
                                    disabled={page >= meta.totalPages}
                                    onClick={() => {
                                        setLoadingPassbook(true);
                                        setPage((p) => Math.min(meta.totalPages, p + 1));
                                    }}
                                    className="px-4 py-1.5 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/25 text-[#462E25] font-extrabold hover:bg-[#462E25] hover:text-[#F7ECE6] transition-colors disabled:opacity-40 cursor-pointer"
                                >
                                    Next →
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