import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { toggleWishlistItem } from '../../features/wishlist/wishlistSlice';
import toast from 'react-hot-toast';

const WishlistHeartButton = ({
    product,
    variant = 'floating', // 'floating' | 'pill'
    className = '',
}) => {
    const dispatch = useDispatch();
    const { user } = useSelector((state) => state.auth || {});
    const { itemIds, togglingIds } = useSelector((state) => state.wishlist || {});

    const [burst, setBurst] = useState(false);
    const burstTimerRef = useRef(null);
    const clickLockRef = useRef(false);

    useEffect(() => {
        return () => {
            if (burstTimerRef.current) {
                clearTimeout(burstTimerRef.current);
            }
        };
    }, []);

    const userData = user?.user || user?.data || user;
    const isAdmin = String(userData?.role || '').toLowerCase() === 'admin';
    if (isAdmin || !product?._id) return null;

    const productId = String(product._id);
    const isSaved =
        Array.isArray(itemIds) && itemIds.some((id) => String(id) === productId);
    const isBusy =
        Array.isArray(togglingIds) &&
        togglingIds.some((id) => String(id) === productId);

    const handleToggle = async (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (isBusy || clickLockRef.current) return;

        clickLockRef.current = true;

        if (!isSaved) {
            if (burstTimerRef.current) clearTimeout(burstTimerRef.current);
            setBurst(true);
            burstTimerRef.current = setTimeout(() => {
                setBurst(false);
            }, 550);
        }

        try {
            const res = await dispatch(toggleWishlistItem({ product })).unwrap();
            const isAdded = res?.action === 'added';

            toast.success(
                res?.message ||
                    (isAdded
                        ? "Saved to Collector's Vault ♥"
                        : "Removed from Collector's Vault"),
                {
                    id: `wl_${productId}`,
                    style: {
                        background: '#FFFDFB',
                        color: '#462E25',
                        fontWeight: 700,
                        fontSize: '12px',
                        borderRadius: '999px',
                        padding: '10px 16px',
                        border: isAdded
                            ? '1px solid rgba(244, 63, 94, 0.35)'
                            : '1px solid rgba(43, 92, 168, 0.25)',
                        boxShadow: '0 14px 32px -10px rgba(16, 42, 92, 0.35)',
                    },
                }
            );
        } catch (err) {
            toast.error(
                typeof err === 'string'
                    ? err
                    : err?.response?.data?.message ||
                          err?.message ||
                          'Could not update your vault.'
            );
        } finally {
            clickLockRef.current = false;
        }
    };

    if (variant === 'pill') {
        return (
            <button
                type="button"
                disabled={isBusy}
                onClick={handleToggle}
                aria-label={
                    isSaved ? "Remove from Collector's Vault" : "Save to Collector's Vault"
                }
                aria-pressed={isSaved}
                className={`group/pill relative inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-full border text-[10px] font-black uppercase tracking-[0.18em] backdrop-blur-xl transition-all duration-300 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#356EC4]/45 cursor-pointer disabled:opacity-65 disabled:cursor-wait ${
                    isSaved
                        ? 'bg-rose-50 border-rose-200 text-rose-600 shadow-[0_10px_24px_-10px_rgba(244,63,94,0.42)] hover:bg-rose-100/80'
                        : 'bg-[#FFFDFB]/95 border-[#2B5CA8]/25 text-[#462E25] shadow-[0_10px_24px_-12px_rgba(16,42,92,0.32)] hover:bg-[#E5EFFA] hover:border-[#2B5CA8]/50 hover:text-[#1B4B9C]'
                } ${className}`}
            >
                {isBusy ? (
                    <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                ) : (
                    <span className="relative flex items-center justify-center">
                        {burst && (
                            <span className="pointer-events-none absolute -inset-1.5 rounded-full border border-rose-400 animate-ping opacity-80" />
                        )}
                        <svg
                            className={`w-4 h-4 transition-transform duration-300 ${
                                burst
                                    ? 'scale-125'
                                    : 'group-hover/pill:scale-110 scale-100'
                            }`}
                            viewBox="0 0 24 24"
                            fill={isSaved ? 'currentColor' : 'none'}
                            stroke="currentColor"
                            strokeWidth="2.1"
                        >
                            <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                            />
                        </svg>
                    </span>
                )}
                <span>
                    {isBusy
                        ? 'Updating...'
                        : isSaved
                        ? 'Saved in Vault'
                        : 'Save to Vault'}
                </span>
            </button>
        );
    }

    return (
        <button
            type="button"
            disabled={isBusy}
            onClick={handleToggle}
            title={
                isSaved ? "Remove from Collector's Vault" : "Save to Collector's Vault"
            }
            aria-label={
                isSaved ? "Remove from Collector's Vault" : "Save to Collector's Vault"
            }
            aria-pressed={isSaved}
            className={`group/heart relative w-10 h-10 rounded-full flex items-center justify-center backdrop-blur-xl border transition-all duration-300 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#356EC4]/50 cursor-pointer disabled:opacity-65 disabled:cursor-wait ${
                isSaved
                    ? 'bg-[#FFFDFB] border-rose-200 text-rose-500 shadow-[0_12px_26px_-6px_rgba(244,63,94,0.48)] scale-105 hover:bg-rose-50'
                    : 'bg-[#FFFDFB]/88 border-white text-[#462E25] shadow-[0_10px_24px_-8px_rgba(16,42,92,0.48)] hover:bg-[#FFFDFB] hover:border-rose-200 hover:text-rose-500 hover:scale-110'
            } ${className}`}
        >
            {burst && (
                <>
                    <span className="pointer-events-none absolute inset-0 rounded-full border-2 border-rose-400 animate-ping opacity-75" />
                    <span className="pointer-events-none absolute -inset-1 rounded-full bg-rose-400/20 blur-sm" />
                </>
            )}

            {isBusy ? (
                <span className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin" />
            ) : (
                <svg
                    className={`w-[18px] h-[18px] transition-transform duration-300 ${
                        burst ? 'scale-125' : 'group-hover/heart:scale-110'
                    }`}
                    viewBox="0 0 24 24"
                    fill={isSaved ? 'currentColor' : 'none'}
                    stroke="currentColor"
                    strokeWidth="2.1"
                >
                    <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                    />
                </svg>
            )}
        </button>
    );
};

export default WishlistHeartButton;