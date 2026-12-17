import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosInstance from '../../services/axiosInstance';

// 3D INTERACTIVE CATEGORY GALLERY CARD (Cloud-Glass Frame + Tilt + Liquid Resin Glare)
const CategoryCard3D = ({ cat, index, onSelect }) => {
    const cardRef = useRef(null);
    const [visible, setVisible] = useState(false);
    const [tilt, setTilt] = useState({
        rx: 0,
        ry: 0,
        gx: 50,
        gy: 50,
        active: false,
    });

    useEffect(() => {
        const el = cardRef.current;
        if (!el) return;

        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    setVisible(true);
                    observer.unobserve(el);
                }
            },
            { threshold: 0.14 }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const handleMouseMove = (e) => {
        if (window.innerWidth < 1024) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const px = (e.clientX - rect.left) / rect.width;
        const py = (e.clientY - rect.top) / rect.height;

        setTilt({
            rx: (0.5 - py) * 9,
            ry: (px - 0.5) * 11,
            gx: px * 100,
            gy: py * 100,
            active: true,
        });
    };

    const handleMouseLeave = () => {
        setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
    };

    const indexLabel = String(index + 1).padStart(2, '0');

    return (
        <div
            ref={cardRef}
            style={{
                transitionDelay: `${Math.min(index * 80, 320)}ms`,
                perspective: '1200px',
            }}
            className={`transition-all duration-700 ease-out ${
                visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10'
            }`}
        >
            <div
                role="button"
                tabIndex={0}
                aria-label={`Explore ${cat.name || 'category'} collection`}
                onClick={() => onSelect(cat.slug)}
                onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelect(cat.slug);
                    }
                }}
                onMouseMove={handleMouseMove}
                onMouseLeave={handleMouseLeave}
                style={{
                    transform: tilt.active
                        ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(-8px)`
                        : 'rotateX(0deg) rotateY(0deg) translateY(0px)',
                    transformStyle: 'preserve-3d',
                    transition: tilt.active
                        ? 'transform 120ms ease-out, box-shadow 300ms ease'
                        : 'transform 520ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 400ms ease',
                }}
                className="group relative rounded-[26px] p-2.5 bg-[#FFFDFB]/92 backdrop-blur-md border border-white/85 hover:border-[#6089C9]/70 shadow-[0_20px_44px_-16px_rgba(62,104,170,0.28),0_8px_20px_-10px_rgba(70,46,37,0.14)] hover:shadow-[0_32px_68px_-18px_rgba(62,104,170,0.42),0_14px_30px_-12px_rgba(70,46,37,0.24)] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6089C9] will-change-transform"
            >
                {/* INNER GALLERY FRAME */}
                <div className="relative h-[370px] sm:h-[400px] rounded-[18px] overflow-hidden bg-[#DCE8F6]">
                    {/* LIQUID RESIN SPECULAR GLARE */}
                    <div
                        className="pointer-events-none absolute inset-0 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                        style={{
                            background: `radial-gradient(circle 250px at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.44), rgba(96,137,201,0.14) 45%, transparent 72%)`,
                        }}
                    />

                    {/* CATEGORY IMAGE */}
                    {cat.image ? (
                        <img
                            src={cat.image}
                            alt={cat.name || 'Category Collection'}
                            loading="lazy"
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-1000 ease-out"
                        />
                    ) : (
                        <div className="w-full h-full bg-gradient-to-br from-[#6089C9]/45 via-[#DCE8F6] to-[#F7ECE6]" />
                    )}

                    {/* WARM DEEP COCOA GRADIENT OVERLAY (Crisp text contrast over any resin art) */}
                    <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/92 via-[#462E25]/36 to-[#3E68AA]/12 group-hover:from-[#462E25]/95 transition-colors duration-500" />

                    {/* TOP BAR: COLLECTION NUMBER & FLOATING ACTION ARROW */}
                    <div className="absolute top-3.5 left-3.5 right-3.5 z-10 flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[#462E25] text-[10px] font-black uppercase tracking-[0.2em] shadow-sm">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#6089C9]" />
                            {indexLabel}
                        </span>

                        <span className="w-9 h-9 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[#462E25] group-hover:bg-[#6089C9] group-hover:text-white group-hover:border-[#6089C9] flex items-center justify-center text-sm font-black shadow-sm transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                            ↗
                        </span>
                    </div>

                    {/* BOTTOM EDITORIAL CONTENT */}
                    <div className="absolute bottom-0 left-0 w-full p-5 sm:p-6 z-10 text-left space-y-2 transition-transform duration-500 group-hover:-translate-y-1.5">
                        <span className="inline-block text-[10px] font-extrabold text-[#C5DCFA] uppercase tracking-[0.26em]">
                            Vault Collection
                        </span>

                        <h3 className="text-xl sm:text-2xl font-black text-[#FFFDFB] tracking-tight leading-snug group-hover:text-[#F7ECE6] transition-colors">
                            {cat.name}
                        </h3>

                        {cat.description && (
                            <p className="text-xs text-[#F7ECE6]/82 line-clamp-2 font-medium leading-relaxed">
                                {cat.description}
                            </p>
                        )}

                        <div className="pt-2.5">
                            <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#FFFDFB]/18 group-hover:bg-[#6089C9] backdrop-blur-md border border-[#FFFDFB]/30 group-hover:border-[#6089C9] text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#FFFDFB] transition-all duration-300">
                                <span>Discover Collection</span>
                                <span className="transition-transform duration-300 group-hover:translate-x-1">
                                    &rarr;
                                </span>
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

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
        <section className="relative w-full bg-gradient-to-b from-[#A9C6EB] via-[#DCE9FA] via-55% to-[#F4EFEF] py-16 sm:py-24 overflow-hidden">
            {/* STANDALONE GPU CLOUD-DRIFT KEYFRAMES */}
            <style>{`
                @keyframes catCloudDriftA {
                    0%, 100% { transform: translate3d(-22px, 0px, 0) scale(1); }
                    50% { transform: translate3d(26px, -10px, 0) scale(1.05); }
                }
                @keyframes catCloudDriftB {
                    0%, 100% { transform: translate3d(24px, 0px, 0) scale(1.02); }
                    50% { transform: translate3d(-26px, 10px, 0) scale(0.98); }
                }
                .cat-cloud-a { animation: catCloudDriftA 20s ease-in-out infinite; }
                .cat-cloud-b { animation: catCloudDriftB 24s ease-in-out infinite; }
            `}</style>

            {/* VOLUMETRIC DRIFTING SKY CLOUDS */}
            <div className="pointer-events-none absolute -top-12 -left-24 w-[480px] h-[200px] rounded-full bg-[#FFFDFB]/65 blur-[58px] cat-cloud-a" />
            <div className="pointer-events-none absolute top-14 left-1/4 w-[320px] h-[140px] rounded-full bg-[#F7ECE6]/55 blur-[52px] cat-cloud-b" />
            <div className="pointer-events-none absolute top-6 -right-24 w-[520px] h-[220px] rounded-full bg-[#FFFDFB]/60 blur-[62px] cat-cloud-b" />

            {/* SOFT CLOUD MIST TRANSITION INTO PRODUCT SECTION */}
            <div className="pointer-events-none absolute -bottom-16 left-0 w-[55%] h-[190px] rounded-full bg-[#FFFDFB]/85 blur-[48px] cat-cloud-a" />
            <div className="pointer-events-none absolute -bottom-20 right-0 w-[55%] h-[200px] rounded-full bg-[#F7ECE6]/90 blur-[50px] cat-cloud-b" />
            <div className="pointer-events-none absolute bottom-0 inset-x-0 h-24 bg-gradient-to-t from-[#EEF4FB] via-[#EEF4FB]/70 to-transparent" />

            <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                {/* SECTION HEADING */}
                <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16 space-y-3">
                    <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#FFFDFB]/88 backdrop-blur-md border border-white shadow-[0_8px_22px_-10px_rgba(62,104,170,0.3)]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#6089C9]" />
                        <p className="text-[10px] font-extrabold text-[#3E68AA] uppercase tracking-[0.28em]">
                            Curated Vaults
                        </p>
                    </div>

                    <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-[#462E25] tracking-tight">
                        Explore by{' '}
                        <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#3E68AA] via-[#6089C9] to-[#462E25]">
                            Category
                        </span>
                    </h2>

                    <p className="text-sm text-[#462E25]/78 font-medium leading-relaxed max-w-xl mx-auto">
                        Handcrafted resin masterpieces categorized for your
                        exclusive interior aesthetics.
                    </p>
                </div>

                {/* CATEGORY GRID */}
                {loading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-7">
                        {[1, 2, 3, 4].map((n) => (
                            <div
                                key={n}
                                className="rounded-[26px] p-2.5 bg-[#FFFDFB]/85 backdrop-blur-md border border-white/80 shadow-sm animate-pulse"
                            >
                                <div className="h-[370px] sm:h-[400px] rounded-[18px] bg-[#D2E2F5]" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div
                        className={`grid gap-6 lg:gap-7 ${getGridColsClass(
                            categories.length
                        )}`}
                    >
                        {categories.map((cat, index) => (
                            <CategoryCard3D
                                key={cat._id}
                                cat={cat}
                                index={index}
                                onSelect={handleCategoryClick}
                            />
                        ))}
                    </div>
                )}
            </div>
        </section>
    );
};

export default CategoryShowcase;