import { useEffect, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";
import { toggleWishlistItem } from "../../features/wishlist/wishlistSlice";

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
  const wishlistIds = useSelector((state) => state.wishlist?.itemIds || []);
  const [savingWishlistId, setSavingWishlistId] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !syncing) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, syncing, onClose]);

  if (!isOpen || !Array.isArray(conflicts) || conflicts.length === 0) {
    return null;
  }

  const hasSoldOut = conflicts.some((c) => c.isSoldOut || Number(c.availableStock) <= 0);

  const handleSaveSoldOutToVault = async (conflict) => {
    const pid = String(conflict.productId || "");
    if (!pid || savingWishlistId === pid || wishlistIds.includes(pid)) return;

    try {
      setSavingWishlistId(pid);
      await dispatch(
        toggleWishlistItem({
          product: {
            _id: pid,
            name: conflict.name,
            slug: conflict.slug || "",
            images: conflict.image ? [conflict.image] : [],
            inStock: false,
          },
        })
      ).unwrap();
      toast.success("Saved to your Collector's Vault — we'll highlight when it returns ♥");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Could not save to Collector's Vault.");
    } finally {
      setSavingWishlistId(null);
    }
  };

  return (
    <div
      onClick={() => !syncing && onClose()}
      className="fixed inset-0 z-[70] bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-conflict-title"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-xl rounded-2xl bg-gradient-to-b from-[#13110c] via-[#0a0a0a] to-[#060606] border border-[#D4AF37]/45 shadow-[0_30px_90px_rgba(0,0,0,0.95),0_0_50px_rgba(212,175,55,0.14)] overflow-hidden"
      >
        {/* Top Metallic Accent Line */}
        <div className="h-1 w-full bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728]" />

        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-white/10 flex items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-sm bg-[#D4AF37]/15 border border-[#D4AF37]/35 mb-2.5">
              <span className="w-1.5 h-1.5 rounded-full bg-[#FCF6BA] animate-pulse" />
              <span className="text-[9px] font-black uppercase tracking-[0.25em] text-[#FCF6BA]">
                Live Vault Availability Update
              </span>
            </div>
            <h3
              id="stock-conflict-title"
              className="text-xl sm:text-2xl font-black text-white tracking-tight"
            >
              {allCartItemsSoldOut
                ? "Final Handcrafted Piece Just Sold"
                : "Vault Stock Updated While You Checked Out"}
            </h3>
            <p className="text-xs text-gray-400 mt-1.5 leading-relaxed">
              Our resin artifacts are poured in limited editions. No payment was deducted—review
              the live stock below and sync your bag in one tap.
            </p>
          </div>

          <button
            type="button"
            disabled={syncing}
            onClick={onClose}
            aria-label="Close popup"
            className="w-8 h-8 rounded-full bg-white/5 border border-white/10 text-gray-400 hover:text-white hover:border-white/30 flex items-center justify-center text-xs font-bold transition-colors cursor-pointer disabled:opacity-40 shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Conflicting Artifacts List */}
        <div className="px-6 py-5 max-h-[46vh] overflow-y-auto space-y-3.5">
          {conflicts.map((item) => {
            const pid = String(item.productId || "");
            const available = Math.max(0, Number(item.availableStock ?? 0));
            const requested = Math.max(1, Number(item.requestedQty ?? 1));
            const soldOut = Boolean(item.isSoldOut || available <= 0);
            const alreadyInVault = wishlistIds.includes(pid);

            return (
              <div
                key={pid || item.name}
                className={`p-4 rounded-xl border transition-all ${
                  soldOut
                    ? "bg-red-500/[0.06] border-red-500/30"
                    : "bg-[#0d0c09] border-[#D4AF37]/30"
                }`}
              >
                <div className="flex gap-4 items-center">
                  <div className="w-16 h-16 rounded-lg bg-[#141414] border border-white/10 overflow-hidden shrink-0">
                    {item.image ? (
                      <img
                        src={item.image}
                        alt={item.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-lg text-[#D4AF37]">
                        ✦
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-sm font-bold text-white truncate">
                        {item.name}
                      </h4>
                      <span
                        className={`px-2 py-0.5 rounded-sm text-[9px] font-black uppercase tracking-wider shrink-0 ${
                          soldOut
                            ? "bg-red-500/20 text-red-300 border border-red-500/40"
                            : "bg-[#D4AF37]/15 text-[#FCF6BA] border border-[#D4AF37]/40"
                        }`}
                      >
                        {soldOut ? "Sold Out" : `Only ${available} Left`}
                      </span>
                    </div>

                    {/* Requested vs Live Stock Diff Pills */}
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="px-2 py-0.5 rounded bg-white/5 text-gray-400 border border-white/10">
                        In Bag: <span className="text-white">{requested}</span>
                      </span>
                      <span className="text-[#D4AF37]">→</span>
                      <span
                        className={`px-2 py-0.5 rounded border ${
                          soldOut
                            ? "bg-red-500/10 text-red-300 border-red-500/30"
                            : "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                        }`}
                      >
                        Ready in Vault: <span className="font-black">{available}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* Sold-Out Recovery Action: Save to Collector's Vault */}
                {soldOut && pid && (
                  <div className="mt-3 pt-3 border-t border-white/10 flex items-center justify-between gap-3">
                    <span className="text-[11px] text-gray-400">
                      Want an alert if this piece returns?
                    </span>
                    <button
                      type="button"
                      disabled={alreadyInVault || savingWishlistId === pid}
                      onClick={() => handleSaveSoldOutToVault(item)}
                      className={`px-3 py-1.5 rounded-sm text-[10px] font-black uppercase tracking-wider border transition-colors cursor-pointer disabled:cursor-default ${
                        alreadyInVault
                          ? "bg-rose-500/15 border-rose-400/40 text-rose-300"
                          : "bg-white/5 border-[#D4AF37]/40 text-[#FCF6BA] hover:bg-[#D4AF37]/15"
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
        <div className="px-6 py-5 bg-[#070707] border-t border-white/10 space-y-3">
          <button
            type="button"
            disabled={syncing}
            onClick={onSyncAndContinue}
            className="w-full py-3.5 px-5 rounded-sm bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-[0.2em] shadow-[0_10px_28px_rgba(212,175,55,0.35)] hover:opacity-95 transition-all cursor-pointer disabled:opacity-50"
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
              className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-400 hover:text-white transition-colors cursor-pointer"
            >
              ← Review Full Bag
            </button>

            {hasSoldOut && (
              <Link
                to="/custom-art"
                onClick={onClose}
                className="text-[10px] font-black uppercase tracking-[0.18em] text-[#D4AF37] hover:text-[#FCF6BA] transition-colors"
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