import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosInstance from '../../services/axiosInstance';

const CategoryShowcase = () => {
    const [categories, setCategories] = useState([]);
    const [loading, setLoading] = useState(true);
    const navigate = useNavigate();

    useEffect(() => {
        let isActive = true;

        const fetchCategories = async () => {
            try {
                const res = await axiosInstance.get('/categories');
                if (!isActive) return;

                if (res.data?.success && Array.isArray(res.data?.data)) {
                    setCategories(res.data.data);
                } else {
                    setCategories([]);
                }
            } catch (err) {
                if (isActive) {
                    console.error('Failed to load categories:', err?.message || err);
                    setCategories([]);
                }
            } finally {
                if (isActive) {
                    setLoading(false);
                }
            }
        };

        fetchCategories();

        return () => {
            isActive = false;
        };
    }, []);

    // Agar load hone ke baad ek bhi active category nahi hai toh section hide rakho
    if (!loading && categories.length === 0) return null;

    // Categories ke count ke hisaab se balanced desktop layout (orphan card kabhi nahi aayega)
    const getGridColsClass = (count) => {
        if (count === 1) return 'grid-cols-1 max-w-md mx-auto';
        if (count === 2) return 'grid-cols-1 sm:grid-cols-2 max-w-4xl mx-auto';
        if (count === 3) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
        return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4';
    };

    const handleCategoryClick = (slug) => {
        if (!slug) return;
        navigate(`/category/${slug}`);
    };

    return (
        <section className="w-full bg-[#050505] py-20">
            <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                {/* Section Heading */}
                <div className="text-center max-w-2xl mx-auto mb-16 space-y-3">
                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em]">
                        Curated Vaults
                    </p>

                    <h2 className="text-3xl md:text-5xl font-black text-white tracking-tight">
                        Explore by Category
                    </h2>

                    <p className="text-xs text-gray-400 font-medium leading-relaxed">
                        Handcrafted resin masterpieces categorized for your
                        exclusive interior aesthetics.
                    </p>
                </div>

                {/* Category Grid */}
                {loading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                        {[1, 2, 3, 4].map((n) => (
                            <div
                                key={n}
                                className="h-96 rounded-2xl bg-[#0a0a0a] border border-white/5 animate-pulse"
                            />
                        ))}
                    </div>
                ) : (
                    <div className={`grid gap-6 ${getGridColsClass(categories.length)}`}>
                        {categories.map((cat) => (
                            <div
                                key={cat._id}
                                role="button"
                                tabIndex={0}
                                onClick={() => handleCategoryClick(cat.slug)}
                                onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        handleCategoryClick(cat.slug);
                                    }
                                }}
                                className="group relative h-96 rounded-2xl overflow-hidden border border-white/5 cursor-pointer shadow-2xl transition-all duration-700 hover:-translate-y-2 hover:border-[#D4AF37]/50 focus:outline-none focus:border-[#D4AF37] bg-[#0a0a0a]"
                            >
                                {cat.image ? (
                                    <img
                                        src={cat.image}
                                        alt={cat.name || 'Category Collection'}
                                        loading="lazy"
                                        className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-1000 opacity-80 group-hover:opacity-100"
                                    />
                                ) : (
                                    <div className="w-full h-full bg-gradient-to-br from-[#141414] to-[#050505]" />
                                )}

                                <div className="absolute inset-0 bg-gradient-to-t from-[#050505] via-[#050505]/45 to-transparent" />

                                <div className="absolute bottom-0 left-0 w-full p-6 space-y-2 text-center group-hover:-translate-y-2 transition-transform duration-500">
                                    <span className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.3em]">
                                        Vault Collection
                                    </span>

                                    <h3 className="text-xl font-black text-white tracking-wide group-hover:text-[#FCF6BA] transition-colors">
                                        {cat.name}
                                    </h3>

                                    {cat.description && (
                                        <p className="text-xs text-gray-400 line-clamp-2 font-medium">
                                            {cat.description}
                                        </p>
                                    )}

                                    <div className="pt-2">
                                        <span className="inline-block text-[10px] font-black uppercase tracking-[0.2em] text-white border-b border-[#D4AF37] pb-0.5">
                                            Discover Collection &rarr;
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
};

export default CategoryShowcase;