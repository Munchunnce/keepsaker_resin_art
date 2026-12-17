import { memo, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { addToCart } from "../../features/cart/cartSlice";
import WishlistHeartButton from "../wishlist/WishlistHeartButton";

// REUSABLE 3D RESIN ART CARD (Mouse 3D Tilt + Liquid Epoxy Specular Glare + Scroll Reveal)
const ProductCard3D = ({ product, index = 0 }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isAuthenticated } = useSelector((state) => state.auth);

  const cardRef = useRef(null);
  const [tilt, setTilt] = useState({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 50,
    active: false,
  });
  const [visible, setVisible] = useState(false);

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
      { threshold: 0.12 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!product) return null;

  const hasDiscount =
    product.discountPrice > 0 && product.discountPrice < product.basePrice;
  const displayPrice = hasDiscount ? product.discountPrice : product.basePrice;
  const discountPercent = hasDiscount
    ? Math.round(
        ((product.basePrice - product.discountPrice) / product.basePrice) * 100
      )
    : 0;
  const defaultSize = product.sizes?.[0]?.sizeLabel || "Standard";
  const defaultColor = product.colors?.[0] || "Default";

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

  const handleAddToBag = async (e) => {
    e.stopPropagation();

    if (!isAuthenticated) {
      toast.error("Please login to add artifacts to your bag.");
      return navigate("/login");
    }

    try {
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
      toast.error(err || "Error adding to bag");
    }
  };

  return (
    <div
      ref={cardRef}
      style={{
        transitionDelay: `${Math.min(index * 70, 350)}ms`,
        perspective: "1100px",
      }}
      className={`transition-all duration-700 ease-out ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-10"
      }`}
    >
      <div
        onClick={() => navigate(`/product/${product.slug}`)}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{
          transform: tilt.active
            ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translateY(-6px)`
            : "rotateX(0deg) rotateY(0deg) translateY(0px)",
          transformStyle: "preserve-3d",
          transition: tilt.active
            ? "transform 120ms ease-out, box-shadow 300ms ease"
            : "transform 500ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 400ms ease",
        }}
        className="group relative h-full bg-[#FFFDFB]/95 backdrop-blur-md rounded-[22px] border border-[#6089C9]/20 hover:border-[#6089C9]/65 shadow-[0_16px_38px_-14px_rgba(96,137,201,0.22),0_6px_18px_-10px_rgba(70,46,37,0.12)] hover:shadow-[0_28px_60px_-16px_rgba(96,137,201,0.34),0_12px_28px_-12px_rgba(70,46,37,0.2)] overflow-hidden flex flex-col cursor-pointer will-change-transform"
      >
        {/* LIQUID RESIN SPECULAR GLOSS OVERLAY */}
        <div
          className="pointer-events-none absolute inset-0 z-20 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
          style={{
            background: `radial-gradient(circle 240px at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.48), rgba(96,137,201,0.10) 45%, transparent 72%)`,
          }}
        />

        {/* IMAGE GALLERY FRAME */}
        <div className="relative h-72 bg-[#E6EFFA] overflow-hidden">
          <img
            src={
              product.images?.[0] ||
              "https://res.cloudinary.com/duqcmfuei/image/upload/v1792086158/lord_radhe_dbvobi.jpg"
            }
            alt={product.name}
            loading="lazy"
            className="w-full h-full object-cover group-hover:scale-108 transition-transform duration-700 ease-out"
          />

          {/* Soft Depth Fade */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#462E25]/30 via-transparent to-transparent opacity-55 group-hover:opacity-30 transition-opacity duration-500" />

          {/* TOP-LEFT STATUS / DISCOUNT BADGE */}
          {hasDiscount && product.inStock && (
            <div className="absolute top-3.5 left-3.5 z-10 px-3 py-1 rounded-full bg-[#6089C9] text-[#FFFDFB] text-[10px] font-extrabold uppercase tracking-[0.16em] shadow-[0_6px_16px_rgba(96,137,201,0.45)]">
              {discountPercent}% OFF
            </div>
          )}

          {!product.inStock && (
            <div className="absolute top-3.5 left-3.5 z-10 px-3 py-1 rounded-full bg-[#462E25]/92 text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.16em] backdrop-blur-md">
              Sold Out
            </div>
          )}

          {/* FLOATING COLLECTOR'S VAULT HEART */}
          <div className="absolute top-3.5 right-3.5 z-30">
            <WishlistHeartButton product={product} />
          </div>

          {/* SUBTLE SIZE PILL ON HOVER */}
          <div className="absolute bottom-3 left-3.5 z-10 translate-y-2 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 transition-all duration-300">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFFDFB]/92 text-[#462E25] text-[10px] font-bold tracking-wide backdrop-blur-md border border-[#6089C9]/25">
              <span className="w-1.5 h-1.5 rounded-full bg-[#6089C9]" />
              {defaultSize}
            </span>
          </div>
        </div>

        {/* CONTENT BOX */}
        <div className="p-5 sm:p-6 flex flex-col flex-grow bg-gradient-to-b from-[#FFFDFB] to-[#FBF5F1]">
          <h3 className="text-[17px] font-extrabold text-[#462E25] mb-1.5 tracking-tight truncate group-hover:text-[#3E68AA] transition-colors">
            {product.name}
          </h3>

          <p className="text-xs text-[#462E25]/68 mb-5 line-clamp-2 leading-relaxed font-medium">
            {product.description}
          </p>

          <div className="mt-auto flex items-center justify-between pt-4 border-t border-[#462E25]/10 gap-2">
            <div>
              <span className="text-xl font-black text-[#462E25] tracking-tight">
                ₹{displayPrice.toLocaleString("en-IN")}
              </span>
              {hasDiscount && (
                <span className="block text-[11px] text-[#462E25]/45 line-through font-semibold">
                  ₹{product.basePrice.toLocaleString("en-IN")}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!product.inStock}
              onClick={handleAddToBag}
              className="relative z-30 px-4 py-2.5 rounded-full bg-[#462E25] text-[#F7ECE6] text-[11px] font-extrabold uppercase tracking-[0.14em] hover:bg-[#6089C9] hover:text-white disabled:opacity-35 disabled:cursor-not-allowed transition-all duration-300 shadow-[0_8px_20px_-6px_rgba(70,46,37,0.45)] hover:shadow-[0_10px_24px_-6px_rgba(96,137,201,0.55)] active:scale-95 cursor-pointer"
            >
              {product.inStock ? "Add to Bag" : "Sold Out"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default memo(ProductCard3D);