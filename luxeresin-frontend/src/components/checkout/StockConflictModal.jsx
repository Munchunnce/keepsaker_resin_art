import { useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { toggleWishlistItem } from "../../features/wishlist/wishlistSlice";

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

const toSafeInt = (val, fallback = 0, min = 0) => {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.floor(num));
};

const StockConflictModal = ({
  isOpen,
  onClose,
  conflicts = [],
  syncing = false,
  allCartItemsSoldOut = false,
  onSyncAndContinue,
  onReviewBag,
}) => {
  const dispatch = useDispatch();
  const rawWishlistIds = useSelector((state) => state.wishlist?.itemIds);
  const wishlistIds = Array.isArray(rawWishlistIds) ? rawWishlistIds : [];

  const [savingWishlistId, setSavingWishlistId] = useState(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !syncing && typeof onClose === "function") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, syncing, onClose]);

  if (!isOpen || !Array.isArray(conflicts) || conflicts.length === 0) {
    return null;
  }

  const safeConflicts = conflicts.filter((c) => c && typeof c === "object");
  if (safeConflicts.length === 0) return null;

  const hasSoldOut = safeConflicts.some(
    (c) => Boolean(c.isSoldOut) || toSafeInt(c.availableStock, 0, 0) <= 0
  );

  const isInWishlist = (pid) =>
    Boolean(pid) && wishlistIds.some((id) => String(id) === pid);

  const handleSafeClose = () => {
    if (!syncing && typeof onClose === "function") {
      onClose();
    }
  };

  const handleSaveSoldOutToVault = async (conflict) => {
    const pid = String(conflict?.productId || "");
    if (!pid || savingWishlistId === pid || isInWishlist(pid)) return;

    const safeImg = isSafeImageUrl(conflict?.image) ? conflict.image : "";

    try {
      setSavingWishlistId(pid);
      await dispatch(
        toggleWishlistItem({
          product: {
            _id: pid,
            name: conflict?.name || "Resin Artifact",
            slug: conflict?.slug || "",
            images: safeImg ? [safeImg] : [],
            inStock: false,
          },
        })
      ).unwrap();
      toast.success(
        "Saved to your Collector's Vault — we'll highlight when it returns ♥"
      );
    } catch (err) {
      toast.error(
        typeof err === "string"
          ? err
          : err?.response?.data?.message ||
              err?.message ||
              "Could not save to Collector's Vault."
      );
    } finally {
      if (isMountedRef.current) setSavingWishlistId(null);
    }
  };

  return (
    <div
      onClick={handleSafeClose}
      className="fixed inset-0 z-[70] bg-[#0F2752]/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-conflict-title"
    >
      <style>{`
        @keyframes stockModalPop {
          0% { opacity: 0; transform: translate3d(0, 14px, 0) scale(0.96); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        @keyframes stockBtnSheen {
          0% { transform: translateX(-140%) skewX(-20deg); }
          100% { transform: translateX(240%) skewX(-20deg); }
        }
        .animate-stock-modal {
          animation: stockModalPop 260ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .stock-btn-sheen::after {
          content: "";
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent);
          transform: translateX(-140%) skewX(-20deg);
        }
        .stock-btn-sheen:hover::after {
          animation: stockBtnSheen 0.85s ease-out;
        }
      `}</style>

      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-stock-modal relative w-full max-w-xl rounded-[28px] bg-[#FFFDFB] border border-white text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)] overflow-hidden my-auto"
      >
        {/* Top Unified Sky-to-Espresso Accent Line */}
        <div className="h-1.5 w-full bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

        {/* Header */}
        <div className="px-6 pt-6 pb-5 border-b border-[#462E25]/10 flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20 mb-2.5">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#356EC4]" />
              </span>
              <span className="text-[9px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                Live Vault Availability Update
              </span>
            </div>

            <h3
              id="stock-conflict-title"
              className="text-xl sm:text-2xl font-black text-[#462E25] tracking-tight leading-snug"
            >
              {allCartItemsSoldOut
                ? "Final Handcrafted Piece Just Sold"
                : "Vault Stock Updated While You Checked Out"}
            </h3>

            <p className="text-xs font-medium text-[#462E25]/70 mt-1.5 leading-relaxed">
              Our resin artifacts are poured in limited editions. No payment was
              deducted — review the live stock below and sync your bag in one
              tap.
            </p>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={handleSafeClose}
            aria-label="Close popup"
            className="w-8 h-8 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] flex items-center justify-center text-xs font-black transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Conflicting Artifacts List */}
        <div className="px-6 py-5 max-h-[46vh] overflow-y-auto space-y-3.5 bg-[#FFFDFB]">
          {safeConflicts.map((item, idx) => {
            const pid = String(item.productId || "");
            const available = toSafeInt(item.availableStock, 0, 0);
            const requested = toSafeInt(item.requestedQty, 1, 1);
            const soldOut = Boolean(item.isSoldOut || available <= 0);
            const alreadyInVault = isInWishlist(pid);
            const safeImg = isSafeImageUrl(item.image) ? item.image : null;

            return (
              <div
                key={pid || item.name || `conflict-${idx}`}
                className={`p-4 rounded-2xl border transition-all ${
                  soldOut
                    ? "bg-red-50/90 border-red-200"
                    : "bg-[#F4F8FD] border-[#2B5CA8]/20"
                }`}
              >
                <div className="flex gap-4 items-center">
                  <div className="w-16 h-16 rounded-xl bg-[#E5EFFA] border border-white shadow-sm overflow-hidden shrink-0">
                    {safeImg ? (
                      <img
                        src={safeImg}
                        alt={item.name || "Resin Artifact"}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-lg font-black text-[#2B5CA8]">
                        ✦
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-black text-[#462E25] truncate">
                        {item.name || "Handcrafted Artifact"}
                      </h4>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider shrink-0 border ${
                          soldOut
                            ? "bg-red-100 text-red-700 border-red-200"
                            : "bg-[#E5EFFA] text-[#1B4B9C] border-[#2B5CA8]/25"
                        }`}
                      >
                        {soldOut ? "Sold Out" : `Only ${available} Left`}
                      </span>
                    </div>

                    {/* Requested vs Live Stock Diff Pills */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#FFFDFB] text-[#462E25]/70 border border-[#462E25]/15">
                        In Bag:{" "}
                        <span className="font-black text-[#462E25]">
                          {requested}
                        </span>
                      </span>
                      <span className="text-[#2B5CA8] font-black">→</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full border ${
                          soldOut
                            ? "bg-red-100/80 text-red-700 border-red-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}
                      >
                        Ready in Vault:{" "}
                        <span className="font-black">{available}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sold-Out Recovery Action: Save to Collector's Vault */}
                {soldOut && pid && (
                  <div className="mt-3.5 pt-3 border-t border-red-200/70 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-[11px] font-semibold text-[#462E25]/75">
                      Want an alert if this piece returns?
                    </span>
                    <button
                      type="button"
                      disabled={alreadyInVault || savingWishlistId === pid}
                      onClick={() => handleSaveSoldOutToVault(item)}
                      className={`px-3.5 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider border transition-colors cursor-pointer disabled:cursor-default ${
                        alreadyInVault
                          ? "bg-rose-50 border-rose-200 text-rose-600"
                          : "bg-[#FFFDFB] border-[#2B5CA8]/30 text-[#1B4B9C] hover:bg-[#462E25] hover:border-[#462E25] hover:text-[#F7ECE6]"
                      }`}
                    >
                      {alreadyInVault
                        ? "♥ Saved in Vault"
                        : savingWishlistId === pid
                        ? "Saving..."
                        : "♥ Save to Vault"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Action Footer */}
        <div className="px-6 py-5 bg-[#F4F8FD] border-t border-[#462E25]/10 space-y-3">
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncAndContinue}
            className="stock-btn-sheen relative overflow-hidden w-full py-3.5 px-5 rounded-full bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.55)] hover:-translate-y-0.5 transition-all cursor-pointer disabled:opacity-45 disabled:hover:translate-y-0"
          >
            {syncing
              ? "Syncing Your Vault Bag..."
              : allCartItemsSoldOut
              ? "Remove Sold-Out & Explore Vault →"
              : "⚡ Update Bag & Keep Checking Out"}
          </button>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="button"
              disabled={syncing}
              onClick={onReviewBag}
              className="text-[10px] font-black uppercase tracking-[0.18em] text-[#462E25]/70 hover:text-[#462E25] transition-colors cursor-pointer disabled:opacity-40"
            >
              ← Review Full Bag
            </button>

            {hasSoldOut && (
              <Link
                to="/custom-art"
                onClick={handleSafeClose}
                className="text-[10px] font-black uppercase tracking-[0.18em] text-[#2B5CA8] hover:text-[#462E25] transition-colors"
              >
                ✦ Commission a Bespoke Piece →
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default StockConflictModal;