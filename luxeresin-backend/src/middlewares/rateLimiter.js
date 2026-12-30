import rateLimit from 'express-rate-limit';

// Helper: Authenticated user ID par rate-limit key, fallback to IP
const userOrIpKey = (prefix) => (req) =>
    req.user?._id ? `${prefix}_${req.user._id.toString()}` : req.ip;

// ==========================================
// 1. AUTH & PASSWORD LIMITERS (Per IP)
// ==========================================

// 15 minute mein max 5 register attempts per IP (fake account + bcrypt CPU flood guard)
export const registerLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many registration attempts. Please try again after 15 minutes.',
    },
});

// 15 minute mein max 10 failed login attempts per IP (brute-force guard)
export const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many failed login attempts. Please try again after 15 minutes.',
    },
});

// 15 minute mein max 40 token refresh attempts per IP
export const refreshLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many session refresh requests. Please try again later.',
    },
});

// 15 minute mein max 5 forgot-password requests per IP
export const forgotPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many password reset requests. Please try again after 15 minutes.',
    },
});

// 15 minute mein max 10 reset attempts per IP
export const resetPasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many attempts. Please try again after 15 minutes.',
    },
});

// ==========================================
// 2. PAYMENTS, COUPONS & ADMIN EXPORTS (Per User)
// ==========================================

// Admin GST CSV Export DoS Guard (15 exports / 15 min per admin)
export const adminExportLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: userOrIpKey('admin_export'),
    message: {
        success: false,
        message: 'Too many GST export requests. Please wait a few minutes.',
    },
});

// Coupon brute-force guard (15 tries / 15 min per user)
export const couponLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: userOrIpKey('coupon'),
    message: {
        success: false,
        message: 'Too many coupon attempts. Please try again later.',
    },
});

// Payment, Checkout, Cancel, aur Bespoke payment routes ke liye (15 / 15 min per user)
export const walletSensitiveLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 15,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: userOrIpKey('pay'),
    message: {
        success: false,
        message: 'Too many payment requests. Please try again after 15 minutes.',
    },
});

// ==========================================
// 3. MEDIA UPLOADS, WISHLIST & DROPOFF (Anti-Flood)
// ==========================================

// Review media & Custom Art Cloudinary upload flood guard (10 uploads / 15 min per user)
export const uploadWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: userOrIpKey('upload'),
    message: {
        success: false,
        message: 'Too many upload requests. Please try again after 15 minutes.',
    },
});

// Checkout drop-off radar write guard (30 logs / 15 min per user)
export const dropoffLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: userOrIpKey('dropoff'),
    message: {
        success: false,
        message: 'Too many checkout activity updates. Please slow down.',
    },
});

// Wishlist Write & Stock Sync Limiter (40 actions / 15 min per user)
export const wishlistWriteLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: userOrIpKey('wl'),
    message: {
        success: false,
        message: 'Too many vault updates. Please slow down.',
    },
});

// Public Shared Vault Limiter (Anti-token-scraping protection: 30 views / 15 min per IP)
export const wishlistPublicShareLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many vault link requests. Please try again later.',
    },
});

// Global API anti-scraping & DDoS guard (250 requests / 15 min per IP)
export const globalApiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 250,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: 'Too many requests from this IP. Please slow down and try again shortly.',
    },
});