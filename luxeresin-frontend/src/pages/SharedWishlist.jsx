import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import axiosInstance from '../services/axiosInstance';
import { addToCart } from '../features/cart/cartSlice';
import toast from 'react-hot-toast';

const SharedWishlist = () => {
    const { token } = useParams();
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { isAuthenticated } = useSelector((state) => state.auth);

    const [vault, setVault] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [addingId, setAddingId] = useState(null);

    useEffect(() => {
        let isMounted = true;

        const loadSharedVault = async () => {
            try {
                const res = await axiosInstance.get(`/wishlist/shared/${encodeURIComponent(token)}`);
                if (!isMounted) return;
                setVault(res.data?.data || null);
                setError(null);
            } catch (err) {
                if (isMounted) {
                    setError(
                        err.response?.data?.message ||
                            'This shared vault link is invalid or has been revoked.'
                    );
                }
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        if (token) {
            loadSharedVault();
        }

        return () => {
            isMounted = false;
        };
    }, [token]);

    const handleGiftAddToBag = async (product) => {
        if (!product?._id || !product.inStock || addingId === product._id) return;

        if (!isAuthenticated) {
            toast.error('Please login to add this gift artifact to your bag.');
            navigate('/login');
            return;
        }

        try {
            setAddingId(product._id);
            await dispatch(
                addToCart({
                    productId: product._id,
                    quantity: 1,
                    selectedSize: product.sizes?.[0]?.sizeLabel || 'Standard',
                    selectedColor: product.colors?.[0] || 'Default',
                    selectedAddons: [],
                })
            ).unwrap();
            toast.success(`${product.name} added to your bag! 🎁`);
        } catch (err) {
            toast.error(typeof err === 'string' ? err : 'Could not add artifact to bag.');
        } finally {
            setAddingId(null);
        }
    };

    if (loading) {
        return (
            <div className="min-h-[75vh] bg-[#050505] flex items-center justify-center text-[#D4AF37] text-xs font-black uppercase tracking-[0.3em] animate-pulse">
                Opening Shared Resin Vault...
            </div>
        );
    }

    if (error || !vault) {
        return (
            <div className="min-h-[75vh] bg-[#050505] flex flex-col items-center justify-center text-center px-4">
                <p className="text-[10px] font-black text-red-400 uppercase tracking-[0.35em] mb-3">
                    Vault Locked
                </p>
                <h1 className="text-3xl md:text-4xl font-black text-white mb-3">
                    Shared Vault Unavailable
                </h1>
                <p className="text-xs text-gray-400 max-w-md mb-7">{error}</p>
                <Link
                    to="/products"
                    className="px-6 py-3 bg-[#D4AF37] text-black text-[10px] font-black uppercase tracking-widest rounded-sm hover:bg-[#FCF6BA]"
                >
                    Explore LuxeResin Collection
                </Link>
            </div>
        );
    }

    const items = Array.isArray(vault.items) ? vault.items : [];

    return (
        <div className="min-h-screen bg-[#050505] text-gray-200 py-12 px-4 sm:px-6 lg:px-8 relative overflow-x-clip">
            <div className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[700px] h-[240px] bg-[#D4AF37]/10 blur-[120px] rounded-full" />

            <div className="max-w-7xl mx-auto relative z-10">
                <div className="mb-10 pb-6 border-b border-white/10 text-center max-w-2xl mx-auto">
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.35em] mb-2">
                        Curated By {vault.curatorName} • Read-Only Gift Vault
                    </p>
                    <h1 className="text-3xl md:text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]">
                        {vault.shareTitle}
                    </h1>
                    <p className="text-xs text-gray-400 mt-3">
                        {items.length} Handcrafted {items.length === 1 ? 'Piece' : 'Pieces'} • Total
                        Selection Value: ₹{Number(vault.summary?.totalValue || 0).toLocaleString('en-IN')}
                    </p>
                </div>

                {items.length === 0 ? (
                    <div className="py-20 text-center rounded-2xl bg-[#0a0a0a] border border-white/10">
                        <p className="text-xs font-bold uppercase tracking-widest text-gray-400">
                            No artifacts are currently saved in this shared vault.
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                        {items.map((entry) => {
                            const product = entry.product || {};
                            return (
                                <div
                                    key={entry.productId}
                                    className="bg-gradient-to-b from-[#0e0e0e] to-[#070707] rounded-2xl border border-white/10 hover:border-[#D4AF37]/45 overflow-hidden flex flex-col shadow-2xl"
                                >
                                    <Link
                                        to={`/product/${product.slug}`}
                                        className="relative h-60 bg-[#121212] block overflow-hidden"
                                    >
                                        <img
                                            src={
                                                product.images?.[0] ||
                                                'https://res.cloudinary.com/duqcmfuei/image/upload/v1792086158/lord_radhe_dbvobi.jpg'
                                            }
                                            alt={product.name}
                                            className="w-full h-full object-cover hover:scale-105 transition-transform duration-500"
                                        />
                                        <span className="absolute bottom-3 left-3 px-2.5 py-1 rounded-sm bg-black/75 border border-[#D4AF37]/35 text-[#FCF6BA] text-[9px] font-black uppercase tracking-widest">
                                            ✦ {entry.collectionTag || 'Favorites'}
                                        </span>
                                    </Link>

                                    <div className="p-5 flex flex-col flex-grow">
                                        <Link
                                            to={`/product/${product.slug}`}
                                            className="text-base font-bold text-white hover:text-[#D4AF37] line-clamp-1"
                                        >
                                            {product.name}
                                        </Link>

                                        {entry.note && (
                                            <div className="mt-2.5 p-2.5 rounded-lg bg-[#D4AF37]/10 border border-[#D4AF37]/25 text-[11px] text-[#FCF6BA] italic">
                                                Collector&apos;s Note: &ldquo;{entry.note}&rdquo;
                                            </div>
                                        )}

                                        <div className="mt-auto pt-4 border-t border-white/10 flex items-center justify-between gap-2">
                                            <span className="text-lg font-black text-[#D4AF37] font-mono">
                                                ₹{Number(entry.currentPrice || 0).toLocaleString('en-IN')}
                                            </span>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    disabled={!product.inStock || addingId === product._id}
                                                    onClick={() => handleGiftAddToBag(product)}
                                                    className="px-3.5 py-2 rounded-sm bg-[#D4AF37] hover:bg-[#FCF6BA] text-black text-[9px] font-black uppercase tracking-widest disabled:opacity-40 cursor-pointer"
                                                >
                                                    {!product.inStock
                                                        ? 'Sold Out'
                                                        : addingId === product._id
                                                        ? 'Adding...'
                                                        : '🎁 Gift / Bag'}
                                                </button>
                                            </div>
                                        </div>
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

export default SharedWishlist;