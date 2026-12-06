import { RefreshToken, User } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import JwtService from '../../services/JwtService.js';
import { REFRESH_SECRET } from '../../config/index.js';
import {
    getRefreshCookieOptions,
    getClearRefreshCookieOptions,
} from '../../utils/cookieOptions.js';

const refreshController = {
    async refresh(req, res, next) {
        try {
            const currentRefreshToken = req.cookies?.refreshToken;

            if (!currentRefreshToken) {
                return next(CustomErrorHandler.unAuthorized('Refresh token missing'));
            }

            const tokenInDb = await RefreshToken.findOne({ token: currentRefreshToken });
            if (!tokenInDb) {
                res.clearCookie('refreshToken', getClearRefreshCookieOptions());
                return next(CustomErrorHandler.unAuthorized('Invalid refresh token'));
            }

            let userId;
            try {
                const { _id } = await JwtService.verify(tokenInDb.token, REFRESH_SECRET);
                userId = _id;
            } catch {
                await RefreshToken.deleteOne({ token: currentRefreshToken });
                res.clearCookie('refreshToken', getClearRefreshCookieOptions());
                return next(CustomErrorHandler.unAuthorized('Refresh token expired or invalid'));
            }

            const user = await User.findOne({ _id: userId });
            if (!user) {
                await RefreshToken.deleteOne({ token: currentRefreshToken });
                res.clearCookie('refreshToken', getClearRefreshCookieOptions());
                return next(CustomErrorHandler.unAuthorized('User no longer exists'));
            }

            // Token Rotation: Purana token turant delete karo
            await RefreshToken.deleteOne({ token: currentRefreshToken });

            const access_token = JwtService.sign({
                _id: user._id,
                role: user.role,
            });

            const refresh_token = JwtService.sign(
                { _id: user._id, role: user.role },
                REFRESH_SECRET,
                '7d'
            );

            await RefreshToken.create({
                token: refresh_token,
                userId: user._id,
            });

            res.cookie('refreshToken', refresh_token, getRefreshCookieOptions());

            return res.status(200).json({
                success: true,
                message: 'Token refreshed successfully',
                access_token,
            });
        } catch (err) {
            return next(new Error('Something went wrong during token refresh: ' + err.message));
        }
    },
};

export default refreshController;