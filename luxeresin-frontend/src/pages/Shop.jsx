import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { fetchProducts } from "../features/products/productSlice";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { addToCart } from "../features/cart/cartSlice";
import WishlistHeartButton from "../components/wishlist/WishlistHeartButton";

const FALLBACK_IMAGE =
  "https://res.cloudinary.com/duqcmfuei/image/upload/v1792086158/lord_radhe_dbvobi.jpg";

const SORT_OPTIONS = [
  { value: "", label: "Latest", shortLabel: "Latest" },
  { value: "price_low", label: "Price: Low to High", shortLabel: "Low → High" },
  { value: "price_high", label: "Price: High to Low", shortLabel: "High → Low" },
];

const PRICE_PRESETS = [
  { id: "under-1500", label: "Under ₹1,500", min: "", max: "1500" },
  { id: "1500-3500", label: "₹1,500 – ₹3,500", min: "1500", max: "3500" },
  { id: "3500-7000", label: "₹3,500 – ₹7,000", min: "3500", max: "7000" },
  { id: "7000-plus", label: "₹7,000+", min: "7000", max: "" },
];

const getErrorMessage = (err, fallback) =>
  typeof err === "string"
    ? err
    : err?.response?.data?.message || err?.message || fallback;

const getVisiblePages = (current, total) => {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, "...", total];
  if (current >= total - 2) {
    return [1, "...", total - 3, total - 2, total - 1, total];
  }
  return [1, "...", current - 1, current, current + 1, "...", total];
};

// SCULPTED 3D CLOUD CLUSTER (GPU-Composited, Lightweight)
const ShopCloudCluster = ({ className = "", scale = 1 }) => (
  <div
    className={`relative pointer-events-none ${className}`}
    style={{ transform: `scale(${scale})` }}
  >
    <div className="w-64 h-16 rounded-full bg-white/32 blur-[18px]" />
    <div className="absolute -top-7 left-10 w-36 h-20 rounded-full bg-white/42 blur-[16px]" />
    <div className="absolute -top-10 left-24 w-32 h-24 rounded-full bg-[#FFFDFB]/45 blur-[18px]" />
    <div className="absolute -top-4 right-8 w-28 h-16 rounded-full bg-[#E8F2FF]/36 blur-[16px]" />
    <div className="absolute top-5 left-6 w-52 h-10 rounded-full bg-[#1C468C]/24 blur-[18px]" />
  </div>
);

// PORCELAIN-CLOUD SKELETON CARD (Declared outside Shop for static-components safety)
const ShopSkeletonCard = () => (
  <div className="bg-[#FFFDFB]/90 backdrop-blur-md rounded-[26px] border border-white/85 p-3 animate-pulse shadow-[0_18px_38px_-14px_rgba(12,35,82,0.3)]">
    <div className="bg-[#DCE8F6] h-64 rounded-[18px] w-full mb-4" />
    <div className="px-2 pb-2">
      <div className="h-4 bg-[#DCE8F6] rounded-full w-3/4 mb-2.5" />
      <div className="h-3 bg-[#EAF1FA] rounded-full w-1/2 mb-5" />
      <div className="flex justify-between items-center pt-3 border-t border-[#462E25]/8">
        <div className="h-6 bg-[#DCE8F6] rounded-full w-20" />
        <div className="h-9 bg-[#DCE8F6] rounded-full w-28" />
      </div>
    </div>
  </div>
);

// TRUE 3D MULTI-LAYER MEMOIZED PRODUCT CARD
const ShopProductCard3D = memo(
  ({ product, index, isAdding, viewMode, onAddToCart, onSelect }) => {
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
        { threshold: 0.08 }
      );

      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    const basePrice = Number(product.basePrice) || 0;
    const discountPrice = Number(product.discountPrice) || 0;
    const hasDiscount = discountPrice > 0 && discountPrice < basePrice;
    const displayPrice = hasDiscount ? discountPrice : basePrice;
    const discountPercent = hasDiscount
      ? Math.round(((basePrice - discountPrice) / basePrice) * 100)
      : 0;
    const savingsAmount = hasDiscount ? basePrice - discountPrice : 0;

    const primaryImage = product.images?.[0] || FALLBACK_IMAGE;
    const secondaryImage = product.images?.[1] || null;
    const defaultSize = product.sizes?.[0]?.sizeLabel || "Standard";
    const defaultColor = product.colors?.[0] || null;
    const isEditorial = viewMode === "editorial";

    const handleMouseMove = (e) => {
      if (window.innerWidth < 1024) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;

      setTilt({
        rx: (0.5 - py) * 10,
        ry: (px - 0.5) * 12,
        gx: px * 100,
        gy: py * 100,
        active: true,
      });
    };

    const handleMouseLeave = () => {
      setTilt({ rx: 0, ry: 0, gx: 50, gy: 50, active: false });
    };

    return (
      <div
        ref={cardRef}
        style={{
          transitionDelay: `${Math.min(index * 55, 275)}ms`,
          perspective: "1200px",
        }}
        className={`h-full transition-all duration-700 ease-out ${
          visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-8"
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={`View ${product.name}`}
          onClick={() => onSelect(product.slug)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onSelect(product.slug);
            }
          }}
          onMouseMove={handleMouseMove}
          onMouseLeave={handleMouseLeave}
          style={{
            transform: tilt.active
              ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(-8px)`
              : "rotateX(0deg) rotateY(0deg) translateY(0px)",
            transformStyle: "preserve-3d",
            transition: tilt.active
              ? "transform 110ms ease-out"
              : "transform 520ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
          className="group relative h-full rounded-[26px] cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FFFDFB] will-change-transform"
        >
          {/* LAYER 0: 3D FLOATING GLASS BACKPLATE */}
          <div
            aria-hidden="true"
            style={{
              transform: tilt.active
                ? "translateZ(-22px) translateY(9px) scale(0.96)"
                : "translateZ(-12px) translateY(5px) scale(0.98)",
              transition: "transform 380ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
            className="pointer-events-none absolute inset-1 rounded-[26px] bg-[#FFFDFB]/38 border border-white/70 backdrop-blur-sm shadow-[0_22px_44px_-14px_rgba(12,35,82,0.5)]"
          />

          {/* LAYER 1: MAIN PORCELAIN-RESIN CARD */}
          <div className="relative h-full bg-[#FFFDFB]/96 backdrop-blur-xl rounded-[26px] border border-white group-hover:border-[#6089C9]/75 shadow-[0_20px_46px_-16px_rgba(12,35,82,0.44),0_8px_20px_-10px_rgba(70,46,37,0.16),inset_0_1px_0_rgba(255,255,255,1)] group-hover:shadow-[0_32px_68px_-18px_rgba(12,35,82,0.58)] overflow-hidden flex flex-col transition-shadow duration-500">
            {/* LIQUID RESIN SPECULAR GLARE */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              style={{
                background: `radial-gradient(circle 250px at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.5), rgba(96,137,201,0.12) 45%, transparent 72%)`,
              }}
            />

            {/* IMAGE GALLERY FRAME (With Secondary Angle Crossfade) */}
            <div
              className={`relative bg-[#E6EFFA] overflow-hidden ${
                isEditorial ? "h-80 sm:h-[340px]" : "h-64 sm:h-68"
              }`}
            >
              <img
                src={primaryImage}
                alt={product.name}
                loading="lazy"
                className={`w-full h-full object-cover transition-all duration-700 ease-out ${
                  secondaryImage
                    ? "group-hover:scale-105 group-hover:opacity-0"
                    : "group-hover:scale-110"
                }`}
              />

              {secondaryImage && (
                <img
                  src={secondaryImage}
                  alt={`${product.name} alternate view`}
                  loading="lazy"
                  className="absolute inset-0 w-full h-full object-cover opacity-0 scale-105 group-hover:opacity-100 group-hover:scale-100 transition-all duration-700 ease-out"
                />
              )}

              {/* Subtle Depth Vignette */}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#462E25]/35 via-transparent to-transparent opacity-55 group-hover:opacity-30 transition-opacity duration-500" />

              {/* TOP-LEFT STATUS / DISCOUNT BADGE */}
              {hasDiscount && product.inStock && (
                <div className="absolute top-3.5 left-3.5 z-10 px-3 py-1 rounded-full bg-[#356EC4] text-[#FFFDFB] text-[10px] font-black uppercase tracking-[0.16em] shadow-[0_6px_16px_rgba(53,110,196,0.48)]">
                  {discountPercent}% OFF
                </div>
              )}

              {!product.inStock && (
                <div className="absolute top-3.5 left-3.5 z-10 px-3 py-1 rounded-full bg-[#462E25]/92 text-[#F7ECE6] text-[10px] font-black uppercase tracking-[0.16em] backdrop-blur-md shadow-md">
                  Sold Out
                </div>
              )}

              {/* FLOATING COLLECTOR'S VAULT HEART */}
              <div className="absolute top-3.5 right-3.5 z-30">
                <WishlistHeartButton product={product} />
              </div>

              {/* HOVER METADATA PILLS (Size + Color) */}
              <div className="pointer-events-none absolute bottom-3 left-3.5 right-3.5 z-10 flex items-center justify-between gap-2 translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFDFB]/94 text-[#462E25] text-[10px] font-extrabold tracking-wide backdrop-blur-md border border-white shadow-sm truncate max-w-[60%]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#356EC4] shrink-0" />
                  <span className="truncate">{defaultSize}</span>
                </span>

                {defaultColor && (
                  <span className="px-2.5 py-1 rounded-full bg-[#462E25]/85 text-[#F7ECE6] text-[9px] font-extrabold uppercase tracking-wider backdrop-blur-md truncate max-w-[38%]">
                    {defaultColor}
                  </span>
                )}
              </div>
            </div>

            {/* CONTENT BOX */}
            <div className="p-5 flex flex-col flex-grow bg-gradient-to-b from-[#FFFDFB] to-[#FBF5F1]">
              <h3 className="text-[16px] sm:text-[17px] font-black text-[#462E25] mb-1.5 tracking-tight truncate group-hover:text-[#2D5CA8] transition-colors">
                {product.name}
              </h3>

              <p className="text-xs text-[#462E25]/70 mb-5 line-clamp-2 leading-relaxed font-medium">
                {product.description}
              </p>

              <div className="mt-auto flex items-end justify-between pt-4 border-t border-[#462E25]/10 gap-2">
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-xl font-black text-[#462E25] tracking-tight">
                      ₹{displayPrice.toLocaleString("en-IN")}
                    </span>
                    {hasDiscount && (
                      <span className="text-[11px] text-[#462E25]/45 line-through font-bold">
                        ₹{basePrice.toLocaleString("en-IN")}
                      </span>
                    )}
                  </div>
                  {hasDiscount && savingsAmount > 0 && (
                    <span className="block text-[10px] font-extrabold text-[#2F62B4] tracking-wide mt-0.5">
                      Save ₹{savingsAmount.toLocaleString("en-IN")}
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!product.inStock || isAdding}
                  onClick={(e) => onAddToCart(e, product)}
                  className="shop-btn-sheen relative z-30 shrink-0 px-4 py-2.5 rounded-full bg-[#462E25] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.14em] hover:bg-[#356EC4] hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-300 shadow-[0_8px_20px_-6px_rgba(70,46,37,0.45)] hover:shadow-[0_10px_24px_-6px_rgba(53,110,196,0.55)] active:scale-95 cursor-pointer"
                >
                  {!product.inStock
                    ? "Sold Out"
                    : isAdding
                    ? "Adding..."
                    : "Add to Bag"}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

ShopProductCard3D.displayName = "ShopProductCard3D";

// REUSABLE PRO FILTER BODY (Used in both Desktop Sticky Dock & Mobile Glass Sheet)
const FilterPanelContent = ({
  localSearch,
  onLocalSearchChange,
  onSearchSubmit,
  sort,
  onSortChange,
  minPrice,
  maxPrice,
  onMinPriceChange,
  onMaxPriceChange,
  activeFilters,
  onApplyPrice,
  onSelectPricePreset,
  inStockOnly,
  onToggleInStock,
  dealsOnly,
  onToggleDeals,
  onBrowseCategories,
  isFilterActive,
  onClearAll,
}) => (
  <div className="space-y-6">
    {/* IN-PAGE VAULT SEARCH */}
    <div>
      <label className="block text-[10px] font-black text-[#462E25]/60 uppercase tracking-[0.22em] mb-2.5">
        Search Vault
      </label>
      <form
        onSubmit={onSearchSubmit}
        className="flex items-center bg-[#F7ECE6]/75 focus-within:bg-[#FFFDFB] border border-[#462E25]/14 focus-within:border-[#356EC4] focus-within:ring-2 focus-within:ring-[#356EC4]/20 rounded-full px-3.5 py-2 shadow-[inset_0_2px_5px_rgba(70,46,37,0.05)] transition-all"
      >
        <input
          type="text"
          value={localSearch}
          onChange={(e) => onLocalSearchChange(e.target.value)}
          placeholder="Clocks, geodes, trays..."
          className="w-full bg-transparent text-xs font-bold text-[#462E25] placeholder-[#462E25]/45 outline-none"
        />
        <button
          type="submit"
          aria-label="Search artifacts"
          className="ml-2 w-7 h-7 rounded-full bg-[#462E25] hover:bg-[#356EC4] text-[#F7ECE6] flex items-center justify-center transition-colors shrink-0 cursor-pointer"
        >
          <svg
            className="w-3.5 h-3.5"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2.3"
              d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
            />
          </svg>
        </button>
      </form>
    </div>

    {/* SEGMENTED SORT PILLS */}
    <div className="pt-5 border-t border-[#462E25]/10">
      <label className="block text-[10px] font-black text-[#462E25]/60 uppercase tracking-[0.22em] mb-2.5">
        Sort Artifacts
      </label>
      <div className="flex flex-col gap-1.5">
        {SORT_OPTIONS.map((opt) => {
          const isSelected = sort === opt.value;
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => onSortChange(opt.value)}
              className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-xs font-extrabold transition-all duration-200 cursor-pointer ${
                isSelected
                  ? "bg-[#462E25] text-[#F7ECE6] shadow-[0_8px_20px_-8px_rgba(70,46,37,0.55)]"
                  : "bg-[#F7ECE6]/70 text-[#462E25]/82 hover:bg-[#E6EFFA] hover:text-[#2D5CA8]"
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`w-2 h-2 rounded-full transition-colors ${
                  isSelected ? "bg-[#8CB4EB]" : "bg-[#462E25]/20"
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>

    {/* 1-TAP PRICE PRESETS + CUSTOM RANGE */}
    <div className="pt-5 border-t border-[#462E25]/10">
      <label className="block text-[10px] font-black text-[#462E25]/60 uppercase tracking-[0.22em] mb-2.5">
        Price Range (₹)
      </label>

      <div className="grid grid-cols-2 gap-1.5 mb-3.5">
        {PRICE_PRESETS.map((preset) => {
          const isPresetActive =
            activeFilters.minPrice === preset.min &&
            activeFilters.maxPrice === preset.max;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPricePreset(preset)}
              className={`px-2.5 py-2 rounded-xl text-[10px] font-extrabold tracking-tight border transition-all cursor-pointer ${
                isPresetActive
                  ? "bg-[#356EC4] text-white border-[#356EC4] shadow-[0_6px_16px_-6px_rgba(53,110,196,0.6)]"
                  : "bg-[#FFFDFB] text-[#462E25]/80 border-[#462E25]/12 hover:border-[#356EC4]/60 hover:text-[#2D5CA8]"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <form onSubmit={onApplyPrice} className="space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative w-1/2">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[#462E25]/45">
              ₹
            </span>
            <input
              type="number"
              min="0"
              placeholder="Min"
              value={minPrice}
              onChange={(e) => onMinPriceChange(e.target.value)}
              className="w-full bg-[#F7ECE6]/75 focus:bg-[#FFFDFB] border border-[#462E25]/14 focus:border-[#356EC4] text-[#462E25] text-xs font-extrabold pl-6 pr-2.5 py-2.5 rounded-xl outline-none transition-all"
            />
          </div>
          <span className="text-[#462E25]/40 font-black">–</span>
          <div className="relative w-1/2">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[11px] font-bold text-[#462E25]/45">
              ₹
            </span>
            <input
              type="number"
              min="0"
              placeholder="Max"
              value={maxPrice}
              onChange={(e) => onMaxPriceChange(e.target.value)}
              className="w-full bg-[#F7ECE6]/75 focus:bg-[#FFFDFB] border border-[#462E25]/14 focus:border-[#356EC4] text-[#462E25] text-xs font-extrabold pl-6 pr-2.5 py-2.5 rounded-xl outline-none transition-all"
            />
          </div>
        </div>

        <button
          type="submit"
          className="shop-btn-sheen w-full py-2.5 rounded-full bg-[#356EC4] hover:bg-[#462E25] text-white text-[10px] font-black uppercase tracking-[0.2em] shadow-[0_10px_22px_-8px_rgba(53,110,196,0.55)] active:scale-[0.98] transition-all cursor-pointer"
        >
          Apply Price Range
        </button>
      </form>
    </div>

    {/* INSTANT AVAILABILITY & DEALS TOGGLES */}
    <div className="pt-5 border-t border-[#462E25]/10 space-y-2.5">
      <label className="block text-[10px] font-black text-[#462E25]/60 uppercase tracking-[0.22em]">
        Quick Refine (Page)
      </label>

      <button
        type="button"
        onClick={onToggleInStock}
        aria-pressed={inStockOnly}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs font-extrabold transition-all cursor-pointer ${
          inStockOnly
            ? "bg-[#E6EFFA] border-[#356EC4]/45 text-[#244E91]"
            : "bg-[#FFFDFB] border-[#462E25]/12 text-[#462E25]/80 hover:border-[#356EC4]/40"
        }`}
      >
        <span>In Stock Only</span>
        <span
          className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
            inStockOnly ? "bg-[#356EC4] justify-end" : "bg-[#462E25]/20 justify-start"
          }`}
        >
          <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
        </span>
      </button>

      <button
        type="button"
        onClick={onToggleDeals}
        aria-pressed={dealsOnly}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs font-extrabold transition-all cursor-pointer ${
          dealsOnly
            ? "bg-[#E6EFFA] border-[#356EC4]/45 text-[#244E91]"
            : "bg-[#FFFDFB] border-[#462E25]/12 text-[#462E25]/80 hover:border-[#356EC4]/40"
        }`}
      >
        <span>Exclusive Offers</span>
        <span
          className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
            dealsOnly ? "bg-[#356EC4] justify-end" : "bg-[#462E25]/20 justify-start"
          }`}
        >
          <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
        </span>
      </button>
    </div>

    {/* CATEGORIES SHORTCUT */}
    <div className="pt-5 border-t border-[#462E25]/10 space-y-2.5">
      <p className="text-[10px] font-black text-[#462E25]/60 uppercase tracking-[0.22em]">
        Browse By Style
      </p>
      <button
        type="button"
        onClick={onBrowseCategories}
        className="w-full py-3 px-4 rounded-2xl bg-[#F7ECE6]/90 hover:bg-[#462E25] border border-[#462E25]/12 text-[#462E25] hover:text-[#F7ECE6] text-[10px] font-black uppercase tracking-[0.18em] transition-all cursor-pointer flex items-center justify-between shadow-xs"
      >
        <span>Explore Categories</span>
        <span>→</span>
      </button>

      {isFilterActive && (
        <button
          type="button"
          onClick={onClearAll}
          className="w-full py-2.5 rounded-full border border-red-300/70 bg-red-50/85 hover:bg-red-100 text-red-700 text-[10px] font-black uppercase tracking-[0.18em] transition-colors cursor-pointer"
        >
          Reset All Filters ✕
        </button>
      )}
    </div>
  </div>
);

const Shop = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = searchParams.get("search") || "";
  const categoryQuery = searchParams.get("category") || "";

  // Synced in-page search input (No setState-in-effect needed)
  const [searchDraft, setSearchDraft] = useState({
    base: searchQuery,
    value: searchQuery,
  });
  const localSearch =
    searchDraft.base === searchQuery ? searchDraft.value : searchQuery;
  const setLocalSearch = (value) =>
    setSearchDraft({ base: searchQuery, value });

  // Filter States
  const [sort, setSort] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [activeFilters, setActiveFilters] = useState({
    minPrice: "",
    maxPrice: "",
  });
  const [inStockOnly, setInStockOnly] = useState(false);
  const [dealsOnly, setDealsOnly] = useState(false);
  const [viewMode, setViewMode] = useState("gallery"); // "gallery" (3-col) | "editorial" (2-col)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [addingId, setAddingId] = useState(null);

  // Filter-bound Pagination (koi bhi filter/search badalne par automatically page 1 ho jayega)
  const filterKey = `${searchQuery}|${categoryQuery}|${sort}|${activeFilters.minPrice}|${activeFilters.maxPrice}`;
  const [pagination, setPagination] = useState({ key: filterKey, page: 1 });
  const currentPage = pagination.key === filterKey ? pagination.page : 1;

  const setCurrentPage = (nextPage) => {
    setPagination({ key: filterKey, page: nextPage });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const { items = [], meta, loading, error } = useSelector(
    (state) => state.products
  );
  const { isAuthenticated } = useSelector((state) => state.auth);
  const safeItems = useMemo(() => (Array.isArray(items) ? items : []), [items]);
  const totalProducts = meta?.totalProducts ?? safeItems.length;
  const totalPages = Math.max(1, meta?.totalPages || 1);

  useEffect(() => {
    const queryObj = {
      page: currentPage,
      limit: 12,
      ...(searchQuery && { search: searchQuery }),
      ...(categoryQuery && { category: categoryQuery }),
      ...(activeFilters.minPrice !== "" && {
        minPrice: activeFilters.minPrice,
      }),
      ...(activeFilters.maxPrice !== "" && {
        maxPrice: activeFilters.maxPrice,
      }),
      ...(sort && { sort }),
    };
    dispatch(fetchProducts(queryObj));
  }, [dispatch, currentPage, searchQuery, categoryQuery, activeFilters, sort]);

  // Close mobile filter sheet on Escape key
  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMobileDrawerOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileDrawerOpen]);

  // Instant page-level refinement (In Stock / Deals)
  const displayedItems = useMemo(() => {
    if (!inStockOnly && !dealsOnly) return safeItems;
    return safeItems.filter((product) => {
      if (inStockOnly && !product.inStock) return false;
      if (dealsOnly) {
        const bp = Number(product.basePrice) || 0;
        const dp = Number(product.discountPrice) || 0;
        if (!(dp > 0 && dp < bp)) return false;
      }
      return true;
    });
  }, [safeItems, inStockOnly, dealsOnly]);

  const handleInPageSearch = (e) => {
    e.preventDefault();
    const trimmed = localSearch.trim();
    const nextParams = new URLSearchParams(searchParams);
    if (trimmed) {
      nextParams.set("search", trimmed);
    } else {
      nextParams.delete("search");
    }
    setSearchParams(nextParams);
    setMobileDrawerOpen(false);
  };

  // Apply Price Filter (with Validation + Enter key support)
  const handleApplyPrice = (e) => {
    e.preventDefault();
    const min = minPrice.trim();
    const max = maxPrice.trim();

    if ((min !== "" && Number(min) < 0) || (max !== "" && Number(max) < 0)) {
      toast.error("Price cannot be negative.");
      return;
    }

    if (min !== "" && max !== "" && Number(min) > Number(max)) {
      toast.error("Minimum price cannot be greater than maximum price.");
      return;
    }

    setActiveFilters({ minPrice: min, maxPrice: max });
    setMobileDrawerOpen(false);
  };

  const handleSelectPricePreset = (preset) => {
    const alreadyActive =
      activeFilters.minPrice === preset.min &&
      activeFilters.maxPrice === preset.max;

    if (alreadyActive) {
      setMinPrice("");
      setMaxPrice("");
      setActiveFilters({ minPrice: "", maxPrice: "" });
    } else {
      setMinPrice(preset.min);
      setMaxPrice(preset.max);
      setActiveFilters({ minPrice: preset.min, maxPrice: preset.max });
    }
    setMobileDrawerOpen(false);
  };

  const removeSearchParam = (paramKey) => {
    const next = new URLSearchParams(searchParams);
    next.delete(paramKey);
    setSearchParams(next);
  };

  const clearPriceFilter = () => {
    setMinPrice("");
    setMaxPrice("");
    setActiveFilters({ minPrice: "", maxPrice: "" });
  };

  const clearAllFilters = () => {
    setSearchParams({});
    setSearchDraft({ base: "", value: "" });
    setSort("");
    setMinPrice("");
    setMaxPrice("");
    setActiveFilters({ minPrice: "", maxPrice: "" });
    setInStockOnly(false);
    setDealsOnly(false);
    setPagination({ key: "", page: 1 });
    setMobileDrawerOpen(false);
  };

  const handleNavigateProduct = useCallback(
    (slug) => {
      navigate(`/product/${slug}`);
    },
    [navigate]
  );

  const handleAddToCart = useCallback(
    async (e, product) => {
      e.stopPropagation();
      if (!product.inStock || addingId === product._id) return;

      if (!isAuthenticated) {
        toast.error("Please login to add artifacts to your bag.");
        navigate("/login");
        return;
      }

      const defaultSize = product.sizes?.[0]?.sizeLabel || "Standard";
      const defaultColor = product.colors?.[0] || "Default";

      try {
        setAddingId(product._id);
        await dispatch(
          addToCart({
            productId: product._id,
            quantity: 1,
            selectedSize: defaultSize,
            selectedColor: defaultColor,
            selectedAddons: [],
          })
        ).unwrap();
        toast.success(`${product.name} added to vault bag! 💎`);
      } catch (err) {
        toast.error(getErrorMessage(err, "Failed to add artifact to bag."));
      } finally {
        setAddingId(null);
      }
    },
    [addingId, isAuthenticated, navigate, dispatch]
  );

  // Active Filter Chips List (Individual removable pills)
  const activeChips = useMemo(() => {
    const chips = [];
    if (searchQuery) {
      chips.push({
        id: "search",
        label: `Search: "${searchQuery}"`,
        onRemove: () => removeSearchParam("search"),
      });
    }
    if (categoryQuery) {
      chips.push({
        id: "category",
        label: `Category: ${categoryQuery}`,
        onRemove: () => removeSearchParam("category"),
      });
    }
    if (sort) {
      const sortMeta = SORT_OPTIONS.find((s) => s.value === sort);
      chips.push({
        id: "sort",
        label: `Sort: ${sortMeta?.shortLabel || sort}`,
        onRemove: () => setSort(""),
      });
    }
    if (activeFilters.minPrice !== "" || activeFilters.maxPrice !== "") {
      const minLabel =
        activeFilters.minPrice !== ""
          ? `₹${Number(activeFilters.minPrice).toLocaleString("en-IN")}`
          : "₹0";
      const maxLabel =
        activeFilters.maxPrice !== ""
          ? `₹${Number(activeFilters.maxPrice).toLocaleString("en-IN")}`
          : "Any";
      chips.push({
        id: "price",
        label: `Price: ${minLabel} – ${maxLabel}`,
        onRemove: clearPriceFilter,
      });
    }
    if (inStockOnly) {
      chips.push({
        id: "instock",
        label: "In Stock Only",
        onRemove: () => setInStockOnly(false),
      });
    }
    if (dealsOnly) {
      chips.push({
        id: "deals",
        label: "Exclusive Offers",
        onRemove: () => setDealsOnly(false),
      });
    }
    return chips;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    searchQuery,
    categoryQuery,
    sort,
    activeFilters,
    inStockOnly,
    dealsOnly,
    searchParams,
  ]);

  const isFilterActive = activeChips.length > 0;
  const visiblePages = useMemo(
    () => getVisiblePages(currentPage, totalPages),
    [currentPage, totalPages]
  );

  const filterPanelProps = {
    localSearch,
    onLocalSearchChange: setLocalSearch,
    onSearchSubmit: handleInPageSearch,
    sort,
    onSortChange: (val) => {
      setSort(val);
      setMobileDrawerOpen(false);
    },
    minPrice,
    maxPrice,
    onMinPriceChange: setMinPrice,
    onMaxPriceChange: setMaxPrice,
    activeFilters,
    onApplyPrice: handleApplyPrice,
    onSelectPricePreset: handleSelectPricePreset,
    inStockOnly,
    onToggleInStock: () => setInStockOnly((prev) => !prev),
    dealsOnly,
    onToggleDeals: () => setDealsOnly((prev) => !prev),
    onBrowseCategories: () => {
      setMobileDrawerOpen(false);
      navigate("/categories");
    },
    isFilterActive,
    onClearAll: clearAllFilters,
  };

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#2C64BC] text-[#FFFDFB] py-10 sm:py-14 px-4 sm:px-6 lg:px-8 selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
      {/* SCOPED GPU-ACCELERATED SKY CLOUDS, 3D TYPOGRAPHY & SHEEN KEYFRAMES */}
      <style>{`
        @keyframes shopCloudLeft {
          0% { transform: translate3d(0%, 0, 0); }
          100% { transform: translate3d(-50%, 0, 0); }
        }
        @keyframes shopCloudRight {
          0% { transform: translate3d(-50%, 0, 0); }
          100% { transform: translate3d(0%, 0, 0); }
        }
        @keyframes shopSheen {
          0% { transform: translateX(-150%) skewX(-22deg); }
          100% { transform: translateX(260%) skewX(-22deg); }
        }
        @keyframes shopSheetUp {
          0% { opacity: 0; transform: translate3d(0, 24px, 0); }
          100% { opacity: 1; transform: translate3d(0, 0, 0); }
        }
        .shop-cloud-slow { animation: shopCloudLeft 56s linear infinite; }
        .shop-cloud-mid { animation: shopCloudRight 42s linear infinite; }
        .shop-cloud-fast { animation: shopCloudLeft 32s linear infinite; }
        .shop-sheet-enter { animation: shopSheetUp 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }

        .shop-text-3d-sky {
          color: #FFFDFB;
          text-shadow:
            0 1px 0 #DCE9FA,
            0 2px 0 #A8C6F0,
            0 3px 0 #6D9BDF,
            0 4px 0 #3767B4,
            0 5px 0 #214789,
            0 14px 28px rgba(10, 29, 68, 0.62);
        }
        .shop-text-3d-accent {
          color: #F7ECE6;
          text-shadow:
            0 1px 0 #E7D2C6,
            0 2px 0 #C59F8B,
            0 3px 0 #8F644F,
            0 4px 0 #5C3D30,
            0 12px 24px rgba(24, 18, 36, 0.58);
        }

        .shop-btn-sheen {
          position: relative;
          overflow: hidden;
        }
        .shop-btn-sheen::after {
          content: "";
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.4), transparent);
          transform: translateX(-150%) skewX(-22deg);
          pointer-events: none;
        }
        .shop-btn-sheen:hover::after {
          animation: shopSheen 0.8s ease-out;
        }
      `}</style>

      {/* FULL-PAGE SKY BLUE & CONTINUOUSLY FLOWING CLOUDS BACKDROP */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] via-50% to-[#508AD9]"
      >
        <div className="absolute -top-24 left-1/3 w-[620px] h-[320px] rounded-full bg-[#B9D8FF]/28 blur-[110px]" />

        <div className="absolute inset-x-0 top-[3%] h-52 flex w-[200%] will-change-transform shop-cloud-slow">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <ShopCloudCluster className="absolute top-6 left-[5%]" scale={1.15} />
              <ShopCloudCluster className="absolute top-20 left-[42%]" scale={0.9} />
              <ShopCloudCluster className="absolute top-8 left-[74%]" scale={1.1} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 top-[42%] h-56 flex w-[200%] will-change-transform shop-cloud-mid">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <ShopCloudCluster className="absolute top-8 left-[10%]" scale={1.2} />
              <ShopCloudCluster className="absolute top-22 left-[52%]" scale={1.0} />
              <ShopCloudCluster className="absolute top-6 left-[80%]" scale={1.12} />
            </div>
          ))}
        </div>

        <div className="absolute inset-x-0 bottom-[5%] h-52 flex w-[200%] will-change-transform shop-cloud-fast">
          {[0, 1].map((panel) => (
            <div key={panel} className="relative w-1/2 h-full shrink-0">
              <ShopCloudCluster className="absolute top-10 left-[6%]" scale={1.25} />
              <ShopCloudCluster className="absolute top-8 left-[46%]" scale={1.05} />
              <ShopCloudCluster className="absolute top-14 left-[76%]" scale={1.18} />
            </div>
          ))}
        </div>
      </div>

      {/* MAIN FOREGROUND CONTENT */}
      <div className="max-w-7xl mx-auto relative z-10">
        {/* EDITORIAL 3D SHOP HEADER */}
        <div className="mb-8 sm:mb-10 pb-6 border-b border-white/28 flex flex-col md:flex-row justify-between items-start md:items-end gap-5">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white shadow-md">
              <span className="w-1.5 h-1.5 rounded-full bg-[#356EC4]" />
              <p className="text-[10px] font-black text-[#462E25] uppercase tracking-[0.28em]">
                {searchQuery ? "Vault Search Results" : "The Complete Collection"}
              </p>
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight leading-[1.08]">
              {searchQuery ? (
                <>
                  <span className="shop-text-3d-sky">Results for </span>
                  <span className="shop-text-3d-accent">
                    &ldquo;{searchQuery}&rdquo;
                  </span>
                </>
              ) : (
                <>
                  <span className="shop-text-3d-sky">Resin Artifact </span>
                  <span className="shop-text-3d-accent">Vault</span>
                </>
              )}
            </h1>

            {!loading && (
              <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#FFFDFB]/92 drop-shadow-[0_2px_8px_rgba(12,35,82,0.65)]">
                {inStockOnly || dealsOnly
                  ? `Showing ${displayedItems.length} of ${safeItems.length} on page (${totalProducts} total)`
                  : `${totalProducts} ${
                      totalProducts === 1 ? "Artifact" : "Artifacts"
                    } Curated`}
              </p>
            )}
          </div>

          {/* RIGHT HEADER CONTROLS (Desktop View Switcher + Clear All) */}
          <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto justify-between md:justify-end">
            {/* Desktop Layout Density Switcher */}
            <div className="hidden lg:inline-flex items-center gap-1 p-1 rounded-full bg-[#FFFDFB]/90 backdrop-blur-md border border-white shadow-md">
              <button
                type="button"
                onClick={() => setViewMode("gallery")}
                aria-label="3-column gallery view"
                title="3-Column Gallery"
                className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                  viewMode === "gallery"
                    ? "bg-[#462E25] text-[#F7ECE6] shadow-sm"
                    : "text-[#462E25]/70 hover:text-[#462E25]"
                }`}
              >
                3-Col
              </button>
              <button
                type="button"
                onClick={() => setViewMode("editorial")}
                aria-label="2-column showcase view"
                title="2-Column Showcase"
                className={`px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                  viewMode === "editorial"
                    ? "bg-[#462E25] text-[#F7ECE6] shadow-sm"
                    : "text-[#462E25]/70 hover:text-[#462E25]"
                }`}
              >
                2-Col
              </button>
            </div>

            {isFilterActive && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="px-4 py-2 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] border border-white/20 text-[10px] font-black uppercase tracking-[0.18em] shadow-md active:scale-95 transition-all cursor-pointer"
              >
                Clear All ({activeChips.length}) ✕
              </button>
            )}
          </div>
        </div>

        {/* MOBILE FLOATING FILTER & QUICK SORT BAR (< 1024px) */}
        <div className="lg:hidden mb-6 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            className="flex-1 flex items-center justify-center gap-2 py-3 px-4 rounded-2xl bg-[#FFFDFB]/95 backdrop-blur-xl border border-white text-[#462E25] text-xs font-black uppercase tracking-[0.16em] shadow-[0_14px_30px_-10px_rgba(12,35,82,0.45)] active:scale-[0.98] transition-all cursor-pointer"
          >
            <svg
              className="w-4 h-4 text-[#356EC4]"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.2"
                d="M3 4.5h18M6 12h12m-9 7.5h6"
              />
            </svg>
            <span>Filters &amp; Search</span>
            {activeChips.length > 0 && (
              <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#356EC4] text-white text-[10px] font-black">
                {activeChips.length}
              </span>
            )}
          </button>

          <select
            aria-label="Quick sort"
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            className="py-3 px-3.5 rounded-2xl bg-[#462E25] text-[#F7ECE6] border border-white/25 text-xs font-extrabold outline-none shadow-md cursor-pointer"
          >
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.label} value={opt.value}>
                {opt.shortLabel}
              </option>
            ))}
          </select>
        </div>

        {/* ACTIVE REMOVABLE FILTER CHIPS BAR */}
        {activeChips.length > 0 && (
          <div className="mb-6 flex flex-wrap items-center gap-2">
            {activeChips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onRemove}
                className="group inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FFFDFB]/94 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] border border-white text-[11px] font-extrabold tracking-wide shadow-sm transition-all cursor-pointer"
              >
                <span>{chip.label}</span>
                <span className="w-4 h-4 rounded-full bg-[#356EC4]/15 group-hover:bg-white/20 flex items-center justify-center text-[9px] font-black">
                  ✕
                </span>
              </button>
            ))}
          </div>
        )}

        {/* ERROR BANNER */}
        {error && (
          <div className="text-center text-red-700 font-extrabold py-4 px-5 bg-[#FFFDFB]/95 rounded-2xl border border-red-300 shadow-md mb-8">
            {error}
          </div>
        )}

        <div className="flex flex-col lg:flex-row gap-8 items-start">
          {/* LEFT SIDEBAR: DESKTOP 3D PORCELAIN FILTER DOCK (1024px+) */}
          <aside className="hidden lg:block w-full lg:w-[290px] xl:w-[310px] shrink-0 lg:sticky lg:top-24">
            <div className="relative rounded-[28px] p-6 bg-[#FFFDFB]/94 backdrop-blur-2xl text-[#462E25] border border-white shadow-[0_26px_58px_-18px_rgba(12,35,82,0.48),0_8px_20px_-10px_rgba(70,46,37,0.16),inset_0_1px_0_rgba(255,255,255,1)]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#356EC4]/70 to-transparent"
              />

              <div className="flex items-center justify-between mb-6 pb-4 border-b border-[#462E25]/10">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#356EC4]" />
                  <h2 className="text-xs font-black text-[#462E25] uppercase tracking-[0.24em]">
                    Refine Vault
                  </h2>
                </div>
                {activeChips.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-[#356EC4]/15 text-[#2D5CA8] text-[10px] font-black">
                    {activeChips.length} active
                  </span>
                )}
              </div>

              <FilterPanelContent {...filterPanelProps} />
            </div>
          </aside>

          {/* RIGHT SIDE: 3D PRODUCT GALLERY */}
          <div className="w-full flex-1 min-w-0">
            {!loading && displayedItems.length === 0 ? (
              <div className="text-center py-20 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[30px] shadow-[0_26px_60px_-18px_rgba(12,35,82,0.45)] flex flex-col items-center justify-center px-6">
                <div className="w-16 h-16 rounded-full bg-[#356EC4]/14 text-[#356EC4] flex items-center justify-center text-3xl mb-4 shadow-inner">
                  ✦
                </div>
                <h3 className="text-2xl font-black text-[#462E25] mb-2 tracking-tight">
                  {safeItems.length > 0
                    ? "No Matches for Quick Toggles"
                    : "Artifact Not Found"}
                </h3>
                <p className="text-[#462E25]/70 font-semibold text-xs sm:text-sm mb-6 max-w-md leading-relaxed">
                  {safeItems.length > 0
                    ? "Your quick page filters (In Stock / Exclusive Offers) hid all items on this page."
                    : "No resin masterpiece matches your selected filters in the vault."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {safeItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setInStockOnly(false);
                        setDealsOnly(false);
                      }}
                      className="px-6 py-3 rounded-full bg-[#356EC4] hover:bg-[#2959A3] text-white font-black uppercase tracking-[0.18em] text-[10px] shadow-md transition-all cursor-pointer"
                    >
                      Reset Quick Toggles
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={clearAllFilters}
                    className="shop-btn-sheen px-7 py-3 rounded-full bg-[#462E25] hover:bg-[#356EC4] text-[#F7ECE6] font-black uppercase tracking-[0.18em] text-[10px] shadow-md transition-all cursor-pointer"
                  >
                    Clear All Filters
                  </button>
                </div>
              </div>
            ) : (
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 gap-6 lg:gap-7 ${
                  viewMode === "editorial" ? "lg:grid-cols-2" : "lg:grid-cols-3"
                }`}
              >
                {loading
                  ? [...Array(6)].map((_, index) => (
                      <ShopSkeletonCard key={index} />
                    ))
                  : displayedItems.map((product, index) => (
                      <ShopProductCard3D
                        key={product._id}
                        product={product}
                        index={index}
                        isAdding={addingId === product._id}
                        viewMode={viewMode}
                        onAddToCart={handleAddToCart}
                        onSelect={handleNavigateProduct}
                      />
                    ))}
              </div>
            )}

            {/* SMART NUMBERED PAGINATION DOCK */}
            {!loading && totalPages > 1 && (
              <div className="mt-12 p-4 sm:px-6 rounded-[24px] bg-[#FFFDFB]/92 backdrop-blur-xl border border-white shadow-[0_20px_44px_-16px_rgba(12,35,82,0.42)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#462E25]">
                <span className="font-bold text-[#462E25]/75">
                  Page{" "}
                  <span className="font-black text-[#462E25]">
                    {currentPage}
                  </span>{" "}
                  of{" "}
                  <span className="font-black text-[#462E25]">{totalPages}</span>{" "}
                  <span className="text-[#462E25]/55">
                    ({totalProducts} artifacts)
                  </span>
                </span>

                <div className="flex items-center gap-1.5 flex-wrap justify-center">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                    className="px-3.5 py-2 rounded-full border border-[#462E25]/15 bg-[#F7ECE6]/75 text-[#462E25] hover:bg-[#462E25] hover:text-[#F7ECE6] disabled:opacity-35 disabled:cursor-not-allowed font-black uppercase tracking-wider text-[10px] transition-all cursor-pointer"
                  >
                    ← Prev
                  </button>

                  {visiblePages.map((pageItem, idx) =>
                    pageItem === "..." ? (
                      <span
                        key={`dots-${idx}`}
                        className="px-2 text-[#462E25]/45 font-black"
                      >
                        …
                      </span>
                    ) : (
                      <button
                        key={pageItem}
                        type="button"
                        onClick={() => setCurrentPage(pageItem)}
                        aria-current={
                          pageItem === currentPage ? "page" : undefined
                        }
                        className={`w-9 h-9 rounded-full text-xs font-black transition-all cursor-pointer ${
                          pageItem === currentPage
                            ? "bg-[#462E25] text-[#F7ECE6] shadow-[0_8px_18px_-6px_rgba(70,46,37,0.55)]"
                            : "bg-[#FFFDFB] border border-[#462E25]/12 text-[#462E25] hover:border-[#356EC4] hover:text-[#356EC4]"
                        }`}
                      >
                        {pageItem}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() =>
                      setCurrentPage(Math.min(totalPages, currentPage + 1))
                    }
                    className="px-3.5 py-2 rounded-full border border-[#462E25]/15 bg-[#F7ECE6]/75 text-[#462E25] hover:bg-[#462E25] hover:text-[#F7ECE6] disabled:opacity-35 disabled:cursor-not-allowed font-black uppercase tracking-wider text-[10px] transition-all cursor-pointer"
                  >
                    Next →
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MOBILE CLOUD-GLASS FILTER DRAWER (< 1024px) */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex items-end sm:items-center justify-center bg-[#10244A]/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Filter artifacts"
            onClick={(e) => e.stopPropagation()}
            className="shop-sheet-enter w-full sm:max-w-md max-h-[86vh] overflow-y-auto rounded-t-[30px] sm:rounded-[30px] bg-gradient-to-b from-[#FFFDFB] to-[#F7ECE6] text-[#462E25] border border-white p-6 shadow-[0_-20px_60px_rgba(12,35,82,0.5)]"
          >
            <div className="flex items-center justify-between mb-5 pb-4 border-b border-[#462E25]/10">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-[#356EC4]" />
                <h2 className="text-xs font-black uppercase tracking-[0.24em] text-[#462E25]">
                  Refine Vault
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close filters"
                className="w-8 h-8 rounded-full bg-[#462E25]/10 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] flex items-center justify-center text-sm font-black transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <FilterPanelContent {...filterPanelProps} />
          </div>
        </div>
      )}
    </div>
  );
};

export default Shop;