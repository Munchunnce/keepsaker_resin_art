import { NODE_ENV } from '../config/index.js';

const isProduction = NODE_ENV === 'production';

// Clear cookie ke liye (Express 5 mein clearCookie par maxAge pass nahi karna chahiye)
export const getClearRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
});

// Set cookie ke liye (7 days)
export const getRefreshCookieOptions = () => ({
    ...getClearRefreshCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000,
});