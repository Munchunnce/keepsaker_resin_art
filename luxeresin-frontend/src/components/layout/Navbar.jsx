import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSelector, useDispatch } from "react-redux";
import { logoutUser } from "../../features/auth/authSlice";
import toast from "react-hot-toast";

const Navbar = () => {
  const { isAuthenticated, user } = useSelector((state) => state.auth);
  const totalCartItems = useSelector((state) => state.cart.totalQuantity) || 0;
  const totalWishlistItems =
    useSelector((state) => state.wishlist?.itemIds?.length) || 0;

  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();

  const [searchTerm, setSearchTerm] = useState("");
  const [menuOpenedRoute, setMenuOpenedRoute] = useState(null);
  const [scrolled, setScrolled] = useState(
    () => typeof window !== "undefined" && window.scrollY > 18
  );

  const currentRoute = `${location.pathname}${location.search}`;
  const mobileMenuOpen = menuOpenedRoute === currentRoute;

  const userData = user?.user || user?.data || user;
  const firstName = userData?.full_name?.split(" ")[0] || "User";
  const isAdmin = userData?.role?.toLowerCase() === "admin";

  const closeMobileMenu = () => setMenuOpenedRoute(null);
  const toggleMobileMenu = () =>
    setMenuOpenedRoute((prev) => (prev === currentRoute ? null : currentRoute));

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 18);
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") setMenuOpenedRoute(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenuOpen]);

  const handleLogout = async () => {
    try {
      await dispatch(logoutUser()).unwrap();
      closeMobileMenu();
      toast.success("Vault locked successfully! 👋");
      navigate("/");
    } catch (error) {
      toast.error(`Logout failed: ${error?.message || "Please try again"}`);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    if (searchTerm.trim()) {
      navigate(`/products?search=${encodeURIComponent(searchTerm.trim())}`);
      setSearchTerm("");
      closeMobileMenu();
    }
  };

  const isRouteActive = (path) => {
    if (path === "/products") {
      return (
        location.pathname === "/products" ||
        location.pathname.startsWith("/product/")
      );
    }
    if (path === "/categories") {
      return (
        location.pathname === "/categories" ||
        location.pathname.startsWith("/category/")
      );
    }
    return location.pathname === path;
  };

  const navLinkClass = (path, accent = false) => {
    const active = isRouteActive(path);
    return `relative px-2 xl:px-3 py-1.5 rounded-full text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-[0.08em] xl:tracking-[0.15em] whitespace-nowrap transition-all duration-300 ${
      active
        ? "bg-[#FFFDFB] text-[#462E25] shadow-[0_6px_16px_-6px_rgba(70,46,37,0.28),inset_0_1px_0_rgba(255,255,255,1)] border border-[#6089C9]/30 -translate-y-[0.5px]"
        : accent
        ? "text-[#3E68AA] hover:text-[#462E25] hover:bg-[#FFFDFB]/80"
        : "text-[#462E25]/78 hover:text-[#462E25] hover:bg-[#FFFDFB]/80"
    }`;
  };

  return (
    <nav
      className={`sticky top-0 z-50 w-full transition-all duration-500 ${
        scrolled ? "px-2 sm:px-3 pt-2" : "px-0 pt-0"
      }`}
    >
      <style>{`
        @keyframes navSheenGlide {
          0% { transform: translateX(-150%) skewX(-22deg); }
          100% { transform: translateX(260%) skewX(-22deg); }
        }
        @keyframes navDrawerDrop {
          0% { opacity: 0; transform: translate3d(0, -10px, 0) scale(0.985); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        @keyframes navAuraBreath {
          0%, 100% { opacity: 0.45; transform: translateX(-8%); }
          50% { opacity: 0.85; transform: translateX(8%); }
        }
        .nav-sheen {
          position: relative;
          overflow: hidden;
        }
        .nav-sheen::after {
          content: "";
          position: absolute;
          inset: 0;
          width: 45%;
          background: linear-gradient(90deg, transparent, rgba(255,255,255,0.42), transparent);
          transform: translateX(-150%) skewX(-22deg);
          pointer-events: none;
        }
        .nav-sheen:hover::after {
          animation: navSheenGlide 0.8s ease-out;
        }
        .nav-drawer-enter {
          animation: navDrawerDrop 280ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        .nav-aura-line {
          animation: navAuraBreath 7s ease-in-out infinite;
        }
      `}</style>

      {/* 3D CLOUD-PORCELAIN GLASS SHELL */}
      <div
        className={`relative mx-auto transition-all duration-500 backdrop-blur-2xl ${
          scrolled
            ? "max-w-[1380px] rounded-[24px] bg-[#FFFDFB]/88 border border-white/90 shadow-[0_20px_48px_-16px_rgba(62,104,170,0.34),0_8px_22px_-12px_rgba(70,46,37,0.18),inset_0_1px_0_rgba(255,255,255,0.95)]"
            : "w-full rounded-none bg-[#FFFDFB]/82 border-b border-white/80 shadow-[0_10px_30px_-14px_rgba(62,104,170,0.22),inset_0_1px_0_rgba(255,255,255,0.9)]"
        }`}
      >
        {/* AMBIENT SKY RIM LIGHT */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-10 bottom-0 h-[1.5px] overflow-hidden rounded-full"
        >
          <div className="nav-aura-line w-full h-full bg-gradient-to-r from-transparent via-[#6089C9]/65 to-transparent" />
        </div>

        <div className="max-w-[1380px] mx-auto px-3 sm:px-5 lg:px-4 xl:px-6">
          <div className="flex justify-between items-center h-[72px] sm:h-[76px] gap-2 min-w-0">
            {/* LEFT: CLEAN BRAND LOGO (No Box / No Border) */}
            <div className="shrink-0 flex items-center">
              <Link
                to="/"
                onClick={closeMobileMenu}
                className="group flex items-center gap-2 py-1 bg-transparent border-0 outline-none focus:outline-none ring-0 shadow-none"
              >
                <span className="text-lg xl:text-xl leading-none text-[#6089C9] transition-transform duration-500 ease-out group-hover:rotate-45 group-hover:scale-110">
                  ✦
                </span>

                <div className="flex flex-col leading-none">
                  <span className="text-[15px] xl:text-xl font-black tracking-[0.14em] xl:tracking-[0.22em] text-transparent bg-clip-text bg-gradient-to-r from-[#462E25] via-[#3E68AA] to-[#6089C9] transition-all duration-300 group-hover:tracking-[0.18em] xl:group-hover:tracking-[0.25em]">
                    LUXERESIN
                  </span>
                  <span className="text-[7.5px] xl:text-[8px] font-extrabold uppercase tracking-[0.28em] xl:tracking-[0.34em] text-[#462E25]/55 mt-0.5">
                    Art Studio
                  </span>
                </div>
              </Link>
            </div>

            {/* MIDDLE: RECESSED PILL NAVIGATION & SEARCH (Desktop 1024px+) */}
            <div className="hidden lg:flex items-center gap-2 xl:gap-3.5 min-w-0">
              <div className="flex items-center gap-0.5 xl:gap-1 p-1 rounded-full bg-[#F7ECE6]/78 border border-[#462E25]/8 shadow-[inset_0_2px_6px_rgba(70,46,37,0.06)] shrink-0">
                <Link to="/products" className={navLinkClass("/products")}>
                  Shop
                </Link>
                <Link
                  to="/categories"
                  className={navLinkClass("/categories", true)}
                >
                  Categories
                </Link>
                <Link
                  to="/custom-art"
                  className={navLinkClass("/custom-art", true)}
                >
                  Bespoke Art
                </Link>
                <Link to="/about" className={navLinkClass("/about")}>
                  About Us
                </Link>
              </div>

              {isAdmin && (
                <Link
                  to="/admin/dashboard"
                  className="shrink-0 px-2.5 xl:px-3 py-1.5 rounded-full text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-[0.12em] xl:tracking-[0.14em] bg-[#462E25] text-[#F7ECE6] border border-[#462E25] hover:bg-[#6089C9] hover:border-[#6089C9] shadow-[0_8px_18px_-6px_rgba(70,46,37,0.45)] hover:-translate-y-0.5 transition-all duration-300 whitespace-nowrap"
                >
                  Admin Vault
                </Link>
              )}

              {/* SOFT CLOUD-GLASS SEARCH BAR */}
              <form
                onSubmit={handleSearch}
                className="group flex items-center bg-[#F7ECE6]/72 hover:bg-[#FFFDFB] focus-within:bg-[#FFFDFB] border border-[#462E25]/12 focus-within:border-[#6089C9] focus-within:ring-2 focus-within:ring-[#6089C9]/20 rounded-full px-2.5 xl:px-3 py-1.5 shadow-[inset_0_2px_5px_rgba(70,46,37,0.05)] transition-all duration-300 shrink-0"
              >
                <input
                  type="text"
                  placeholder="SEARCH..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="bg-transparent text-[9.5px] xl:text-[10px] font-extrabold text-[#462E25] placeholder-[#462E25]/45 outline-none w-16 xl:w-28 2xl:w-36 focus:w-24 xl:focus:w-36 2xl:focus:w-44 uppercase tracking-[0.08em] xl:tracking-[0.1em] transition-all duration-300"
                />
                <button
                  type="submit"
                  aria-label="Search"
                  className="ml-1 xl:ml-1.5 w-6 h-6 rounded-full bg-[#FFFDFB] text-[#462E25]/65 group-focus-within:bg-[#6089C9] group-focus-within:text-white hover:bg-[#6089C9] hover:text-white flex items-center justify-center shadow-xs transition-all duration-300 cursor-pointer shrink-0"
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
                      strokeWidth="2.2"
                      d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
                    />
                  </svg>
                </button>
              </form>
            </div>

            {/* RIGHT: DESKTOP AUTH & 3D TACTILE ICON CONTROLS (1024px+) */}
            <div className="hidden lg:flex items-center gap-1.5 xl:gap-2.5 shrink-0">
              {isAuthenticated ? (
                <>
                  <span
                    title={userData?.full_name || firstName}
                    className="inline-flex items-center gap-1.5 px-2 xl:px-2.5 py-1 rounded-full bg-[#F7ECE6]/85 border border-[#462E25]/10 text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-[0.1em] xl:tracking-[0.14em] text-[#462E25] max-w-[74px] xl:max-w-[110px] truncate whitespace-nowrap"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-[#6089C9] shrink-0" />
                    <span className="truncate">{firstName}</span>
                  </span>

                  {!isAdmin && (
                    <>
                      <Link
                        to="/my-orders"
                        className={`text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-[0.1em] xl:tracking-[0.16em] px-1.5 xl:px-2 py-1.5 rounded-full transition-all whitespace-nowrap ${
                          isRouteActive("/my-orders")
                            ? "text-[#3E68AA] bg-[#6089C9]/12"
                            : "text-[#462E25]/72 hover:text-[#3E68AA]"
                        }`}
                      >
                        Orders
                      </Link>

                      <Link
                        to="/luxeresin-pay"
                        className="nav-sheen shrink-0 px-2.5 xl:px-3 py-1.5 rounded-full border border-[#6089C9]/45 bg-gradient-to-r from-[#6089C9]/16 via-[#FFFDFB] to-[#F7ECE6] text-[#462E25] text-[9px] xl:text-[10.5px] font-black uppercase tracking-[0.06em] xl:tracking-[0.12em] hover:from-[#6089C9] hover:via-[#5580C4] hover:to-[#4672B8] hover:text-white hover:border-[#6089C9] shadow-[0_6px_16px_-6px_rgba(96,137,201,0.35)] hover:-translate-y-0.5 transition-all duration-300 whitespace-nowrap"
                      >
                        ✦ LuxeResin Pay
                      </Link>

                      {/* WISHLIST */}
                      <Link
                        to="/wishlist"
                        aria-label="Collector's Vault"
                        title="Collector's Vault (Wishlist)"
                        className="relative shrink-0 flex items-center justify-center w-8 h-8 xl:w-9 xl:h-9 rounded-full bg-[#FFFDFB] border border-[#462E25]/12 text-[#462E25]/78 hover:text-rose-500 hover:border-rose-300 shadow-[0_6px_16px_-6px_rgba(70,46,37,0.2),inset_0_1px_0_rgba(255,255,255,1)] hover:-translate-y-0.5 active:scale-95 transition-all duration-300"
                      >
                        <svg
                          className="w-[16px] h-[16px] xl:w-[18px] xl:h-[18px]"
                          fill={totalWishlistItems > 0 ? "currentColor" : "none"}
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                          />
                        </svg>
                        {totalWishlistItems > 0 && (
                          <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[9px] font-black text-white bg-[#6089C9] rounded-full border-2 border-[#FFFDFB] shadow-[0_4px_10px_rgba(96,137,201,0.55)]">
                            {totalWishlistItems}
                          </span>
                        )}
                      </Link>

                      {/* CART */}
                      <Link
                        to="/cart"
                        aria-label="Cart"
                        title="Vault Bag"
                        className="relative shrink-0 flex items-center justify-center w-8 h-8 xl:w-9 xl:h-9 rounded-full bg-[#FFFDFB] border border-[#462E25]/12 text-[#462E25]/82 hover:text-[#3E68AA] hover:border-[#6089C9]/60 shadow-[0_6px_16px_-6px_rgba(70,46,37,0.2),inset_0_1px_0_rgba(255,255,255,1)] hover:-translate-y-0.5 active:scale-95 transition-all duration-300"
                      >
                        <svg
                          className="w-[16px] h-[16px] xl:w-[18px] xl:h-[18px]"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth="2"
                            d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
                          />
                        </svg>
                        {totalCartItems > 0 && (
                          <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[9px] font-black text-[#F7ECE6] bg-[#462E25] rounded-full border-2 border-[#FFFDFB] shadow-[0_4px_10px_rgba(70,46,37,0.45)]">
                            {totalCartItems}
                          </span>
                        )}
                      </Link>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="shrink-0 px-2.5 xl:px-3.5 py-1.5 xl:py-2 text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-[0.1em] xl:tracking-[0.14em] text-[#462E25]/80 bg-[#F7ECE6]/75 border border-[#462E25]/15 hover:bg-[#462E25] hover:text-[#F7ECE6] hover:border-[#462E25] rounded-full shadow-xs hover:-translate-y-0.5 active:scale-95 transition-all duration-300 cursor-pointer whitespace-nowrap"
                  >
                    Lock
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/wishlist"
                    aria-label="Collector's Vault"
                    title="Collector's Vault (Wishlist)"
                    className="relative shrink-0 flex items-center justify-center w-8 h-8 xl:w-9 xl:h-9 rounded-full bg-[#FFFDFB] border border-[#462E25]/12 text-[#462E25]/78 hover:text-rose-500 hover:border-rose-300 shadow-[0_6px_16px_-6px_rgba(70,46,37,0.2),inset_0_1px_0_rgba(255,255,255,1)] hover:-translate-y-0.5 active:scale-95 transition-all duration-300"
                  >
                    <svg
                      className="w-[16px] h-[16px] xl:w-[18px] xl:h-[18px]"
                      fill={totalWishlistItems > 0 ? "currentColor" : "none"}
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                      />
                    </svg>
                    {totalWishlistItems > 0 && (
                      <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[17px] h-[17px] px-1 text-[9px] font-black text-white bg-[#6089C9] rounded-full border-2 border-[#FFFDFB] shadow-[0_4px_10px_rgba(96,137,201,0.55)]">
                        {totalWishlistItems}
                      </span>
                    )}
                  </Link>

                  <Link
                    to="/login"
                    className="px-3 xl:px-3.5 py-2 rounded-full text-[9.5px] xl:text-[10px] font-extrabold uppercase tracking-[0.12em] xl:tracking-[0.16em] text-[#462E25] hover:text-[#3E68AA] hover:bg-[#F7ECE6]/80 transition-all whitespace-nowrap"
                  >
                    Log In
                  </Link>

                  <Link
                    to="/register"
                    className="nav-sheen shrink-0 px-3.5 xl:px-4 py-2 xl:py-2.5 text-[9.5px] xl:text-[10px] font-extrabold text-[#F7ECE6] bg-[#462E25] uppercase tracking-[0.12em] xl:tracking-[0.16em] hover:bg-[#6089C9] hover:text-white rounded-full shadow-[0_10px_22px_-8px_rgba(70,46,37,0.5)] hover:shadow-[0_12px_24px_-8px_rgba(96,137,201,0.55)] hover:-translate-y-0.5 active:scale-95 transition-all duration-300 whitespace-nowrap"
                  >
                    Sign Up
                  </Link>
                </>
              )}
            </div>

            {/* RIGHT: MOBILE & TABLET CONTROLS (< 1024px) */}
            <div className="flex lg:hidden items-center gap-2 shrink-0">
              {!isAdmin && (
                <Link
                  to="/wishlist"
                  onClick={closeMobileMenu}
                  className="relative flex items-center justify-center w-9 h-9 rounded-full bg-[#FFFDFB] border border-[#462E25]/12 text-[#462E25] hover:text-rose-500 shadow-sm active:scale-95 transition-all"
                  aria-label="Collector's Vault"
                >
                  <svg
                    className="w-[18px] h-[18px]"
                    fill={totalWishlistItems > 0 ? "currentColor" : "none"}
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12z"
                    />
                  </svg>
                  {totalWishlistItems > 0 && (
                    <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[9px] font-black text-white bg-[#6089C9] rounded-full border-2 border-[#FFFDFB]">
                      {totalWishlistItems}
                    </span>
                  )}
                </Link>
              )}

              {isAuthenticated && !isAdmin && (
                <Link
                  to="/cart"
                  onClick={closeMobileMenu}
                  className="relative flex items-center justify-center w-9 h-9 rounded-full bg-[#FFFDFB] border border-[#462E25]/12 text-[#462E25] hover:text-[#3E68AA] shadow-sm active:scale-95 transition-all"
                  aria-label="Cart"
                >
                  <svg
                    className="w-[18px] h-[18px]"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"
                    />
                  </svg>
                  {totalCartItems > 0 && (
                    <span className="absolute -top-1 -right-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 text-[9px] font-black text-[#F7ECE6] bg-[#462E25] rounded-full border-2 border-[#FFFDFB]">
                      {totalCartItems}
                    </span>
                  )}
                </Link>
              )}

              <button
                type="button"
                onClick={toggleMobileMenu}
                aria-label="Toggle navigation menu"
                aria-expanded={mobileMenuOpen}
                className="flex items-center justify-center w-10 h-10 rounded-full bg-[#462E25] text-[#F7ECE6] hover:bg-[#6089C9] shadow-[0_8px_18px_-6px_rgba(70,46,37,0.45)] active:scale-95 transition-all duration-300 cursor-pointer"
              >
                {mobileMenuOpen ? (
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.2"
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2.2"
                      d="M4 7h16M4 12h16M4 17h16"
                    />
                  </svg>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* MOBILE & TABLET FLOATING CLOUD-GLASS DRAWER (< 1024px) */}
        {mobileMenuOpen && (
          <div className="nav-drawer-enter lg:hidden bg-gradient-to-b from-[#FFFDFB]/98 to-[#F7ECE6]/96 backdrop-blur-2xl border-t border-[#462E25]/10 px-4 sm:px-6 pt-5 pb-7 space-y-5 rounded-b-[24px] shadow-[0_24px_50px_-14px_rgba(45,76,128,0.3)]">
            <form
              onSubmit={handleSearch}
              className="flex items-center bg-[#FFFDFB] border border-[#6089C9]/28 focus-within:border-[#6089C9] focus-within:ring-2 focus-within:ring-[#6089C9]/20 rounded-full px-4 py-2.5 shadow-[inset_0_2px_6px_rgba(70,46,37,0.04)]"
            >
              <input
                type="text"
                placeholder="SEARCH VAULT ARTIFACTS..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="bg-transparent text-xs font-extrabold text-[#462E25] placeholder-[#462E25]/45 outline-none w-full uppercase tracking-wider"
              />
              <button
                type="submit"
                aria-label="Search"
                className="ml-2 w-8 h-8 rounded-full bg-[#462E25] text-[#F7ECE6] hover:bg-[#6089C9] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <svg
                  className="w-4 h-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2.2"
                    d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
                  />
                </svg>
              </button>
            </form>

            <div className="flex flex-col gap-1.5">
              {[
                { to: "/products", label: "Shop All Artifacts", accent: false },
                { to: "/categories", label: "Categories", accent: true },
                { to: "/custom-art", label: "Bespoke Art", accent: true },
                { to: "/about", label: "About Us", accent: false },
              ].map((item) => {
                const active = isRouteActive(item.to);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={closeMobileMenu}
                    className={`flex items-center justify-between px-4 py-3 rounded-2xl text-xs font-extrabold uppercase tracking-[0.18em] transition-all ${
                      active
                        ? "bg-[#FFFDFB] text-[#462E25] border border-[#6089C9]/35 shadow-sm"
                        : item.accent
                        ? "text-[#3E68AA] hover:bg-[#FFFDFB]/80"
                        : "text-[#462E25]/85 hover:bg-[#FFFDFB]/80"
                    }`}
                  >
                    <span>{item.label}</span>
                    <span className="text-[#6089C9] text-xs">→</span>
                  </Link>
                );
              })}

              {isAdmin && (
                <Link
                  to="/admin/dashboard"
                  onClick={closeMobileMenu}
                  className="mt-1 py-3 px-4 text-xs font-extrabold uppercase tracking-[0.18em] rounded-2xl bg-[#462E25] text-[#F7ECE6] shadow-md flex items-center justify-between"
                >
                  <span>👑 Admin Vault Dashboard</span>
                  <span>→</span>
                </Link>
              )}
            </div>

            <div className="pt-3 border-t border-[#462E25]/10">
              {isAuthenticated ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.18em] text-[#462E25]">
                      <span className="w-2 h-2 rounded-full bg-[#6089C9]" />
                      Welcome, {firstName}
                    </span>

                    {!isAdmin && (
                      <Link
                        to="/my-orders"
                        onClick={closeMobileMenu}
                        className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#3E68AA] hover:text-[#462E25] underline underline-offset-4"
                      >
                        My Orders
                      </Link>
                    )}
                  </div>

                  {!isAdmin && (
                    <Link
                      to="/luxeresin-pay"
                      onClick={closeMobileMenu}
                      className="nav-sheen block w-full py-3.5 text-center rounded-full border border-[#6089C9]/45 bg-gradient-to-r from-[#6089C9] to-[#4672B8] text-white text-xs font-extrabold uppercase tracking-[0.18em] shadow-[0_10px_24px_-8px_rgba(96,137,201,0.55)] transition-all"
                    >
                      ✦ Open LuxeResin Pay Vault
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full py-3 text-xs font-extrabold uppercase tracking-[0.18em] text-red-700 border border-red-300/70 bg-red-50/90 hover:bg-red-100 rounded-full transition-all cursor-pointer"
                  >
                    Lock Vault (Logout)
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <Link
                    to="/login"
                    onClick={closeMobileMenu}
                    className="py-3 text-center text-xs font-extrabold uppercase tracking-[0.18em] text-[#462E25] bg-[#FFFDFB] border border-[#462E25]/20 hover:border-[#6089C9] rounded-full shadow-xs transition-all"
                  >
                    Log In
                  </Link>
                  <Link
                    to="/register"
                    onClick={closeMobileMenu}
                    className="nav-sheen py-3 text-center text-xs font-extrabold uppercase tracking-[0.18em] text-[#F7ECE6] bg-[#462E25] hover:bg-[#6089C9] rounded-full shadow-md transition-all"
                  >
                    Sign Up
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </nav>
  );
};

export default Navbar;