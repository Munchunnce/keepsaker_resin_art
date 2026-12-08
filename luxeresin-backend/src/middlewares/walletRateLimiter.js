import rateLimit from 'express-rate-limit';

const createWalletLimiter = ({ windowMs, limit, message }) =>
    rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        // Express-rate-limit v7/v8 mein custom keyGenerator fallback par startup crash rokne ke liye
        validate: { keyGeneratorIpFallback: false },
        keyGenerator: (req) =>
            req.user?._id ? `user_${req.user._id.toString()}` : req.ip,
        handler: (req, res) => {
            return res.status(429).json({
                success: false,
                message,
            });
        },
    });

// 1. Wallet balance & passbook read (normal refresh allow, scraping block)
export const walletReadLimiter = createWalletLimiter({
    windowMs: 60 * 1000, // 1 minute
    limit: 60,
    message: 'Too many wallet requests. Please wait a minute and try again.',
});

// 2. Top-up order creation & signature verify (Razorpay order spam protection)
export const walletTopupLimiter = createWalletLimiter({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 10,
    message: 'Too many top-up attempts. Please wait 15 minutes before trying again.',
});

// 3. 6-digit PIN setup / change / OTP reset verify (strict brute-force protection)
export const walletPinLimiter = createWalletLimiter({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 5,
    message: 'Too many PIN attempts. For your security, please try again after 15 minutes.',
});

// 4. Forgot PIN email OTP send (SMTP email bombing protection)
export const walletOtpLimiter = createWalletLimiter({
    windowMs: 15 * 60 * 1000, // 15 minutes
    limit: 3,
    message: 'OTP limit reached. Please wait 15 minutes before requesting another OTP.',
});

// 5. Admin vault routes
export const walletAdminLimiter = createWalletLimiter({
    windowMs: 60 * 1000, // 1 minute
    limit: 60,
    message: 'Too many admin wallet requests. Please slow down.',
});