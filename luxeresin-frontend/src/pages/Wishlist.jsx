import { useMemo, useState } from 'react';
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

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const Wishlist = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();

    const { isAuthenticated } = useSelector((state) => state.auth);
    const { items, summary, share, availableTags, loading, shareLoading } = useSelector(
        (state) => state.wishlist
    );

    const [activeTab, setActiveTab] = useState('ALL');
    const [sortBy, setSortBy] = useState('recent');
    const [movingId, setMovingId] = useState(null);
    const [confirmClear, setConfirmClear] = useState(false);

    // Note & Collection Tag Editor Modal
    const [editingItem, setEditingItem] = useState(null);
    const [editTag, setEditTag] = useState('Favorites');
    const [editNote, setEditNote] = useState('');
    const [savingMeta, setSavingMeta] = useState(false);

    // Gift-Hint Share Vault Modal
    const [shareModalOpen, setShareModalOpen] = useState(false);
    const [shareTitleInput, setShareTitleInput] = useState('');

    const safeItems = Array.isArray(items) ? items : [];
    const tagsList =
        Array.isArray(availableTags) && availableTags.length > 0
            ? availableTags
            : WISHLIST_COLLECTION_TAGS;

    const filteredItems = useMemo(() => {
        let list = [...safeItems];

        if (activeTab === 'PRICE_DROPS') {
            list = list.filter((it) => Number(it.priceDropAmount || 0) > 0);
        } else if (activeTab !== 'ALL') {
            list = list.filter((it) => it.collectionTag === activeTab);
        }

        if (sortBy === 'price_low') {
            list.sort((a, b) => Number(a.currentPrice || 0) - Number(b.currentPrice || 0));
        } else if (sortBy === 'price_high') {
            list.sort((a, b) => Number(b.currentPrice || 0) - Number(a.currentPrice || 0));
        } else if (sortBy === 'drops') {
            list.sort((a, b) => Number(b.priceDropAmount || 0) - Number(a.priceDropAmount || 0));
        }

        return list;
    }, [safeItems, activeTab, sortBy]);

    const shareUrl = share?.shareToken
        ? `${window.location.origin}/vault/${share.shareToken}`
        : '';

    const handleRemove = async (entry) => {
        try {
            await dispatch(toggleWishlistItem({ product: entry.product })).unwrap();
            toast.success('Removed from your Collector\'s Vault.');
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to remove item.'));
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
            setMovingId(null);
        }
    };

    const openEditModal = (entry) => {
        if (!isAuthenticated) {
            toast.error('Log in to add collection tags and private gift notes.');
            navigate('/login');
            return;
        }
        setEditingItem(entry);
        setEditTag(entry.collectionTag || 'Favorites');
        setEditNote(entry.note || '');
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
            setEditingItem(null);
        } catch (err) {
            toast.error(getErrorMessage(err, 'Could not update note.'));
        } finally {
            setSavingMeta(false);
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
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    };

    const handleConfirmClearAll = async () => {
        try {
            await dispatch(clearWishlist()).unwrap();
            setConfirmClear(false);
            toast.success("Collector's Vault cleared.");
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to clear vault.'));
        }
    };

    return (
        <div className="min-h-screen bg-[#050505] text-gray-200 py-12 px-4 sm:px-6 lg:px-8 relative overflow-x-clip">
            {/* Ambient Gold Glow */}
            <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[720px] h-[260px] bg-[#D4AF37]/10 blur-[130px] rounded-full" />

            <div className="max-w-7xl mx-auto relative z-10">
                {/* HEADER */}
                <div className="mb-8 pb-6 border-b border-white/10 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
                    <div>
                        <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.35em] mb-2">
                            Private Curation
                        </p>
                        <h1 className="text-4xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight">
                            Collector&apos;s Vault
                        </h1>
                        <p className="text-xs font-bold text-gray-500 uppercase tracking-widest mt-2">
                            {summary?.totalItems || safeItems.length} / {summary?.maxItems || 50} Saved
                            Artifacts • Live Price-Drop &amp; Restock Radar
                        </p>
                    </div>

                    {safeItems.length > 0 && (
                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                type="button"
                                onClick={openShareModal}
                                className="px-4 py-2.5 rounded-sm bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-[10px] font-black uppercase tracking-[0.2em] shadow-[0_8px_22px_rgba(212,175,55,0.3)] hover:opacity-95 transition-all cursor-pointer"
                            >
                                {share?.isShareEnabled ? '🔗 Manage Share Link' : '🎁 Share Gift-Hint Vault'}
                            </button>

                            {!confirmClear ? (
                                <button
                                    type="button"
                                    onClick={() => setConfirmClear(true)}
                                    className="px-3.5 py-2.5 rounded-sm border border-white/15 text-gray-400 hover:text-red-400 hover:border-red-500/40 text-[10px] font-black uppercase tracking-[0.2em] transition-colors cursor-pointer"
                                >
                                    Clear Vault
                                </button>
                            ) : (
                                <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/35 px-3 py-1.5 rounded-sm">
                                    <span className="text-[10px] font-bold text-red-300 uppercase">
                                        Clear all?
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleConfirmClearAll}
                                        className="px-2.5 py-1 rounded bg-red-500 text-white text-[9px] font-black uppercase cursor-pointer"
                                    >
                                        Yes
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setConfirmClear(false)}
                                        className="px-2 py-1 text-[9px] font-bold text-gray-300 hover:text-white uppercase cursor-pointer"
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
                    <div className="mb-8 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#D4AF37]/15 via-[#0e0e0e] to-[#0a0a0a] border border-[#D4AF37]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#FCF6BA]">
                                Guest Vault Active On This Device
                            </p>
                            <p className="text-xs text-gray-300 mt-1">
                                Sign in to auto-sync these {safeItems.length} artifact(s) to your account and
                                unlock Live Price-Drop Alerts, Gift Notes &amp; Shareable Links.
                            </p>
                        </div>
                        <Link
                            to="/login"
                            className="px-5 py-2.5 rounded-sm bg-[#D4AF37] hover:bg-[#FCF6BA] text-black text-[10px] font-black uppercase tracking-widest text-center shrink-0 transition-colors"
                        >
                            Log In &amp; Sync →
                        </Link>
                    </div>
                )}

                {/* EXECUTIVE VAULT SUMMARY STRIP */}
                {safeItems.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-8">
                        <div className="p-5 rounded-2xl bg-[#0a0a0a] border border-white/10">
                            <p className="text-[9px] font-black uppercase tracking-[0.22em] text-gray-500">
                                Curated Vault Value
                            </p>
                            <p className="text-2xl font-black text-[#D4AF37] mt-1 font-mono">
                                ₹{Number(summary?.totalValue || 0).toLocaleString('en-IN')}
                            </p>
                        </div>

                        <div
                            className={`p-5 rounded-2xl bg-[#0a0a0a] border ${
                                Number(summary?.priceDropsCount || 0) > 0
                                    ? 'border-emerald-500/40 shadow-[0_0_20px_rgba(16,185,129,0.12)]'
                                    : 'border-white/10'
                            }`}
                        >
                            <p className="text-[9px] font-black uppercase tracking-[0.22em] text-emerald-400">
                                Live Price-Drop Radar
                            </p>
                            <p className="text-2xl font-black text-white mt-1">
                                {Number(summary?.priceDropsCount || 0) > 0 ? (
                                    <>
                                        Save ₹{Number(summary.totalSavingsFromDrops || 0).toLocaleString('en-IN')}
                                        <span className="text-xs text-emerald-400 ml-2 font-bold">
                                            ({summary.priceDropsCount} dropped)
                                        </span>
                                    </>
                                ) : (
                                    <span className="text-sm font-bold text-gray-400">
                                        Monitoring prices live
                                    </span>
                                )}
                            </p>
                        </div>

                        <div className="p-5 rounded-2xl bg-[#0a0a0a] border border-white/10">
                            <p className="text-[9px] font-black uppercase tracking-[0.22em] text-gray-500">
                                Gift-Hint Share Status
                            </p>
                            <p className="text-sm font-black mt-2 flex items-center gap-2">
                                <span
                                    className={`w-2 h-2 rounded-full ${
                                        share?.isShareEnabled ? 'bg-green-400 animate-pulse' : 'bg-gray-600'
                                    }`}
                                />
                                <span className={share?.isShareEnabled ? 'text-green-300' : 'text-gray-400'}>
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
                    <div className="mb-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setActiveTab('ALL')}
                                className={`px-3.5 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                    activeTab === 'ALL'
                                        ? 'bg-[#D4AF37] text-black border-[#D4AF37]'
                                        : 'bg-[#0a0a0a] text-gray-400 border-white/10 hover:text-white'
                                }`}
                            >
                                All ({safeItems.length})
                            </button>

                            {Number(summary?.priceDropsCount || 0) > 0 && (
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('PRICE_DROPS')}
                                    className={`px-3.5 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                        activeTab === 'PRICE_DROPS'
                                            ? 'bg-emerald-500 text-black border-emerald-400'
                                            : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/35 hover:bg-emerald-500/20'
                                    }`}
                                >
                                    📉 Price Drops ({summary.priceDropsCount})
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
                                        className={`px-3.5 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                                            activeTab === tag
                                                ? 'bg-[#FCF6BA] text-black border-[#FCF6BA]'
                                                : 'bg-[#0a0a0a] text-gray-400 border-white/10 hover:text-white'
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
                            className="bg-[#0a0a0a] border border-white/10 text-xs font-bold text-gray-200 px-3.5 py-2 rounded-lg outline-none focus:border-[#D4AF37] cursor-pointer self-start lg:self-auto"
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
                    <div className="py-24 text-center text-[#D4AF37] text-xs font-black uppercase tracking-[0.3em] animate-pulse">
                        Unlocking Your Collector&apos;s Vault...
                    </div>
                ) : safeItems.length === 0 ? (
                    <div className="py-24 px-6 text-center rounded-2xl bg-gradient-to-b from-[#0e0e0e] to-[#080808] border border-white/10 shadow-2xl">
                        <div className="w-16 h-16 mx-auto mb-5 rounded-full bg-[#D4AF37]/10 border border-[#D4AF37]/30 flex items-center justify-center text-3xl text-[#D4AF37]">
                            ♥
                        </div>
                        <h2 className="text-2xl font-black text-white tracking-tight">
                            Your Collector&apos;s Vault Is Empty
                        </h2>
                        <p className="text-xs text-gray-400 max-w-md mx-auto mt-2.5 leading-relaxed">
                            Tap the heart icon on any handcrafted resin piece to curate your personal
                            gallery, track live price drops, and share gift hints with family.
                        </p>
                        <Link
                            to="/products"
                            className="mt-7 inline-block px-7 py-3.5 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-[10px] font-black uppercase tracking-[0.25em] rounded-sm hover:scale-105 transition-transform"
                        >
                            Explore Resin Vault →
                        </Link>
                    </div>
                ) : filteredItems.length === 0 ? (
                    <div className="py-16 text-center rounded-2xl bg-[#0a0a0a] border border-white/10">
                        <p className="text-xs font-bold uppercase tracking-widest text-gray-400">
                            No saved artifacts in this collection yet.
                        </p>
                        <button
                            type="button"
                            onClick={() => setActiveTab('ALL')}
                            className="mt-4 px-4 py-2 rounded-sm bg-[#D4AF37]/15 border border-[#D4AF37]/40 text-[#FCF6BA] text-[10px] font-black uppercase tracking-widest cursor-pointer"
                        >
                            View All Saved Artifacts
                        </button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {filteredItems.map((entry) => {
                            const product = entry.product || {};
                            const hasDrop = Number(entry.priceDropAmount || 0) > 0;
                            const isMoving = movingId === product._id;

                            return (
                                <div
                                    key={entry.productId}
                                    className="group bg-gradient-to-b from-[#0e0e0e] to-[#070707] rounded-2xl border border-white/10 hover:border-[#D4AF37]/45 shadow-2xl overflow-hidden flex flex-col transition-all duration-300"
                                >
                                    {/* IMAGE + RADAR BADGES */}
                                    <div
                                        onClick={() => navigate(`/product/${product.slug}`)}
                                        className="relative h-60 bg-[#121212] overflow-hidden cursor-pointer"
                                    >
                                        <img
                                            src={
                                                product.images?.[0] ||
                                                'https://res.cloudinary.com/duqcmfuei/image/upload/v1792086158/lord_radhe_dbvobi.jpg'
                                            }
                                            alt={product.name}
                                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-[#080808] via-transparent to-transparent opacity-70" />

                                        {/* TOP LEFT RADAR ALERTS */}
                                        <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                                            {hasDrop && (
                                                <span className="px-2.5 py-1 rounded-sm bg-emerald-500/90 text-black text-[9px] font-black uppercase tracking-wider shadow-lg">
                                                    📉 Price Dropped ₹{entry.priceDropAmount.toLocaleString('en-IN')}
                                                </span>
                                            )}
                                            {entry.isBackInStock && (
                                                <span className="px-2.5 py-1 rounded-sm bg-[#FCF6BA] text-black text-[9px] font-black uppercase tracking-wider shadow-lg">
                                                    ✨ Back In Stock
                                                </span>
                                            )}
                                            {!product.inStock && (
                                                <span className="px-2.5 py-1 rounded-sm bg-red-500/90 text-white text-[9px] font-black uppercase tracking-wider">
                                                    Sold Out
                                                </span>
                                            )}
                                        </div>

                                        {/* REMOVE BUTTON */}
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                handleRemove(entry);
                                            }}
                                            title="Remove from Vault"
                                            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/75 border border-white/15 text-gray-300 hover:text-red-400 hover:border-red-400/50 flex items-center justify-center text-xs font-bold backdrop-blur-md transition-colors cursor-pointer"
                                        >
                                            ✕
                                        </button>

                                        {/* COLLECTION TAG CHIP */}
                                        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-sm bg-black/75 border border-[#D4AF37]/35 text-[#FCF6BA] text-[9px] font-black uppercase tracking-widest backdrop-blur-md">
                                            ✦ {entry.collectionTag || 'Favorites'}
                                        </span>
                                    </div>

                                    {/* BODY */}
                                    <div className="p-5 flex flex-col flex-grow">
                                        <div className="flex items-start justify-between gap-2">
                                            <Link
                                                to={`/product/${product.slug}`}
                                                className="text-base font-bold text-white hover:text-[#D4AF37] transition-colors line-clamp-1"
                                            >
                                                {product.name}
                                            </Link>
                                        </div>

                                        {/* GIFT NOTE BOX */}
                                        {entry.note ? (
                                            <div className="mt-2.5 p-2.5 rounded-lg bg-white/[0.03] border border-white/10 text-[11px] text-gray-300 italic leading-snug">
                                                &ldquo;{entry.note}&rdquo;
                                            </div>
                                        ) : (
                                            <p className="mt-2 text-[11px] text-gray-500 line-clamp-2">
                                                {product.description}
                                            </p>
                                        )}

                                        {/* PRICE + ACTIONS */}
                                        <div className="mt-auto pt-4 border-t border-white/10 space-y-3">
                                            <div className="flex items-baseline justify-between">
                                                <div>
                                                    <span className="text-xl font-black text-[#D4AF37] font-mono">
                                                        ₹{Number(entry.currentPrice || 0).toLocaleString('en-IN')}
                                                    </span>
                                                    {hasDrop && (
                                                        <span className="ml-2 text-[11px] text-gray-500 line-through font-mono">
                                                            ₹{Number(entry.priceAtAdded || 0).toLocaleString('en-IN')}
                                                        </span>
                                                    )}
                                                </div>

                                                <button
                                                    type="button"
                                                    onClick={() => openEditModal(entry)}
                                                    className="text-[10px] font-black uppercase tracking-wider text-gray-400 hover:text-[#FCF6BA] cursor-pointer"
                                                >
                                                    ✎ Tag / Note
                                                </button>
                                            </div>

                                            <div className="grid grid-cols-2 gap-2.5">
                                                <button
                                                    type="button"
                                                    disabled={!product.inStock || isMoving}
                                                    onClick={() => handleMoveToBag(entry)}
                                                    className="py-2.5 px-3 rounded-sm bg-[#D4AF37] hover:bg-[#FCF6BA] text-black text-[10px] font-black uppercase tracking-widest disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
                                                >
                                                    {!product.inStock
                                                        ? 'Sold Out'
                                                        : isMoving
                                                        ? 'Moving...'
                                                        : 'Move to Bag'}
                                                </button>
                                                <Link
                                                    to={`/product/${product.slug}`}
                                                    className="py-2.5 px-3 rounded-sm border border-white/15 hover:border-[#D4AF37]/50 text-center text-[10px] font-black uppercase tracking-widest text-gray-200 hover:text-[#FCF6BA] transition-colors"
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
                    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-md bg-gradient-to-b from-[#111111] to-[#080808] border border-[#D4AF37]/40 rounded-2xl p-6 shadow-2xl"
                    >
                        <div className="flex items-start justify-between border-b border-white/10 pb-3 mb-4">
                            <div>
                                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-[#D4AF37]">
                                    Curate Artifact
                                </p>
                                <h3 className="text-lg font-black text-white mt-1 line-clamp-1">
                                    {editingItem.product?.name}
                                </h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setEditingItem(null)}
                                className="text-gray-400 hover:text-white font-bold cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSaveMeta} className="space-y-4">
                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">
                                    Collection Tag
                                </label>
                                <select
                                    value={editTag}
                                    onChange={(e) => setEditTag(e.target.value)}
                                    className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-[#D4AF37] outline-none"
                                >
                                    {tagsList.map((tag) => (
                                        <option key={tag} value={tag} className="bg-[#050505]">
                                            {tag}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">
                                    Personal / Gift Note (Max 140 chars)
                                </label>
                                <textarea
                                    rows={3}
                                    maxLength={140}
                                    value={editNote}
                                    onChange={(e) => setEditNote(e.target.value)}
                                    placeholder="e.g., Gold & Emerald 18-inch for Diwali gift or living room wall..."
                                    className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-xs text-white focus:border-[#D4AF37] outline-none resize-none"
                                />
                                <p className="text-[10px] text-gray-500 text-right mt-1">
                                    {editNote.length}/140
                                </p>
                            </div>

                            <div className="flex justify-end gap-2.5 pt-2 border-t border-white/10">
                                <button
                                    type="button"
                                    onClick={() => setEditingItem(null)}
                                    className="px-4 py-2 rounded-sm border border-white/15 text-xs font-bold text-gray-300 hover:text-white cursor-pointer"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={savingMeta}
                                    className="px-5 py-2 rounded-sm bg-[#D4AF37] hover:bg-[#FCF6BA] text-black text-xs font-black uppercase tracking-widest cursor-pointer disabled:opacity-50"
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
                    className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="w-full max-w-lg bg-gradient-to-b from-[#111111] to-[#080808] border border-[#D4AF37]/45 rounded-2xl p-6 shadow-2xl space-y-5"
                    >
                        <div className="flex items-start justify-between border-b border-white/10 pb-4">
                            <div>
                                <p className="text-[9px] font-black uppercase tracking-[0.3em] text-[#D4AF37]">
                                    Zero-PII Private Share Link
                                </p>
                                <h3 className="text-xl font-black text-white mt-1">
                                    Share Your Gift-Hint Vault
                                </h3>
                                <p className="text-xs text-gray-400 mt-1">
                                    Send a read-only link to family or friends. Your email, phone, and
                                    address are never exposed.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShareModalOpen(false)}
                                className="text-gray-400 hover:text-white font-bold cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div>
                            <label className="block text-[10px] font-black uppercase tracking-widest text-gray-400 mb-1.5">
                                Vault Display Title
                            </label>
                            <input
                                type="text"
                                maxLength={80}
                                value={shareTitleInput}
                                onChange={(e) => setShareTitleInput(e.target.value)}
                                placeholder="e.g., My Wedding Gift Wishlist"
                                className="w-full px-3.5 py-2.5 bg-[#050505] border border-white/15 rounded-lg text-sm text-white focus:border-[#D4AF37] outline-none"
                            />
                        </div>

                        {share?.isShareEnabled && shareUrl ? (
                            <div className="space-y-4">
                                <div className="p-3.5 rounded-xl bg-[#050505] border border-[#D4AF37]/30 space-y-2">
                                    <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider">
                                        <span className="text-green-400">● Link Active</span>
                                        <span className="text-gray-400">
                                            {share.shareViewCount || 0} views
                                        </span>
                                    </div>
                                    <p className="text-xs font-mono text-[#FCF6BA] break-all">
                                        {shareUrl}
                                    </p>
                                </div>

                                <div className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={handleCopyShareUrl}
                                        className="py-2.5 rounded-sm bg-[#D4AF37] hover:bg-[#FCF6BA] text-black text-[10px] font-black uppercase tracking-widest cursor-pointer"
                                    >
                                        📋 Copy Link
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleWhatsAppShare}
                                        className="py-2.5 rounded-sm bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[10px] font-black uppercase tracking-widest cursor-pointer"
                                    >
                                        💬 WhatsApp Hint
                                    </button>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
                                    <button
                                        type="button"
                                        disabled={shareLoading}
                                        onClick={() => handleShareAction('enable')}
                                        className="text-[10px] font-black uppercase tracking-wider text-[#D4AF37] hover:text-[#FCF6BA] cursor-pointer"
                                    >
                                        Save Title
                                    </button>
                                    <div className="flex items-center gap-3">
                                        <button
                                            type="button"
                                            disabled={shareLoading}
                                            onClick={() => handleShareAction('regenerate')}
                                            className="text-[10px] font-bold uppercase tracking-wider text-gray-300 hover:text-white cursor-pointer"
                                        >
                                            🔄 Regenerate Link
                                        </button>
                                        <button
                                            type="button"
                                            disabled={shareLoading}
                                            onClick={() => handleShareAction('disable')}
                                            className="text-[10px] font-black uppercase tracking-wider text-red-400 hover:text-red-300 cursor-pointer"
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
                                    className="w-full py-3 rounded-sm bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest shadow-[0_8px_25px_rgba(212,175,55,0.3)] hover:opacity-95 disabled:opacity-50 cursor-pointer"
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