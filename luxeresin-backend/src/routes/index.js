import express from "express";
import multer from "multer";
import os from "os";
import rateLimit from "express-rate-limit";
import {
    loginController,
    registerController,
    userController,
    refreshController,
    passwordController,
    categoryController,
    productController,
    cartController,
    orderController,
    couponController,
    customArtController,
    paymentController,
    walletController,
    storeSettingsController,
    invoiceController,
    dropoffController,
    rtoController,
    wishlistController,
    adminCustomerController
} from "../controllers/index.js";
import auth from "../middlewares/auth.js";
import admin from "../middlewares/admin.js";
import reviewController from "../controllers/product/reviewController.js";
import dashboardController from "../controllers/admin/dashboardController.js";
import { forgotPasswordLimiter, resetPasswordLimiter } from "../middlewares/rateLimiter.js";
import {
    walletReadLimiter,
    walletTopupLimiter,
    walletPinLimiter,
    walletOtpLimiter,
    walletAdminLimiter
} from "../middlewares/walletRateLimiter.js";
import { uploadReviewMedia } from "../middlewares/reviewUpload.js";
// import walletController from "../controllers/wallet/walletController.js";
// import storeSettingsController from '../controllers/settings/storeSettingsController.js';
import invoiceRateLimiter from "../middlewares/invoiceRateLimiter.js";

const router = express.Router();

// ==========================================
// 1. SECURE IMAGE UPLOADER (OS Temp + 5MB Cap + Strict MIME Check)
// ==========================================
const allowedImageMimeTypes = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

const upload = multer({
    dest: os.tmpdir(),
    limits: {
        fileSize: 5 * 1024 * 1024 // 5 MB hard cap (DoS protection)
    },
    fileFilter: (req, file, cb) => {
        if (allowedImageMimeTypes.includes(file.mimetype)) {
            return cb(null, true);
        }
        return cb(new Error("Only JPG, PNG, and WEBP image files are allowed!"));
    }
});

// ==========================================
// 2. SECURITY RATE LIMITERS
// ==========================================
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many auth attempts. Please try again after 15 minutes." }
});

// Admin GST CSV Export DoS Guard (15 exports / 15 min per admin)
const adminExportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req) => (req.user?._id ? `admin_export_${req.user._id.toString()}` : req.ip),
    message: { success: false, message: "Too many GST export requests. Please wait a few minutes." }
});

const refreshLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many session refresh requests. Please try again later." }
});

const couponLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req) => (req.user?._id ? `user_${req.user._id.toString()}` : req.ip),
    message: { success: false, message: "Too many coupon attempts. Please try again later." }
});

// Payment, Checkout, Cancel, aur Bespoke payment routes ke liye
const walletSensitiveLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req) => (req.user?._id ? `user_${req.user._id.toString()}` : req.ip),
    message: { success: false, message: "Too many payment requests. Please try again after 15 minutes." }
});

// Wishlist Write Limiter (Anti-bot flood protection: 40 actions / 15 min per user)
const wishlistWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req) => (req.user?._id ? `wl_${req.user._id.toString()}` : req.ip),
    message: { success: false, message: "Too many vault updates. Please slow down." }
});

// Public Shared Vault Limiter (Anti-token-scraping protection: 30 views / 15 min per IP)
const wishlistPublicShareLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: "Too many vault link requests. Please try again later." }
});

// ==========================================
// 3. AUTH & USER ROUTES
// ==========================================
router.post("/register", authLimiter, registerController.register);
router.post("/login", authLimiter, loginController.login);
router.get("/me", auth, userController.me);
router.put("/user/address", auth, userController.updateAddress);
router.post("/refresh", refreshLimiter, refreshController.refresh);
router.post("/logout", auth, loginController.logout);
router.post("/forgot-password", forgotPasswordLimiter, passwordController.forgotPassword);
router.post("/reset-password/:token", resetPasswordLimiter, passwordController.resetPassword);

// ==========================================
// 4. ADMIN DASHBOARD ROUTE
// ==========================================
router.get("/admin/dashboard", auth, admin, dashboardController.getDashboardStats);
router.get("/admin/dashboard/gst-export", auth, admin, adminExportLimiter, dashboardController.exportGstCsv);

// ==========================================
// 5. PRODUCT ROUTES
// ==========================================
router.post("/products", auth, admin, upload.single("image"), productController.store);
router.get("/products", productController.index);
router.get("/products/:slug", productController.show);
router.put("/products/:id", auth, admin, productController.update);
router.delete("/products/:id", auth, admin, productController.destroy);

// ==========================================
// 6. CATEGORY ROUTES
// ==========================================
router.get("/categories", categoryController.index);
router.get("/admin/categories", auth, admin, categoryController.adminIndex);
router.post("/categories", auth, admin, upload.single("image"), categoryController.store);
router.get("/categories/:slug", categoryController.show);
router.put("/categories/:id", auth, admin, upload.single("image"), categoryController.update);
router.delete("/categories/:id", auth, admin, categoryController.destroy);

// ==========================================
// 7. CART & COUPON ROUTES
// ==========================================
router.post("/cart", auth, cartController.addItem);
router.get("/cart", auth, cartController.getCart);
router.put("/cart/items/:itemId", auth, cartController.updateQuantity);
router.delete("/cart/items/:itemId", auth, cartController.removeItem);
router.post("/cart/sync-stock", auth, wishlistWriteLimiter, cartController.syncCartStock);

router.post("/cart/apply-coupon", auth, couponLimiter, couponController.applyCoupon);
router.post("/admin/coupon", auth, admin, couponController.createCoupon);
router.get("/admin/coupon", auth, admin, couponController.getAllCoupons);
router.delete("/admin/coupon/:id", auth, admin, couponController.deleteCoupon);

// ==========================================
// 8. PAYMENT ROUTES
// ==========================================
router.post("/payment/create", auth, walletSensitiveLimiter, paymentController.createRazorpayOrder);
router.post("/payment/verify", auth, walletSensitiveLimiter, paymentController.verifyPayment);

// ==========================================
// 9. LUXERESIN PAY (WALLET) ROUTES
// ==========================================
router.get("/wallet", auth, walletReadLimiter, walletController.getMyWallet);
router.get("/wallet/passbook", auth, walletReadLimiter, walletController.getPassbook);

// PIN & OTP Security Routes (strict brute-force + SMTP spam protection)
router.post("/wallet/pin", auth, walletPinLimiter, walletController.setupPin);
router.post("/wallet/pin/forgot-otp", auth, walletOtpLimiter, walletController.requestForgotPinOtp);
router.post("/wallet/pin/reset", auth, walletPinLimiter, walletController.resetPinWithOtp);

// Top-Up Routes
router.post("/wallet/topup/create", auth, walletTopupLimiter, walletController.createTopupOrder);
router.post("/wallet/topup/verify", auth, walletTopupLimiter, walletController.verifyTopup);

// Admin Security & Ledger Reconciliation (exact existing paths preserved)
router.put("/admin/wallet/:userId/freeze", auth, admin, walletAdminLimiter, walletController.adminToggleFreeze);
router.get("/admin/wallet/:userId/audit", auth, admin, walletAdminLimiter, walletController.adminAuditWallet);
router.get("/admin/wallets", auth, admin, walletAdminLimiter, walletController.adminGetAllWallets);

// ==========================================
// 10. ORDER ROUTES
// ==========================================
router.post("/order/checkout", auth, walletSensitiveLimiter, orderController.placeOrder);
router.get("/order/my-orders", auth, orderController.myOrders);
router.put("/order/cancel/:id", auth, walletSensitiveLimiter, orderController.cancelOrder);
router.get("/order/all", auth, admin, orderController.allOrders);
router.put("/order/:id/status", auth, admin, orderController.updateStatus);
router.patch('/admin/orders/:id/shipment', auth, admin, orderController.updateShipment);
router.patch('/admin/orders/:id/rto', auth, admin, rtoController.markOrderRto);
router.get('/admin/cod-risk/blocked-users', auth, admin, rtoController.getBlockedCodUsers);
router.patch('/admin/cod-risk/users/:userId/unblock', auth, admin, rtoController.unblockUserCod);
// Zero-Buffer Streaming PDF Invoice (IDOR + Rate-Limit Protected; works for both Owner & Admin)
router.get(
    '/order/:id/invoice', auth, invoiceRateLimiter, invoiceController.downloadOrderInvoice
);

// ==========================================
// 11. REVIEW ROUTES
// ==========================================
router.post("/product/review", auth, uploadReviewMedia, reviewController.addReview);
router.get("/product/:productId/reviews", reviewController.getProductReviews);
router.get('/product/:productId/can-review', auth, reviewController.canReview);
router.delete("/product/review/:reviewId", auth, reviewController.deleteReview);
router.put("/product/review/:reviewId/reply", auth, admin, reviewController.replyToReview);
router.delete("/product/review/:reviewId/reply", auth, admin, reviewController.deleteAdminReply);

// ==========================================
// 12. CUSTOM ART (BESPOKE) ROUTES
// ==========================================
router.post("/custom-art", auth, upload.single("image"), customArtController.submitRequest);
router.get("/custom-art/my-requests", auth, customArtController.getMyRequests);
router.post("/custom-art/:id/create-payment", auth, walletSensitiveLimiter, customArtController.createRazorpayOrder);
router.post("/custom-art/:id/verify-payment", auth, walletSensitiveLimiter, customArtController.verifyRazorpayPayment);
router.post("/custom-art/:id/pay-wallet", auth, walletSensitiveLimiter, customArtController.payWithWallet);
router.get("/admin/custom-art", auth, admin, customArtController.getAllRequests);
router.put("/admin/custom-art/:id", auth, admin, customArtController.updateRequest);

// COD Risk Guard Routes
router.get('/store/cod-policy', auth, storeSettingsController.getCodPolicy);
router.get('/admin/settings/cod', auth, admin, storeSettingsController.getAdminCodSettings);
router.patch('/admin/settings/cod', auth, admin, storeSettingsController.updateCodSettings);

// Checkout Drop-off Radar Routes
router.post('/checkout/dropoff', auth, dropoffController.logDropoff);
router.get('/admin/dropoffs', auth, admin, dropoffController.getAdminDropoffs);
router.patch('/admin/dropoffs/:id/contacted', auth, admin, dropoffController.toggleContacted);

// ==========================================
// 13. COLLECTOR'S WISHLIST VAULT ROUTES
// ==========================================
router.get('/wishlist', auth, wishlistController.getMyWishlist);
router.post('/wishlist/toggle', auth, wishlistWriteLimiter, wishlistController.toggleItem);
router.post('/wishlist/sync', auth, wishlistWriteLimiter, wishlistController.syncGuestItems);
router.patch('/wishlist/items/:productId', auth, wishlistWriteLimiter, wishlistController.updateItemMeta);
router.delete('/wishlist/clear', auth, wishlistWriteLimiter, wishlistController.clearWishlist);
router.patch('/wishlist/share', auth, wishlistWriteLimiter, wishlistController.manageShareLink);
router.get('/wishlist/shared/:token', wishlistPublicShareLimiter, wishlistController.getSharedWishlist);
router.get('/admin/wishlist-insights', auth, admin, wishlistController.getAdminWishlistInsights);

// ==========================================
// 14. ADMIN CUSTOMERS VAULT & INTELLIGENCE ROUTES
// ==========================================
router.get("/admin/customers", auth, admin, adminCustomerController.getAdminCustomers);
router.get("/admin/customers/:id/details", auth, admin, adminCustomerController.getAdminCustomerDetails);
router.patch("/admin/customers/:id/status", auth, admin, adminCustomerController.updateCustomerAccountStatus);
router.patch("/admin/customers/:id/cod-toggle", auth, admin, adminCustomerController.toggleCustomerCodBlock);

export default router;