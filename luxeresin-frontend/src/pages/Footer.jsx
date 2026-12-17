import { useState } from "react";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const Footer = () => {
  const [vipEmail, setVipEmail] = useState("");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [cardTilt, setCardTilt] = useState({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    active: false,
  });

  const handleSubscribe = (e) => {
    e.preventDefault();
    const cleanedEmail = vipEmail.trim().toLowerCase();

    if (!cleanedEmail || !EMAIL_REGEX.test(cleanedEmail)) {
      toast.error("Please enter a valid email address.");
      return;
    }

    // TODO: Wire to backend POST /api/newsletter before production launch
    toast.success("Welcome to the LuxeResin Art Private List! ✦");
    setVipEmail("");
    setIsSubscribed(true);
  };

  const handleCardMouseMove = (e) => {
    if (window.innerWidth < 1024) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;

    setCardTilt({
      rx: (0.5 - py) * 9,
      ry: (px - 0.5) * 11,
      gx: px * 100,
      gy: py * 100,
      active: true,
    });
  };

  const handleCardMouseLeave = () => {
    setCardTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
  };

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="relative bg-gradient-to-b from-[#2B1B15] via-[#21140F] to-[#160D0A] text-[#E6D5CC]/80 overflow-hidden border-t border-white/15">
      {/* SCOPED GPU-ACCELERATED HORIZON MIST & SHEEN ANIMATIONS */}
      <style>{`
        @keyframes footerMistDrift {
          0%, 100% { transform: translate3d(-4%, 0, 0) scale(1); opacity: 0.55; }
          50% { transform: translate3d(4%, -6px, 0) scale(1.06); opacity: 0.8; }
        }
        @keyframes footerSheen {
          0% { transform: translateX(-150%) skewX(-22deg); }
          100% { transform: translateX(260%) skewX(-22deg); }
        }
        .footer-mist {
          animation: footerMistDrift 14s ease-in-out infinite;
        }
        .footer-btn-sheen {
          position: relative;
          overflow: hidden;
        }
        .footer-btn-sheen::after {
          content: "";
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.42), transparent);
          transform: translateX(-150%) skewX(-22deg);
          pointer-events: none;
        }
        .footer-btn-sheen:hover::after {
          animation: footerSheen 0.8s ease-out;
        }
      `}</style>

      {/* TOP SKY-AZURE SPECULAR RIM LINE (Bridges Sky Blue pages into Deep Cocoa ground) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 inset-x-0 h-[2px] bg-gradient-to-r from-transparent via-[#8CB4EB] to-transparent opacity-80"
      />

      {/* AMBIENT SKY-BLUE & WARM-CREAM HORIZON GLOWS */}
      <div
        aria-hidden="true"
        className="footer-mist pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[720px] h-[220px] rounded-full bg-[#6089C9]/28 blur-[115px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 -left-24 w-[420px] h-[240px] rounded-full bg-[#6089C9]/14 blur-[110px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-10 -right-24 w-[380px] h-[220px] rounded-full bg-[#F7ECE6]/10 blur-[110px]"
      />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-16 sm:pt-20 pb-10">
        {/* MAIN 12-COLUMN STUDIO GRID */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10 lg:gap-8 pb-14 border-b border-white/10">
          {/* BRAND STORY & TRUST STRIP (3 cols) */}
          <div className="lg:col-span-3 space-y-5">
            <Link
              to="/"
              className="group inline-flex items-center gap-2 focus:outline-none"
            >
              <span className="text-xl text-[#8CB4EB] transition-transform duration-500 group-hover:rotate-45 group-hover:scale-110">
                ✦
              </span>
              <div className="flex flex-col leading-none">
                <span className="text-xl font-black tracking-[0.2em] text-transparent bg-clip-text bg-gradient-to-r from-[#FFFDFB] via-[#DCE9FA] to-[#8CB4EB]">
                  LUXERESIN
                </span>
                <span className="text-[8px] font-extrabold uppercase tracking-[0.34em] text-[#F7ECE6]/55 mt-1">
                  Art Studio
                </span>
              </div>
            </Link>

            <p className="text-xs text-[#F7ECE6]/72 leading-relaxed max-w-sm font-medium">
              Hand-poured coastal resin wall clocks, sculptural platters, and
              bespoke decor crafted in crystal-clear layers for serene, modern
              living spaces.
            </p>

            {/* Studio Craft Badges */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {["Hand-Poured", "UV-Lock Gloss", "Insured Ship"].map((badge) => (
                <span
                  key={badge}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/10 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[#F7ECE6]/85"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#8CB4EB]" />
                  {badge}
                </span>
              ))}
            </div>

            {/* Payment Security Strip */}
            <div className="pt-2">
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#6089C9]/14 border border-[#8CB4EB]/28 text-[11px] font-bold text-[#DCE9FA]">
                <svg
                  className="w-4 h-4 text-[#8CB4EB] shrink-0"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z"
                  />
                </svg>
                <span>Razorpay • UPI, Cards &amp; LuxeResin Pay</span>
              </div>
            </div>
          </div>

          {/* NAVIGATION (2 cols) */}
          <div className="lg:col-span-2 space-y-4">
            <h4 className="inline-flex items-center gap-2 text-[10px] font-black text-[#FFFDFB] uppercase tracking-[0.28em]">
              <span className="w-3 h-[2px] bg-[#8CB4EB] rounded-full" />
              Navigation
            </h4>
            <ul className="space-y-2.5 text-xs font-bold text-[#F7ECE6]/72">
              {[
                { to: "/", label: "Home Studio" },
                { to: "/products", label: "Shop Artifacts" },
                { to: "/categories", label: "Categories" },
                { to: "/custom-art", label: "Bespoke Art" },
                { to: "/wishlist", label: "Collector's Vault" },
                { to: "/luxeresin-pay", label: "LuxeResin Pay" },
                { to: "/cart", label: "Shopping Bag" },
                { to: "/my-orders", label: "My Acquisitions" },
              ].map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="group inline-flex items-center gap-1.5 hover:text-[#FFFDFB] transition-all duration-200"
                  >
                    <span className="w-0 overflow-hidden text-[#8CB4EB] transition-all duration-200 group-hover:w-3">
                      ›
                    </span>
                    <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                      {item.label}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* COLLECTIONS (2 cols) */}
          <div className="lg:col-span-2 space-y-4">
            <h4 className="inline-flex items-center gap-2 text-[10px] font-black text-[#FFFDFB] uppercase tracking-[0.28em]">
              <span className="w-3 h-[2px] bg-[#8CB4EB] rounded-full" />
              Collections
            </h4>
            <ul className="space-y-2.5 text-xs font-bold text-[#F7ECE6]/72">
              {[
                { to: "/products?search=Geode", label: "Spiritual Geodes" },
                { to: "/products?search=Clock", label: "Ocean Wave Clocks" },
                { to: "/products?search=Furniture", label: "Custom Furniture" },
                { to: "/products?search=Frame", label: "Royal Frames" },
                { to: "/about", label: "Our Craft Story" },
              ].map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="group inline-flex items-center gap-1.5 hover:text-[#FFFDFB] transition-all duration-200"
                  >
                    <span className="w-0 overflow-hidden text-[#8CB4EB] transition-all duration-200 group-hover:w-3">
                      ›
                    </span>
                    <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                      {item.label}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* POLICIES & SUPPORT — Razorpay KYC Required (2 cols) */}
          <div className="lg:col-span-2 space-y-4">
            <h4 className="inline-flex items-center gap-2 text-[10px] font-black text-[#9EC0F0] uppercase tracking-[0.28em]">
              <span className="w-3 h-[2px] bg-[#9EC0F0] rounded-full" />
              Policies
            </h4>
            <ul className="space-y-2.5 text-xs font-bold text-[#F7ECE6]/72">
              {[
                { to: "/privacy-policy", label: "Privacy Policy" },
                { to: "/terms-and-conditions", label: "Terms & Conditions" },
                { to: "/refund-policy", label: "Refund & Cancellation" },
                { to: "/shipping-policy", label: "Shipping & Delivery" },
                { to: "/contact-us", label: "Contact Us" },
              ].map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="group inline-flex items-center gap-1.5 hover:text-[#9EC0F0] transition-all duration-200"
                  >
                    <span className="w-0 overflow-hidden text-[#9EC0F0] transition-all duration-200 group-hover:w-3">
                      ›
                    </span>
                    <span className="group-hover:translate-x-0.5 transition-transform duration-200">
                      {item.label}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* 3D INTERACTIVE CLOUD-PORCELAIN VIP CONCIERGE CARD (3 cols) */}
          <div className="lg:col-span-3" style={{ perspective: "1100px" }}>
            <div
              onMouseMove={handleCardMouseMove}
              onMouseLeave={handleCardMouseLeave}
              style={{
                transform: cardTilt.active
                  ? `rotateX(${cardTilt.rx}deg) rotateY(${cardTilt.ry}deg) translateY(-4px)`
                  : "rotateX(0deg) rotateY(0deg) translateY(0px)",
                transformStyle: "preserve-3d",
                transition: cardTilt.active
                  ? "transform 110ms ease-out"
                  : "transform 520ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
              className="group relative rounded-[26px] p-5 sm:p-6 bg-gradient-to-b from-[#FFFDFB] to-[#F7ECE6] text-[#462E25] border border-white/90 shadow-[0_24px_54px_-16px_rgba(0,0,0,0.68),0_0_32px_rgba(96,137,201,0.22),inset_0_1px_0_rgba(255,255,255,1)] will-change-transform"
            >
              {/* Liquid Resin Specular Glare */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[26px] opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                style={{
                  background: `radial-gradient(circle 200px at ${cardTilt.gx}% ${cardTilt.gy}%, rgba(255,255,255,0.65), rgba(96,137,201,0.14) 50%, transparent 75%)`,
                }}
              />

              <div className="relative z-10 space-y-3.5">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#6089C9]/14 border border-[#6089C9]/28 text-[9px] font-black uppercase tracking-[0.22em] text-[#2F5DA8]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#356EC4]" />
                  VIP Concierge
                </div>

                <h4 className="text-lg font-black tracking-tight text-[#462E25] leading-snug">
                  Private Studio Releases
                </h4>

                <p className="text-xs text-[#462E25]/72 font-medium leading-relaxed">
                  Early access to limited-batch coastal pours and custom resin
                  commissions.
                </p>

                <form onSubmit={handleSubscribe} className="space-y-2.5 pt-1">
                  <input
                    type="email"
                    required
                    value={vipEmail}
                    onChange={(e) => {
                      setVipEmail(e.target.value);
                      if (isSubscribed) setIsSubscribed(false);
                    }}
                    placeholder="Enter your email"
                    aria-label="Email address for private list"
                    className="w-full bg-[#FFFDFB] border border-[#462E25]/15 focus:border-[#356EC4] focus:ring-2 focus:ring-[#356EC4]/20 px-4 py-2.5 rounded-full text-[#462E25] text-xs font-bold placeholder-[#462E25]/45 outline-none shadow-[inset_0_2px_5px_rgba(70,46,37,0.05)] transition-all"
                  />

                  <button
                    type="submit"
                    className="footer-btn-sheen w-full py-2.5 px-5 rounded-full bg-[#462E25] hover:bg-[#356EC4] text-[#F7ECE6] hover:text-white font-extrabold text-[10px] uppercase tracking-[0.2em] shadow-[0_10px_22px_-8px_rgba(70,46,37,0.55)] hover:shadow-[0_12px_24px_-8px_rgba(53,110,196,0.55)] active:scale-[0.98] transition-all duration-300 cursor-pointer"
                  >
                    {isSubscribed ? "✦ You're on the List" : "Join Private List"}
                  </button>
                </form>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM BAR WITH TACTILE BACK-TO-TOP ORB */}
        <div className="relative z-10 mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#F7ECE6]/60 font-bold tracking-wide">
          <p>© {new Date().getFullYear()} LuxeResin Art. All Rights Reserved.</p>

          <div className="flex items-center gap-4 text-[10px] uppercase tracking-[0.2em]">
            <Link
              to="/privacy-policy"
              className="hover:text-[#9EC0F0] transition-colors"
            >
              Privacy
            </Link>
            <span className="text-white/25">•</span>
            <Link
              to="/terms-and-conditions"
              className="hover:text-[#9EC0F0] transition-colors"
            >
              Terms
            </Link>
            <span className="text-white/25">•</span>
            <Link
              to="/contact-us"
              className="hover:text-[#9EC0F0] transition-colors"
            >
              Support
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-[10px] uppercase tracking-[0.22em] text-[#9EC0F0]/85 hidden md:inline">
              Hand-Poured in India
            </span>

            <button
              type="button"
              onClick={scrollToTop}
              aria-label="Back to top"
              title="Back to top"
              className="w-9 h-9 rounded-full bg-[#FFFDFB]/10 hover:bg-[#6089C9] border border-white/15 hover:border-[#8CB4EB] text-[#FFFDFB] flex items-center justify-center text-sm font-black shadow-md hover:-translate-y-0.5 active:scale-95 transition-all duration-300 cursor-pointer"
            >
              ↑
            </button>
          </div>
        </div>
      </div>

      {/* ARCHITECTURAL OVERSIZED STUDIO WATERMARK (Luxury Fashion/Art House Finish) */}
      <div
        aria-hidden="true"
        className="pointer-events-none select-none overflow-hidden -mt-4 pb-1 text-center"
      >
        <p className="text-[13vw] sm:text-[11vw] lg:text-[128px] font-black tracking-[0.18em] leading-none text-white/[0.035] whitespace-nowrap">
          LUXERESIN
        </p>
      </div>
    </footer>
  );
};

export default Footer;