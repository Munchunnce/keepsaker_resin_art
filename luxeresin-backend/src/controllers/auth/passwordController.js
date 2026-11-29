import crypto from 'crypto';
import bcrypt from 'bcrypt';
import Joi from 'joi';
import { User, RefreshToken } from '../../models/index.js';
import { CLIENT_URL, NODE_ENV } from '../../config/index.js';
import { sendPasswordResetEmail } from '../../services/passwordEmailService.js';

const isProduction = NODE_ENV === 'production';
const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes

const getRefreshCookieOptions = () => ({
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    path: '/',
});

const passwordController = {
    // 1. POST /api/v1/auth/forgot-password
    async forgotPassword(req, res, next) {
        const schema = Joi.object({
            email: Joi.string().trim().email().required().messages({
                'string.email': 'Please enter a valid email address',
                'any.required': 'Email is required',
            }),
        });

        const { error, value } = schema.validate(req.body);
        if (error) {
            return next(error);
        }

        const genericSuccessMessage =
            'If an account with that email exists, a password reset link has been sent.';

        try {
            const email = value.email.toLowerCase();
            const user = await User.findOne({ email }).select('_id full_name email');

            // Security: Email enumeration rokne ke liye non-existent email par bhi same 200 response
            if (!user) {
                return res.status(200).json({
                    success: true,
                    message: genericSuccessMessage,
                });
            }

            // Raw token email mein jayega, DB mein sirf SHA-256 hash save hoga
            const rawToken = crypto.randomBytes(32).toString('hex');
            const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
            const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

            // updateOne use kiya taaki purane documents par unrelated schema validation crash na kare
            await User.updateOne(
                { _id: user._id },
                {
                    $set: {
                        resetPasswordToken: hashedToken,
                        resetPasswordExpires: expiresAt,
                    },
                }
            );

            const frontendBaseUrl = (CLIENT_URL || 'http://localhost:5173').replace(/\/+$/, '');
            const resetUrl = `${frontendBaseUrl}/reset-password/${rawToken}`;

            try {
                await sendPasswordResetEmail({
                    to: user.email,
                    fullName: user.full_name,
                    resetUrl,
                });
            } catch (mailError) {
                // Rollback: Email fail hone par DB se token aur expiry wapas hatao
                await User.updateOne(
                    { _id: user._id },
                    {
                        $unset: {
                            resetPasswordToken: 1,
                            resetPasswordExpires: 1,
                        },
                    }
                );
                console.error('❌ Password reset email failed:', mailError.message);
                return res.status(500).json({
                    success: false,
                    message: 'Could not send reset email right now. Please try again shortly.',
                });
            }

            return res.status(200).json({
                success: true,
                message: genericSuccessMessage,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2. POST /api/v1/auth/reset-password/:token
    async resetPassword(req, res, next) {
        const rawToken = String(req.params?.token || '').trim();

        // Garbage ya tampered token par DB hit karne se pehle hi reject karo
        if (!/^[a-f0-9]{64}$/i.test(rawToken)) {
            return res.status(400).json({
                success: false,
                message: 'Password reset link is invalid or has expired.',
            });
        }

        const schema = Joi.object({
            password: Joi.string().min(8).max(64).required().messages({
                'string.min': 'Password must be at least 8 characters long',
                'string.max': 'Password cannot exceed 64 characters',
                'any.required': 'New password is required',
            }),
            confirmPassword: Joi.string()
                .valid(Joi.ref('password'))
                .required()
                .messages({
                    'any.only': 'Passwords do not match',
                    'any.required': 'Please confirm your new password',
                }),
        });

        const { error, value } = schema.validate(req.body);
        if (error) {
            return next(error);
        }

        try {
            const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
            const newPasswordHash = await bcrypt.hash(value.password, 12);

            // Atomic find + update: Double-click ya race condition mein ek hi baar reset hoga
            const updatedUser = await User.findOneAndUpdate(
                {
                    resetPasswordToken: hashedToken,
                    resetPasswordExpires: { $gt: new Date() },
                },
                {
                    $set: { password_hash: newPasswordHash },
                    $unset: {
                        resetPasswordToken: 1,
                        resetPasswordExpires: 1,
                    },
                },
                { new: true }
            ).select('_id');

            if (!updatedUser) {
                return res.status(400).json({
                    success: false,
                    message: 'Password reset link is invalid or has expired. Please request a new one.',
                });
            }

            // Security: User ke sabhi devices ke purane refresh tokens turant revoke karo
            await RefreshToken.deleteMany({ userId: updatedUser._id });

            // Current browser mein koi purani refresh cookie ho toh use bhi clear karo
            res.clearCookie('refreshToken', getRefreshCookieOptions());

            return res.status(200).json({
                success: true,
                message: 'Password reset successful. You can now login with your new password.',
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default passwordController;