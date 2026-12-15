import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toggleWishlistItem } from '../../features/wishlist/wishlistSlice';
import toast from 'react-hot-toast';

const WishlistHeartButton = ({
    product,
    variant = 'floating', // 'floating' | 'pill'
    className = '',
}) => {
    const dispatch = useDispatch();
    const { user } = useSelector((state) => state.auth);
    const { itemIds, togglingIds } = useSelector((state) => state.wishlist);
    const [burst, setBurst] = useState(false);

    const userData = user?.user || user?.data || user;
    const isAdmin = userData?.role?.toLowerCase() === 'admin';
    if (isAdmin || !product?._id) return null;

    const productId = String(product._id);
    const isSaved = Array.isArray(itemIds) && itemIds.includes(productId);
    const isBusy = Array.isArray(togglingIds) && togglingIds.includes(productId);

    const handleToggle = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isBusy) return;

        if (!isSaved) {
            setBurst(true);
            setTimeout(() => setBurst(false), 550);
        }

        try {
            const res = await dispatch(toggleWishlistItem({ product })).unwrap();
            toast.success(
                res?.message ||
                    (res?.action === 'added'
                        ? "Saved to Collector's Vault ♥"
                        : "Removed from Collector's Vault"),
                {
                    id: `wl_${productId}`,
                    style: {
                        background: '#0a0a0a',
                        color: res?.action === 'added' ? '#FCF6BA' : '#d1d5db',
                        border:
                            res?.action === 'added'
                                ? '1px solid rgba(212,175,55,0.45)'
                                : '1px solid rgba(255,255,255,0.12)',
                    },
                }
            );
        } catch (err) {
            toast.error(typeof err === 'string' ? err : 'Could not update your vault.');
        }
    };

    if (variant === 'pill') {
        return (
            <button
                type="button"
                disabled={isBusy}
                onClick={handleToggle}
                aria-label={isSaved ? 'Remove from Collector Vault' : 'Save to Collector Vault'}
                aria-pressed={isSaved}
                className={`relative inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-sm border text-[10px] font-black uppercase tracking-[0.2em] transition-all cursor-pointer disabled:opacity-60 ${
                    isSaved
                        ? 'bg-rose-500/15 border-rose-400/50 text-rose-300 shadow-[0_0_20px_rgba(244,63,94,0.2)]'
                        : 'bg-[#0b0b0b] border-white/15 text-gray-200 hover:border-[#D4AF37]/60 hover:text-[#FCF6BA]'
                } ${className}`}
            >
                <svg
                    className={`w-4 h-4 transition-transform duration-300 ${
                        burst ? 'scale-125' : 'scale-100'
                    }`}
                    viewBox="0 0 24 24"
                    fill={isSaved ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="2"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                    />
                </svg>
                <span>{isSaved ? 'Saved in Vault' : 'Save to Vault'}</span>
            </button>
        );
    }

    return (
        <button
            type="button"
            disabled={isBusy}
            onClick={handleToggle}
            title={isSaved ? "Remove from Collector's Vault" : "Save to Collector's Vault"}
            aria-label={isSaved ? "Remove from Collector's Vault" : "Save to Collector's Vault"}
            aria-pressed={isSaved}
            className={`group/heart relative w-9 h-9 rounded-full flex items-center justify-center backdrop-blur-md border transition-all duration-300 cursor-pointer disabled:opacity-60 ${
                isSaved
                    ? 'bg-[#0a0a0a]/90 border-[#D4AF37]/70 text-rose-500 shadow-[0_0_18px_rgba(244,63,94,0.45)] scale-105'
                    : 'bg-[#050505]/75 border-white/15 text-gray-200 hover:border-[#D4AF37]/70 hover:text-[#FCF6BA] hover:scale-110'
            } ${className}`}
        >
            {burst && (
                <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#D4AF37] animate-ping opacity-80" />
            )}
            <svg
                className={`w-[18px] h-[18px] transition-transform duration-300 ${
                    burst ? 'scale-125' : 'group-hover/heart:scale-110'
                }`}
                viewBox="0 0 24 24"
                fill={isSaved ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth="2"
            >
                <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                />
            </svg>
        </button>
    );
};

export default WishlistHeartButton;