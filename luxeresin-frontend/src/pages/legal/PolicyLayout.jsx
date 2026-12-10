import { Link, useLocation } from "react-router-dom";

const POLICY_TABS = [
  { path: "/privacy-policy", label: "Privacy Policy" },
  { path: "/terms-and-conditions", label: "Terms & Conditions" },
  { path: "/refund-policy", label: "Refund & Cancellation" },
  { path: "/shipping-policy", label: "Shipping & Delivery" },
  { path: "/contact-us", label: "Contact Us" },
];

const PolicyLayout = ({ title, subtitle, lastUpdated = "December 10, 2026", children }) => {
  const { pathname } = useLocation();

  return (
    <div className="min-h-screen bg-[#050505] text-gray-300 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        {/* TOP QUICK-SWITCH TABS */}
        <div className="flex flex-wrap gap-2 mb-8 pb-4 border-b border-white/10">
          {POLICY_TABS.map((tab) => {
            const active = pathname === tab.path;
            return (
              <Link
                key={tab.path}
                to={tab.path}
                className={`px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.15em] rounded-sm border transition-all ${
                  active
                    ? "bg-[#D4AF37] text-black border-[#D4AF37]"
                    : "bg-[#121212] text-gray-400 border-white/10 hover:border-[#D4AF37]/50 hover:text-[#FCF6BA]"
                }`}
              >
                {tab.label}
              </Link>
            );
          })}
        </div>

        {/* HEADER */}
        <div className="mb-8">
          <p className="text-[10px] font-black uppercase tracking-[0.25em] text-[#D4AF37] mb-2">
            LuxeResin Art • Official Compliance Document
          </p>
          <h1 className="text-2xl sm:text-4xl font-black tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]">
            {title}
          </h1>
          {subtitle && <p className="mt-2 text-sm text-gray-400">{subtitle}</p>}
          <p className="mt-3 text-xs text-gray-500">Effective Date: {lastUpdated}</p>
        </div>

        {/* CONTENT CARD */}
        <div className="bg-[#0c0c0c] border border-white/10 rounded-sm p-6 sm:p-10 space-y-7 text-sm leading-relaxed shadow-2xl">
          {children}
        </div>
      </div>
    </div>
  );
};

export default PolicyLayout;