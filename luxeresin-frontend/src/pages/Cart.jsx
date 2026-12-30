import { useState, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import {
  fetchCart,
  updateCartItemQty,
  removeCartItem,
  applyCouponCode,
  removeCoupon,
} from "../features/cart/cartSlice";
import toast from "react-hot-toast";

const FREE_SHIPPING_THRESHOLD = 5000;
const STANDARD_SHIPPING_FEE = 250;
const MAX_COUPON_LENGTH = 32;
const MAX_ITEM_QTY = 20;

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
  const hasPaise = Math.abs(safe % 1) > 0.0001;
  return safe.toLocaleString("en-IN", {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0,
  });
};

// Defense-in-depth image URL guard (blocks javascript: / untrusted schemes)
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

const getAddonName = (addon) =>
  typeof addon === "string"
    ? addon.trim()
    : String(addon?.addonName || "").trim();

// Single Product & Checkout ke exact formula se synced unit + line price calculator (Crash-Proof)
const getItemPricing = (item) => {
  const product = item?.product;
  const rawQty = Number(item?.quantity);
  const quantity =
    Number.isFinite(rawQty) && rawQty >= 1 ? Math.floor(rawQty) : 1;

  if (!product || typeof product !== "object") {
    return {
      unitPrice: 0,
      originalUnitPrice: 0,
      lineTotal: 0,
      originalLineTotal: 0,
      quantity,
      hasDiscount: false,
    };
  }

  const basePrice = toSafePositiveNumber(product.basePrice);
  const discountPrice = toSafePositiveNumber(product.discountPrice);
  const hasDiscount = discountPrice > 0 && discountPrice < basePrice;
  const effectiveBase = hasDiscount ? discountPrice : basePrice;

  const sizesList = Array.isArray(product.sizes) ? product.sizes : [];
  const matchedSize = sizesList.find(
    (s) => s?.sizeLabel === item?.selectedSize
  );
  const rawSizeExtra = Number(matchedSize?.priceModifier);
  const sizeExtra = Number.isFinite(rawSizeExtra) ? rawSizeExtra : 0;

  const selectedAddonsList = Array.isArray(item?.selectedAddons)
    ? item.selectedAddons
    : [];
  const productAddonsList = Array.isArray(product.addons) ? product.addons : [];

  const addonsExtra = selectedAddonsList.reduce((sum, addonEntry) => {
    if (
      addonEntry &&
      typeof addonEntry === "object" &&
      addonEntry.extraPrice != null
    ) {
      return sum + toSafePositiveNumber(addonEntry.extraPrice);
    }
    const name = getAddonName(addonEntry);
    if (!name) return sum;
    const matchedAddon = productAddonsList.find((a) => a?.addonName === name);
    return sum + toSafePositiveNumber(matchedAddon?.extraPrice);
  }, 0);

  const unitPrice = Math.max(0, effectiveBase + sizeExtra + addonsExtra);
  const originalUnitPrice = Math.max(0, basePrice + sizeExtra + addonsExtra);

  return {
    unitPrice,
    originalUnitPrice,
    lineTotal: unitPrice * quantity,
    originalLineTotal: originalUnitPrice * quantity,
    quantity,
    hasDiscount,
  };
};

const getErrorMessage = (err, fallback) =>
  typeof err === "string"
    ? err
    : err?.response?.data?.message || err?.message || fallback;

const Cart = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [couponCode, setCouponCode] = useState("");
  const [busyItemId, setBusyItemId] = useState(null);
  const [applyingCoupon, setApplyingCoupon] = useState(false);

  const busyLockRef = useRef(false);
  const couponLockRef = useRef(false);
  const isMountedRef = useRef(true);
  const lastFocusSyncRef = useRef(0);

  const { cart, hasFetched, appliedCoupon, discountAmount } = useSelector(
    (state) => state.cart || {}
  );

  // Initial fetch + stale-tab / Ctrl+Shift+T / bfcache live sync
  useEffect(() => {
    isMountedRef.current = true;
    dispatch(fetchCart());

    const syncCart = (force = false) => {
      if (busyLockRef.current || couponLockRef.current) return;
      const now = Date.now();
      if (!force && now - lastFocusSyncRef.current < 3000) return;
      lastFocusSyncRef.current = now;
      dispatch(fetchCart());
    };

    const handlePageShow = (event) => {
      if (event.persisted) syncCart(true);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") syncCart(false);
    };

    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [dispatch]);

  const items = Array.isArray(cart?.items) ? cart.items : [];

  // Same product ke alag sizes/colors ka combined bag quantity map (O(N))
  const productQtyMap = items.reduce((map, item) => {
    const pid = item?.product?._id || item?.product;
    if (pid) {
      const key = String(pid);
      const rawQ = Number(item?.quantity);
      const q = Number.isFinite(rawQ) && rawQ >= 1 ? Math.floor(rawQ) : 1;
      map.set(key, (map.get(key) || 0) + q);
    }
    return map;
  }, new Map());

  // Orphaned (deleted), deactivated, ya 0-stock artifacts check
  const hasUnavailableItems = items.some(
    (item) =>
      !item?.product ||
      item.product.isActive === false ||
      item.product.inStock === false ||
      Number(item.product.stock ?? 0) <= 0
  );

  // Accurate subtotal & original MRP total (Discount + Size Modifier + Addons x Qty)
  const { subtotal, originalSubtotal, totalPieces } = items.reduce(
    (acc, item) => {
      const pricing = getItemPricing(item);
      acc.subtotal += pricing.lineTotal;
      acc.originalSubtotal += pricing.originalLineTotal;
      acc.totalPieces += pricing.quantity;
      return acc;
    },
    { subtotal: 0, originalSubtotal: 0, totalPieces: 0 }
  );

  // Safe discount clamp (kabhi negative subtotal ya NaN nahi hoga)
  const rawDiscount = toSafePositiveNumber(discountAmount);
  const safeDiscount = Math.min(rawDiscount, subtotal);
  const finalSubtotal = Math.max(0, subtotal - safeDiscount);
  const shipping =
    finalSubtotal >= FREE_SHIPPING_THRESHOLD || finalSubtotal === 0
      ? 0
      : STANDARD_SHIPPING_FEE;
  const total = finalSubtotal + shipping;
  const freeShippingRemaining = Math.max(
    0,
    FREE_SHIPPING_THRESHOLD - finalSubtotal
  );
  const shippingProgressPct = Math.min(
    100,
    Math.round((finalSubtotal / FREE_SHIPPING_THRESHOLD) * 100)
  );
  const productSavings = Math.max(0, originalSubtotal - subtotal);
  const totalSavings = productSavings + safeDiscount;

  const handleCouponInput = (e) => {
    const sanitized = e.target.value
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, "")
      .slice(0, MAX_COUPON_LENGTH);
    setCouponCode(sanitized);
  };

  const handleApplyCoupon = async (e) => {
    e.preventDefault();
    if (couponLockRef.current || applyingCoupon || busyLockRef.current) return;

    const cleanedCode = couponCode.trim().toUpperCase();
    if (!cleanedCode) return;

    if (appliedCoupon && cleanedCode === appliedCoupon) {
      toast.success(`Coupon ${cleanedCode} is already applied.`);
      setCouponCode("");
      return;
    }

    couponLockRef.current = true;
    setApplyingCoupon(true);

    try {
      const result = await dispatch(applyCouponCode(cleanedCode)).unwrap();
      toast.success(
        result?.discountAmount
          ? `Coupon ${cleanedCode} applied — you saved ₹${formatInr(result.discountAmount)}! 🎉`
          : "Access code (Coupon) applied successfully! 🎉"
      );
      if (isMountedRef.current) setCouponCode("");
    } catch (err) {
      toast.error(getErrorMessage(err, "Invalid or expired access code."));
    } finally {
      if (isMountedRef.current) setApplyingCoupon(false);
      couponLockRef.current = false;
    }
  };

  const handleQtyChange = async (itemId, action) => {
    if (!itemId || busyLockRef.current || busyItemId === itemId) return;
    if (action !== "increase" && action !== "decrease") return;

    busyLockRef.current = true;
    setBusyItemId(itemId);

    try {
      await dispatch(updateCartItemQty({ itemId, action })).unwrap();
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to update quantity."));
    } finally {
      if (isMountedRef.current) setBusyItemId(null);
      busyLockRef.current = false;
    }
  };

  const handleRemove = async (itemId) => {
    if (!itemId || busyLockRef.current || busyItemId === itemId) return;

    busyLockRef.current = true;
    setBusyItemId(itemId);

    try {
      await dispatch(removeCartItem(itemId)).unwrap();
      toast.success("Artifact removed from the vault.");
    } catch (err) {
      toast.error(getErrorMessage(err, "Failed to remove artifact."));
    } finally {
      if (isMountedRef.current) setBusyItemId(null);
      busyLockRef.current = false;
    }
  };

  const renderSharedStyles = () => (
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

      .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
      .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
      .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }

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
  );

  const renderSkyBackdrop = () => (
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

  // INITIAL LOADING STATE (First DB fetch complete hone tak Empty Vault flash nahi hoga)
  if (!hasFetched && items.length === 0) {
    return (
      <div className="relative min-h-screen bg-[#2C64BC] flex justify-center items-center px-4 overflow-x-clip">
        {renderSharedStyles()}
        {renderSkyBackdrop()}
        <div className="relative z-10 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[28px] px-8 py-7 shadow-[0_28px_60px_-15px_rgba(12,35,82,0.5)] flex flex-col items-center gap-4 text-center">
          <div className="w-11 h-11 rounded-full border-4 border-[#DCE9FA] border-t-[#1B4B9C] animate-spin" />
          <p className="font-black text-[#462E25] uppercase tracking-[0.24em] text-xs">
            Unlocking Your Vault...
          </p>
        </div>
      </div>
    );
  }

  // EMPTY VAULT STATE
  if (items.length === 0) {
    return (
      <div className="relative min-h-screen bg-[#2C64BC] flex flex-col items-center justify-center px-4 py-20 overflow-x-clip">
        {renderSharedStyles()}
        {renderSkyBackdrop()}

        <div className="relative z-10 max-w-md w-full bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-[30px] p-8 sm:p-10 text-center shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55)] overflow-hidden">
          <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

          <div className="w-24 h-24 mx-auto bg-[#E5EFFA] border-2 border-white rounded-full flex items-center justify-center mb-6 shadow-[0_14px_30px_-10px_rgba(27,75,156,0.35)]">
            <span className="text-4xl">💎</span>
          </div>

          <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#2B5CA8] mb-2">
            LuxeResin Collector Vault
          </p>
          <h2 className="text-3xl font-black text-[#462E25] mb-2 tracking-tight">
            Your Vault is Empty
          </h2>
          <p className="text-sm text-[#462E25]/70 mb-8 font-medium leading-relaxed">
            Discover our hand-poured resin clocks and sacred frames, or
            commission a custom heirloom crafted just for you.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate("/products")}
              className="btn-sheen relative overflow-hidden w-full sm:w-auto px-7 py-3.5 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] rounded-full hover:-translate-y-0.5 transition-all shadow-[0_16px_32px_-10px_rgba(16,32,68,0.55)] cursor-pointer"
            >
              Explore Collection
            </button>
            <button
              type="button"
              onClick={() => navigate("/custom-art")}
              className="w-full sm:w-auto px-6 py-3.5 bg-[#E5EFFA] hover:bg-[#DCE9FA] border border-[#2B5CA8]/25 text-[#1B4B9C] text-xs font-extrabold uppercase tracking-[0.16em] rounded-full hover:-translate-y-0.5 transition-all cursor-pointer"
            >
              ✦ Custom Art
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-[#2C64BC] py-12 md:py-20 text-[#462E25] overflow-x-clip selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C]">
      {renderSharedStyles()}
      {renderSkyBackdrop()}

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* HEADER */}
        <div className="mb-10 border-b border-white/25 pb-7 flex flex-col md:flex-row md:items-end justify-between gap-5">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)]">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
              </span>
              <span className="text-[10px] sm:text-[11px] font-extrabold text-[#462E25] uppercase tracking-[0.24em]">
                Secure Vault Checkout
              </span>
            </div>

            <h1
              aria-label="Your Selected Artifacts"
              className="text-4xl sm:text-5xl font-black tracking-tight leading-[1.1]"
              style={{ perspective: "900px" }}
            >
              <span
                aria-hidden="true"
                className="inline-flex flex-wrap gap-x-[0.26em]"
              >
                {[
                  { word: "Your", cls: "text-3d-sky", offset: 0 },
                  { word: "Selected", cls: "text-3d-sky", offset: 5 },
                  { word: "Artifacts", cls: "text-3d-sky-accent", offset: 14 },
                ].map(({ word, cls, offset }) => (
                  <span key={word} className="inline-block whitespace-nowrap">
                    {word.split("").map((char, idx) => (
                      <span
                        key={`${word}-${idx}`}
                        className={`letter-3d-pop ${cls}`}
                        style={{ animationDelay: `${(offset + idx) * 48}ms` }}
                      >
                        {char}
                      </span>
                    ))}
                  </span>
                ))}
              </span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="px-4 py-2 rounded-full bg-[#FFFDFB]/92 backdrop-blur-xl border border-white text-xs font-black uppercase tracking-[0.16em] text-[#462E25] shadow-sm">
              {items.length} {items.length === 1 ? "Artifact" : "Artifacts"} •{" "}
              {totalPieces} {totalPieces === 1 ? "Piece" : "Pieces"}
            </span>
            <button
              type="button"
              onClick={() => navigate("/products")}
              className="px-4 py-2 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[11px] font-extrabold uppercase tracking-[0.16em] shadow-md transition-all cursor-pointer"
            >
              + Add More
            </button>
          </div>
        </div>

        {/* COMPLIMENTARY SHIPPING PROGRESS BAR */}
        <div className="mb-8 bg-[#FFFDFB]/94 backdrop-blur-xl border border-white rounded-2xl p-4 sm:px-6 shadow-[0_18px_40px_-14px_rgba(16,42,92,0.45)]">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-2.5">
            {freeShippingRemaining === 0 ? (
              <p className="text-xs sm:text-sm font-black text-emerald-700 flex items-center gap-2">
                <span>✨</span> Complimentary Insured Pan-India Shipping
                Unlocked!
              </p>
            ) : (
              <p className="text-xs sm:text-sm font-bold text-[#462E25]">
                Add{" "}
                <span className="font-black text-[#1B4B9C]">
                  ₹{formatInr(freeShippingRemaining)}
                </span>{" "}
                more to unlock{" "}
                <span className="font-black text-emerald-700">
                  Complimentary Insured Shipping
                </span>
              </p>
            )}
            <span className="text-[11px] font-black uppercase tracking-widest text-[#2B5CA8] font-mono">
              {shippingProgressPct}%
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[#E5EFFA] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ease-out ${
                freeShippingRemaining === 0
                  ? "bg-gradient-to-r from-emerald-500 to-teal-500"
                  : "bg-gradient-to-r from-[#1B4B9C] via-[#356EC4] to-[#462E25]"
              }`}
              style={{ width: `${shippingProgressPct}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          {/* LEFT: CART ITEMS */}
          <div className="lg:col-span-8 space-y-5">
            {items.map((item, idx) => {
              const product = item?.product;
              const pid = product?._id ? String(product._id) : "";
              const availableStock = Math.max(0, Number(product?.stock ?? 0));
              const isUnavailable =
                !product ||
                product.isActive === false ||
                product.inStock === false ||
                availableStock <= 0;
              const isBusy = busyItemId === item?._id;
              const {
                unitPrice,
                lineTotal,
                originalLineTotal,
                quantity,
                hasDiscount,
              } = getItemPricing(item);
              const combinedProductQty = pid
                ? productQtyMap.get(pid) || quantity
                : quantity;
              const isOverStock =
                !isUnavailable && combinedProductQty > availableStock;
              const isAtMaxQty =
                !isUnavailable &&
                (quantity >= MAX_ITEM_QTY ||
                  combinedProductQty >= availableStock);

              const addonLabels = (
                Array.isArray(item?.selectedAddons) ? item.selectedAddons : []
              )
                .map(getAddonName)
                .filter(Boolean);

              const rawImage = product?.images?.[0];
              const safeImg = isSafeImageUrl(rawImage) ? rawImage : null;
              const hasValidSlug =
                typeof product?.slug === "string" &&
                product.slug.trim().length > 0;

              const handleNavigateProduct = () => {
                if (hasValidSlug) {
                  navigate(
                    `/product/${encodeURIComponent(product.slug.trim())}`
                  );
                }
              };

              return (
                <div
                  key={item?._id || `cart-item-${idx}`}
                  className={`relative overflow-hidden bg-[#FFFDFB]/94 backdrop-blur-xl p-5 sm:p-6 rounded-[26px] border flex flex-col sm:flex-row gap-5 sm:gap-6 transition-all duration-300 group shadow-[0_24px_54px_-18px_rgba(12,35,82,0.48)] ${
                    isUnavailable
                      ? "border-red-300 bg-red-50/90"
                      : isOverStock
                      ? "border-amber-300"
                      : "border-white hover:-translate-y-0.5 hover:shadow-[0_30px_64px_-18px_rgba(12,35,82,0.58)]"
                  }`}
                >
                  <div
                    className={`absolute top-0 inset-x-0 h-1 ${
                      isUnavailable
                        ? "bg-red-500"
                        : isOverStock
                        ? "bg-amber-500"
                        : "bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]"
                    }`}
                  />

                  {/* Product Image */}
                  <div
                    className={`w-full sm:w-36 h-44 sm:h-36 bg-[#E5EFFA] rounded-2xl overflow-hidden flex-shrink-0 relative border border-white shadow-sm ${
                      hasValidSlug ? "cursor-pointer" : "cursor-default"
                    }`}
                    onClick={handleNavigateProduct}
                  >
                    {safeImg ? (
                      <img
                        src={safeImg}
                        alt={product?.name || "Resin Artifact"}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-xs text-[#462E25]/50 font-black uppercase tracking-widest">
                        Removed
                      </div>
                    )}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#462E25]/25 via-transparent to-transparent" />
                  </div>

                  {/* Product Details */}
                  <div className="flex-1 flex flex-col justify-between min-w-0">
                    <div className="flex flex-col sm:flex-row justify-between items-start gap-3">
                      <div className="min-w-0">
                        <h3
                          className={`text-lg sm:text-xl font-black text-[#462E25] leading-snug transition-colors ${
                            hasValidSlug
                              ? "cursor-pointer hover:text-[#2B5CA8]"
                              : ""
                          }`}
                          onClick={handleNavigateProduct}
                        >
                          {product?.name || "Artifact No Longer Available"}
                        </h3>

                        {isUnavailable ? (
                          <span className="inline-block mt-1.5 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest bg-red-100 text-red-700 border border-red-200 rounded-full">
                            {!product || product.isActive === false
                              ? "Removed from Catalog"
                              : "Sold Out"}
                          </span>
                        ) : isOverStock ? (
                          <span className="inline-block mt-1.5 px-3 py-0.5 text-[10px] font-black uppercase tracking-widest bg-amber-100 text-amber-800 border border-amber-200 rounded-full">
                            Only {availableStock} Left in Vault Stock
                          </span>
                        ) : null}

                        <div className="flex flex-wrap items-center gap-2 mt-3">
                          <span className="px-3 py-1 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/15 text-[10px] font-extrabold text-[#462E25]">
                            <span className="text-[#2B5CA8] uppercase tracking-wider mr-1">
                              Size:
                            </span>
                            {item?.selectedSize || "Standard"}
                          </span>
                          <span className="px-3 py-1 rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/15 text-[10px] font-extrabold text-[#462E25]">
                            <span className="text-[#2B5CA8] uppercase tracking-wider mr-1">
                              Color:
                            </span>
                            {item?.selectedColor || "Default"}
                          </span>
                        </div>

                        {addonLabels.length > 0 && (
                          <p className="text-[11px] font-bold text-[#2B5CA8] mt-2.5">
                            ✦ Add-ons: {addonLabels.join(", ")}
                          </p>
                        )}
                      </div>

                      {/* Price Display (Line Total + Unit Breakdown) */}
                      <div className="text-left sm:text-right flex-shrink-0 pt-1 sm:pt-0">
                        <p className="text-xl sm:text-2xl font-black text-[#462E25]">
                          ₹{formatInr(lineTotal)}
                        </p>
                        {hasDiscount && (
                          <p className="text-xs font-bold text-[#462E25]/45 line-through">
                            ₹{formatInr(originalLineTotal)}
                          </p>
                        )}
                        {quantity > 1 && (
                          <p className="text-[10px] text-[#2B5CA8] font-extrabold mt-0.5">
                            ₹{formatInr(unitPrice)} each
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Actions Row */}
                    <div className="flex items-center justify-between mt-5 pt-4 border-t border-[#462E25]/10">
                      <div className="inline-flex items-center rounded-full bg-[#F4F8FD] border border-[#2B5CA8]/20 p-1 shadow-inner">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          disabled={isBusy || isUnavailable}
                          onClick={() => handleQtyChange(item._id, "decrease")}
                          className="w-8 h-8 rounded-full bg-[#FFFDFB] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] font-black text-sm flex items-center justify-center shadow-sm disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          −
                        </button>
                        <span className="px-4 text-xs font-black min-w-[44px] text-center text-[#462E25]">
                          {isBusy ? "..." : quantity}
                        </span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          disabled={isBusy || isUnavailable || isAtMaxQty}
                          onClick={() => handleQtyChange(item._id, "increase")}
                          className="w-8 h-8 rounded-full bg-[#FFFDFB] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] font-black text-sm flex items-center justify-center shadow-sm disabled:opacity-40 transition-colors cursor-pointer disabled:cursor-not-allowed"
                        >
                          +
                        </button>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRemove(item._id)}
                        className="px-3.5 py-1.5 rounded-full bg-red-50 hover:bg-red-100 border border-red-200 text-[10px] font-black uppercase tracking-[0.16em] text-red-600 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        {isBusy ? "Updating..." : "Remove"}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* RIGHT: STICKY ORDER SUMMARY */}
          <div className="lg:col-span-4 lg:sticky lg:top-24">
            <div className="relative overflow-hidden bg-[#FFFDFB]/95 backdrop-blur-xl p-6 sm:p-8 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.55),0_12px_30px_-12px_rgba(70,46,37,0.18)]">
              <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

              <div className="border-b border-[#462E25]/10 pb-4 mb-6">
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#2B5CA8]">
                  Order Ledger
                </p>
                <h2 className="text-xl font-black text-[#462E25] tracking-tight mt-0.5">
                  Vault Summary
                </h2>
              </div>

              {/* COUPON INPUT FORM */}
              <form onSubmit={handleApplyCoupon} className="mb-6 space-y-2">
                <label className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[#462E25]/70 block">
                  Access / Promo Code
                </label>
                <div className="flex items-stretch bg-[#F4F8FD] border border-[#2B5CA8]/25 rounded-full overflow-hidden focus-within:bg-[#FFFDFB] focus-within:border-[#1B4B9C] focus-within:ring-2 focus-within:ring-[#356EC4]/20 transition-all p-1">
                  <input
                    type="text"
                    value={couponCode}
                    onChange={handleCouponInput}
                    maxLength={MAX_COUPON_LENGTH}
                    autoComplete="off"
                    disabled={applyingCoupon || busyItemId !== null}
                    placeholder="ENTER CODE..."
                    className="flex-1 px-3.5 py-2 bg-transparent outline-none uppercase font-extrabold text-xs tracking-widest text-[#462E25] w-full min-w-0 placeholder-[#462E25]/40 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={
                      applyingCoupon || busyItemId !== null || !couponCode.trim()
                    }
                    className="px-5 py-2 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.16em] disabled:opacity-45 transition-colors flex-shrink-0 cursor-pointer"
                  >
                    {applyingCoupon ? "..." : "Apply"}
                  </button>
                </div>
              </form>

              {/* PRICE BREAKDOWN */}
              <div className="space-y-3.5 text-sm text-[#462E25]/80 border-b border-[#462E25]/10 pb-5 mb-5 font-semibold">
                <div className="flex justify-between items-center">
                  <span>Subtotal</span>
                  <span className="font-extrabold text-[#462E25]">
                    ₹{formatInr(subtotal)}
                  </span>
                </div>

                {safeDiscount > 0 && (
                  <div className="flex justify-between items-center text-emerald-700 font-extrabold gap-2">
                    <span className="flex items-center gap-2 min-w-0">
                      <span className="truncate">
                        Coupon {appliedCoupon ? `(${appliedCoupon})` : ""}
                      </span>
                      <button
                        type="button"
                        aria-label="Remove applied coupon"
                        onClick={() => {
                          dispatch(removeCoupon());
                          toast.success("Coupon removed.");
                        }}
                        className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 transition-colors cursor-pointer"
                      >
                        ✕
                      </button>
                    </span>
                    <span className="shrink-0">-₹{formatInr(safeDiscount)}</span>
                  </div>
                )}

                <div className="flex justify-between items-center">
                  <span>Insured Shipping</span>
                  <span className="font-extrabold text-[#462E25]">
                    {shipping === 0 ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black uppercase tracking-wider">
                        Complimentary
                      </span>
                    ) : (
                      `₹${formatInr(shipping)}`
                    )}
                  </span>
                </div>
              </div>

              {/* TOTAL & SAVINGS CALLOUT */}
              <div className="mb-6 space-y-2.5">
                <div className="flex justify-between items-end">
                  <div>
                    <span className="text-xs font-black text-[#462E25]/70 uppercase tracking-[0.2em] block">
                      Total Payable
                    </span>
                    <span className="text-[10px] font-semibold text-[#462E25]/55">
                      Inclusive of studio packaging
                    </span>
                  </div>
                  <span className="text-3xl font-black text-[#462E25] tracking-tight">
                    ₹{formatInr(total)}
                  </span>
                </div>

                {totalSavings > 0 && (
                  <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] font-extrabold text-emerald-800 text-center">
                    🎉 You are saving ₹{formatInr(totalSavings)} on this order!
                  </div>
                )}
              </div>

              {hasUnavailableItems && (
                <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-bold text-center">
                  Checkout se pehle unavailable ya sold-out artifacts remove
                  karein.
                </div>
              )}

              <button
                type="button"
                disabled={
                  hasUnavailableItems || busyItemId !== null || applyingCoupon
                }
                onClick={() => navigate("/checkout")}
                className="btn-sheen relative overflow-hidden w-full py-4 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.2em] rounded-full hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-45 disabled:hover:translate-y-0 shadow-[0_18px_36px_-10px_rgba(16,32,68,0.55)] cursor-pointer disabled:cursor-not-allowed"
              >
                Secure Checkout →
              </button>

              {/* Trust Badges */}
              <div className="mt-5 pt-4 border-t border-[#462E25]/10 flex flex-wrap justify-center items-center gap-x-4 gap-y-1.5 text-[10px] font-extrabold text-[#462E25]/65 uppercase tracking-wider">
                <span>🔒 256-Bit Encrypted</span>
                <span>✦ Insured Delivery</span>
                <span>✦ LuxeResin Pay</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Cart;