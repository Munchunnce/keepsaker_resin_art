// Zero-dependency bounded O(1) Sliding Window Rate Limiter (VPS RAM-safe)
const WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS = 10;     // Max 10 PDF downloads per minute per user/IP
const MAX_TRACKED_KEYS = 5000;

const requestLog = new Map();

// Periodic stale cleanup (.unref() ensures Node exits cleanly on restart)
const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - WINDOW_MS;
    for (const [key, timestamps] of requestLog.entries()) {
        const recent = timestamps.filter((ts) => ts > cutoff);
        if (recent.length === 0) {
            requestLog.delete(key);
        } else {
            requestLog.set(key, recent);
        }
    }
}, 5 * 60 * 1000);

if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
}

const invoiceRateLimiter = (req, res, next) => {
    const key = req.user?._id ? `u:${req.user._id}` : `ip:${req.ip || 'unknown'}`;
    const now = Date.now();
    const cutoff = now - WINDOW_MS;

    let timestamps = requestLog.get(key) || [];
    timestamps = timestamps.filter((ts) => ts > cutoff);

    if (timestamps.length >= MAX_REQUESTS) {
        const retryAfterSec = Math.max(1, Math.ceil((timestamps[0] + WINDOW_MS - now) / 1000));
        res.setHeader('Retry-After', String(retryAfterSec));
        return res.status(429).json({
            success: false,
            message: `Too many invoice download requests. Please wait ${retryAfterSec}s and try again.`,
        });
    }

    // Hard memory cap protection against distributed IP floods
    if (!requestLog.has(key) && requestLog.size >= MAX_TRACKED_KEYS) {
        const oldestKey = requestLog.keys().next().value;
        if (oldestKey) requestLog.delete(oldestKey);
    }

    timestamps.push(now);
    requestLog.set(key, timestamps);
    return next();
};

export default invoiceRateLimiter;