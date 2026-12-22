import CustomErrorHandler from '../services/CustomErrorHandler.js';
import JwtService from '../services/JwtService.js';
import { User } from '../models/index.js';

const auth = async (req, res, next) => {
    let authHeader = req.headers.authorization;

    // 1. Edge Case Check: Header hona chahiye aur "Bearer " se start hona chahiye
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return next(CustomErrorHandler.unAuthorized('Authorization header missing or invalid format'));
    }

    // 2. Token Extract karna
    const token = authHeader.split(' ')[1];

    // 3. Edge Case Check: Space ke baad actual token hona chahiye (khali nahi)
    if (!token) {
        return next(CustomErrorHandler.unAuthorized('Token not found'));
    }

    // 4. Token Verify karna
    let decoded;
    try {
        decoded = await JwtService.verify(token);
    } catch {
        return next(CustomErrorHandler.unAuthorized('Invalid or expired token'));
    }

    try {
        const { _id, role } = decoded;

        // 5. Ultra-lightweight DB status check (Blocked/Suspended user ko turant rokne ke liye)
        const user = await User.findById(_id)
            .select('accountStatus blockReason role')
            .lean();

        if (!user) {
            return next(CustomErrorHandler.unAuthorized('User account no longer exists'));
        }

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

        // 6. req object mein fresh role aur _id inject karna
        req.user = { _id, role: user.role || role };

        return next();
    } catch (err) {
        return next(err);
    }
};

export default auth;