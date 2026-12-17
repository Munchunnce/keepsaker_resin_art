import { memo } from "react";
import { useSelector } from "react-redux";
import ProductCard3D from "./ProductCard3D";

// CLOUD-MIST SKELETON LOADER
const ProductSkeleton = () => (
  <div className="bg-[#FFFDFB]/90 rounded-[22px] border border-[#6089C9]/15 p-4 animate-pulse shadow-sm">
    <div className="bg-[#DCE8F6] h-64 rounded-2xl w-full mb-4" />
    <div className="h-4 bg-[#DCE8F6] rounded-full w-3/4 mb-2.5" />
    <div className="h-3.5 bg-[#EAF1FA] rounded-full w-1/2 mb-5" />
    <div className="flex justify-between items-center pt-3 border-t border-[#462E25]/5">
      <div className="h-6 bg-[#DCE8F6] rounded-full w-20" />
      <div className="h-9 bg-[#DCE8F6] rounded-full w-28" />
    </div>
  </div>
);

const HomeProductsSection = () => {
  const { items = [], loading, error } = useSelector((state) => state.products);

  return (
    <section
      id="products-section"
      className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-16 sm:mt-20"
    >
      {/* Subtle Drifting Sky-Cloud Mist behind Grid */}
      <div className="pointer-events-none absolute -top-12 right-0 w-96 h-56 rounded-full bg-[#6089C9]/14 blur-[95px]" />
      <div className="pointer-events-none absolute bottom-10 -left-12 w-80 h-56 rounded-full bg-[#FFFDFB]/80 blur-[80px]" />

      {/* SECTION HEADER */}
      <div className="relative z-10 flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 mb-10 border-b border-[#462E25]/12 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 mb-1.5">
            <span className="w-6 h-[2px] bg-[#6089C9] rounded-full" />
            <p className="text-[11px] font-extrabold text-[#3E68AA] uppercase tracking-[0.26em]">
              Curated Artifacts
            </p>
          </div>
          <h2 className="text-3xl sm:text-4xl font-black text-[#462E25] tracking-tight">
            Latest Arrivals
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <span className="px-3.5 py-1.5 rounded-full bg-[#FFFDFB]/90 backdrop-blur-md border border-[#6089C9]/25 text-[11px] text-[#462E25]/80 font-extrabold uppercase tracking-[0.16em] shadow-sm">
            Cloud &amp; Coastal Edition
          </span>
        </div>
      </div>

      {/* ERROR STATE */}
      {error && (
        <div className="relative z-10 text-center text-red-700 font-bold py-10 bg-[#FFFDFB] rounded-2xl border border-red-300/60 shadow-sm mb-8 px-4">
          {error}
        </div>
      )}

      {/* EMPTY STATE */}
      {!loading && !error && Array.isArray(items) && items.length === 0 ? (
        <div className="relative z-10 text-center py-20 bg-[#FFFDFB]/90 rounded-3xl border border-[#6089C9]/20 shadow-sm px-6">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-[#6089C9]/15 text-[#6089C9] flex items-center justify-center text-2xl">
            ✦
          </div>
          <h3 className="text-xl font-black text-[#462E25] mb-2">
            Vault is Being Curated
          </h3>
          <p className="text-[#462E25]/65 font-semibold tracking-wide text-sm">
            New handcrafted resin artifacts are curing in the studio and arriving soon.
          </p>
        </div>
      ) : (
        /* THE 3D PRODUCT GRID */
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-7 lg:gap-8">
          {loading
            ? [...Array(8)].map((_, index) => <ProductSkeleton key={index} />)
            : Array.isArray(items) &&
              items.map((product, index) => (
                <ProductCard3D
                  key={product._id}
                  product={product}
                  index={index}
                />
              ))}
        </div>
      )}
    </section>
  );
};

export default memo(HomeProductsSection);