import { memo } from "react";
import { useSelector } from "react-redux";
import ProductCard3D from "./ProductCard3D";

const ProductSkeleton = () => (
  <div className="bg-[#FFFDFB]/90 rounded-[22px] border border-white/80 p-4 animate-pulse shadow-sm">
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
      className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8 sm:mt-12"
    >
      <style>{`
        .prod-text-3d-sky {
          color: #FFFDFB;
          text-shadow:
            0 1px 0 #DCE9FA,
            0 2px 0 #A8C6F0,
            0 3px 0 #6D9BDF,
            0 4px 0 #3767B4,
            0 5px 0 #214789,
            0 14px 28px rgba(10, 29, 68, 0.62);
        }
      `}</style>

      <div className="relative z-10 flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 mb-10 border-b border-white/30 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white shadow-md mb-2.5">
            <span className="w-1.5 h-1.5 rounded-full bg-[#356EC4]" />
            <p className="text-[10px] font-extrabold text-[#462E25] uppercase tracking-[0.26em]">
              Curated Artifacts
            </p>
          </div>

          <h2 className="text-3xl sm:text-4xl font-black tracking-tight">
            <span className="prod-text-3d-sky">Latest Arrivals</span>
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <span className="px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 backdrop-blur-md border border-white text-[11px] text-[#462E25] font-extrabold uppercase tracking-[0.16em] shadow-md">
            Cloud &amp; Coastal Edition
          </span>
        </div>
      </div>

      {error && (
        <div className="relative z-10 text-center text-red-700 font-bold py-10 bg-[#FFFDFB]/95 rounded-2xl border border-red-300/60 shadow-sm mb-8 px-4">
          {error}
        </div>
      )}

      {!loading && !error && Array.isArray(items) && items.length === 0 ? (
        <div className="relative z-10 text-center py-20 bg-[#FFFDFB]/92 backdrop-blur-md rounded-3xl border border-white shadow-md px-6">
          <div className="w-14 h-14 mx-auto mb-4 rounded-full bg-[#356EC4]/15 text-[#356EC4] flex items-center justify-center text-2xl">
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