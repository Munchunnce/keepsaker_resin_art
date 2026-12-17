import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import axiosInstance from '../../services/axiosInstance';

const CategoryCloudCluster = ({ className = '', scale = 1 }) => (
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
            rx: (0.5 - py) * 12,
            ry: (px - 0.5) * 14,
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
                perspective: '1350px',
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
                        ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(-10px)`
                        : 'rotateX(0deg) rotateY(0deg) translateY(0px)',
                    transformStyle: 'preserve-3d',
                    transition: tilt.active
                        ? 'transform 110ms ease-out'
                        : 'transform 560ms cubic-bezier(0.22, 1, 0.36, 1)',
                }}
                className="group relative cursor-pointer focus:outline-none will-change-transform rounded-[28px] focus-visible:ring-2 focus-visible:ring-[#FFFDFB]"
            >
                {/* LAYER 0: 3D FLOATING BACKPLATE */}
                <div
                    aria-hidden="true"
                    style={{
                        transform: tilt.active
                            ? 'translateZ(-28px) translateY(10px) scale(0.95)'
                            : 'translateZ(-16px) translateY(6px) scale(0.97)',
                        transition:
                            'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className="pointer-events-none absolute inset-1 rounded-[28px] bg-[#FFFDFB]/40 border border-white/75 backdrop-blur-md shadow-[0_24px_50px_-14px_rgba(12,35,82,0.52)]"
                />

                {/* LAYER 1: MAIN 3D FRAME */}
                <div className="relative rounded-[28px] p-2.5 bg-[#FFFDFB]/95 backdrop-blur-xl border border-white group-hover:border-[#6089C9]/80 shadow-[0_24px_52px_-16px_rgba(12,35,82,0.48),0_8px_20px_-10px_rgba(70,46,37,0.2)] group-hover:shadow-[0_36px_76px_-18px_rgba(12,35,82,0.62)] transition-all duration-500">
                    <div className="relative h-[380px] sm:h-[410px] rounded-[20px] overflow-hidden bg-[#DCE8F6]">
                        <div
                            className="pointer-events-none absolute inset-0 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                            style={{
                                background: `radial-gradient(circle 260px at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.52), rgba(96,137,201,0.16) 45%, transparent 72%)`,
                            }}
                        />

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

                        <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/94 via-[#462E25]/36 to-[#3E68AA]/10 group-hover:from-[#462E25]/96 transition-colors duration-500" />
                        <div className="pointer-events-none absolute inset-0 rounded-[20px] ring-1 ring-inset ring-white/25" />
                    </div>
                </div>

                {/* LAYER 2: 3D POP-OUT TOP BAR */}
                <div
                    style={{
                        transform: tilt.active
                            ? 'translateZ(38px)'
                            : 'translateZ(0px)',
                        transition:
                            'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className="pointer-events-none absolute top-6 left-6 right-6 z-20 flex items-center justify-between"
                >
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFDFB]/95 backdrop-blur-md border border-white text-[#462E25] text-[10px] font-black uppercase tracking-[0.2em] shadow-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#356EC4]" />
                        {indexLabel}
                    </span>

                    <span className="w-9 h-9 rounded-full bg-[#FFFDFB]/95 backdrop-blur-md border border-white text-[#462E25] group-hover:bg-[#356EC4] group-hover:text-white group-hover:border-[#356EC4] flex items-center justify-center text-sm font-black shadow-md transition-all duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                        ↗
                    </span>
                </div>

                {/* LAYER 3: 3D POP-OUT BOTTOM EDITORIAL CONTENT */}
                <div
                    style={{
                        transform: tilt.active
                            ? 'translateZ(46px) translateY(-4px)'
                            : 'translateZ(0px) translateY(0px)',
                        transition:
                            'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className="pointer-events-none absolute bottom-6 left-6 right-6 z-20 text-left space-y-2"
                >
                    <span className="inline-block text-[10px] font-extrabold uppercase tracking-[0.26em] text-[#C5DCFA]">
                        Vault Collection
                    </span>

                    <h3 className="text-xl sm:text-2xl font-black text-[#FFFDFB] group-hover:text-[#F7ECE6] tracking-tight leading-snug drop-shadow-[0_3px_10px_rgba(0,0,0,0.45)] transition-colors">
                        {cat.name}
                    </h3>

                    {cat.description && (
                        <p className="text-xs text-[#F7ECE6]/88 line-clamp-2 font-medium leading-relaxed">
                            {cat.description}
                        </p>
                    )}

                    <div className="pt-2">
                        <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#FFFDFB]/22 group-hover:bg-[#356EC4] backdrop-blur-md border border-[#FFFDFB]/45 group-hover:border-[#356EC4] text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#FFFDFB] shadow-lg transition-all duration-300">
                            <span>Discover Collection</span>
                            <span className="transition-transform duration-300 group-hover:translate-x-1">
                                &rarr;
                            </span>
                        </span>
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
    const location = useLocation();

    const isStandalonePage = location.pathname !== '/';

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

    if (!loading && categories.length === 0) return null;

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
        <section
            className={`relative w-full py-16 sm:py-24 ${
                isStandalonePage
                    ? 'min-h-screen overflow-hidden bg-[#2C64BC] text-[#FFFDFB]'
                    : 'bg-transparent'
            }`}
        >
            <style>{`
                @keyframes catCloudGlideLeft {
                    0% { transform: translate3d(0%, 0, 0); }
                    100% { transform: translate3d(-50%, 0, 0); }
                }
                @keyframes catCloudGlideRight {
                    0% { transform: translate3d(-50%, 0, 0); }
                    100% { transform: translate3d(0%, 0, 0); }
                }
                .cat-cloud-band-slow { animation: catCloudGlideLeft 52s linear infinite; }
                .cat-cloud-band-mid { animation: catCloudGlideRight 38s linear infinite; }
                .cat-cloud-band-fast { animation: catCloudGlideLeft 28s linear infinite; }

                .cat-text-3d-sky {
                    color: #FFFDFB;
                    text-shadow:
                        0 1px 0 #DCE9FA,
                        0 2px 0 #A8C6F0,
                        0 3px 0 #6D9BDF,
                        0 4px 0 #3767B4,
                        0 5px 0 #214789,
                        0 14px 28px rgba(10, 29, 68, 0.62);
                }
                .cat-text-3d-sky-accent {
                    color: #F7ECE6;
                    text-shadow:
                        0 1px 0 #E7D2C6,
                        0 2px 0 #C59F8B,
                        0 3px 0 #8F644F,
                        0 4px 0 #5C3D30,
                        0 12px 24px rgba(24, 18, 36, 0.58);
                }
            `}</style>

            {isStandalonePage && (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] via-50% to-[#508AD9]"
                >
                    <div className="absolute -top-24 left-1/3 w-[600px] h-[320px] rounded-full bg-[#B9D8FF]/28 blur-[110px]" />

                    <div className="absolute inset-x-0 top-[4%] h-52 flex w-[200%] will-change-transform cat-cloud-band-slow">
                        {[0, 1].map((panel) => (
                            <div
                                key={panel}
                                className="relative w-1/2 h-full shrink-0"
                            >
                                <CategoryCloudCluster
                                    className="absolute top-8 left-[5%]"
                                    scale={1.15}
                                />
                                <CategoryCloudCluster
                                    className="absolute top-20 left-[42%]"
                                    scale={0.9}
                                />
                                <CategoryCloudCluster
                                    className="absolute top-6 left-[74%]"
                                    scale={1.1}
                                />
                            </div>
                        ))}
                    </div>

                    <div className="absolute inset-x-0 top-[42%] h-56 flex w-[200%] will-change-transform cat-cloud-band-mid">
                        {[0, 1].map((panel) => (
                            <div
                                key={panel}
                                className="relative w-1/2 h-full shrink-0"
                            >
                                <CategoryCloudCluster
                                    className="absolute top-10 left-[10%]"
                                    scale={1.2}
                                />
                                <CategoryCloudCluster
                                    className="absolute top-24 left-[50%]"
                                    scale={1.0}
                                />
                                <CategoryCloudCluster
                                    className="absolute top-8 left-[80%]"
                                    scale={1.15}
                                />
                            </div>
                        ))}
                    </div>

                    <div className="absolute inset-x-0 bottom-[4%] h-52 flex w-[200%] will-change-transform cat-cloud-band-fast">
                        {[0, 1].map((panel) => (
                            <div
                                key={panel}
                                className="relative w-1/2 h-full shrink-0"
                            >
                                <CategoryCloudCluster
                                    className="absolute top-10 left-[6%]"
                                    scale={1.25}
                                />
                                <CategoryCloudCluster
                                    className="absolute top-8 left-[46%]"
                                    scale={1.05}
                                />
                                <CategoryCloudCluster
                                    className="absolute top-14 left-[76%]"
                                    scale={1.2}
                                />
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
                <div className="text-center max-w-2xl mx-auto mb-12 sm:mb-16 space-y-3.5">
                    <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white shadow-md">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#356EC4]" />
                        <p className="text-[10px] font-extrabold uppercase tracking-[0.28em] text-[#462E25]">
                            Curated Vaults
                        </p>
                    </div>

                    <h2 className="text-3xl sm:text-4xl md:text-5xl font-black tracking-tight leading-tight">
                        <span className="cat-text-3d-sky">Explore by </span>
                        <span className="cat-text-3d-sky-accent">Category</span>
                    </h2>

                    <p className="text-sm sm:text-base font-semibold leading-relaxed max-w-xl mx-auto text-[#FFFDFB] drop-shadow-[0_2px_10px_rgba(12,35,82,0.78)]">
                        Handcrafted resin masterpieces categorized for your
                        exclusive interior aesthetics.
                    </p>
                </div>

                {loading ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-8">
                        {[1, 2, 3, 4].map((n) => (
                            <div
                                key={n}
                                className="rounded-[28px] p-2.5 bg-[#FFFDFB]/88 border border-white shadow-sm animate-pulse"
                            >
                                <div className="h-[380px] sm:h-[410px] rounded-[20px] bg-[#D2E2F5]" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div
                        className={`grid gap-7 lg:gap-8 ${getGridColsClass(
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