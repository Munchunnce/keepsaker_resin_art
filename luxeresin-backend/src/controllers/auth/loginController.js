import Joi from 'joi';
import { RefreshToken, User } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import bcrypt from 'bcrypt';
import JwtService from '../../services/JwtService.js';
import { REFRESH_SECRET } from '../../config/index.js';
import {
    getRefreshCookieOptions,
    getClearRefreshCookieOptions,
} from '../../utils/cookieOptions.js';

const loginController = {
    async login(req, res, next) {
        const loginSchema = Joi.object({
            email: Joi.string().trim().email().required(),
            password: Joi.string().required(),
        });

        const { error, value } = loginSchema.validate(req.body);
        if (error) {
            return next(error);
        }

        try {
            const email = value.email.toLowerCase();
            const user = await User.findOne({ email }).select('+password_hash');

            if (!user) {
                return next(CustomErrorHandler.wrongCredentials());
            }

            const isPasswordValid = await bcrypt.compare(value.password, user.password_hash);
            if (!isPasswordValid) {
                return next(CustomErrorHandler.wrongCredentials());
            }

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
                // refresh_token,
            });
        } catch (error) {
            return next(error);
        }
    },

    async logout(req, res, next) {
        try {
            const refreshToken = req.cookies?.refreshToken;

            if (refreshToken) {
                await RefreshToken.deleteOne({ token: refreshToken });
            }

            res.clearCookie('refreshToken', getClearRefreshCookieOptions());

            return res.status(200).json({
                success: true,
                message: 'Logout successful',
            });
        } catch (error) {
            return next(new Error('Something went wrong while logging out: ' + error.message));
        }
    },
};

export default loginController;