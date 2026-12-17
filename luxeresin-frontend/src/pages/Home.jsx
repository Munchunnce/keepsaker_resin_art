import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchProducts } from "../features/products/productSlice";
import { useNavigate } from "react-router-dom";
import CategoryShowcase from "../components/categoryShowcase/CategoryShowcase";
import HomeProductsSection from "../components/products/HomeProductsSection";

// SCULPTED 3D CLOUD PUFF CLUSTER
const CloudCluster = ({ className = "", scale = 1 }) => (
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

const Home = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { items = [] } = useSelector((state) => state.products);

  const [heroTilt, setHeroTilt] = useState({ rx: 0, ry: 0 });
  const [activeSlide, setActiveSlide] = useState(0);
  const [exitingCard, setExitingCard] = useState(null);
  const [isHeroPaused, setIsHeroPaused] = useState(false);

  const exitTimerRef = useRef(null);
  const touchStartXRef = useRef(null);
  const didSwipeRef = useRef(false);

  useEffect(() => {
    dispatch(fetchProducts());
  }, [dispatch]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  const featuredItems = Array.isArray(items) ? items : [];
  const totalSlides = featuredItems.length;
  const safeSlideIndex = totalSlides > 0 ? activeSlide % totalSlides : 0;

  const triggerCardToss = (targetIndex, direction = "right") => {
    if (totalSlides <= 1) return;
    const normalizedTarget =
      ((targetIndex % totalSlides) + totalSlides) % totalSlides;
    if (normalizedTarget === safeSlideIndex) return;

    if (exitTimerRef.current) clearTimeout(exitTimerRef.current);

    setExitingCard({
      index: safeSlideIndex,
      direction,
      token: Date.now(),
    });
    setActiveSlide(normalizedTarget);

    exitTimerRef.current = setTimeout(() => {
      setExitingCard(null);
    }, 600);
  };

  useEffect(() => {
    if (totalSlides <= 1 || isHeroPaused) return;
    const timer = setTimeout(() => {
      const nextIdx = (safeSlideIndex + 1) % totalSlides;
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);

      setExitingCard({
        index: safeSlideIndex,
        direction: "right",
        token: Date.now(),
      });
      setActiveSlide(nextIdx);

      exitTimerRef.current = setTimeout(() => {
        setExitingCard(null);
      }, 600);
    }, 3600);

    return () => clearTimeout(timer);
  }, [safeSlideIndex, totalSlides, isHeroPaused]);

  const handleScrollToProducts = (e) => {
    e.preventDefault();
    document
      .getElementById("products-section")
      ?.scrollIntoView({ behavior: "smooth" });
  };

  const handleHeroMouseMove = (e) => {
    if (window.innerWidth < 1024) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setHeroTilt({ rx: -y * 10, ry: x * 12 });
  };

  const handleHeroMouseLeave = () => {
    setHeroTilt({ rx: 0, ry: 0 });
  };

  const handlePrevSlide = (e) => {
    e.stopPropagation();
    triggerCardToss(safeSlideIndex - 1, "left");
  };

  const handleNextSlide = (e) => {
    e.stopPropagation();
    triggerCardToss(safeSlideIndex + 1, "right");
  };

  const handleTouchStart = (e) => {
    touchStartXRef.current = e.touches[0].clientX;
    didSwipeRef.current = false;
    setIsHeroPaused(true);
  };

  const handleTouchEnd = (e) => {
    if (touchStartXRef.current !== null && totalSlides > 1) {
      const deltaX = e.changedTouches[0].clientX - touchStartXRef.current;
      if (Math.abs(deltaX) > 40) {
        didSwipeRef.current = true;
        if (deltaX < 0) {
          triggerCardToss(safeSlideIndex + 1, "left");
        } else {
          triggerCardToss(safeSlideIndex - 1, "right");
        }
      }
    }
    touchStartXRef.current = null;
    setIsHeroPaused(false);
  };

  const featuredArtifact = featuredItems[safeSlideIndex] || null;
  const fallbackHeroImage =
    "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=1600&auto=format&fit=crop";
  const featuredPrice =
    featuredArtifact &&
    featuredArtifact.discountPrice > 0 &&
    featuredArtifact.discountPrice < featuredArtifact.basePrice
      ? featuredArtifact.discountPrice
      : featuredArtifact?.basePrice;

  const deckCards = [];
  if (totalSlides > 0) {
    const visibleDepths = Math.min(3, totalSlides);
    for (let depth = visibleDepths - 1; depth >= 0; depth--) {
      const idx = (safeSlideIndex + depth) % totalSlides;
      if (exitingCard && exitingCard.index === idx) continue;
      deckCards.push({
        item: featuredItems[idx],
        idx,
        depth,
      });
    }
  }

  const exitingArtifact =
    exitingCard !== null ? featuredItems[exitingCard.index] || null : null;

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#2C64BC] text-[#FFFDFB] selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
      <style>{`
        @keyframes resinFloatSlow {
          0%, 100% { transform: translate3d(0, 0px, 0) scale(1); }
          50% { transform: translate3d(0, -14px, 0) scale(1.03); }
        }
        @keyframes resinFloatReverse {
          0%, 100% { transform: translate3d(0, 0px, 0); }
          50% { transform: translate3d(0, 12px, 0); }
        }
        @keyframes cloudGlideLeft {
          0% { transform: translate3d(0%, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes cloudGlideRight {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0%, 0, 0); }
        }
        @keyframes cardFlyOutRight {
          0% { transform: translate3d(0px, 0px, 24px) rotate(0deg) scale(1); opacity: 1; }
          35% { transform: translate3d(42%, -18px, 36px) rotate(10deg) scale(0.98); opacity: 0.92; }
          100% { transform: translate3d(130%, -34px, 44px) rotate(22deg) scale(0.84); opacity: 0; }
        }
        @keyframes cardFlyOutLeft {
          0% { transform: translate3d(0px, 0px, 24px) rotate(0deg) scale(1); opacity: 1; }
          35% { transform: translate3d(-42%, -18px, 36px) rotate(-10deg) scale(0.98); opacity: 0.92; }
          100% { transform: translate3d(-130%, -34px, 44px) rotate(-22deg) scale(0.84); opacity: 0; }
        }
        @keyframes resinMarquee {
          0% { transform: translateX(0%); }
          100% { transform: translateX(-50%); }
        }
        @keyframes sheenSweep {
          0% { transform: translateX(-140%) skewX(-20deg); }
          100% { transform: translateX(240%) skewX(-20deg); }
        }
        .animate-resin-float { animation: resinFloatSlow 7s ease-in-out infinite; }
        .animate-resin-float-rev { animation: resinFloatReverse 6s ease-in-out infinite; }
        .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
        .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
        .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }
        .animate-card-fly-right { animation: cardFlyOutRight 580ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .animate-card-fly-left { animation: cardFlyOutLeft 580ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
        .animate-resin-marquee { animation: resinMarquee 28s linear infinite; }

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
        <div className="absolute -top-24 left-1/3 w-[600px] h-[320px] rounded-full bg-[#B9D8FF]/28 blur-[110px]" />

        <div className="absolute inset-x-0 top-[3%] h-52 flex w-[200%] will-change-transform animate-cloud-band-slow">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-8 left-[4%]" scale={1.15} />
              <CloudCluster className="absolute top-20 left-[38%]" scale={0.85} />
              <CloudCluster className="absolute top-6 left-[72%]" scale={1.1} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[21%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
              <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
              <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[44%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-10 left-[6%]" scale={1.25} />
              <CloudCluster className="absolute top-24 left-[44%]" scale={0.95} />
              <CloudCluster className="absolute top-8 left-[76%]" scale={1.15} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[68%] h-56 flex w-[200%] will-change-transform animate-cloud-band-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-10 left-[12%]" scale={1.15} />
              <CloudCluster className="absolute top-20 left-[50%]" scale={1.25} />
              <CloudCluster className="absolute top-6 left-[82%]" scale={0.9} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 bottom-[3%] h-48 flex w-[200%] will-change-transform animate-cloud-band-slow">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-10 left-[5%]" scale={1.3} />
              <CloudCluster className="absolute top-6 left-[42%]" scale={1.1} />
              <CloudCluster className="absolute top-14 left-[75%]" scale={1.2} />
            </div>
          ))}
        </div>
      </div>

      {/* FOREGROUND PAGE SECTIONS */}
      <div className="relative z-10 pb-24">
        <section
          onMouseMove={handleHeroMouseMove}
          onMouseLeave={handleHeroMouseLeave}
          className="relative min-h-[84vh] flex items-center"
        >
          <div className="relative z-10 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
              {/* LEFT EDITORIAL CONTENT */}
              <div className="lg:col-span-7 text-center lg:text-left space-y-6">
                <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
                  </span>
                  <span className="text-[11px] uppercase font-extrabold tracking-[0.24em] text-[#462E25]">
                    Hand-Poured Luxury Resin Studio
                  </span>
                </div>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl xl:text-[66px] font-black tracking-tight leading-[1.08]">
                  <span className="text-3d-sky">Sculpted Waves, </span>
                  <span className="text-3d-sky-accent inline-block">
                    Poured in Glass
                  </span>
                </h1>

                <p className="text-base sm:text-lg max-w-xl mx-auto lg:mx-0 font-semibold leading-relaxed text-[#FFFDFB] drop-shadow-[0_2px_12px_rgba(12,35,82,0.72)]">
                  Heirloom resin wall clocks, coastal platters, and bespoke decor
                  crafted in crystal-clear layers—designed to turn everyday spaces
                  into serene art galleries.
                </p>

                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4">
                  <a
                    href="#products-section"
                    onClick={handleScrollToProducts}
                    className="btn-sheen relative overflow-hidden w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-full bg-[#462E25] text-[#F7ECE6] font-extrabold uppercase tracking-[0.18em] text-xs shadow-[0_18px_36px_-10px_rgba(16,32,68,0.65)] hover:bg-[#35221B] hover:-translate-y-0.5 transition-all duration-300"
                  >
                    <span>Explore Collection</span>
                    <span className="text-sm">↓</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => navigate("/custom-art")}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-4 rounded-full bg-[#FFFDFB]/92 backdrop-blur-xl border border-white text-[#462E25] font-extrabold uppercase tracking-[0.16em] text-xs hover:bg-[#FFFDFB] hover:text-[#2B5CA8] shadow-[0_14px_30px_-10px_rgba(16,42,92,0.45)] hover:-translate-y-0.5 transition-all duration-300 cursor-pointer"
                  >
                    <span>✦ Commission Bespoke</span>
                  </button>
                </div>

                <div className="pt-4 max-w-lg mx-auto lg:mx-0">
                  <div className="grid grid-cols-3 gap-4 px-5 py-4 rounded-2xl bg-[#FFFDFB]/88 backdrop-blur-xl border border-white shadow-[0_16px_36px_-14px_rgba(16,42,92,0.42)]">
                    <div>
                      <p className="text-lg sm:text-xl font-black text-[#462E25]">
                        100%
                      </p>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider mt-0.5 text-[#462E25]/70">
                        Hand-Poured
                      </p>
                    </div>
                    <div className="border-x border-[#462E25]/12 px-2">
                      <p className="text-lg sm:text-xl font-black text-[#2B5CA8]">
                        UV-Lock
                      </p>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider mt-0.5 text-[#462E25]/70">
                        Mirror Gloss
                      </p>
                    </div>
                    <div>
                      <p className="text-lg sm:text-xl font-black text-[#462E25]">
                        Insured
                      </p>
                      <p className="text-[10px] font-extrabold uppercase tracking-wider mt-0.5 text-[#462E25]/70">
                        Pan-India Ship
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT: 3D STACKED CARD DECK */}
              <div
                className="lg:col-span-5 flex justify-center pl-4 pr-8 sm:px-8 py-6"
                style={{ perspective: "1400px" }}
              >
                <div
                  onMouseEnter={() => setIsHeroPaused(true)}
                  onMouseLeave={() => setIsHeroPaused(false)}
                  onTouchStart={handleTouchStart}
                  onTouchEnd={handleTouchEnd}
                  onClick={() => {
                    if (didSwipeRef.current) {
                      didSwipeRef.current = false;
                      return;
                    }
                    if (featuredArtifact) {
                      navigate(`/product/${featuredArtifact.slug}`);
                    } else {
                      document
                        .getElementById("products-section")
                        ?.scrollIntoView({ behavior: "smooth" });
                    }
                  }}
                  style={{
                    transform: `rotateX(${heroTilt.rx}deg) rotateY(${heroTilt.ry}deg)`,
                    transformStyle: "preserve-3d",
                    transition: "transform 220ms ease-out",
                  }}
                  className="relative w-full max-w-[340px] sm:max-w-[385px] aspect-[4/5] cursor-pointer group select-none"
                >
                  {totalSlides > 0 ? (
                    deckCards.map(({ item, depth }) => {
                      const isFront = depth === 0;
                      const depthStyles =
                        depth === 0
                          ? {
                              transform:
                                "translate3d(0px, 0px, 12px) rotate(0deg) scale(1)",
                              opacity: 1,
                              zIndex: 20,
                            }
                          : depth === 1
                          ? {
                              transform:
                                "translate3d(16px, 10px, -16px) rotate(4deg) scale(0.94)",
                              opacity: 0.88,
                              zIndex: 12,
                            }
                          : {
                              transform:
                                "translate3d(30px, 20px, -42px) rotate(7.5deg) scale(0.88)",
                              opacity: 0.65,
                              zIndex: 6,
                            };

                      return (
                        <div
                          key={item._id || item.slug}
                          style={{
                            ...depthStyles,
                            transition:
                              "transform 540ms cubic-bezier(0.22, 1, 0.36, 1), opacity 460ms ease, box-shadow 400ms ease",
                          }}
                          className={`absolute inset-0 rounded-[28px] p-3 border border-white will-change-transform ${
                            isFront
                              ? "bg-[#FFFDFB]/95 shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.24)]"
                              : "bg-[#FFFDFB]/92 shadow-[0_20px_40px_-16px_rgba(12,35,82,0.35)] pointer-events-none"
                          }`}
                        >
                          <div className="relative w-full h-full rounded-[20px] overflow-hidden bg-[#E5EFFA]">
                            <img
                              src={item.images?.[0] || fallbackHeroImage}
                              alt={item.name || "Signature Resin Masterpiece"}
                              loading={isFront ? "eager" : "lazy"}
                              className={`w-full h-full object-cover transition-transform duration-700 ${
                                isFront ? "group-hover:scale-105" : "scale-100"
                              }`}
                            />

                            <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#462E25]/82 via-[#462E25]/15 to-transparent" />

                            {isFront && (
                              <div className="absolute top-4 left-4 right-4 z-10 flex items-center justify-between gap-2 pointer-events-none">
                                <div className="px-3 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[#462E25] text-[10px] font-black uppercase tracking-[0.18em] shadow-sm">
                                  ✦ Gallery Spotlight
                                </div>

                                {totalSlides > 1 && (
                                  <span className="px-2.5 py-1 rounded-full bg-[#462E25]/75 backdrop-blur-md border border-white/25 text-[#F7ECE6] text-[10px] font-extrabold tracking-widest">
                                    {String(safeSlideIndex + 1).padStart(2, "0")} /{" "}
                                    {String(totalSlides).padStart(2, "0")}
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="absolute bottom-11 sm:bottom-12 left-4 right-4 z-10 text-[#FFFDFB] pointer-events-none">
                              <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#DCE9FA]">
                                {item?.inStock === false
                                  ? "Sold Out Edition"
                                  : "Signature Edition • Tap to View"}
                              </p>
                              <h3 className="text-lg font-extrabold leading-snug truncate mt-0.5">
                                {item?.name || "Azure Coastal Resin Edition"}
                              </h3>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div
                      style={{ transform: "translate3d(0px, 0px, 12px)" }}
                      className="absolute inset-0 z-20 rounded-[28px] p-3 bg-[#FFFDFB]/95 border border-white shadow-2xl"
                    >
                      <div className="relative w-full h-full rounded-[20px] overflow-hidden bg-[#E5EFFA]">
                        <img
                          src={fallbackHeroImage}
                          alt="Signature Resin Masterpiece"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent" />
                      </div>
                    </div>
                  )}

                  {exitingCard && exitingArtifact && (
                    <div
                      key={`exit-${exitingCard.token}`}
                      className={`pointer-events-none absolute inset-0 z-[25] rounded-[28px] p-3 bg-[#FFFDFB]/95 border border-white shadow-2xl will-change-transform ${
                        exitingCard.direction === "left"
                          ? "animate-card-fly-left"
                          : "animate-card-fly-right"
                      }`}
                    >
                      <div className="relative w-full h-full rounded-[20px] overflow-hidden bg-[#E5EFFA]">
                        <img
                          src={exitingArtifact.images?.[0] || fallbackHeroImage}
                          alt={exitingArtifact.name || "Resin Artwork"}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent" />
                      </div>
                    </div>
                  )}

                  {totalSlides > 1 && (
                    <div
                      style={{ transform: "translateZ(36px)" }}
                      className="pointer-events-none absolute inset-3 z-[28]"
                    >
                      <button
                        type="button"
                        onClick={handlePrevSlide}
                        aria-label="Previous artifact"
                        className="pointer-events-auto absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#FFFDFB]/88 hover:bg-[#FFFDFB] text-[#462E25] hover:text-[#3E68AA] border border-white shadow-md backdrop-blur-md flex items-center justify-center text-lg font-black transition-all duration-200 active:scale-90 cursor-pointer"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        onClick={handleNextSlide}
                        aria-label="Next artifact"
                        className="pointer-events-auto absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#FFFDFB]/88 hover:bg-[#FFFDFB] text-[#462E25] hover:text-[#3E68AA] border border-white shadow-md backdrop-blur-md flex items-center justify-center text-lg font-black transition-all duration-200 active:scale-90 cursor-pointer"
                      >
                        ›
                      </button>

                      <div className="pointer-events-auto absolute bottom-4 left-4 right-4 flex items-center gap-1.5">
                        {totalSlides <= 8 ? (
                          featuredItems.map((item, idx) => (
                            <button
                              key={item._id || idx}
                              type="button"
                              aria-label={`View ${item.name || `card ${idx + 1}`}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerCardToss(
                                  idx,
                                  idx > safeSlideIndex ? "right" : "left"
                                );
                              }}
                              className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                                idx === safeSlideIndex
                                  ? "w-6 bg-[#FFFDFB] shadow-[0_0_8px_rgba(255,255,255,0.85)]"
                                  : "w-1.5 bg-white/40 hover:bg-white/80"
                              }`}
                            />
                          ))
                        ) : (
                          <div className="w-full h-1 rounded-full bg-white/25 overflow-hidden">
                            <div
                              className="h-full bg-[#FFFDFB] rounded-full transition-all duration-500"
                              style={{
                                width: `${((safeSlideIndex + 1) / totalSlides) * 100}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {featuredPrice > 0 && (
                    <div
                      style={{ transform: "translateZ(58px)" }}
                      className="pointer-events-none absolute -bottom-5 -left-2 sm:-bottom-6 sm:-left-6 z-30"
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 px-4 py-2.5 sm:px-5 sm:py-3.5 rounded-2xl bg-[#FFFDFB]/95 backdrop-blur-xl border border-white shadow-[0_20px_40px_-12px_rgba(12,35,82,0.45)] animate-resin-float">
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#6089C9]/15 text-[#356EC4] flex items-center justify-center font-black text-sm">
                          ✦
                        </div>
                        <div>
                          <p className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-[#462E25]/60">
                            Collector Price
                          </p>
                          <p className="text-sm sm:text-base font-black text-[#462E25]">
                            ₹{Number(featuredPrice).toLocaleString("en-IN")}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  <div
                    style={{ transform: "translateZ(52px)" }}
                    className="pointer-events-none absolute -top-3.5 -right-2 sm:-top-4 sm:-right-4 z-30"
                  >
                    <div className="flex items-center gap-2 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-full bg-[#462E25] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] shadow-[0_16px_30px_-8px_rgba(16,32,68,0.55)] animate-resin-float-rev">
                      <span className="w-2 h-2 rounded-full bg-[#8CB1E8]" />
                      Limited Batch
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* LUXURY ARTISAN MARQUEE RIBBON */}
        <div className="py-3.5 overflow-hidden bg-[#462E25]/95 text-[#F7ECE6] border-y border-white/25 shadow-lg backdrop-blur-md">
          <div className="flex w-max animate-resin-marquee">
            {[...Array(2)].map((_, copyIdx) => (
              <div
                key={copyIdx}
                className="flex items-center gap-10 px-5 text-[11px] font-extrabold uppercase tracking-[0.26em] whitespace-nowrap"
              >
                <span className="text-[#9EC0F0]">✦</span>
                <span>Handcrafted One-of-a-Kind Resin Art</span>
                <span className="text-[#9EC0F0]">✦</span>
                <span>Crystal Clear UV-Resistant Gloss</span>
                <span className="text-[#9EC0F0]">✦</span>
                <span>Complimentary Insured Shipping Above ₹5,000</span>
                <span className="text-[#9EC0F0]">✦</span>
                <span>LuxeResin Pay 1-Tap Checkout</span>
              </div>
            ))}
          </div>
        </div>

        <CategoryShowcase />
        <HomeProductsSection />
      </div>
    </div>
  );
};

export default Home;