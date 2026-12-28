import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import {
  fetchProductBySlug,
  clearSingleProduct,
} from "../features/products/productSlice";
import { addToCart } from "../features/cart/cartSlice";
import toast from "react-hot-toast";
import ProductReviews from "../components/common/ProductReviews";
import WishlistHeartButton from "../components/wishlist/WishlistHeartButton";
import { useSEO } from "../hooks/useSEO";

const DEFAULT_OG_IMAGE = "https://luxeresin-art.pages.dev/og-image.jpg";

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

const toSafePositiveNumber = (val) => {
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : 0;
};

const formatInr = (val) => {
  const num = Number(val);
  const safe = Number.isFinite(num) ? Math.max(0, num) : 0;
  return safe.toLocaleString("en-IN");
};

const isSafeImageUrl = (url) => {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const getErrorMessage = (err, fallback) =>
  typeof err === "string"
    ? err
    : err?.response?.data?.message || err?.message || fallback;

const SharedSkyStyles = () => (
  <style>{`
    @keyframes cloudGlideLeft {
      0% { transform: translate3d(0%, 0, 0); }
      100% { transform: translate3d(-50%, 0, 0); }
    }
    @keyframes cloudGlideRight {
      0% { transform: translate3d(-50%, 0, 0); }
      100% { transform: translate3d(0%, 0, 0); }
    }
    @keyframes sheenSweep {
      0% { transform: translateX(-140%) skewX(-20deg); }
      100% { transform: translateX(240%) skewX(-20deg); }
    }
    .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
    .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
    .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }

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
);

const SkyBackdrop = () => (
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

    <div className="absolute inset-x-0 top-[30%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
      {[0, 1].map((panel) => (
        <div key={panel} className="relative w-1/2 h-full shrink-0">
          <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
          <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
          <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
        </div>
      ))}
    </div>

    <div className="absolute inset-x-0 top-[62%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
      {[0, 1].map((panel) => (
        <div key={panel} className="relative w-1/2 h-full shrink-0">
          <CloudCluster className="absolute top-10 left-[8%]" scale={1.2} />
          <CloudCluster className="absolute top-22 left-[46%]" scale={0.95} />
          <CloudCluster className="absolute top-8 left-[78%]" scale={1.15} />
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
);

const SingleProductView = ({ slug }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { currentProduct, singleLoading, singleError } = useSelector(
    (state) => state.products || {}
  );
  const { isAuthenticated } = useSelector((state) => state.auth || {});

  // States (key={slug} ki wajah se naye product par automatically reset hongi)
  const [mainImage, setMainImage] = useState("");
  const [selectedColor, setSelectedColor] = useState("");
  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedAddons, setSelectedAddons] = useState([]);
  const [addingToCart, setAddingToCart] = useState(false);

  // Desktop Loupe Zoom + Cursor Lens Reticle + Fullscreen Lightbox
  const [isZooming, setIsZooming] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [openAccordion, setOpenAccordion] = useState("craft");

  const addLockRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (slug) {
      dispatch(fetchProductBySlug(slug));
    }
    return () => {
      dispatch(clearSingleProduct());
    };
  }, [dispatch, slug]);

  // Safe Product Images List (hooks se pehle derive kar liya taaki lightbox keyboard nav use kar sake)
  const rawProductImages = currentProduct?.images;
  const productImages = useMemo(() => {
    if (!Array.isArray(rawProductImages)) return [];
    return rawProductImages.filter(isSafeImageUrl);
  }, [rawProductImages]);

  // Lightbox keyboard navigation (Esc / Left / Right)
  useEffect(() => {
    if (!lightboxOpen) return undefined;
    const handleKey = (e) => {
      if (e.key === "Escape") {
        setLightboxOpen(false);
      } else if (e.key === "ArrowRight" && productImages.length > 1) {
        setMainImage((prev) => {
          const cur = prev || productImages[0] || "";
          const idx = Math.max(0, productImages.indexOf(cur));
          return productImages[(idx + 1) % productImages.length];
        });
      } else if (e.key === "ArrowLeft" && productImages.length > 1) {
        setMainImage((prev) => {
          const cur = prev || productImages[0] || "";
          const idx = Math.max(0, productImages.indexOf(cur));
          return productImages[
            (idx - 1 + productImages.length) % productImages.length
          ];
        });
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [lightboxOpen, productImages]);

  // Base pricing (SEO schema aur UI dono ke liye safe derivation)
  const basePrice = toSafePositiveNumber(currentProduct?.basePrice);
  const discountPrice = toSafePositiveNumber(currentProduct?.discountPrice);
  const hasDiscount = discountPrice > 0 && discountPrice < basePrice;
  const effectiveBasePrice = hasDiscount ? discountPrice : basePrice;

  const seoImage = productImages[0] || DEFAULT_OG_IMAGE;

  const productSchema = useMemo(() => {
    if (!currentProduct) return null;

    return {
      "@context": "https://schema.org",
      "@type": "Product",
      name: currentProduct.name,
      image:
        Array.isArray(currentProduct.images) && currentProduct.images.length > 0
          ? currentProduct.images
          : [DEFAULT_OG_IMAGE],
      description:
        currentProduct.description ||
        `Handcrafted ${currentProduct.name} poured in small batches by LuxeResin Art.`,
      brand: {
        "@type": "Brand",
        name: "LuxeResin Art",
      },
      offers: {
        "@type": "Offer",
        url: `https://luxeresin-art.pages.dev/product/${currentProduct.slug || slug}`,
        priceCurrency: "INR",
        price: effectiveBasePrice,
        availability: currentProduct.inStock
          ? "https://schema.org/InStock"
          : "https://schema.org/OutOfStock",
      },
    };
  }, [currentProduct, effectiveBasePrice, slug]);

  // Hooks hamesha early returns se pehle call honge
  useSEO({
    title:
      currentProduct?.name ||
      (singleLoading ? "Loading Artifact" : "Artifact Not Found"),
    description:
      currentProduct?.description ||
      "Explore handcrafted resin wall clocks and sacred devotional frames by LuxeResin Art.",
    image: seoImage,
    path: `/product/${currentProduct?.slug || slug}`,
    noIndex: !singleLoading && (Boolean(singleError) || !currentProduct),
    schema: productSchema,
  });

  if (singleLoading) {
    return (
      <div className="relative min-h-screen bg-[#2C64BC] flex items-center justify-center px-4">
        <SharedSkyStyles />
        <SkyBackdrop />
        <div className="relative z-10 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] px-8 py-7 shadow-[0_28px_60px_-15px_rgba(12,35,82,0.5)] flex flex-col items-center gap-4 text-center">
          <div className="w-11 h-11 rounded-full border-4 border-[#DCE9FA] border-t-[#1B4B9C] animate-spin" />
          <p className="font-black text-[#462E25] uppercase tracking-[0.24em] text-xs">
            Decoding The Vault...
          </p>
        </div>
      </div>
    );
  }

  if (singleError) {
    return (
      <div className="relative min-h-screen bg-[#2C64BC] flex items-center justify-center px-4">
        <SharedSkyStyles />
        <SkyBackdrop />
        <div className="relative z-10 max-w-md w-full bg-[#FFFDFB]/95 backdrop-blur-xl border border-white rounded-[28px] p-8 text-center shadow-2xl space-y-4">
          <p className="text-xs font-black uppercase tracking-[0.22em] text-red-600">
            Vault Error
          </p>
          <p className="text-sm font-bold text-[#462E25]">
            {getErrorMessage(singleError, "Unable to load this artifact.")}
          </p>
          <button
            type="button"
            onClick={() => navigate("/products")}
            className="px-6 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] cursor-pointer transition-colors"
          >
            Explore Collection
          </button>
        </div>
      </div>
    );
  }

  if (!currentProduct) {
    return (
      <div className="relative min-h-screen bg-[#2C64BC] flex items-center justify-center px-4">
        <SharedSkyStyles />
        <SkyBackdrop />
        <div className="relative z-10 max-w-md w-full bg-[#FFFDFB]/95 backdrop-blur-xl border border-white rounded-[28px] p-8 text-center shadow-2xl space-y-4">
          <p className="text-3xl">✦</p>
          <h2 className="text-xl font-black text-[#462E25]">
            Artifact Not Found
          </h2>
          <p className="text-xs font-medium text-[#462E25]/70">
            This handcrafted resin piece may have been archived or moved.
          </p>
          <button
            type="button"
            onClick={() => navigate("/products")}
            className="px-6 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] cursor-pointer transition-colors"
          >
            Back to Collection
          </button>
        </div>
      </div>
    );
  }

  // Safe Product Options Arrays
  const productColors = Array.isArray(currentProduct.colors)
    ? currentProduct.colors.filter(Boolean)
    : [];
  const productSizes = Array.isArray(currentProduct.sizes)
    ? currentProduct.sizes.filter((s) => s && s.sizeLabel)
    : [];
  const productAddons = Array.isArray(currentProduct.addons)
    ? currentProduct.addons.filter((a) => a && a.addonName)
    : [];

  // Derived Defaults
  const displayedMainImage =
    (isSafeImageUrl(mainImage) ? mainImage : "") ||
    productImages[0] ||
    "/og-image.jpg";
  const galleryThumbnails =
    productImages.length > 0 ? productImages : [displayedMainImage];
  const activeImageIndex = Math.max(
    0,
    galleryThumbnails.indexOf(displayedMainImage)
  );
  const activeColor = selectedColor || productColors[0] || "";
  const activeSize = selectedSize || productSizes[0] || null;

  // DYNAMIC PRICE CALCULATOR (Discount + Size + Addons — exact Cart/Checkout sync)
  const rawSizeExtra = Number(activeSize?.priceModifier);
  const sizeExtra = Number.isFinite(rawSizeExtra) ? rawSizeExtra : 0;
  const addonsExtra = selectedAddons.reduce((sum, addonName) => {
    const addon = productAddons.find((a) => a.addonName === addonName);
    return sum + toSafePositiveNumber(addon?.extraPrice);
  }, 0);

  const finalPrice = Math.max(0, effectiveBasePrice + sizeExtra + addonsExtra);
  const originalFinalPrice = Math.max(0, basePrice + sizeExtra + addonsExtra);
  const totalSavings = hasDiscount
    ? Math.max(0, originalFinalPrice - finalPrice)
    : 0;
  const discountPercent =
    hasDiscount && basePrice > 0
      ? Math.round(((basePrice - discountPrice) / basePrice) * 100)
      : 0;

  const liveStockCount = Number(currentProduct.stock);
  const showLowStockPill =
    currentProduct.inStock &&
    Number.isFinite(liveStockCount) &&
    liveStockCount > 0 &&
    liveStockCount <= 5;
  const categoryLabel =
    typeof currentProduct.category === "object"
      ? currentProduct.category?.name
      : "";
  const escapedZoomUrl = displayedMainImage.replace(/"/g, '\\"');
  const leadDaysLabel = currentProduct.leadTimeDays
    ? `${currentProduct.leadTimeDays} Days`
    : "5–7 Days";

  // Addon Toggle Handler
  const toggleAddon = (addonName) => {
    setSelectedAddons((prev) =>
      prev.includes(addonName)
        ? prev.filter((item) => item !== addonName)
        : [...prev, addonName]
    );
  };

  const handlePrevImage = () => {
    if (galleryThumbnails.length <= 1) return;
    const prevIdx =
      (activeImageIndex - 1 + galleryThumbnails.length) %
      galleryThumbnails.length;
    setMainImage(galleryThumbnails[prevIdx]);
  };

  const handleNextImage = () => {
    if (galleryThumbnails.length <= 1) return;
    const nextIdx = (activeImageIndex + 1) % galleryThumbnails.length;
    setMainImage(galleryThumbnails[nextIdx]);
  };

  const handleMouseMove = (e) => {
    const { left, top, width, height } =
      e.currentTarget.getBoundingClientRect();
    if (!width || !height) return;
    const x = Math.min(100, Math.max(0, ((e.clientX - left) / width) * 100));
    const y = Math.min(100, Math.max(0, ((e.clientY - top) / height) * 100));
    setZoomPos({ x, y });
  };

  const handleCopyProductLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("Artifact link copied! 🔗");
    } catch {
      toast.error("Could not copy link.");
    }
  };

  const handleAddToVault = async () => {
    if (!currentProduct.inStock || addLockRef.current || addingToCart) return;

    if (!isAuthenticated) {
      toast.error("Please login to add artifacts to your bag.");
      navigate("/login");
      return;
    }

    addLockRef.current = true;
    setAddingToCart(true);

    try {
      await dispatch(
        addToCart({
          productId: currentProduct._id,
          quantity: 1,
          selectedSize: activeSize?.sizeLabel || "Standard",
          selectedColor: activeColor || "Default",
          selectedAddons,
        })
      ).unwrap();
      toast.success(`${currentProduct.name} forged into your vault! 💎`);
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to add item to Cart."));
    } finally {
      if (isMountedRef.current) setAddingToCart(false);
      addLockRef.current = false;
    }
  };

  const accordionItems = [
    {
      id: "craft",
      title: "Craftsmanship & Material Specs",
      body: "Each piece is hand-poured in small studio batches using non-yellowing, UV-stabilized crystal epoxy resin, metallic leafing, and mineral pigments. Minor organic wave variations make every piece genuinely one-of-a-kind.",
    },
    {
      id: "care",
      title: "Resin Finish & Care Guide",
      body: "Wipe gently with a dry or slightly damp microfibre cloth. Avoid harsh chemical cleaners, abrasive scrubbers, or prolonged direct afternoon sunlight to preserve the mirror-glass gloss for years.",
    },
    {
      id: "shipping",
      title: "Insured Studio Packaging & Delivery",
      body: `Dispatched in multi-layer bubble-armoured wooden/corrugated studio casing within ${leadDaysLabel}. Orders above ₹5,000 include complimentary pan-India insured delivery.`,
    },
  ];

  return (
    <div className="relative bg-[#2C64BC] min-h-screen pb-28 md:pb-24 text-[#462E25] selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
      <SharedSkyStyles />
      <SkyBackdrop />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 md:pt-14">
        {/* TOP NAVIGATION BAR */}
        <div className="mb-7 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#FFFDFB]/92 hover:bg-[#FFFDFB] backdrop-blur-xl border border-white text-[11px] font-black uppercase tracking-[0.18em] text-[#462E25] hover:text-[#1B4B9C] shadow-[0_12px_26px_-10px_rgba(16,42,92,0.42)] hover:-translate-x-0.5 transition-all cursor-pointer"
          >
            <span>←</span> Back to Vault
          </button>

          <div className="flex items-center gap-2.5">
            {categoryLabel && (
              <span className="px-4 py-1.5 rounded-full bg-[#FFFDFB]/90 backdrop-blur-xl border border-white text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C] shadow-sm">
                ✦ {categoryLabel}
              </span>
            )}
            <button
              type="button"
              onClick={handleCopyProductLink}
              title="Copy product link"
              className="px-3.5 py-1.5 rounded-full bg-[#FFFDFB]/90 hover:bg-[#FFFDFB] backdrop-blur-xl border border-white text-[10px] font-black uppercase tracking-[0.16em] text-[#462E25] hover:text-[#1B4B9C] shadow-sm transition-colors cursor-pointer"
            >
              🔗 Share
            </button>
          </div>
        </div>

        {/* MAIN 2-COLUMN SPLIT (Default items-stretch rakha hai taaki Left Column full height stretch ho aur md:sticky 100% pin rahe!) */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-8 lg:gap-12">
          {/* LEFT: PINNED STICKY GALLERY STUDIO STAGE */}
          <div
            className={`md:col-span-6 relative ${
              isZooming ? "z-40" : "z-20"
            }`}
          >
            <div className="md:sticky md:top-24 space-y-4">
              {/* Main Porcelain Image Frame + Scroll-Synced Zoom Loupe Anchor */}
              <div className="relative p-2.5 sm:p-3 rounded-[30px] bg-[#FFFDFB]/95 backdrop-blur-xl border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.18)]">
                <div
                  className="aspect-square bg-[#E5EFFA] rounded-[22px] overflow-hidden relative cursor-crosshair group"
                  onMouseEnter={() => setIsZooming(true)}
                  onMouseLeave={() => setIsZooming(false)}
                  onMouseMove={handleMouseMove}
                >
                  <img
                    src={displayedMainImage}
                    alt={currentProduct.name}
                    className="w-full h-full object-cover transition-transform duration-500"
                  />

                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#10254D]/25 via-transparent to-transparent" />

                  {/* DESKTOP CURSOR LENS RETICLE (Follows mouse smoothly) */}
                  {isZooming && (
                    <div
                      aria-hidden="true"
                      className="hidden lg:block pointer-events-none absolute w-36 h-36 -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-white bg-[#FFFDFB]/20 backdrop-blur-[1px] shadow-[0_0_24px_rgba(27,75,156,0.4)] z-10"
                      style={{
                        left: `${zoomPos.x}%`,
                        top: `${zoomPos.y}%`,
                      }}
                    />
                  )}

                  {/* TOP-LEFT STATUS & DISCOUNT BADGES */}
                  <div className="absolute top-3.5 left-3.5 z-10 flex flex-col gap-2 items-start pointer-events-none">
                    {hasDiscount && discountPercent > 0 && (
                      <span className="px-3 py-1 rounded-full bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider shadow-md">
                        {discountPercent}% OFF
                      </span>
                    )}
                    {showLowStockPill && (
                      <span className="px-3 py-1 rounded-full bg-[#FFFDFB]/95 border border-white text-amber-700 text-[10px] font-black uppercase tracking-wider shadow-md">
                        ⚡ Only {liveStockCount} Left
                      </span>
                    )}
                    {!currentProduct.inStock && (
                      <span className="px-3 py-1 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-wider shadow-md">
                        Sold Out
                      </span>
                    )}
                  </div>

                  {/* TOP-RIGHT FLOATING COLLECTOR'S VAULT HEART + FULLSCREEN BUTTON */}
                  <div
                    className="absolute top-3.5 right-3.5 z-20 flex flex-col items-center gap-2"
                    onMouseEnter={(e) => {
                      e.stopPropagation();
                      setIsZooming(false);
                    }}
                    onMouseMove={(e) => e.stopPropagation()}
                  >
                    <WishlistHeartButton product={currentProduct} />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsZooming(false);
                        setLightboxOpen(true);
                      }}
                      title="Open fullscreen gallery"
                      aria-label="Open fullscreen gallery"
                      className="w-10 h-10 rounded-full bg-[#FFFDFB]/90 hover:bg-[#462E25] border border-white text-[#462E25] hover:text-[#F7ECE6] shadow-[0_10px_24px_-8px_rgba(16,42,92,0.48)] flex items-center justify-center text-sm font-black backdrop-blur-xl transition-all cursor-pointer"
                    >
                      ⤢
                    </button>
                  </div>

                  {/* GALLERY PREV / NEXT ARROWS (Multiple Images) */}
                  {galleryThumbnails.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Previous product view"
                        onMouseEnter={() => setIsZooming(false)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePrevImage();
                        }}
                        className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#FFFDFB]/92 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] border border-white shadow-md flex items-center justify-center font-black transition-colors cursor-pointer"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        aria-label="Next product view"
                        onMouseEnter={() => setIsZooming(false)}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleNextImage();
                        }}
                        className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-[#FFFDFB]/92 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] border border-white shadow-md flex items-center justify-center font-black transition-colors cursor-pointer"
                      >
                        ›
                      </button>
                    </>
                  )}

                  {/* BOTTOM OVERLAY: ZOOM HINT & IMAGE COUNTER */}
                  <div className="pointer-events-none absolute bottom-3.5 inset-x-3.5 flex items-center justify-between gap-2">
                    <span className="hidden lg:inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[10px] font-extrabold uppercase tracking-wider text-[#462E25] shadow-sm">
                      🔍 Hover to magnify resin detail
                    </span>
                    <span className="ml-auto px-3 py-1 rounded-full bg-[#462E25]/88 backdrop-blur-md text-[10px] font-black tracking-widest text-[#F7ECE6]">
                      {activeImageIndex + 1} / {galleryThumbnails.length}
                    </span>
                  </div>
                </div>

                {/* SCROLL-SYNCED DESKTOP 2.2x ZOOM LOUPE (Always aligns beside sticky image!) */}
                {isZooming && (
                  <div
                    aria-hidden="true"
                    className="hidden lg:block absolute top-0 left-[calc(100%+2rem)] xl:left-[calc(100%+3rem)] w-full aspect-square z-50 bg-[#FFFDFB] pointer-events-none rounded-[30px] shadow-[0_38px_90px_-15px_rgba(10,29,68,0.75)] border-4 border-white overflow-hidden"
                    style={{
                      backgroundImage: `url("${escapedZoomUrl}")`,
                      backgroundSize: "225%",
                      backgroundRepeat: "no-repeat",
                      backgroundPosition: `${zoomPos.x}% ${zoomPos.y}%`,
                    }}
                  >
                    <div className="absolute bottom-4 left-4 px-3.5 py-1.5 rounded-full bg-[#462E25]/88 text-[#F7ECE6] text-[10px] font-black uppercase tracking-[0.2em] backdrop-blur-md">
                      2.2× Studio Finish Magnifier
                    </div>
                  </div>
                )}
              </div>

              {/* THUMBNAIL DOCK (Hamesha Left Image Ke Neeche Clean Porcelain Bar Mein) */}
              <div className="p-3 rounded-[22px] bg-[#FFFDFB]/90 backdrop-blur-xl border border-white shadow-[0_18px_38px_-14px_rgba(12,35,82,0.42)]">
                <div className="flex items-center justify-between px-1 mb-2">
                  <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#2B5CA8]">
                    Studio Gallery Views
                  </span>
                  <span className="text-[10px] font-bold text-[#462E25]/60">
                    Tap or hover to switch
                  </span>
                </div>
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {galleryThumbnails.map((img, idx) => {
                    const isActive = displayedMainImage === img;
                    return (
                      <button
                        key={`${img}-${idx}`}
                        type="button"
                        onClick={() => setMainImage(img)}
                        onMouseEnter={() => setMainImage(img)}
                        aria-label={`View image ${idx + 1}`}
                        className={`w-[74px] h-[74px] sm:w-20 sm:h-20 flex-shrink-0 rounded-2xl overflow-hidden border-2 p-1 bg-[#FFFDFB] transition-all cursor-pointer ${
                          isActive
                            ? "border-[#1B4B9C] ring-2 ring-[#356EC4]/25 scale-[1.03] shadow-md"
                            : "border-[#462E25]/12 opacity-75 hover:opacity-100 hover:border-[#2B5CA8]/50"
                        }`}
                      >
                        <img
                          src={img}
                          alt={`${currentProduct.name} - view ${idx + 1}`}
                          className="w-full h-full object-cover rounded-xl"
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* QUICK STUDIO TRUST STRIP (Pinned neatly below gallery on desktop) */}
              <div className="hidden md:grid grid-cols-3 gap-2.5 text-center">
                <div className="p-3 rounded-2xl bg-[#FFFDFB]/90 backdrop-blur-xl border border-white shadow-sm">
                  <p className="text-base">✨</p>
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#462E25] mt-0.5">
                    UV Crystal Resin
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FFFDFB]/90 backdrop-blur-xl border border-white shadow-sm">
                  <p className="text-base">🛡️</p>
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#462E25] mt-0.5">
                    Insured Transit
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-[#FFFDFB]/90 backdrop-blur-xl border border-white shadow-sm">
                  <p className="text-base">🎨</p>
                  <p className="text-[10px] font-black uppercase tracking-wider text-[#462E25] mt-0.5">
                    Small Batch Art
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: SCROLLABLE FROSTED PORCELAIN ATELIER CONFIGURATOR */}
          <div className="md:col-span-6 relative z-10 space-y-6">
            <div className="relative overflow-hidden bg-[#FFFDFB]/95 backdrop-blur-xl rounded-[30px] border border-white p-6 sm:p-8 lg:p-9 shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.18)]">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

              {/* Eyebrow & Title */}
              <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20 mb-3">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-[#356EC4]" />
                </span>
                <span className="text-[10px] font-black text-[#1B4B9C] uppercase tracking-[0.24em]">
                  Exclusive Hand-Poured Artifact
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-black text-[#462E25] tracking-tight leading-[1.12]">
                {currentProduct.name}
              </h1>

              {/* DYNAMIC MAIN PRICE + LIVE CONFIGURATION BREAKDOWN */}
              <div className="mt-5 p-4 sm:p-5 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/20 space-y-2.5">
                <div className="flex items-baseline flex-wrap gap-3">
                  <p className="text-3xl sm:text-4xl font-black text-[#462E25] tracking-tight font-mono">
                    ₹{formatInr(finalPrice)}
                  </p>

                  {hasDiscount && (
                    <>
                      <span className="text-base sm:text-lg font-bold text-[#462E25]/45 line-through font-mono">
                        ₹{formatInr(originalFinalPrice)}
                      </span>
                      <span className="px-2.5 py-1 text-[10px] font-black uppercase tracking-wider rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                        Save ₹{formatInr(totalSavings)} ({discountPercent}% OFF)
                      </span>
                    </>
                  )}
                </div>

                {(sizeExtra !== 0 || addonsExtra > 0) && (
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-[#2B5CA8]">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/15">
                      Base: ₹{formatInr(effectiveBasePrice)}
                    </span>
                    {sizeExtra !== 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/15">
                        Size:{" "}
                        {sizeExtra > 0
                          ? `+₹${formatInr(sizeExtra)}`
                          : `-₹${formatInr(Math.abs(sizeExtra))}`}
                      </span>
                    )}
                    {addonsExtra > 0 && (
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/15">
                        Add-ons: +₹{formatInr(addonsExtra)}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-[#462E25]/65">
                  <span>Inclusive of protective studio packaging</span>
                  {finalPrice >= 5000 ? (
                    <span className="text-emerald-700 font-extrabold">
                      ✦ Complimentary Insured Shipping
                    </span>
                  ) : (
                    <span>Free insured shipping on ₹5,000+</span>
                  )}
                </div>
              </div>

              {/* AVAILABILITY & LEAD TIME STRIP */}
              <div className="mt-5 flex flex-wrap items-center gap-2.5 text-xs font-extrabold uppercase tracking-wider">
                <span
                  className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border ${
                    currentProduct.inStock
                      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                      : "bg-red-50 text-red-700 border-red-200"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      currentProduct.inStock
                        ? "bg-emerald-500 animate-pulse"
                        : "bg-red-500"
                    }`}
                  />
                  {currentProduct.inStock ? "In Stock" : "Sold Out"}
                </span>

                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/20 text-[#462E25]">
                  <span>⏱</span> Craft Time:{" "}
                  <span className="text-[#1B4B9C]">{leadDaysLabel}</span>
                </span>
              </div>

              {/* COLORS SELECTION */}
              {productColors.length > 0 && (
                <div className="mt-7 pt-6 border-t border-[#462E25]/10">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[10px] font-black tracking-[0.22em] text-[#462E25]/70 uppercase">
                      Edition Color
                    </h3>
                    <span className="text-xs font-extrabold text-[#1B4B9C]">
                      {activeColor}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    {productColors.map((color, idx) => {
                      const isSelected = activeColor === color;
                      return (
                        <button
                          key={`${color}-${idx}`}
                          type="button"
                          onClick={() => setSelectedColor(color)}
                          className={`px-4 py-2.5 rounded-full text-xs font-extrabold uppercase tracking-wider border transition-all cursor-pointer ${
                            isSelected
                              ? "bg-[#462E25] text-[#F7ECE6] border-[#462E25] shadow-md -translate-y-0.5"
                              : "bg-[#F4F8FD] text-[#462E25] border-[#2B5CA8]/20 hover:border-[#1B4B9C]/50 hover:bg-[#E5EFFA]"
                          }`}
                        >
                          {color}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* SIZES SELECTION */}
              {productSizes.length > 0 && (
                <div className="mt-7 pt-6 border-t border-[#462E25]/10">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-[10px] font-black tracking-[0.22em] text-[#462E25]/70 uppercase">
                      Dimensions
                    </h3>
                    {activeSize?.sizeLabel && (
                      <span className="text-xs font-extrabold text-[#1B4B9C]">
                        {activeSize.sizeLabel}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3">
                    {productSizes.map((size, idx) => {
                      const isSelected =
                        activeSize?.sizeLabel === size.sizeLabel;
                      const modifier = Number(size.priceModifier);
                      const hasValidMod =
                        Number.isFinite(modifier) && modifier !== 0;

                      return (
                        <button
                          key={`${size.sizeLabel}-${idx}`}
                          type="button"
                          onClick={() => setSelectedSize(size)}
                          className={`px-4 py-3 rounded-2xl text-xs font-extrabold uppercase tracking-wider border transition-all flex flex-col items-start min-w-[108px] cursor-pointer ${
                            isSelected
                              ? "bg-[#E5EFFA] border-[#1B4B9C] text-[#1B4B9C] ring-2 ring-[#356EC4]/20 shadow-sm -translate-y-0.5"
                              : "bg-[#F4F8FD] border-[#462E25]/15 text-[#462E25] hover:border-[#2B5CA8]/45"
                          }`}
                        >
                          <span className="font-black">{size.sizeLabel}</span>
                          {hasValidMod && (
                            <span
                              className={`text-[10px] mt-1 font-bold ${
                                isSelected
                                  ? "text-[#462E25]"
                                  : "text-[#462E25]/60"
                              }`}
                            >
                              {modifier > 0
                                ? `+₹${formatInr(modifier)}`
                                : `-₹${formatInr(Math.abs(modifier))}`}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ADDONS SELECTION */}
              {productAddons.length > 0 && (
                <div className="mt-7 pt-6 border-t border-[#462E25]/10">
                  <h3 className="text-[10px] font-black tracking-[0.22em] text-[#462E25]/70 uppercase mb-3">
                    Enhance Your Artifact
                  </h3>
                  <div className="space-y-2.5">
                    {productAddons.map((addon, idx) => {
                      const isSelected = selectedAddons.includes(
                        addon.addonName
                      );
                      return (
                        <button
                          key={`${addon.addonName}-${idx}`}
                          type="button"
                          onClick={() => toggleAddon(addon.addonName)}
                          aria-pressed={isSelected}
                          className={`w-full flex items-center justify-between gap-3 p-4 rounded-2xl border text-left cursor-pointer transition-all ${
                            isSelected
                              ? "border-[#1B4B9C] bg-[#E5EFFA]/85 ring-1 ring-[#356EC4]/25 shadow-sm"
                              : "border-[#462E25]/12 bg-[#F4F8FD] hover:border-[#2B5CA8]/40"
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span
                              className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                                isSelected
                                  ? "border-[#462E25] bg-[#462E25] text-[#F7ECE6]"
                                  : "border-[#462E25]/30 bg-[#FFFDFB]"
                              }`}
                            >
                              {isSelected && (
                                <span className="text-[11px] font-black">
                                  ✓
                                </span>
                              )}
                            </span>
                            <span
                              className={`text-sm font-extrabold truncate ${
                                isSelected
                                  ? "text-[#1B4B9C]"
                                  : "text-[#462E25]"
                              }`}
                            >
                              {addon.addonName}
                            </span>
                          </div>
                          <span className="text-xs font-black text-[#462E25] font-mono shrink-0">
                            +₹{formatInr(addon.extraPrice)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* PRIMARY CTA + SAVE TO VAULT */}
              <div className="mt-8 pt-6 border-t border-[#462E25]/10 flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  disabled={!currentProduct.inStock || addingToCart}
                  onClick={handleAddToVault}
                  className="btn-sheen relative overflow-hidden flex-1 py-4 px-6 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs sm:text-sm font-extrabold uppercase tracking-[0.18em] rounded-full hover:-translate-y-0.5 active:translate-y-0 transition-all duration-300 disabled:opacity-45 disabled:hover:translate-y-0 shadow-[0_18px_36px_-10px_rgba(16,32,68,0.55)] cursor-pointer"
                >
                  {!currentProduct.inStock
                    ? "Currently Unavailable"
                    : addingToCart
                    ? "Adding to Vault..."
                    : `Add to Vault — ₹${formatInr(finalPrice)}`}
                </button>

                <WishlistHeartButton
                  product={currentProduct}
                  variant="pill"
                  className="py-4 px-5"
                />
              </div>

              {/* DESCRIPTION */}
              <div className="mt-8 pt-6 border-t border-[#462E25]/10">
                <h2 className="text-[10px] font-black tracking-[0.24em] text-[#2B5CA8] uppercase mb-2.5">
                  The Masterpiece
                </h2>
                <p className="text-sm text-[#462E25]/82 leading-relaxed font-medium">
                  {currentProduct.description}
                </p>
              </div>

              {/* LUXURY ATELIER ACCORDIONS */}
              <div className="mt-7 pt-6 border-t border-[#462E25]/10 space-y-2.5">
                {accordionItems.map((section) => {
                  const isOpen = openAccordion === section.id;
                  return (
                    <div
                      key={section.id}
                      className="rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/15 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setOpenAccordion(isOpen ? "" : section.id)
                        }
                        aria-expanded={isOpen}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#E5EFFA]/70 transition-colors"
                      >
                        <span className="text-xs font-black uppercase tracking-[0.14em] text-[#462E25]">
                          {section.title}
                        </span>
                        <span className="w-6 h-6 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/20 text-[#1B4B9C] flex items-center justify-center text-xs font-black shrink-0">
                          {isOpen ? "−" : "+"}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 text-xs font-medium text-[#462E25]/78 leading-relaxed">
                          {section.body}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* BESPOKE COMMISSION CALLOUT */}
              <div className="mt-7 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#E5EFFA] via-[#F4F8FD] to-[#FFFDFB] border border-[#2B5CA8]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-[#1B4B9C]">
                    Need Custom Colours or Name Engraving?
                  </p>
                  <p className="text-xs font-medium text-[#462E25]/75 mt-0.5">
                    Request a bespoke version poured to match your interior.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => navigate("/custom-art")}
                  className="shrink-0 px-4 py-2 rounded-full bg-[#1B4B9C] hover:bg-[#462E25] text-[#FFFDFB] text-[10px] font-extrabold uppercase tracking-[0.16em] transition-colors cursor-pointer self-start sm:self-center"
                >
                  ✦ Custom Art
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* PRODUCT REVIEWS */}
        <div className="mt-16">
          <ProductReviews productId={currentProduct._id} />
        </div>
      </div>

      {/* MOBILE STICKY BOTTOM PURCHASE BAR */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-40 px-4 py-3 bg-[#FFFDFB]/95 backdrop-blur-xl border-t border-[#2B5CA8]/20 shadow-[0_-12px_30px_-10px_rgba(12,35,82,0.35)] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wider text-[#2B5CA8] truncate">
            {activeSize?.sizeLabel || "Standard"}
            {activeColor ? ` • ${activeColor}` : ""}
          </p>
          <p className="text-lg font-black text-[#462E25] font-mono leading-tight">
            ₹{formatInr(finalPrice)}
          </p>
        </div>
        <button
          type="button"
          disabled={!currentProduct.inStock || addingToCart}
          onClick={handleAddToVault}
          className="btn-sheen relative overflow-hidden px-6 py-3 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.16em] shadow-md disabled:opacity-45 cursor-pointer shrink-0"
        >
          {!currentProduct.inStock
            ? "Sold Out"
            : addingToCart
            ? "Adding..."
            : "Add to Vault"}
        </button>
      </div>

      {/* FULLSCREEN HD STUDIO LIGHTBOX MODAL */}
      {lightboxOpen && (
        <div
          onClick={() => setLightboxOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Product gallery fullscreen preview"
          className="fixed inset-0 z-[80] bg-[#0B1E42]/90 backdrop-blur-lg flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl w-full flex flex-col items-center gap-4"
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close fullscreen preview"
              className="self-end w-10 h-10 rounded-full bg-[#FFFDFB] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] font-black text-sm flex items-center justify-center shadow-lg transition-colors cursor-pointer"
            >
              ✕
            </button>

            <div className="relative w-full max-h-[75vh] bg-[#FFFDFB] p-2 rounded-[26px] border-2 border-white shadow-2xl flex items-center justify-center overflow-hidden">
              <img
                src={displayedMainImage}
                alt={currentProduct.name}
                className="max-h-[72vh] w-auto object-contain rounded-[20px]"
              />

              {galleryThumbnails.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={handlePrevImage}
                    aria-label="Previous image"
                    className="absolute left-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#FFFDFB]/95 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] shadow-lg font-black flex items-center justify-center cursor-pointer transition-colors"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    onClick={handleNextImage}
                    aria-label="Next image"
                    className="absolute right-4 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-[#FFFDFB]/95 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] shadow-lg font-black flex items-center justify-center cursor-pointer transition-colors"
                  >
                    ›
                  </button>
                </>
              )}
            </div>

            {galleryThumbnails.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto max-w-full pb-1">
                {galleryThumbnails.map((img, idx) => (
                  <button
                    key={`lb-${img}-${idx}`}
                    type="button"
                    onClick={() => setMainImage(img)}
                    className={`w-16 h-16 rounded-xl overflow-hidden border-2 p-0.5 bg-[#FFFDFB] shrink-0 cursor-pointer transition-all ${
                      displayedMainImage === img
                        ? "border-[#508AD9] scale-105"
                        : "border-white/40 opacity-65 hover:opacity-100"
                    }`}
                  >
                    <img
                      src={img}
                      alt={`View ${idx + 1}`}
                      className="w-full h-full object-cover rounded-lg"
                    />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const SingleProduct = () => {
  const { slug } = useParams();
  return <SingleProductView key={slug} slug={slug} />;
};

export default SingleProduct;