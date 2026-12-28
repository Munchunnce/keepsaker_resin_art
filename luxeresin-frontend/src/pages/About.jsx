import { useState } from "react";
import { Link } from "react-router-dom";

// SCULPTED 3D CLOUD PUFF CLUSTER (Unified LuxeResin Sky Theme)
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

const CRAFT_STAGES = [
  {
    step: "01",
    shortTitle: "Design & Mold",
    title: "Composition, Pigments & Mold Calibration",
    duration: "Day 1–2",
    badge: "Precision Setup",
    desc: "Every artwork begins with balancing mineral pigments, metallic flakes, sacred motifs, or preserved wedding varmalas inside a levelled, dust-sealed mold before a single drop is poured.",
    highlights: [
      "Color-matched mica & metallic pigments",
      "Moisture-treated florals for preservation",
      "Laser-levelled mold alignment",
    ],
  },
  {
    step: "02",
    shortTitle: "Multi-Layer Pour",
    title: "Controlled Depth Pouring & Wave Sculpting",
    duration: "Day 3–5",
    badge: "Artisan Handwork",
    desc: "We never rush a single thick pour. Optical-grade crystal resin is poured across multiple thin strata, torch-cleared for micro-bubbles, and hand-guided with heat to sculpt organic coastal waves and geode veins.",
    highlights: [
      "Crystal-clear optical UV-stabilized resin",
      "Zero trapped micro-bubbles",
      "Hand-placed gold leaf & crystal edges",
    ],
  },
  {
    step: "03",
    shortTitle: "Studio Curing",
    title: "72h+ Climate-Controlled Curing & Sanding",
    duration: "Day 6–10",
    badge: "Structural Strength",
    desc: "Each layer cures inside an enclosed, dust-free studio chamber until it reaches glass-like hardness. Edges are then wet-sanded through progressive grits so every curve feels silky to the touch.",
    highlights: [
      "Enclosed dust-free curing chamber",
      "Glass-hard scratch-resistant cure",
      "Precision clock mechanism & hardware fit",
    ],
  },
  {
    step: "04",
    shortTitle: "Mirror Polish",
    title: "Final Flood Coat, Quality Audit & Insured Dispatch",
    duration: "Day 11–14",
    badge: "Collector Ready",
    desc: "A final mirror-gloss flood coat seals the artwork in liquid depth. After a strict 12-point studio inspection, your piece is foam-crated in multi-layer shock-proof packaging and shipped insured pan-India.",
    highlights: [
      "12-point light & finish inspection",
      "Multi-layer corner & foam protection",
      "100% insured pan-India delivery",
    ],
  },
];

const MATERIAL_SPECS = [
  {
    code: "UV-LOCK",
    title: "Anti-Yellowing Grade",
    desc: "Museum-grade, UV-stabilized epoxy formulated to keep whites crisp and clears crystal-bright.",
  },
  {
    code: "24K LEAF",
    title: "Luminous Metallic Accents",
    desc: "Genuine metallic foils, crushed crystal shards, and rich mineral pigments suspended in depth.",
  },
  {
    code: "SILENT",
    title: "Sweep Clock Movement",
    desc: "Wall clocks fitted with silent, non-ticking quartz sweep mechanisms built for peaceful rooms.",
  },
  {
    code: "INSURED",
    title: "Armoured Transit Pack",
    desc: "Custom cushioned boxing designed specifically for heavy resin art across every Indian pin code.",
  },
];

const PILLARS = [
  {
    num: "01",
    tag: "Master Artisanship",
    title: "Uncompromising Craft",
    desc: "Every single piece is meticulously hand-poured, cured in dust-free layers, and mirror-polished by master artisans over days of patient studio work.",
  },
  {
    num: "02",
    tag: "Signature Finish",
    title: "Luminous Glass & Gold",
    desc: "Inspired by serene coastal depths, sacred artistry, and delicate gold-leaf highlights, each UV-locked pour turns everyday walls into calm galleries.",
  },
  {
    num: "03",
    tag: "Collector Edition",
    title: "1-of-1 Bespoke Exclusivity",
    desc: "Liquid resin never flows the exact same way twice. Whether ready-to-ship or custom commissioned, your piece is genuinely one of a kind.",
  },
];

const CARE_FAQS = [
  {
    q: "Will LuxeResin artwork turn yellow over time?",
    a: "We pour exclusively with high-grade, UV-stabilized optical resin engineered to resist yellowing. Keeping your piece away from harsh direct afternoon sunlight preserves its crystal clarity for years.",
  },
  {
    q: "How should I clean and maintain my resin clock or frame?",
    a: "Simply wipe gently with a soft dry or slightly damp microfibre cloth. Avoid alcohol-based glass sprays, abrasive scrubbers, or placing boiling-hot cookware directly onto glossy resin surfaces.",
  },
  {
    q: "What if an artwork gets damaged during shipping?",
    a: "Every order leaves our studio in multi-layer shock-proof packaging with transit protection. Just record a quick unboxing video on delivery — if any transit damage occurs, our team resolves it promptly.",
  },
  {
    q: "How long does a custom bespoke commission take?",
    a: "Because each resin layer requires patient curing, custom artworks typically take 7 to 14 business days from quote approval to dispatch, with live status updates in your My Orders dashboard.",
  },
];

const About = () => {
  const [bannerTilt, setBannerTilt] = useState({ rx: 0, ry: 0 });
  const [activeStage, setActiveStage] = useState(0);
  const [openFaq, setOpenFaq] = useState(0);

  const handleBannerMouseMove = (e) => {
    if (window.innerWidth < 1024) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    setBannerTilt({ rx: -y * 6, ry: x * 7 });
  };

  const handleBannerMouseLeave = () => {
    setBannerTilt({ rx: 0, ry: 0 });
  };

  const currentStage = CRAFT_STAGES[activeStage];

  return (
    <div className="relative min-h-screen bg-[#2C64BC] text-[#462E25] py-16 md:py-24 px-4 sm:px-6 lg:px-8 overflow-x-clip selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
      <style>{`
        @keyframes cloudGlideLeft {
          0% { transform: translate3d(0%, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes cloudGlideRight {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0%, 0, 0); }
        }
        @keyframes resinFloatSlow {
          0%, 100% { transform: translate3d(0, 0px, 0); }
          50% { transform: translate3d(0, -10px, 0); }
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
        @keyframes stageReveal {
          0% { opacity: 0; transform: translate3d(0, 10px, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }

        .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
        .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
        .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }
        .animate-resin-float { animation: resinFloatSlow 6.5s ease-in-out infinite; }
        .animate-stage-reveal { animation: stageReveal 320ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }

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

        <div className="absolute inset-x-0 top-[22%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
              <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
              <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[46%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-10 left-[8%]" scale={1.2} />
              <CloudCluster className="absolute top-22 left-[46%]" scale={0.95} />
              <CloudCluster className="absolute top-8 left-[78%]" scale={1.15} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[70%] h-56 flex w-[200%] will-change-transform animate-cloud-band-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <CloudCluster className="absolute top-12 left-[10%]" scale={1.15} />
              <CloudCluster className="absolute top-20 left-[50%]" scale={1.25} />
              <CloudCluster className="absolute top-6 left-[82%]" scale={0.95} />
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

      {/* FOREGROUND CONTENT */}
      <div className="relative z-10 max-w-6xl mx-auto space-y-16 md:space-y-20">
        {/* 1. HERO HEADER SECTION */}
        <header className="text-center max-w-3xl mx-auto space-y-5">
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
            </span>
            <span className="text-[11px] font-extrabold text-[#462E25] uppercase tracking-[0.26em]">
              Our Legacy &amp; Atelier Philosophy
            </span>
          </div>

          <h1
            aria-label="The Art of LuxeResin"
            className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight leading-[1.1]"
            style={{ perspective: "900px" }}
          >
            <span
              aria-hidden="true"
              className="inline-flex flex-wrap justify-center gap-x-[0.28em]"
            >
              {[
                { word: "The", cls: "text-3d-sky", offset: 0 },
                { word: "Art", cls: "text-3d-sky", offset: 4 },
                { word: "of", cls: "text-3d-sky", offset: 8 },
                { word: "LuxeResin", cls: "text-3d-sky-accent", offset: 11 },
              ].map(({ word, cls, offset }) => (
                <span key={word} className="inline-block whitespace-nowrap">
                  {word.split("").map((char, idx) => (
                    <span
                      key={`${word}-${idx}`}
                      className={`letter-3d-pop ${cls}`}
                      style={{ animationDelay: `${(offset + idx) * 55}ms` }}
                    >
                      {char}
                    </span>
                  ))}
                </span>
              ))}
            </span>
          </h1>

          <p className="text-sm sm:text-base md:text-lg text-[#FFFDFB] max-w-2xl mx-auto font-semibold leading-relaxed drop-shadow-[0_2px_12px_rgba(12,35,82,0.72)]">
            Where raw pigments, sacred motifs, and crystal-clear resin transform
            into timeless heirlooms. Hand-poured in small batches with mirror
            depth and gold-leaf accents for homes across India.
          </p>
        </header>

        {/* 2. 3D INTERACTIVE HERO IMAGE BANNER */}
        <section
          style={{ perspective: "1400px" }}
          onMouseMove={handleBannerMouseMove}
          onMouseLeave={handleBannerMouseLeave}
          className="relative"
        >
          <div
            style={{
              transform: `rotateX(${bannerTilt.rx}deg) rotateY(${bannerTilt.ry}deg)`,
              transformStyle: "preserve-3d",
              transition: "transform 220ms ease-out",
            }}
            className="relative rounded-[28px] p-3 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.22)] group"
          >
            <div className="relative h-72 sm:h-96 md:h-[440px] rounded-[20px] overflow-hidden bg-[#1B4B9C]">
              <img
                // src="https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=2000&auto=format&fit=crop"
                src="./og-image.jpg"
                alt="LuxeResin Art Studio Workshop"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/88 via-[#1B4B9C]/15 to-transparent" />

              {/* TOP FLOATING BADGES */}
              <div className="absolute top-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2">
                <span className="px-3.5 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[#462E25] text-[10px] font-black uppercase tracking-[0.18em] shadow-sm">
                  ✦ Hand-Poured Atelier
                </span>
                <span className="px-3.5 py-1.5 rounded-full bg-[#462E25]/88 backdrop-blur-md border border-white/25 text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em]">
                  Small Batch • Crafted in India
                </span>
              </div>

              {/* BOTTOM EDITORIAL CAPTION */}
              <div className="absolute bottom-5 left-5 right-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div className="text-[#FFFDFB]">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.22em] text-[#DCE9FA]">
                    Studio Standard
                  </p>
                  <h2 className="text-xl sm:text-2xl md:text-3xl font-black tracking-tight mt-0.5">
                    Crystal-Clear Layers, Built to Last Generations
                  </h2>
                </div>

                <div className="hidden sm:flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-lg animate-resin-float shrink-0">
                  <span className="w-8 h-8 rounded-full bg-[#E5EFFA] text-[#2B5CA8] flex items-center justify-center font-black text-sm">
                    ✦
                  </span>
                  <div>
                    <p className="text-[9px] font-extrabold uppercase tracking-[0.18em] text-[#462E25]/60">
                      Optical Finish
                    </p>
                    <p className="text-xs font-black text-[#462E25]">
                      UV-Lock Mirror Gloss
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 3. STUDIO METRICS STRIP */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { value: "100%", label: "Hand-Poured in Studio", accent: "text-[#462E25]" },
            { value: "7–14 Days", label: "Multi-Layer Cure & Polish", accent: "text-[#2B5CA8]" },
            { value: "1-of-1", label: "Unique Organic Flow", accent: "text-[#462E25]" },
            { value: "Pan-India", label: "Insured Safe Delivery", accent: "text-[#2B5CA8]" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="px-5 py-5 rounded-2xl bg-[#FFFDFB]/92 backdrop-blur-xl border border-white shadow-[0_18px_38px_-14px_rgba(16,42,92,0.42)] text-center"
            >
              <p className={`text-xl sm:text-2xl md:text-3xl font-black ${stat.accent}`}>
                {stat.value}
              </p>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#462E25]/65 mt-1">
                {stat.label}
              </p>
            </div>
          ))}
        </section>

        {/* 4. BRAND STORY + MATERIAL SPEC BENTO */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* LEFT: EDITORIAL STORY */}
          <div className="lg:col-span-6 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] p-7 sm:p-10 shadow-[0_28px_60px_-18px_rgba(12,35,82,0.48)] flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <span className="inline-block px-3.5 py-1 rounded-full bg-[#E5EFFA] text-[#2B5CA8] text-[10px] font-black uppercase tracking-[0.22em]">
                Why We Pour
              </span>

              <h2 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight leading-tight">
                Born to Replace Mass-Printed Decor with Soulful Craft
              </h2>

              <p className="text-sm text-[#462E25]/80 leading-relaxed font-medium">
                Walk into most homes and you&apos;ll see the same factory-printed
                clocks and hollow frames. LuxeResin Art started with a simple
                belief: the spaces where you pray, celebrate, and unwind deserve
                art with real physical depth.
              </p>

              <p className="text-sm text-[#462E25]/80 leading-relaxed font-medium">
                From emerald geode wall clocks and sacred Radha Krishna frames
                to preserving your wedding varmala in liquid glass, every piece
                is poured slowly by hand so light dances through every layer.
              </p>
            </div>

            <div className="pt-4 border-t border-[#462E25]/10 flex flex-wrap items-center gap-3">
              <span className="px-3.5 py-1.5 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/20 text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]">
                ✦ Sacred Devotional Art
              </span>
              <span className="px-3.5 py-1.5 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/20 text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]">
                ✦ Luxury Wall Clocks
              </span>
              <span className="px-3.5 py-1.5 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/20 text-[10px] font-extrabold uppercase tracking-widest text-[#462E25]">
                ✦ Wedding Varmala Keepsakes
              </span>
            </div>
          </div>

          {/* RIGHT: 2x2 MATERIAL & ENGINEERING BENTO */}
          <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {MATERIAL_SPECS.map((spec) => (
              <div
                key={spec.code}
                className="group bg-[#FFFDFB]/92 backdrop-blur-xl border border-white rounded-[24px] p-6 shadow-[0_22px_48px_-16px_rgba(12,35,82,0.44)] hover:-translate-y-1 transition-all duration-300 flex flex-col justify-between space-y-4"
              >
                <div className="flex items-center justify-between">
                  <span className="px-2.5 py-1 rounded-lg bg-[#462E25] text-[#F7ECE6] text-[10px] font-black uppercase tracking-[0.18em] font-mono">
                    {spec.code}
                  </span>
                  <span className="text-[#2B5CA8] font-black text-base group-hover:scale-125 transition-transform">
                    ✦
                  </span>
                </div>

                <div>
                  <h3 className="text-base font-black text-[#462E25] tracking-tight">
                    {spec.title}
                  </h3>
                  <p className="text-xs text-[#462E25]/75 leading-relaxed font-medium mt-1.5">
                    {spec.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* 5. INTERACTIVE 4-STAGE CRAFTING PROCESS TIMELINE */}
        <section className="bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] p-6 sm:p-10 shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52)] space-y-8">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#462E25]/10 pb-6">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.26em] text-[#2B5CA8]">
                Inside The Studio
              </p>
              <h2 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight mt-1">
                How Every Masterpiece Is Crafted
              </h2>
            </div>
            <p className="text-xs font-bold text-[#462E25]/65 uppercase tracking-[0.16em]">
              Tap any stage to inspect our process
            </p>
          </div>

          {/* STAGE SELECTOR TABS */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {CRAFT_STAGES.map((stage, idx) => {
              const isActive = activeStage === idx;
              return (
                <button
                  key={stage.step}
                  type="button"
                  onClick={() => setActiveStage(idx)}
                  className={`p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                    isActive
                      ? "bg-[#462E25] border-[#462E25] text-[#FFFDFB] shadow-[0_16px_32px_-10px_rgba(70,46,37,0.55)] -translate-y-0.5"
                      : "bg-[#F4F8FD] border-[#462E25]/12 text-[#462E25] hover:border-[#2B5CA8]/45 hover:bg-[#E5EFFA]/75"
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span
                      className={`text-xs font-black font-mono ${
                        isActive ? "text-[#9EC0F0]" : "text-[#2B5CA8]"
                      }`}
                    >
                      {stage.step}
                    </span>
                    <span
                      className={`text-[9px] font-extrabold uppercase tracking-wider ${
                        isActive ? "text-[#F7ECE6]/75" : "text-[#462E25]/55"
                      }`}
                    >
                      {stage.duration}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm font-black tracking-tight">
                    {stage.shortTitle}
                  </p>
                </button>
              );
            })}
          </div>

          {/* PROGRESS BAR */}
          <div className="w-full h-1.5 rounded-full bg-[#E5EFFA] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#1B4B9C] via-[#356EC4] to-[#462E25] transition-all duration-500"
              style={{ width: `${((activeStage + 1) / CRAFT_STAGES.length) * 100}%` }}
            />
          </div>

          {/* ACTIVE STAGE DETAIL PANEL */}
          <div
            key={currentStage.step}
            className="animate-stage-reveal grid grid-cols-1 lg:grid-cols-12 gap-6 items-center bg-[#F4F8FD] border border-[#2B5CA8]/20 rounded-2xl p-6 sm:p-8"
          >
            <div className="lg:col-span-7 space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="px-3 py-1 rounded-full bg-[#2B5CA8] text-[#FFFDFB] text-[10px] font-black uppercase tracking-[0.2em]">
                  Stage {currentStage.step} • {currentStage.duration}
                </span>
                <span className="px-3 py-1 rounded-full bg-[#FFFDFB] border border-[#462E25]/15 text-[#462E25] text-[10px] font-extrabold uppercase tracking-[0.16em]">
                  {currentStage.badge}
                </span>
              </div>

              <h3 className="text-xl sm:text-2xl font-black text-[#462E25] tracking-tight">
                {currentStage.title}
              </h3>

              <p className="text-sm text-[#462E25]/80 leading-relaxed font-medium">
                {currentStage.desc}
              </p>
            </div>

            <div className="lg:col-span-5 bg-[#FFFDFB] border border-white rounded-2xl p-5 shadow-sm space-y-3">
              <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#2B5CA8]">
                Quality Checkpoints
              </p>
              <ul className="space-y-2.5">
                {currentStage.highlights.map((point) => (
                  <li
                    key={point}
                    className="flex items-start gap-2.5 text-xs font-bold text-[#462E25]"
                  >
                    <span className="w-5 h-5 rounded-full bg-[#E5EFFA] text-[#2B5CA8] flex items-center justify-center text-[10px] font-black shrink-0 mt-0.5">
                      ✓
                    </span>
                    <span className="leading-snug">{point}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* 6. CORE PILLARS SECTION */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
          {PILLARS.map((pillar) => (
            <div
              key={pillar.num}
              className="group relative bg-[#FFFDFB]/92 backdrop-blur-xl border border-white p-7 sm:p-8 rounded-[24px] shadow-[0_24px_52px_-16px_rgba(12,35,82,0.45)] hover:-translate-y-1.5 transition-all duration-300 overflow-hidden space-y-4"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#1B4B9C] via-[#356EC4] to-[#462E25] opacity-80 group-hover:opacity-100 transition-opacity" />

              <div className="flex items-center justify-between">
                <span className="w-11 h-11 rounded-2xl bg-[#E5EFFA] text-[#2B5CA8] border border-[#2B5CA8]/15 flex items-center justify-center text-lg font-black group-hover:bg-[#462E25] group-hover:text-[#F7ECE6] transition-colors duration-300">
                  ✦
                </span>
                <span className="text-xs font-black font-mono text-[#462E25]/35 tracking-widest">
                  {pillar.num}
                </span>
              </div>

              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#2B5CA8] mb-1">
                  {pillar.tag}
                </p>
                <h3 className="text-lg font-black text-[#462E25] tracking-tight">
                  {pillar.title}
                </h3>
              </div>

              <p className="text-xs sm:text-[13px] text-[#462E25]/75 leading-relaxed font-medium">
                {pillar.desc}
              </p>
            </div>
          ))}
        </section>

        {/* 7. CARE & COLLECTOR FAQ ACCORDION */}
        <section className="bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] p-6 sm:p-10 shadow-[0_28px_60px_-18px_rgba(12,35,82,0.48)] space-y-6">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#E5EFFA] text-[#2B5CA8] text-[10px] font-black uppercase tracking-[0.22em]">
              Collector Care &amp; Trust
            </span>
            <h2 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
              Questions Collectors Ask Us
            </h2>
          </div>

          <div className="max-w-3xl mx-auto space-y-3">
            {CARE_FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div
                  key={item.q}
                  className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                    isOpen
                      ? "bg-[#F4F8FD] border-[#2B5CA8]/35 shadow-sm"
                      : "bg-[#FFFDFB] border-[#462E25]/12 hover:border-[#2B5CA8]/30"
                  }`}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <span className="text-xs sm:text-sm font-black text-[#462E25]">
                      {item.q}
                    </span>
                    <span
                      className={`w-7 h-7 rounded-full flex items-center justify-center text-sm font-black shrink-0 transition-all duration-200 ${
                        isOpen
                          ? "bg-[#462E25] text-[#F7ECE6] rotate-45"
                          : "bg-[#E5EFFA] text-[#2B5CA8]"
                      }`}
                    >
                      +
                    </span>
                  </button>

                  {isOpen && (
                    <div className="px-5 pb-5 pt-0">
                      <p className="text-xs sm:text-sm text-[#462E25]/80 leading-relaxed font-medium border-t border-[#462E25]/10 pt-3">
                        {item.a}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* 8. FOUNDER MANIFESTO & FINAL CTA */}
        <section className="relative bg-[#FFFDFB]/95 backdrop-blur-xl border border-white p-8 sm:p-12 md:p-14 rounded-[28px] shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.18)] text-center space-y-6 overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute -top-6 left-6 text-[130px] leading-none font-serif text-[#2B5CA8]/10"
          >
            &ldquo;
          </div>

          <div className="relative z-10 space-y-5">
            <span className="inline-block px-3.5 py-1 rounded-full bg-[#E5EFFA] text-[#2B5CA8] text-[10px] font-black uppercase tracking-[0.24em]">
              Studio Manifesto
            </span>

            <h2 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
              Crafted for Spaces That Inspire
            </h2>

            <p className="text-sm sm:text-base text-[#462E25]/80 max-w-2xl mx-auto leading-relaxed font-medium italic">
              &ldquo;LuxeResin Art was born out of a passion to bridge the gap
              between contemporary interior design and classical fine art. We
              don&apos;t just make decor — we pour lasting heirlooms and
              conversation pieces.&rdquo;
            </p>

            <div className="pt-1">
              <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/20 text-[11px] font-black text-[#462E25] uppercase tracking-[0.2em]">
                <span className="text-[#2B5CA8]">✦</span> Founder, LuxeResin Art
              </span>
            </div>

            {/* ACTION CTA ROW */}
            <div className="pt-4 flex flex-col sm:flex-row items-center justify-center gap-3.5">
              <Link
                to="/products"
                className="btn-sheen relative overflow-hidden w-full sm:w-auto inline-flex items-center justify-center gap-2 px-8 py-4 rounded-full bg-[#462E25] text-[#F7ECE6] font-extrabold uppercase tracking-[0.18em] text-xs shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] hover:bg-[#35221B] hover:-translate-y-0.5 transition-all duration-300"
              >
                <span>Explore Collection</span>
                <span>→</span>
              </Link>

              <Link
                to="/custom-art"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-4 rounded-full bg-[#E5EFFA] hover:bg-[#DCE9FA] border border-[#2B5CA8]/25 text-[#2B5CA8] hover:text-[#1B4B9C] font-extrabold uppercase tracking-[0.16em] text-xs hover:-translate-y-0.5 transition-all duration-300"
              >
                <span>✦ Commission Bespoke</span>
              </Link>
            </div>

            {/* TRUST FOOTER LINE */}
            <div className="pt-3 flex flex-wrap justify-center items-center gap-x-6 gap-y-2 text-[10px] font-extrabold text-[#462E25]/60 uppercase tracking-widest">
              <span>
                <span className="text-[#2B5CA8]">✦</span> Secure Razorpay &amp; LuxeResin Pay
              </span>
              <span>
                <span className="text-[#2B5CA8]">✦</span> Live Order Stage Tracking
              </span>
              <span>
                <span className="text-[#2B5CA8]">✦</span> Insured Pan-India Shipping
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default About;