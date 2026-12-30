import Joi from 'joi';
import bcrypt from 'bcrypt';
import { RefreshToken, User } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import JwtService from '../../services/JwtService.js';
import { REFRESH_SECRET } from '../../config/index.js';
import {
    getRefreshCookieOptions,
    getClearRefreshCookieOptions,
} from '../../utils/cookieOptions.js';

// Startup par 1 valid cost-12 dummy hash — timing-based email enumeration rokne ke liye
const DUMMY_BCRYPT_HASH = bcrypt.hashSync('LuxeResin_Timing_Guard_Dummy_Secret_#91', 12);

// Bounded per-account failed-login tracker (distributed proxy/botnet brute-force guard)
const ACCOUNT_LOCK_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS_PER_ACCOUNT = 8;
const MAX_TRACKED_ACCOUNTS = 5000;
const MAX_ACTIVE_SESSIONS_PER_USER = 5;

const failedLoginStore = new Map();

const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of failedLoginStore.entries()) {
        if (entry.lockUntil <= now && now - entry.firstAttemptAt > ACCOUNT_LOCK_WINDOW_MS) {
            failedLoginStore.delete(key);
        }
    }
}, 5 * 60 * 1000);

if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
}

const getAccountLockRemainingSec = (email) => {
    const entry = failedLoginStore.get(email);
    if (!entry) return 0;

    const now = Date.now();
    if (entry.lockUntil > now) {
        return Math.max(1, Math.ceil((entry.lockUntil - now) / 1000));
    }
    if (now - entry.firstAttemptAt > ACCOUNT_LOCK_WINDOW_MS) {
        failedLoginStore.delete(email);
    }
    return 0;
};

const recordFailedAttempt = (email) => {
    const now = Date.now();
    const existing = failedLoginStore.get(email);

    if (!existing || now - existing.firstAttemptAt > ACCOUNT_LOCK_WINDOW_MS) {
        if (!existing && failedLoginStore.size >= MAX_TRACKED_ACCOUNTS) {
            const oldestKey = failedLoginStore.keys().next().value;
            if (oldestKey) failedLoginStore.delete(oldestKey);
        }
        failedLoginStore.set(email, {
            count: 1,
            firstAttemptAt: now,
            lockUntil: 0,
        });
        return;
    }

    existing.count += 1;
    if (existing.count >= MAX_FAILED_ATTEMPTS_PER_ACCOUNT) {
        existing.lockUntil = now + ACCOUNT_LOCK_WINDOW_MS;
    }
    failedLoginStore.set(email, existing);
};

const clearFailedAttempts = (email) => {
    failedLoginStore.delete(email);
};

const loginSchema = Joi.object({
    email: Joi.string().trim().lowercase().max(254).email().required(),
    password: Joi.string().min(1).max(72).required(),
});

const loginController = {
    async login(req, res, next) {
        const { error, value } = loginSchema.validate(req.body, {
            abortEarly: false,
            allowUnknown: false,
        });
        if (error) {
            return next(error);
        }

        try {
            const email = value.email;

            // Per-account distributed brute-force check
            const lockRemainingSec = getAccountLockRemainingSec(email);
            if (lockRemainingSec > 0) {
                const waitMinutes = Math.max(1, Math.ceil(lockRemainingSec / 60));
                res.setHeader('Retry-After', String(lockRemainingSec));
                return res.status(429).json({
                    success: false,
                    message: `Too many failed login attempts for this account. Please try again after ${waitMinutes} minute(s).`,
                });
            }

            const user = await User.findOne({ email }).select('+password_hash');

            // Constant-time bcrypt check: missing user par bhi dummy hash compare karo
            const hashToCompare = user?.password_hash || DUMMY_BCRYPT_HASH;
            const isPasswordValid = await bcrypt.compare(value.password, hashToCompare);

            if (!user || !isPasswordValid) {
                recordFailedAttempt(email);
                return next(CustomErrorHandler.wrongCredentials());
            }

            // Password sahi hone par failed attempts counter reset karo
            clearFailedAttempts(email);

            // --- ACCOUNT SUSPEND / BLOCK GUARD ---
            if (user.accountStatus && user.accountStatus !== 'active') {
                return res.status(403).json({
                    success: false,
                    code: 'ACCOUNT_RESTRICTED',
                    accountStatus: user.accountStatus,
                    message:
                        user.accountStatus === 'blocked'
                            ? `Your account has been permanently blocked.${user.blockReason ? ` Reason: ${user.blockReason}` : ''}`
                            : `Your account is temporarily suspended.${user.blockReason ? ` Reason: ${user.blockReason}` : ''}`,
                });
            }

            const access_token = JwtService.sign({ _id: user._id, role: user.role });
            const refresh_token = JwtService.sign(
                { _id: user._id, role: user.role },
                REFRESH_SECRET,
                '7d'
            );

            await RefreshToken.create({
                token: refresh_token,
                userId: user._id,
            });

            // Session Hygiene: max 5 active devices/sessions rakho, purane silently clean karo
            try {
                const staleTokens = await RefreshToken.find({ userId: user._id })
                    .sort({ _id: -1 })
                    .skip(MAX_ACTIVE_SESSIONS_PER_USER)
                    .select('_id')
                    .lean();

                if (staleTokens.length > 0) {
                    await RefreshToken.deleteMany({
                        _id: { $in: staleTokens.map((doc) => doc._id) },
                    });
                }
            } catch {
                // Non-critical session cleanup failure par login block mat karo
            }

            // Login par lastSeenAt update (Admin Customers Vault ke liye)
            await User.updateOne(
                { _id: user._id },
                { $set: { lastSeenAt: new Date() } }
            );

            res.cookie('refreshToken', refresh_token, getRefreshCookieOptions());

            return res.status(200).json({
                success: true,
                message: 'Login successful',
                access_token,
            });
        } catch (err) {
            return next(err);
        }
    },

    async logout(req, res, next) {
        try {
            const refreshToken = req.cookies?.refreshToken;

            if (typeof refreshToken === 'string' && refreshToken.trim().length > 0) {
                const filter = req.user?._id
                    ? { token: refreshToken, userId: req.user._id }
                    : { token: refreshToken };
                await RefreshToken.deleteOne(filter);
            }

            res.clearCookie('refreshToken', getClearRefreshCookieOptions());

            return res.status(200).json({
                success: true,
                message: 'Logout successful',
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default loginController;