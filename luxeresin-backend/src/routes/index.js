import express from "express";
import multer from "multer";
import { loginController, registerController, userController, refreshController, passwordController, categoryController, productController, cartController, orderController, couponController, customArtController, paymentController } from "../controllers/index.js";
import auth from "../middlewares/auth.js";
import admin from "../middlewares/admin.js";
import reviewController from "../controllers/product/reviewController.js";
import dashboardController from "../controllers/admin/dashboardController.js";
import { forgotPasswordLimiter, resetPasswordLimiter } from "../middlewares/rateLimiter.js";
import { uploadReviewMedia } from '../middlewares/reviewUpload.js';
import rateLimit from 'express-rate-limit';
import walletController from '../controllers/wallet/walletController.js';


const router = express.Router();

// Multer Configuration (Image ko 1 second ke liye yahan rakhega)
const upload = multer({ dest: 'uploads/' });

// Brute-force & Top-Up Spam Limiter
const walletSensitiveLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many wallet requests. Please try again after 15 minutes.' }
});
// --- Auth Routes ---
router.post('/register', registerController.register);
router.post('/login', loginController.login);
router.get('/me', auth, userController.me);
router.put('/user/address', auth, userController.updateAddress);
router.post('/refresh', refreshController.refresh);
router.post('/logout', auth, loginController.logout);


// --- Admin Dashboard Route ---
router.get('/admin/dashboard', [auth, admin], dashboardController.getDashboardStats);
// --- Auth Routes ---
router.post('/forgot-password', forgotPasswordLimiter, passwordController.forgotPassword);
router.post('/reset-password/:token', resetPasswordLimiter, passwordController.resetPassword);

// --- Category Routes ---
// router.post('/categories', auth, admin, categoryController.store);

// --- Product Routes ---
// Yahan 'upload.single("image")' lagaya hai
router.post('/products', auth, admin, upload.single('image'), productController.store);

// GET: Koi bhi visitor products dekh sakta hai (No auth guard)
router.get('/products', productController.index);

// GET SINGLE: URL mein jo ":slug" hai wo parameter ban jayega
router.get('/products/:slug', productController.show);

// PUT: Update Product (Admin only)
router.put('/products/:id', auth, admin, productController.update);

// DELETE: Delete Product (Admin only)
router.delete('/products/:id', auth, admin, productController.destroy);

// --- Cart Routes ---
router.post('/cart', auth, cartController.addItem);
router.get('/cart', auth, cartController.getCart);                  
router.put('/cart/items/:itemId', auth, cartController.updateQuantity); 
router.delete('/cart/items/:itemId', auth, cartController.removeItem);

// --- payment ---
router.post('/payment/create', auth, paymentController.createRazorpayOrder);
router.post('/payment/verify', auth, paymentController.verifyPayment);

// --- LUXERESIN PAY (WALLET) ROUTES ---
router.get('/wallet', auth, walletController.getMyWallet);
router.get('/wallet/passbook', auth, walletController.getPassbook);
router.post('/wallet/pin', auth, walletSensitiveLimiter, walletController.setupPin);
router.post('/wallet/topup/create', auth, walletSensitiveLimiter, walletController.createTopupOrder);
router.post('/wallet/topup/verify', auth, walletSensitiveLimiter, walletController.verifyTopup);

// Admin Security & Ledger Reconciliation
router.put('/admin/wallet/:userId/freeze', auth, admin, walletController.adminToggleFreeze);
router.get('/admin/wallet/:userId/audit', auth, admin, walletController.adminAuditWallet);

// --- Order Routes ---
router.post('/order/checkout', auth, orderController.placeOrder);
router.get('/order/my-orders', auth, orderController.myOrders);
router.put('/order/cancel/:id', auth, orderController.cancelOrder); // Customer can cancel their order 
router.get('/order/all', auth, admin, orderController.allOrders);         
router.put('/order/:id/status', auth, admin, orderController.updateStatus); 

// --- Review Routes ---
router.post('/product/review', auth, uploadReviewMedia, reviewController.addReview);
router.get('/product/:productId/reviews', reviewController.getProductReviews);
// DELETE: Customer apna review ya Admin koi bhi review delete karega
router.delete('/product/review/:reviewId', auth, reviewController.deleteReview);

// PUT: Admin official reply add ya edit karega
router.put('/product/review/:reviewId/reply', auth, admin, reviewController.replyToReview);

// DELETE: Admin apna reply remove karega (customer ka review safe rahega)
router.delete('/product/review/:reviewId/reply', auth, admin, reviewController.deleteAdminReply);

// --- Coupon Routes ---
router.post('/admin/coupon', [auth, admin], couponController.createCoupon);
router.get('/admin/coupon', auth, admin, couponController.getAllCoupons);
router.delete('/admin/coupon/:id', auth, admin, couponController.deleteCoupon);
router.post('/cart/apply-coupon', auth, couponController.applyCoupon);

// --- Category Routes (Public & Admin) ---
router.get('/categories', categoryController.index);
router.get('/admin/categories', auth, admin, categoryController.adminIndex);
router.post('/categories', auth, admin, upload.single('image'), categoryController.store);
router.get('/categories/:slug', categoryController.show);
router.put('/categories/:id', auth, admin, upload.single('image'), categoryController.update);
router.delete('/categories/:id', auth, admin, categoryController.destroy);

// --- CUSTOM ART REQUEST ROUTES ---
// POST: Customer apni photo aur detail submit karega
router.post('/custom-art', auth, upload.single('image'), customArtController.submitRequest);

// GET: Customer apni khud ki requests fetch karega
router.get('/custom-art/my-requests', auth, customArtController.getMyRequests);

// POST: Customer 100% Full Prepaid Razorpay Order create karega (Purane /accept ki jagah)
router.post('/custom-art/:id/create-payment', auth, customArtController.createRazorpayOrder);

// POST: Razorpay HMAC Signature verify karke order confirm karega
router.post('/custom-art/:id/verify-payment', auth, customArtController.verifyRazorpayPayment);

// GET: Admin saari requests check karega
router.get('/admin/custom-art', auth, admin, customArtController.getAllRequests);

// PUT: Admin final price ya status update karega
router.put('/admin/custom-art/:id', auth, admin, customArtController.updateRequest);

export default router;