import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchProducts } from "../features/products/productSlice";
import { useNavigate } from "react-router-dom";
import CategoryShowcase from "../components/categoryShowcase/CategoryShowcase";
import HomeProductsSection from "../components/products/HomeProductsSection";

const Home = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { items = [] } = useSelector((state) => state.products);

  // Interactive 3D Hero Stage Tilt + Stacked Card Deck Fly-Out State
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

  // Cleanup exit animation timer on unmount
  useEffect(() => {
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  const featuredItems = Array.isArray(items) ? items : [];
  const totalSlides = featuredItems.length;
  const safeSlideIndex = totalSlides > 0 ? activeSlide % totalSlides : 0;

  // Trigger physical card fly-out transition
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

  // Auto-toss top card every 3.6s (pauses on hover/touch)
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

  // Build visible stacked deck (Front + up to 2 peeking cards behind)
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
    <div className="relative isolate min-h-screen bg-[#6C98D7] text-[#462E25] overflow-x-clip selection:bg-[#FFFDFB]/40 selection:text-[#462E25]">
      {/* INLINE GPU-ACCELERATED CONTINUOUS SKY, MOVING CLOUDS & 3D DECK KEYFRAMES */}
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
          0% {
            transform: translate3d(0px, 0px, 24px) rotate(0deg) scale(1);
            opacity: 1;
          }
          35% {
            transform: translate3d(42%, -18px, 36px) rotate(10deg) scale(0.98);
            opacity: 0.92;
          }
          100% {
            transform: translate3d(130%, -34px, 44px) rotate(22deg) scale(0.84);
            opacity: 0;
          }
        }
        @keyframes cardFlyOutLeft {
          0% {
            transform: translate3d(0px, 0px, 24px) rotate(0deg) scale(1);
            opacity: 1;
          }
          35% {
            transform: translate3d(-42%, -18px, 36px) rotate(-10deg) scale(0.98);
            opacity: 0.92;
          }
          100% {
            transform: translate3d(-130%, -34px, 44px) rotate(-22deg) scale(0.84);
            opacity: 0;
          }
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
        .animate-cloud-band-slow { animation: cloudGlideLeft 68s linear infinite; }
        .animate-cloud-band-mid { animation: cloudGlideRight 50s linear infinite; }
        .animate-cloud-band-fast { animation: cloudGlideLeft 36s linear infinite; }
        .animate-card-fly-right {
          animation: cardFlyOutRight 580ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .animate-card-fly-left {
          animation: cardFlyOutLeft 580ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .animate-resin-marquee { animation: resinMarquee 28s linear infinite; }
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

      {/* ================================================================ */}
      {/* UNIFIED FULL-PAGE SKY BLUE & CONTINUOUSLY MOVING CLOUDS BACKDROP */}
      {/* (Sticky stays pinned across entire Home page, never overlaps Footer) */}
      {/* ================================================================ */}
      <div
        aria-hidden="true"
        className="pointer-events-none sticky top-0 left-0 w-full h-[100vh] -mb-[100vh] z-0 overflow-hidden bg-gradient-to-b from-[#4F7BC1] via-[#6B97D6] via-55% to-[#92B7E8]"
      >
        {/* SOFT SUNLIT UPPER SKY GLOW */}
        <div className="absolute -top-28 left-1/4 w-[620px] h-[340px] rounded-full bg-[#FFFDFB]/30 blur-[110px]" />

        {/* CLOUD BAND 1: HIGH-ALTITUDE WISPY CLOUDS (Slow Continuous Glide) */}
        <div className="absolute inset-0 flex w-[200%] will-change-transform animate-cloud-band-slow">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <div className="absolute top-[6%] left-[4%] w-[420px] h-[145px] rounded-full bg-[#FFFDFB]/42 blur-[52px]" />
              <div className="absolute top-[11%] left-[12%] w-[260px] h-[110px] rounded-full bg-[#F7ECE6]/48 blur-[44px]" />
              <div className="absolute top-[18%] left-[52%] w-[480px] h-[165px] rounded-full bg-[#FFFDFB]/38 blur-[58px]" />
              <div className="absolute top-[14%] left-[60%] w-[290px] h-[120px] rounded-full bg-[#F7ECE6]/40 blur-[48px]" />
            </div>
          ))}
        </div>

        {/* CLOUD BAND 2: MID-SKY FLUFFY CLOUDS (Reverse Gentle Drift) */}
        <div className="absolute inset-0 flex w-[200%] will-change-transform animate-cloud-band-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <div className="absolute top-[40%] left-[8%] w-[460px] h-[180px] rounded-full bg-[#FFFDFB]/36 blur-[60px]" />
              <div className="absolute top-[46%] left-[18%] w-[300px] h-[130px] rounded-full bg-[#F7ECE6]/40 blur-[48px]" />
              <div className="absolute top-[36%] left-[62%] w-[430px] h-[170px] rounded-full bg-[#FFFDFB]/42 blur-[55px]" />
              <div className="absolute top-[43%] left-[72%] w-[260px] h-[115px] rounded-full bg-[#FFFDFB]/46 blur-[42px]" />
            </div>
          ))}
        </div>

        {/* CLOUD BAND 3: LOWER HORIZON SOFT CLOUD MIST (Steady Glide) */}
        <div className="absolute inset-0 flex w-[200%] will-change-transform animate-cloud-band-fast">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <div className="absolute bottom-[4%] left-[2%] w-[520px] h-[200px] rounded-full bg-[#FFFDFB]/48 blur-[58px]" />
              <div className="absolute bottom-[10%] left-[26%] w-[380px] h-[160px] rounded-full bg-[#F7ECE6]/52 blur-[52px]" />
              <div className="absolute bottom-[2%] left-[56%] w-[540px] h-[210px] rounded-full bg-[#FFFDFB]/46 blur-[60px]" />
              <div className="absolute bottom-[12%] left-[76%] w-[320px] h-[145px] rounded-full bg-[#F7ECE6]/44 blur-[48px]" />
            </div>
          ))}
        </div>
      </div>

      {/* ================================================================ */}
      {/* ALL FOREGROUND PAGE SECTIONS (Floating smoothly over moving sky) */}
      {/* ================================================================ */}
      <div className="relative z-10 pb-24">
        {/* HERO SECTION (Transparent so unified sky & clouds flow freely) */}
        <section
          onMouseMove={handleHeroMouseMove}
          onMouseLeave={handleHeroMouseLeave}
          className="relative min-h-[84vh] flex items-center"
        >
          <div className="relative z-10 max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-center">
              {/* LEFT EDITORIAL CONTENT */}
              <div className="lg:col-span-7 text-center lg:text-left space-y-6">
                {/* Frosted Cloud Studio Pill */}
                <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/88 border border-white/85 backdrop-blur-xl shadow-[0_10px_28px_-10px_rgba(70,46,37,0.22)]">
                  <span className="relative flex h-2.5 w-2.5">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#6089C9] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#6089C9]" />
                  </span>
                  <span className="text-[11px] text-[#462E25] uppercase font-extrabold tracking-[0.24em]">
                    Hand-Poured Luxury Resin Studio
                  </span>
                </div>

                {/* Hero Display Typography */}
                <h1 className="text-4xl sm:text-5xl lg:text-6xl xl:text-[66px] font-black tracking-tight leading-[1.06] text-[#FFFDFB] drop-shadow-[0_6px_24px_rgba(45,76,128,0.35)]">
                  Sculpted Waves,{" "}
                  <span className="relative inline-block text-[#F7ECE6]">
                    Poured in Glass
                  </span>
                </h1>

                <p className="text-base sm:text-lg text-[#FFFDFB]/94 max-w-xl mx-auto lg:mx-0 font-medium leading-relaxed drop-shadow-[0_2px_10px_rgba(45,76,128,0.25)]">
                  Heirloom resin wall clocks, coastal platters, and bespoke decor
                  crafted in crystal-clear layers—designed to turn everyday spaces
                  into serene art galleries.
                </p>

                {/* DUAL LUXURY CTAs */}
                <div className="pt-2 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4">
                  <a
                    href="#products-section"
                    onClick={handleScrollToProducts}
                    className="btn-sheen relative overflow-hidden w-full sm:w-auto inline-flex items-center justify-center gap-2.5 px-8 py-4 rounded-full bg-[#462E25] text-[#F7ECE6] font-extrabold uppercase tracking-[0.18em] text-xs shadow-[0_18px_36px_-10px_rgba(70,46,37,0.55)] hover:bg-[#35221B] hover:-translate-y-0.5 transition-all duration-300"
                  >
                    <span>Explore Collection</span>
                    <span className="text-sm">↓</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => navigate("/custom-art")}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-4 rounded-full bg-[#FFFDFB]/88 backdrop-blur-xl border border-white text-[#462E25] font-extrabold uppercase tracking-[0.16em] text-xs hover:bg-[#FFFDFB] hover:text-[#3E68AA] shadow-[0_12px_28px_-10px_rgba(45,76,128,0.25)] hover:-translate-y-0.5 transition-all duration-300 cursor-pointer"
                  >
                    <span>✦ Commission Bespoke</span>
                  </button>
                </div>

                {/* FROSTED CLOUD TRUST METRICS BAR */}
                <div className="pt-4 max-w-lg mx-auto lg:mx-0">
                  <div className="grid grid-cols-3 gap-4 px-5 py-4 rounded-2xl bg-[#FFFDFB]/78 backdrop-blur-xl border border-white/85 shadow-[0_12px_32px_-14px_rgba(70,46,37,0.18)]">
                    <div>
                      <p className="text-lg sm:text-xl font-black text-[#462E25]">
                        100%
                      </p>
                      <p className="text-[10px] font-extrabold text-[#462E25]/65 uppercase tracking-wider mt-0.5">
                        Hand-Poured
                      </p>
                    </div>
                    <div className="border-x border-[#462E25]/10 px-2">
                      <p className="text-lg sm:text-xl font-black text-[#3E68AA]">
                        UV-Lock
                      </p>
                      <p className="text-[10px] font-extrabold text-[#462E25]/65 uppercase tracking-wider mt-0.5">
                        Mirror Gloss
                      </p>
                    </div>
                    <div>
                      <p className="text-lg sm:text-xl font-black text-[#462E25]">
                        Insured
                      </p>
                      <p className="text-[10px] font-extrabold text-[#462E25]/65 uppercase tracking-wider mt-0.5">
                        Pan-India Ship
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* RIGHT: 3D STACKED CARD DECK (CARDS FLY OUT & VANISH) */}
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
                  {/* STACKED DECK CARDS (Front + 2 Peeking Cards Behind) */}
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
                          className={`absolute inset-0 rounded-[28px] p-3 bg-[#FFFDFB]/95 border border-white will-change-transform ${
                            isFront
                              ? "shadow-[0_32px_70px_-18px_rgba(45,76,128,0.44),0_12px_30px_-12px_rgba(70,46,37,0.22)]"
                              : "shadow-[0_20px_40px_-16px_rgba(45,76,128,0.25)] pointer-events-none"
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

                            <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/82 via-[#462E25]/15 to-transparent pointer-events-none" />

                            {/* Top Studio Tag & Counter */}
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

                            {/* Bottom Artwork Info */}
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
                    /* FALLBACK CARD WHILE LOADING / EMPTY */
                    <div
                      style={{ transform: "translate3d(0px, 0px, 12px)" }}
                      className="absolute inset-0 z-20 rounded-[28px] p-3 bg-[#FFFDFB]/95 border border-white shadow-[0_32px_70px_-18px_rgba(45,76,128,0.42)]"
                    >
                      <div className="relative w-full h-full rounded-[20px] overflow-hidden bg-[#E5EFFA]">
                        <img
                          src={fallbackHeroImage}
                          alt="Signature Resin Masterpiece"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/72 via-transparent to-transparent" />
                        <div className="absolute top-4 left-4 px-3 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[#462E25] text-[10px] font-black uppercase tracking-[0.18em] shadow-sm">
                          ✦ Gallery Spotlight
                        </div>
                        <div className="absolute bottom-11 left-4 right-4 text-[#FFFDFB]">
                          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#DCE9FA]">
                            Signature Edition
                          </p>
                          <h3 className="text-lg font-extrabold leading-snug truncate mt-0.5">
                            Azure Coastal Resin Edition
                          </h3>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* FLYING-OUT EXITING CARD */}
                  {exitingCard && exitingArtifact && (
                    <div
                      key={`exit-${exitingCard.token}`}
                      className={`pointer-events-none absolute inset-0 z-[25] rounded-[28px] p-3 bg-[#FFFDFB]/95 border border-white shadow-[0_35px_75px_-18px_rgba(45,76,128,0.48)] will-change-transform ${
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
                        <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/80 via-[#462E25]/15 to-transparent" />
                        <div className="absolute top-4 left-4 px-3 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[#462E25] text-[10px] font-black uppercase tracking-[0.18em] shadow-sm">
                          ✦ Gallery Spotlight
                        </div>
                        <div className="absolute bottom-11 sm:bottom-12 left-4 right-4 text-[#FFFDFB]">
                          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#DCE9FA]">
                            Signature Edition
                          </p>
                          <h3 className="text-lg font-extrabold leading-snug truncate mt-0.5">
                            {exitingArtifact.name}
                          </h3>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* FIXED DECK CONTROLS OVERLAY */}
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

                      {/* BOTTOM DOTS / PROGRESS BAR */}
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
                                  : "w-1.5 bg-[#FFFDFB]/45 hover:bg-[#FFFDFB]/85"
                              }`}
                            />
                          ))
                        ) : (
                          <div className="w-full h-1 rounded-full bg-[#FFFDFB]/30 overflow-hidden">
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

                  {/* FLOATING 3D GLASS PRICE BADGE */}
                  {featuredPrice > 0 && (
                    <div
                      style={{ transform: "translateZ(58px)" }}
                      className="pointer-events-none absolute -bottom-5 -left-2 sm:-bottom-6 sm:-left-6 z-30"
                    >
                      <div className="flex items-center gap-2.5 sm:gap-3 px-4 py-2.5 sm:px-5 sm:py-3.5 rounded-2xl bg-[#FFFDFB]/95 backdrop-blur-xl border border-white shadow-[0_20px_40px_-12px_rgba(45,76,128,0.34)] animate-resin-float">
                        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-[#6089C9]/15 flex items-center justify-center text-[#6089C9] font-black text-sm">
                          ✦
                        </div>
                        <div>
                          <p className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-[#462E25]/55">
                            Collector Price
                          </p>
                          <p className="text-sm sm:text-base font-black text-[#462E25]">
                            ₹{Number(featuredPrice).toLocaleString("en-IN")}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* FLOATING 3D COCOA PILL */}
                  <div
                    style={{ transform: "translateZ(52px)" }}
                    className="pointer-events-none absolute -top-3.5 -right-2 sm:-top-4 sm:-right-4 z-30"
                  >
                    <div className="flex items-center gap-2 px-3.5 py-2 sm:px-4 sm:py-2.5 rounded-full bg-[#462E25] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] shadow-[0_16px_30px_-8px_rgba(70,46,37,0.45)] animate-resin-float-rev">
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
        <div className="bg-[#462E25]/95 backdrop-blur-md text-[#F7ECE6] py-3.5 overflow-hidden border-y border-white/20 shadow-lg">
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

        {/* Category Showcase (Transparent over moving sky) */}
        <CategoryShowcase />

        {/* Modular Products Grid Section (Transparent over moving sky) */}
        <HomeProductsSection />
      </div>
    </div>
  );
};

export default Home;