import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import {
    toggleWishlistItem,
    updateWishlistItemMeta,
    clearWishlist,
    manageWishlistShare,
    WISHLIST_COLLECTION_TAGS,
} from '../features/wishlist/wishlistSlice';
import { addToCart } from '../features/cart/cartSlice';

const FALLBACK_PRODUCT_IMAGE =
    'https://res.cloudinary.com/duqcmfuei/image/upload/v1792086158/lord_radhe_dbvobi.jpg';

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

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const formatInr = (val) => {
    const num = Number(val);
    const safe = Number.isFinite(num) ? Math.max(0, num) : 0;
    return safe.toLocaleString('en-IN');
};

const isSafeImageUrl = (url) => {
    if (typeof url !== 'string') return false;
    const trimmed = url.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/')) return true;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
};

const Wishlist = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();

    const { isAuthenticated } = useSelector((state) => state.auth || {});
    const { items, summary, share, availableTags, loading, shareLoading } = useSelector(
        (state) => state.wishlist || {}
    );

    const [activeTab, setActiveTab] = useState('ALL');
    const [sortBy, setSortBy] = useState('recent');
    const [movingId, setMovingId] = useState(null);
    const [removingId, setRemovingId] = useState(null);
    const [clearingAll, setClearingAll] = useState(false);
    const [confirmClear, setConfirmClear] = useState(false);

    // Note & Collection Tag Editor Modal
    const [editingItem, setEditingItem] = useState(null);
    const [editTag, setEditTag] = useState('Favorites');
    const [editNote, setEditNote] = useState('');
    const [savingMeta, setSavingMeta] = useState(false);

    // Gift-Hint Share Vault Modal
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [shareTitleInput, setShareTitleInput] = useState('');

    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
        };
    }, []);

    // Escape key se active modals safely close karo
    useEffect(() => {
        if (!editingItem && !shareModalOpen) return undefined;
        const handleKeyDown = (e) => {
            if (e.key !== 'Escape') return;
            if (editingItem && !savingMeta) {
                setEditingItem(null);
            } else if (shareModalOpen && !shareLoading) {
                setShareModalOpen(false);
            }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [editingItem, savingMeta, shareModalOpen, shareLoading]);

    const safeItems = Array.isArray(items) ? items : [];
    const tagsList =
        Array.isArray(availableTags) && availableTags.length > 0
            ? availableTags
            : WISHLIST_COLLECTION_TAGS;

    const filteredItems = useMemo(() => {
        let list = Array.isArray(items) ? [...items] : [];

        if (activeTab === 'PRICE_DROPS') {
            list = list.filter((it) => Number(it?.priceDropAmount || 0) > 0);
        } else if (activeTab !== 'ALL') {
            list = list.filter((it) => it?.collectionTag === activeTab);
        }

        if (sortBy === 'price_low') {
            list.sort((a, b) => Number(a?.currentPrice || 0) - Number(b?.currentPrice || 0));
        } else if (sortBy === 'price_high') {
            list.sort((a, b) => Number(b?.currentPrice || 0) - Number(a?.currentPrice || 0));
        } else if (sortBy === 'drops') {
            list.sort((a, b) => Number(b?.priceDropAmount || 0) - Number(a?.priceDropAmount || 0));
        }

        return list;
    }, [items, activeTab, sortBy]);

    const shareUrl =
        share?.shareToken && typeof window !== 'undefined'
            ? `${window.location.origin}/vault/${encodeURIComponent(share.shareToken)}`
            : '';

    const handleRemove = async (entry) => {
        const pid = String(entry?.product?._id || entry?.productId || '');
        if (!entry?.product || removingId === pid) return;

        try {
            setRemovingId(pid);
            await dispatch(toggleWishlistItem({ product: entry.product })).unwrap();
            toast.success("Removed from your Collector's Vault.");
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to remove item.'));
        } finally {
            if (isMountedRef.current) setRemovingId(null);
        }
    };

    const handleMoveToBag = async (entry) => {
        const product = entry?.product;
        if (!product?._id || !product.inStock || movingId === product._id) return;

        if (!isAuthenticated) {
            toast.error('Please login to move artifacts to your bag.');
            navigate('/login');
            return;
        }

        const defaultSize = product.sizes?.[0]?.sizeLabel || 'Standard';
        const defaultColor = product.colors?.[0] || 'Default';

        try {
            setMovingId(product._id);
            await dispatch(
                addToCart({
                    productId: product._id,
                    quantity: 1,
                    selectedSize: defaultSize,
                    selectedColor: defaultColor,
                    selectedAddons: [],
                })
            ).unwrap();

            // Successfully added to cart -> cleanly remove from wishlist
            await dispatch(toggleWishlistItem({ product })).unwrap();
            toast.success(`${product.name} moved to your bag! 💎`);
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to move artifact to bag.'));
        } finally {
            if (isMountedRef.current) setMovingId(null);
        }
    };

    const openEditModal = (entry) => {
        if (!isAuthenticated) {
            toast.error('Log in to add collection tags and private gift notes.');
            navigate('/login');
            return;
        }
        setEditingItem(entry);
        setEditTag(entry?.collectionTag || 'Favorites');
        setEditNote(entry?.note || '');
    };

    const handleSaveMeta = async (e) => {
        e.preventDefault();
        if (!editingItem || savingMeta) return;

        try {
            setSavingMeta(true);
            await dispatch(
                updateWishlistItemMeta({
                    productId: editingItem.productId,
                    collectionTag: editTag,
                    note: editNote.trim(),
                })
            ).unwrap();
            toast.success('Collection tag & gift note saved ✨');
            if (isMountedRef.current) setEditingItem(null);
        } catch (err) {
            toast.error(getErrorMessage(err, 'Could not update note.'));
        } finally {
            if (isMountedRef.current) setSavingMeta(false);
        }
    };

    const openShareModal = () => {
        if (!isAuthenticated) {
            toast.error('Log in to create a shareable Gift-Hint Vault link.');
            navigate('/login');
            return;
        }
        setShareTitleInput(share?.shareTitle || 'My Curated Resin Art Vault');
        setShareModalOpen(true);
    };

    const handleShareAction = async (action) => {
        if (shareLoading) return;
        try {
            const res = await dispatch(
                manageWishlistShare({
                    action,
                    shareTitle: shareTitleInput.trim() || 'My Curated Resin Art Vault',
                })
            ).unwrap();
            toast.success(res?.message || 'Vault share settings updated.');
        } catch (err) {
            toast.error(getErrorMessage(err, 'Could not update share settings.'));
        }
    };

    const handleCopyShareUrl = async () => {
        if (!shareUrl) return;
        try {
            await navigator.clipboard.writeText(shareUrl);
            toast.success('Gift-Hint Vault link copied! 🔗');
        } catch {
            toast.error('Failed to copy link.');
        }
    };

    const handleWhatsAppShare = () => {
        if (!shareUrl) return;
        const text = `Check out my curated LuxeResin Art Vault — "${share?.shareTitle || 'My Wishlist'}": ${shareUrl}`;
        window.open(
            `https://wa.me/?text=${encodeURIComponent(text)}`,
            '_blank',
            'noopener,noreferrer'
        );
    };

    const handleConfirmClearAll = async () => {
        if (clearingAll) return;
        try {
            setClearingAll(true);
            await dispatch(clearWishlist()).unwrap();
            if (isMountedRef.current) setConfirmClear(false);
            toast.success("Collector's Vault cleared.");
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to clear vault.'));
        } finally {
            if (isMountedRef.current) setClearingAll(false);
        }
    };

    const priceDropsCount = Number(summary?.priceDropsCount || 0);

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
                @keyframes modalPop {
                    0% { opacity: 0; transform: translate3d(0, 14px, 0) scale(0.96); }
                    100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
                }

                .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
                .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
                .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }
                .animate-modal-pop { animation: modalPop 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }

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

            <div className="max-w-7xl mx-auto relative z-10">
                {/* HEADER */}
                <div className="mb-9 pb-7 border-b border-white/25 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                    <div className="space-y-3">
                        <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
                            <span className="relative flex h-2.5 w-2.5">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
                                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                            </span>
                            <span className="text-[10px] sm:text-[11px] font-extrabold text-[#462E25] uppercase tracking-[0.24em]">
                                Private Curation
                            </span>
                        </div>

                        <h1
                            aria-label="Collector's Vault"
                            className="text-4xl sm:text-5xl font-black tracking-tight leading-[1.08]"
                            style={{ perspective: '900px' }}
                        >
                            <span aria-hidden="true" className="inline-flex flex-wrap gap-x-[0.26em]">
                                {[
                                    { word: "Collector's", cls: 'text-3d-sky', offset: 0 },
                                    { word: 'Vault', cls: 'text-3d-sky-accent', offset: 12 },
                                ].map(({ word, cls, offset }) => (
                                    <span key={word} className="inline-block whitespace-nowrap">
                                        {word.split('').map((char, idx) => (
                                            <span
                                                key={`${word}-${idx}`}
                                                className={`letter-3d-pop ${cls}`}
                                                style={{ animationDelay: `${(offset + idx) * 48}ms` }}
                                            >
                                                {char}
                                            </span>
                                        ))}
                                    </span>
                                ))}
                            </span>
                        </h1>

                        <p className="text-xs font-bold text-[#FFFDFB]/95 uppercase tracking-[0.18em] drop-shadow-[0_2px_10px_rgba(12,35,82,0.65)]">
                            {summary?.totalItems || safeItems.length} / {summary?.maxItems || 50} Saved
                            Artifacts • Live Price-Drop &amp; Restock Radar
                        </p>
                    </div>

                    {safeItems.length > 0 && (
                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                onClick={openShareModal}
                                className="btn-sheen relative overflow-hidden px-5 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[11px] font-extrabold uppercase tracking-[0.18em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer"
                            >
                                {share?.isShareEnabled
                                    ? '🔗 Manage Share Link'
                                    : '🎁 Share Gift-Hint Vault'}
                            </button>

                            {!confirmClear ? (
                                <button
                                    type="button"
                                    onClick={() => setConfirmClear(true)}
                                    className="px-4 py-3 rounded-full bg-[#FFFDFB]/90 hover:bg-red-50 border border-white hover:border-red-200 text-[#462E25] hover:text-red-600 text-[10px] font-black uppercase tracking-[0.18em] shadow-sm transition-colors cursor-pointer"
                                >
                                    Clear Vault
                                </button>
                            ) : (
                                <div className="flex items-center gap-2 bg-[#FFFDFB] border border-red-200 px-3.5 py-2 rounded-full shadow-md">
                                    <span className="text-[10px] font-black text-red-600 uppercase tracking-wider">
                                        Clear all?
                                    </span>
                                    <button
                                        type="button"
                                        disabled={clearingAll}
                                        onClick={handleConfirmClearAll}
                                        className="px-3 py-1 rounded-full bg-red-600 hover:bg-red-700 text-white text-[9px] font-black uppercase cursor-pointer disabled:opacity-50"
                                    >
                                        {clearingAll ? '...' : 'Yes'}
                                    </button>
                                    <button
                                        type="button"
                                        disabled={clearingAll}
                                        onClick={() => setConfirmClear(false)}
                                        className="px-2.5 py-1 text-[9px] font-extrabold text-[#462E25]/70 hover:text-[#462E25] uppercase cursor-pointer"
                                    >
                                        No
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* GUEST SYNC BANNER */}
                {!isAuthenticated && safeItems.length > 0 && (
                    <div className="mb-8 p-5 sm:px-6 rounded-[24px] bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_20px_44px_-16px_rgba(12,35,82,0.48)] flex flex-col sm:flex-row sm:items-center justify-between gap-4 relative overflow-hidden">
                        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                                Guest Vault Active On This Device
                            </p>
                            <p className="text-xs sm:text-sm font-medium text-[#462E25]/80 mt-1 leading-relaxed">
                                Sign in to auto-sync these{' '}
                                <strong className="text-[#462E25]">{safeItems.length} artifact(s)</strong> to
                                your account and unlock Live Price-Drop Alerts, Gift Notes &amp; Shareable
                                Links.
                            </p>
                        </div>
                        <Link
                            to="/login"
                            className="btn-sheen relative overflow-hidden px-6 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] text-center shrink-0 shadow-md transition-all"
                        >
                            Log In &amp; Sync →
                        </Link>
                    </div>
                )}

                {/* EXECUTIVE VAULT SUMMARY STRIP */}
                {safeItems.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5 mb-8">
                        <div className="p-5 sm:p-6 rounded-[24px] bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_20px_44px_-16px_rgba(12,35,82,0.45)]">
                            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#2B5CA8]">
                                Curated Vault Value
                            </p>
                            <p className="text-2xl sm:text-3xl font-black text-[#462E25] mt-1.5 font-mono tracking-tight">
                                ₹{formatInr(summary?.totalValue || 0)}
                            </p>
                        </div>

                        <div
                            className={`p-5 sm:p-6 rounded-[24px] bg-[#FFFDFB]/94 backdrop-blur-xl border shadow-[0_20px_44px_-16px_rgba(12,35,82,0.45)] ${
                                priceDropsCount > 0
                                    ? 'border-emerald-300 ring-2 ring-emerald-400/20'
                                    : 'border-white'
                            }`}
                        >
                            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-emerald-700">
                                Live Price-Drop Radar
                            </p>
                            <div className="mt-1.5">
                                {priceDropsCount > 0 ? (
                                    <p className="text-2xl font-black text-[#462E25] flex flex-wrap items-baseline gap-2">
                                        <span>Save ₹{formatInr(summary?.totalSavingsFromDrops || 0)}</span>
                                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-black text-emerald-700 uppercase tracking-wider">
                                            {priceDropsCount} dropped
                                        </span>
                                    </p>
                                ) : (
                                    <p className="text-sm font-extrabold text-[#462E25]/65 pt-1.5">
                                        Monitoring live studio prices
                                    </p>
                                )}
                            </div>
                        </div>

                        <div className="p-5 sm:p-6 rounded-[24px] bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_20px_44px_-16px_rgba(12,35,82,0.45)]">
                            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#2B5CA8]">
                                Gift-Hint Share Status
                            </p>
                            <p className="text-sm font-black mt-2.5 flex items-center gap-2.5">
                                <span
                                    className={`w-2.5 h-2.5 rounded-full ${
                                        share?.isShareEnabled
                                            ? 'bg-emerald-500 animate-pulse shadow-[0_0_10px_rgba(16,185,129,0.7)]'
                                            : 'bg-[#462E25]/30'
                                    }`}
                                />
                                <span
                                    className={
                                        share?.isShareEnabled ? 'text-emerald-700' : 'text-[#462E25]/70'
                                    }
                                >
                                    {share?.isShareEnabled
                                        ? `Active (${share.shareViewCount || 0} views)`
                                        : 'Private & Locked'}
                                </span>
                            </p>
                        </div>
                    </div>
                )}

                {/* COLLECTION FILTER TABS + SORT */}
                {safeItems.length > 0 && (
                    <div className="mb-8 p-3.5 sm:p-4 rounded-[22px] bg-[#FFFDFB]/92 backdrop-blur-xl border border-white shadow-[0_18px_38px_-14px_rgba(16,42,92,0.42)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setActiveTab('ALL')}
                                className={`px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                    activeTab === 'ALL'
                                        ? 'bg-[#462E25] text-[#F7ECE6] border-[#462E25] shadow-sm'
                                        : 'bg-[#F4F8FD] text-[#462E25]/75 border-[#2B5CA8]/15 hover:border-[#2B5CA8]/40 hover:text-[#1B4B9C]'
                                }`}
                            >
                                All ({safeItems.length})
                            </button>

                            {priceDropsCount > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('PRICE_DROPS')}
                                    className={`px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                        activeTab === 'PRICE_DROPS'
                                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                            : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                    }`}
                                >
                                    📉 Price Drops ({priceDropsCount})
                                </button>
                            )}

                            {tagsList.map((tag) => {
                                const count = Number(summary?.tagCounts?.[tag] || 0);
                                if (count === 0 && activeTab !== tag) return null;
                                return (
                                    <button
                                        key={tag}
                                        type="button"
                                        onClick={() => setActiveTab(tag)}
                                        className={`px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                            activeTab === tag
                                                ? 'bg-[#1B4B9C] text-[#FFFDFB] border-[#1B4B9C] shadow-sm'
                                                : 'bg-[#F4F8FD] text-[#462E25]/75 border-[#2B5CA8]/15 hover:border-[#2B5CA8]/40 hover:text-[#1B4B9C]'
                                        }`}
                                    >
                                        {tag} ({count})
                                    </button>
                                );
                            })}
                        </div>

                        <select
                            value={sortBy}
                            onChange={(e) => setSortBy(e.target.value)}
                            aria-label="Sort saved artifacts"
                            className="bg-[#F4F8FD] border border-[#2B5CA8]/25 text-xs font-extrabold text-[#462E25] px-4 py-2.5 rounded-full outline-none focus:bg-[#FFFDFB] focus:border-[#1B4B9C] focus:ring-2 focus:ring-[#356EC4]/20 cursor-pointer self-start lg:self-auto"
                        >
                            <option value="recent">Sort: Recently Saved</option>
                            <option value="drops">Sort: Biggest Price Drops</option>
                            <option value="price_low">Sort: Price Low to High</option>
                            <option value="price_high">Sort: Price High to Low</option>
                        </select>
                    </div>
                )}

                {/* MAIN CONTENT */}
                {loading && safeItems.length === 0 ? (
                    <div className="py-20 px-6 text-center rounded-[28px] bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-xl flex flex-col items-center gap-4">
                        <div className="w-10 h-10 rounded-full border-4 border-[#DCE9FA] border-t-[#1B4B9C] animate-spin" />
                        <p className="text-[#462E25] text-xs font-black uppercase tracking-[0.26em]">
                            Unlocking Your Collector&apos;s Vault...
                        </p>
                    </div>
                ) : safeItems.length === 0 ? (
                    <div className="py-20 px-6 text-center rounded-[30px] bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52)] relative overflow-hidden">
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />
                        <div className="w-20 h-20 mx-auto mb-5 rounded-full bg-rose-50 border-2 border-white shadow-md flex items-center justify-center text-3xl text-rose-500">
                            ♥
                        </div>
                        <h2 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
                            Your Collector&apos;s Vault Is Empty
                        </h2>
                        <p className="text-xs sm:text-sm font-medium text-[#462E25]/70 max-w-md mx-auto mt-2.5 leading-relaxed">
                            Tap the heart icon on any handcrafted resin piece to curate your personal
                            gallery, track live price drops, and share gift hints with family.
                        </p>
                        <Link
                            to="/products"
                            className="btn-sheen relative overflow-hidden mt-7 inline-block px-8 py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] rounded-full shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all"
                        >
                            Explore Resin Vault →
                        </Link>
                    </div>
                ) : filteredItems.length === 0 ? (
                    <div className="py-16 px-6 text-center rounded-[28px] bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-xl">
                        <p className="text-xs font-black uppercase tracking-widest text-[#462E25]/70">
                            No saved artifacts in this collection yet.
                        </p>
                        <button
                            type="button"
                            onClick={() => setActiveTab('ALL')}
                            className="mt-5 px-6 py-2.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] cursor-pointer transition-colors"
                        >
                            View All Saved Artifacts
                        </button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {filteredItems.map((entry, idx) => {
                            const product = entry?.product || {};
                            const pid = String(product._id || entry?.productId || '');
                            const hasDrop = Number(entry?.priceDropAmount || 0) > 0;
                            const isMoving = movingId === product._id;
                            const isRemoving = removingId === pid;
                            const hasValidSlug =
                                typeof product.slug === 'string' && product.slug.trim().length > 0;
                            const productPath = hasValidSlug
                                ? `/product/${encodeURIComponent(product.slug.trim())}`
                                : '/products';
                            const rawImg = product.images?.[0];
                            const cardImg = isSafeImageUrl(rawImg)
                                ? rawImg
                                : FALLBACK_PRODUCT_IMAGE;

                            return (
                                <div
                                    key={entry?.productId || `wl-card-${idx}`}
                                    className="group relative bg-[#FFFDFB]/95 backdrop-blur-xl rounded-[26px] border border-white shadow-[0_26px_58px_-18px_rgba(12,35,82,0.5)] hover:-translate-y-1 hover:shadow-[0_32px_68px_-16px_rgba(12,35,82,0.6)] overflow-hidden flex flex-col transition-all duration-300"
                                >
                                    <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25] z-10" />

                                    {/* IMAGE + RADAR BADGES */}
                                    <div
                                        onClick={() => navigate(productPath)}
                                        className="relative h-60 bg-[#E5EFFA] overflow-hidden cursor-pointer"
                                    >
                                        <img
                                            src={cardImg}
                                            alt={product.name || 'Resin Artifact'}
                                            loading="lazy"
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                        />
                                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#10254D]/45 via-transparent to-transparent" />

                                        {/* TOP LEFT RADAR ALERTS */}
                                        <div className="absolute top-3.5 left-3.5 flex flex-col gap-1.5 items-start">
                                            {hasDrop && (
                                                <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white text-[9px] font-black uppercase tracking-wider shadow-md">
                                                    📉 Price Dropped ₹{formatInr(entry.priceDropAmount)}
                                                </span>
                                            )}
                                            {entry?.isBackInStock && (
                                                <span className="px-2.5 py-1 rounded-full bg-[#FFFDFB] text-[#1B4B9C] border border-white text-[9px] font-black uppercase tracking-wider shadow-md">
                                                    ✨ Back In Stock
                                                </span>
                                            )}
                                            {!product.inStock && (
                                                <span className="px-2.5 py-1 rounded-full bg-red-600 text-white text-[9px] font-black uppercase tracking-wider shadow-md">
                                                    Sold Out
                                                </span>
                                            )}
                                        </div>

                                        {/* REMOVE BUTTON */}
                                        <button
                                            type="button"
                                            disabled={isRemoving}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleRemove(entry);
                                            }}
                                            title="Remove from Vault"
                                            aria-label="Remove from Vault"
                                            className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-[#FFFDFB]/90 hover:bg-red-600 border border-white text-[#462E25] hover:text-white flex items-center justify-center text-xs font-black backdrop-blur-md shadow-md transition-colors cursor-pointer disabled:opacity-50"
                                        >
                                            {isRemoving ? '…' : '✕'}
                                        </button>

                                        {/* COLLECTION TAG CHIP */}
                                        <span className="absolute bottom-3 left-3.5 px-3 py-1 rounded-full bg-[#FFFDFB]/92 border border-white text-[#462E25] text-[9px] font-black uppercase tracking-widest backdrop-blur-md shadow-sm">
                                            <span className="text-[#2B5CA8] mr-1">✦</span>
                                            {entry?.collectionTag || 'Favorites'}
                                        </span>
                                    </div>

                                    {/* BODY */}
                                    <div className="p-5 flex flex-col flex-grow">
                                        <Link
                                            to={productPath}
                                            className="text-base sm:text-lg font-black text-[#462E25] hover:text-[#2B5CA8] transition-colors line-clamp-1"
                                        >
                                            {product.name || 'Handcrafted Artifact'}
                                        </Link>

                                        {/* GIFT NOTE BOX */}
                                        {entry?.note ? (
                                            <div className="mt-2.5 p-3 rounded-xl bg-[#F4F8FD] border border-[#2B5CA8]/20 text-[11px] font-semibold text-[#462E25]/85 italic leading-snug">
                                                &ldquo;{entry.note}&rdquo;
                                            </div>
                                        ) : (
                                            <p className="mt-2 text-xs font-medium text-[#462E25]/65 line-clamp-2 leading-relaxed">
                                                {product.description ||
                                                    'Hand-poured luxury resin masterpiece from LuxeResin Art.'}
                                            </p>
                                        )}

                                        {/* PRICE + ACTIONS */}
                                        <div className="mt-auto pt-4 mt-4 border-t border-[#462E25]/10 space-y-3.5">
                                            <div className="flex items-baseline justify-between gap-2">
                                                <div>
                                                    <span className="text-xl font-black text-[#462E25] font-mono">
                                                        ₹{formatInr(entry?.currentPrice || 0)}
                                                    </span>
                                                    {hasDrop && (
                                                        <span className="ml-2 text-[11px] text-[#462E25]/45 line-through font-mono font-bold">
                                                            ₹{formatInr(entry?.priceAtAdded || 0)}
                                                        </span>
                                                    )}
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(entry)}
                                                    className="px-2.5 py-1 rounded-full bg-[#E5EFFA] hover:bg-[#2B5CA8] text-[#1B4B9C] hover:text-[#FFFDFB] text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer"
                                                >
                                                    ✎ Tag / Note
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2.5">
                                                <button
                                                    type="button"
                                                    disabled={!product.inStock || isMoving}
                                                    onClick={() => handleMoveToBag(entry)}
                                                    className="btn-sheen relative overflow-hidden py-2.5 px-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.14em] shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
                                                >
                                                    {!product.inStock
                                                        ? 'Sold Out'
                                                        : isMoving
                                                        ? 'Moving...'
                                                        : 'Move to Bag'}
                                                </button>
                                                <Link
                                                    to={productPath}
                                                    className="py-2.5 px-3 rounded-full bg-[#F4F8FD] hover:bg-[#E5EFFA] border border-[#2B5CA8]/25 text-center text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#1B4B9C] transition-colors"
                                                >
                                                    Customize
                                                </Link>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* EDIT TAG & GIFT NOTE MODAL */}
            {editingItem && (
                <div
                    onClick={() => !savingMeta && setEditingItem(null)}
                    className="fixed inset-0 z-50 bg-[#0F2752]/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
                    role="dialog"
                    aria-modal="true"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="animate-modal-pop relative w-full max-w-md bg-[#FFFDFB] border border-white rounded-[28px] p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)] overflow-hidden my-auto"
                    >
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                        <div className="flex items-start justify-between border-b border-[#462E25]/10 pb-4 mb-5">
                            <div className="pr-3">
                                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                                    Curate Artifact
                                </p>
                                <h3 className="text-lg font-black text-[#462E25] mt-1 line-clamp-1">
                                    {editingItem.product?.name}
                                </h3>
                            </div>
                            <button
                                type="button"
                                disabled={savingMeta}
                                onClick={() => setEditingItem(null)}
                                aria-label="Close modal"
                                className="w-8 h-8 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] flex items-center justify-center text-xs font-black transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSaveMeta} className="space-y-4">
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-[#462E25]/75 mb-1.5">
                                    Collection Tag
                                </label>
                                <select
                                    value={editTag}
                                    onChange={(e) => setEditTag(e.target.value)}
                                    className="w-full px-4 py-2.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none"
                                >
                                    {tagsList.map((tag) => (
                                        <option key={tag} value={tag}>
                                            {tag}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-[#462E25]/75 mb-1.5">
                                    Personal / Gift Note (Max 140 chars)
                                </label>
                                <textarea
                                    rows={3}
                                    maxLength={140}
                                    value={editNote}
                                    onChange={(e) => setEditNote(e.target.value)}
                                    placeholder="e.g., Gold & Emerald 18-inch for Diwali gift or living room wall..."
                                    className="w-full px-4 py-2.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-xs font-medium text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none resize-none"
                                />
                                <p className="text-[10px] font-bold text-[#462E25]/55 text-right mt-1">
                                    {editNote.length}/140
                                </p>
                            </div>

                            <div className="flex justify-end gap-2.5 pt-3 border-t border-[#462E25]/10">
                                <button
                                    type="button"
                                    disabled={savingMeta}
                                    onClick={() => setEditingItem(null)}
                                    className="px-5 py-2.5 rounded-full bg-[#E5EFFA] hover:bg-[#DCE9FA] text-xs font-extrabold text-[#462E25] cursor-pointer transition-colors disabled:opacity-40"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingMeta}
                                    className="btn-sheen relative overflow-hidden px-6 py-2.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.16em] shadow-md cursor-pointer disabled:opacity-50"
                                >
                                    {savingMeta ? 'Saving...' : 'Save Note'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* REVOKABLE GIFT-HINT SHARE VAULT MODAL */}
            {shareModalOpen && (
                <div
                    onClick={() => !shareLoading && setShareModalOpen(false)}
                    className="fixed inset-0 z-50 bg-[#0F2752]/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
                    role="dialog"
                    aria-modal="true"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="animate-modal-pop relative w-full max-w-lg bg-[#FFFDFB] border border-white rounded-[28px] p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)] space-y-5 overflow-hidden my-auto"
                    >
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

                        <div className="flex items-start justify-between border-b border-[#462E25]/10 pb-4">
                            <div className="pr-3">
                                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                                    Zero-PII Private Share Link
                                </p>
                                <h3 className="text-xl font-black text-[#462E25] mt-1">
                                    Share Your Gift-Hint Vault
                                </h3>
                                <p className="text-xs font-medium text-[#462E25]/70 mt-1 leading-relaxed">
                                    Send a read-only link to family or friends. Your email, phone, and
                                    address are never exposed.
                                </p>
                            </div>
                            <button
                                type="button"
                                disabled={shareLoading}
                                onClick={() => setShareModalOpen(false)}
                                aria-label="Close share modal"
                                className="w-8 h-8 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] flex items-center justify-center text-xs font-black transition-colors cursor-pointer shrink-0 disabled:opacity-40"
                            >
                                ✕
                            </button>
                        </div>

                        <div>
                            <label className="block text-[10px] font-black uppercase tracking-widest text-[#462E25]/75 mb-1.5">
                                Vault Display Title
                            </label>
                            <input
                                type="text"
                                maxLength={80}
                                value={shareTitleInput}
                                onChange={(e) => setShareTitleInput(e.target.value)}
                                placeholder="e.g., My Wedding Gift Wishlist"
                                className="w-full px-4 py-2.5 bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none"
                            />
                        </div>

                        {share?.isShareEnabled && shareUrl ? (
                            <div className="space-y-4">
                                <div className="p-4 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/25 space-y-2">
                                    <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
                                        <span className="text-emerald-700">● Link Active</span>
                                        <span className="text-[#462E25]/65">
                                            {share.shareViewCount || 0} views
                                        </span>
                                    </div>
                                    <p className="text-xs font-mono font-bold text-[#1B4B9C] break-all">
                                        {shareUrl}
                                    </p>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={handleCopyShareUrl}
                                        className="btn-sheen relative overflow-hidden py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.16em] shadow-sm cursor-pointer"
                                    >
                                        📋 Copy Link
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleWhatsAppShare}
                                        className="py-3 rounded-full bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-black uppercase tracking-[0.16em] transition-colors cursor-pointer"
                                    >
                                        💬 WhatsApp Hint
                                    </button>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#462E25]/10">
                                    <button
                                        type="button"
                                        disabled={shareLoading}
                                        onClick={() => handleShareAction('enable')}
                                        className="text-[10px] font-black uppercase tracking-wider text-[#2B5CA8] hover:text-[#462E25] cursor-pointer disabled:opacity-40"
                                    >
                                        Save Title
                                    </button>
                                    <div className="flex items-center gap-3.5">
                                        <button
                                            type="button"
                                            disabled={shareLoading}
                                            onClick={() => handleShareAction('regenerate')}
                                            className="text-[10px] font-extrabold uppercase tracking-wider text-[#462E25]/70 hover:text-[#462E25] cursor-pointer disabled:opacity-40"
                                        >
                                            🔄 Regenerate Link
                                        </button>
                                        <button
                                            type="button"
                                            disabled={shareLoading}
                                            onClick={() => handleShareAction('disable')}
                                            className="text-[10px] font-black uppercase tracking-wider text-red-600 hover:text-red-700 cursor-pointer disabled:opacity-40"
                                        >
                                            🔒 Revoke &amp; Lock
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="pt-2">
                                <button
                                    type="button"
                                    disabled={shareLoading}
                                    onClick={() => handleShareAction('enable')}
                                    className="btn-sheen relative overflow-hidden w-full py-3.5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all disabled:opacity-50 cursor-pointer"
                                >
                                    {shareLoading
                                        ? 'Generating 128-Bit Vault Link...'
                                        : '✨ Activate Private Share Link'}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default Wishlist;