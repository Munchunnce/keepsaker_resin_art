import { useEffect, useState } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { verifyAuthStatus } from './features/auth/authSlice';
import { fetchCart } from './features/cart/cartSlice';
import toast, { Toaster } from 'react-hot-toast';

// 1. PAGES & COMPONENTS
import Navbar from './components/layout/Navbar.jsx';
import ProtectedRoute from './routes/ProtectedRoutes.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Home from './pages/Home.jsx';
import SingleProduct from './pages/SingleProduct.jsx';
import Cart from './pages/Cart.jsx';
import Checkout from './pages/Checkout.jsx';
import MyOrders from './pages/MyOrders.jsx';
import AdminDashboard from './pages/admin/AdminDashboard.jsx';
import AdminLayout from './components/layout/AdminLayout.jsx';
import AdminOrders from './pages/admin/AdminOrders.jsx';
import AdminProducts from './pages/admin/AdminProducts.jsx';
import AdminProductForm from './pages/admin/AdminProductForm.jsx';
import AdminCoupons from './pages/admin/AdminCoupons.jsx';
import Footer from './pages/Footer.jsx';
import Shop from './pages/Shop.jsx';
import About from './pages/About.jsx';
import CategoryProducts from './pages/CategoryProducts.jsx';
import CategoryShowcase from './components/categoryShowcase/CategoryShowcase.jsx';
import CustomArtRequest from './pages/CustomArtRequest.jsx';
import AdminCustomRequests from './pages/admin/AdminCustomRequests.jsx';
import AdminCategories from './pages/admin/AdminCategories.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import LuxeResinPay from './pages/LuxeResinPay.jsx';
import AdminWallets from './pages/admin/AdminWallets.jsx';
import { AdminEnglishGuard } from './components/LanguageSwitcher/LanguageSwitcher.jsx';
import PrivacyPolicy from './pages/legal/PrivacyPolicy.jsx';
import TermsAndConditions from './pages/legal/TermsAndConditions.jsx';
import RefundPolicy from './pages/legal/RefundPolicy.jsx';
import ShippingPolicy from './pages/legal/ShippingPolicy.jsx';
import ContactUs from './pages/legal/ContactUs.jsx';
import AdminCodSettings from './pages/admin/AdminCodSettings.jsx';
import AdminDropoffRadar from './pages/admin/AdminDropoffRadar.jsx';
import AdminCustomers from './pages/admin/AdminCustomers.jsx';

// wishlist
import { syncGuestWishlist, setWishlistLive } from './features/wishlist/wishlistSlice';
import { createAuthenticatedSocket } from './utils/socket';
import Wishlist from './pages/Wishlist.jsx';
import SharedWishlist from './pages/SharedWishlist.jsx';

// SEO Hook
import { useSEO } from './hooks/useSEO';

const GA_MEASUREMENT_ID = 'G-YQ3L2EVTBR';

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
        description: 'Learn about LuxeResin Art dispatch timelines, protective packaging, and pan-India delivery.',
    },
    '/refund-policy': {
        title: 'Refund & Return Policy',
        description: 'Read our return, damage replacement, and refund policy for handcrafted resin art orders.',
    },
    '/privacy-policy': {
        title: 'Privacy Policy',
        description: 'How LuxeResin Art collects, uses, and protects your personal and order information.',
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

        const socket = createAuthenticatedSocket();

        const handleConnect = () => {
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
            socket.disconnect();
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
            socket.off('connect', handleConnect);
            socket.off('wishlist-updated', handleWishlistUpdate);
            socket.off('account:force_logout', handleForceLogout);
            socket.disconnect();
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
            <Footer />
        </Router>
    );
}

export default App;