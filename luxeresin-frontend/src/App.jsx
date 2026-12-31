import { lazy, Suspense, useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { verifyAuthStatus } from './features/auth/authSlice';
import { fetchCart } from './features/cart/cartSlice';
import toast, { Toaster } from 'react-hot-toast';

// 1. EAGER CORE STOREFRONT (Instant First Paint)
import Navbar from './components/layout/Navbar.jsx';
import Footer from './pages/Footer.jsx';
import ProtectedRoute from './routes/ProtectedRoutes.jsx';
import Home from './pages/Home.jsx';
import Shop from './pages/Shop.jsx';
import SingleProduct from './pages/SingleProduct.jsx';
import { AdminEnglishGuard } from './components/LanguageSwitcher/LanguageSwitcher.jsx';

// 2. LAZY-LOADED CUSTOMER, AUTH & LEGAL PAGES (On-Demand Chunks)
const Login = lazy(() => import('./pages/Login.jsx'));
const Register = lazy(() => import('./pages/Register.jsx'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.jsx'));
const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'));
const Cart = lazy(() => import('./pages/Cart.jsx'));
const Checkout = lazy(() => import('./pages/Checkout.jsx'));
const MyOrders = lazy(() => import('./pages/MyOrders.jsx'));
const CustomArtRequest = lazy(() => import('./pages/CustomArtRequest.jsx'));
const LuxeResinPay = lazy(() => import('./pages/LuxeResinPay.jsx'));
const About = lazy(() => import('./pages/About.jsx'));
const CategoryProducts = lazy(() => import('./pages/CategoryProducts.jsx'));
const CategoryShowcase = lazy(() => import('./components/categoryShowcase/CategoryShowcase.jsx'));
const Wishlist = lazy(() => import('./pages/Wishlist.jsx'));
const SharedWishlist = lazy(() => import('./pages/SharedWishlist.jsx'));
const PrivacyPolicy = lazy(() => import('./pages/legal/PrivacyPolicy.jsx'));
const TermsAndConditions = lazy(() => import('./pages/legal/TermsAndConditions.jsx'));
const RefundPolicy = lazy(() => import('./pages/legal/RefundPolicy.jsx'));
const ShippingPolicy = lazy(() => import('./pages/legal/ShippingPolicy.jsx'));
const ContactUs = lazy(() => import('./pages/legal/ContactUs.jsx'));

// 3. LAZY-LOADED ADMIN VAULT (Never Downloaded by Regular Customers — Keeps Recharts Out of Main Bundle)
const AdminLayout = lazy(() => import('./components/layout/AdminLayout.jsx'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard.jsx'));
const AdminOrders = lazy(() => import('./pages/admin/AdminOrders.jsx'));
const AdminProducts = lazy(() => import('./pages/admin/AdminProducts.jsx'));
const AdminProductForm = lazy(() => import('./pages/admin/AdminProductForm.jsx'));
const AdminCoupons = lazy(() => import('./pages/admin/AdminCoupons.jsx'));
const AdminCustomRequests = lazy(() => import('./pages/admin/AdminCustomRequests.jsx'));
const AdminCategories = lazy(() => import('./pages/admin/AdminCategories.jsx'));
const AdminWallets = lazy(() => import('./pages/admin/AdminWallets.jsx'));
const AdminCodSettings = lazy(() => import('./pages/admin/AdminCodSettings.jsx'));
const AdminDropoffRadar = lazy(() => import('./pages/admin/AdminDropoffRadar.jsx'));
const AdminCustomers = lazy(() => import('./pages/admin/AdminCustomers.jsx'));

// Wishlist & Socket
import { syncGuestWishlist, setWishlistLive } from './features/wishlist/wishlistSlice';
import { acquireSharedSocket, destroySharedSocket } from './utils/socket';

// SEO Hook
import { useSEO } from './hooks/useSEO';

const GA_MEASUREMENT_ID = 'G-YQ3L2EVTBR';

// Clean minimal Suspense loader during lazy chunk transitions
const RouteLoader = () => (
    <div className="min-h-[65vh] flex flex-col items-center justify-center gap-3 px-4 bg-[#050505]">
        <div className="w-9 h-9 rounded-full border-2 border-[#D4AF37]/25 border-t-[#D4AF37] animate-spin" />
        <p className="text-[10px] font-black uppercase tracking-[0.28em] text-[#D4AF37]">
            Loading Vault...
        </p>
    </div>
);

// Har route change par page ko automatically top par scroll karega
const ScrollToTop = () => {
    const { pathname } = useLocation();
    useEffect(() => {
        window.scrollTo(0, 0);
    }, [pathname]);
    return null;
};

// Route-wise Automatic SEO Config & Component
const STATIC_ROUTE_SEO = {
    '/': {
        title: '',
        description:
            'Shop handcrafted resin wall clocks and sacred Radha Krishna art frames, poured in small batches with mirror-gloss epoxy and gold-leaf accents.',
    },
    '/products': {
        title: 'Shop All Handcrafted Resin Art',
        description:
            'Browse our full collection of handmade resin wall clocks, devotional Radha Krishna frames, and luxury home decor crafted in India.',
    },
    '/categories': {
        title: 'Collections & Categories',
        description:
            'Explore LuxeResin Art collections — emerald resin wall clocks, devotional frames, and bespoke epoxy decor.',
    },
    '/about': {
        title: 'About Us',
        description:
            'Discover the story behind LuxeResin Art and our small-batch hand-poured epoxy resin craftsmanship.',
    },
    '/contact-us': {
        title: 'Contact Us',
        description:
            'Get in touch with LuxeResin Art for orders, shipping help, or custom resin artwork inquiries.',
    },
    '/shipping-policy': {
        title: 'Shipping Policy',
        description:
            'Learn about LuxeResin Art dispatch timelines, protective packaging, and pan-India delivery.',
    },
    '/refund-policy': {
        title: 'Refund & Return Policy',
        description:
            'Read our return, damage replacement, and refund policy for handcrafted resin art orders.',
    },
    '/privacy-policy': {
        title: 'Privacy Policy',
        description:
            'How LuxeResin Art collects, uses, and protects your personal and order information.',
    },
    '/terms-and-conditions': {
        title: 'Terms & Conditions',
        description: 'Terms and conditions for shopping at LuxeResin Art.',
    },
};

const NO_INDEX_PREFIXES = [
    '/admin',
    '/cart',
    '/checkout',
    '/my-orders',
    '/luxeresin-pay',
    '/custom-art',
    '/wishlist',
    '/vault',
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
];

const RouteSEO = () => {
    const { pathname } = useLocation();

    const isDynamicPage =
        pathname.startsWith('/product/') || pathname.startsWith('/category/');

    const isPrivate = NO_INDEX_PREFIXES.some(
        (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
    );

    const staticMeta = STATIC_ROUTE_SEO[pathname];

    let seoConfig = { path: pathname };

    if (isPrivate) {
        seoConfig = {
            title: pathname.startsWith('/admin') ? 'Admin Vault' : 'Account',
            path: pathname,
            noIndex: true,
        };
    } else if (staticMeta) {
        seoConfig = { ...staticMeta, path: pathname, noIndex: false };
    } else if (!isDynamicPage) {
        seoConfig = {
            title: 'Page Not Found',
            description: 'The requested page could not be found on LuxeResin Art.',
            path: pathname,
            noIndex: true,
        };
    }

    useSEO(isDynamicPage ? { path: pathname } : seoConfig);
    return null;
};

// GA4 Automatic Route Page View Tracker (localhost & /admin excluded)
const AnalyticsTracker = () => {
    const { pathname, search } = useLocation();

    useEffect(() => {
        const isLocalhost =
            window.location.hostname === 'localhost' ||
            window.location.hostname === '127.0.0.1';
        const isAdminRoute = pathname.startsWith('/admin');

        if (isLocalhost || isAdminRoute || typeof window.gtag !== 'function') {
            return;
        }

        window.gtag('event', 'page_view', {
            page_path: pathname + search,
            page_location: window.location.href,
            page_title: document.title,
            send_to: GA_MEASUREMENT_ID,
        });
    }, [pathname, search]);

    return null;
};

// Brand-matched 404 Page
const NotFound = () => (
    <div className="min-h-[75vh] bg-[#050505] flex flex-col items-center justify-center text-center px-4">
        <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.4em] mb-3">
            Error 404
        </p>
        <h1 className="text-4xl md:text-5xl font-black text-white mb-4">
            Artifact Not Found
        </h1>
        <p className="text-sm text-gray-400 max-w-md mb-8">
            The vault page you are looking for does not exist or has been moved.
        </p>
        <Link
            to="/"
            className="px-6 py-3 bg-[#D4AF37] text-black text-xs font-black uppercase tracking-widest rounded-sm hover:bg-[#e5c158] transition-all"
        >
            Return to Home
        </Link>
    </div>
);

function App() {
    const dispatch = useDispatch();
    const { isAuthenticated, user } = useSelector((state) => state.auth);
    const [appSocket, setAppSocket] = useState(null);

    const userData = user?.user || user?.data || user;
    const isAdmin = userData?.role?.toLowerCase() === 'admin';
    const activeSocket = isAuthenticated ? appSocket : null;

    useEffect(() => {
        dispatch(verifyAuthStatus());
    }, [dispatch]);

    useEffect(() => {
        if (isAuthenticated) {
            dispatch(fetchCart());
            if (!isAdmin) {
                dispatch(syncGuestWishlist());
            }
        }
    }, [dispatch, isAuthenticated, isAdmin]);

    // Global Authenticated Socket:
    // - Customer: Zero-Trust Online Presence + Live Wishlist Sync + Instant Force-Logout Guard
    // - Admin: Auto-joins admins_room for live Online/Offline presence in Customers Vault
    useEffect(() => {
        if (!isAuthenticated) return;

        let active = true;
        const { socket, release } = acquireSharedSocket();

        const handleConnect = () => {
            if (!active) return;
            setAppSocket(socket);
            if (isAdmin) {
                socket.emit('presence:sync');
            }
        };

        const handleWishlistUpdate = (payload) => {
            if (!isAdmin && payload) {
                dispatch(setWishlistLive(payload));
            }
        };

        const handleForceLogout = ({ reason } = {}) => {
            destroySharedSocket();
            localStorage.removeItem('accessToken');
            localStorage.removeItem('access_token');
            localStorage.removeItem('token');
            toast.error(
                reason || 'Your account has been restricted by LuxeResin Admin.',
                { duration: 4000 }
            );
            setTimeout(() => {
                window.location.replace('/login');
            }, 1200);
        };

        socket.on('connect', handleConnect);
        if (socket.connected) {
            queueMicrotask(handleConnect);
        }

        if (!isAdmin) {
            socket.on('wishlist-updated', handleWishlistUpdate);
            socket.on('account:force_logout', handleForceLogout);
        }

        return () => {
            active = false;
            socket.off('connect', handleConnect);
            socket.off('wishlist-updated', handleWishlistUpdate);
            socket.off('account:force_logout', handleForceLogout);
            release();
        };
    }, [dispatch, isAuthenticated, isAdmin]);

    return (
        <Router>
            <AdminEnglishGuard />
            <ScrollToTop />
            <RouteSEO />
            <AnalyticsTracker />
            <Toaster
                position="top-center"
                toastOptions={{ style: { background: '#333', color: '#fff', fontWeight: 'bold' } }}
            />
            <Navbar />
            <Suspense fallback={<RouteLoader />}>
                <Routes>
                    {/* PUBLIC ROUTES */}
                    <Route path="/" element={<Home />} />
                    <Route path="/products" element={<Shop />} />
                    <Route path="/product/:slug" element={<SingleProduct />} />
                    <Route path="/categories" element={<CategoryShowcase />} />
                    <Route path="/category/:slug" element={<CategoryProducts />} />
                    <Route path="/about" element={<About />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/forgot-password" element={<ForgotPassword />} />
                    <Route path="/reset-password/:token" element={<ResetPassword />} />
                    <Route path="/privacy-policy" element={<PrivacyPolicy />} />
                    <Route path="/terms-and-conditions" element={<TermsAndConditions />} />
                    <Route path="/refund-policy" element={<RefundPolicy />} />
                    <Route path="/shipping-policy" element={<ShippingPolicy />} />
                    <Route path="/contact-us" element={<ContactUs />} />
                    <Route path="/wishlist" element={<Wishlist />} />
                    <Route path="/vault/:token" element={<SharedWishlist />} />

                    {/* PROTECTED ROUTES */}
                    <Route element={<ProtectedRoute />}>
                        <Route path="/cart" element={<Cart />} />
                        <Route path="/checkout" element={<Checkout />} />
                        <Route path="/my-orders" element={<MyOrders />} />
                        <Route path="/custom-art" element={<CustomArtRequest />} />
                        <Route path="/luxeresin-pay" element={<LuxeResinPay user={user} />} />
                    </Route>

                    {/* ADMIN ONLY ROUTES */}
                    <Route element={<ProtectedRoute allowedRoles={['Admin', 'admin']} />}>
                        <Route element={<AdminLayout />}>
                            <Route path="/admin/dashboard" element={<AdminDashboard />} />
                            <Route path="/admin/orders" element={<AdminOrders />} />
                            <Route path="/admin/cod-settings" element={<AdminCodSettings />} />
                            <Route path="/admin/products" element={<AdminProducts />} />
                            <Route path="/admin/products/new" element={<AdminProductForm />} />
                            <Route path="/admin/categories" element={<AdminCategories />} />
                            <Route path="/admin/coupons" element={<AdminCoupons />} />
                            <Route path="/admin/custom-requests" element={<AdminCustomRequests />} />
                            <Route path="/admin/wallets" element={<AdminWallets />} />
                            <Route path="/admin/dropoff-radar" element={<AdminDropoffRadar />} />
                            <Route
                                path="/admin/customers"
                                element={<AdminCustomers socket={activeSocket} />}
                            />
                        </Route>
                    </Route>

                    {/* 404 CATCH-ALL */}
                    <Route path="*" element={<NotFound />} />
                </Routes>
            </Suspense>
            <Footer />
        </Router>
    );
}

export default App;