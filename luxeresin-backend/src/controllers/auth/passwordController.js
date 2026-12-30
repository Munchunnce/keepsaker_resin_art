import crypto from 'crypto';
import bcrypt from 'bcrypt';
import Joi from 'joi';
import { User, RefreshToken } from '../../models/index.js';
import { CLIENT_URL } from '../../config/index.js';
import { sendPasswordResetEmail } from '../../services/passwordEmailService.js';
import { getClearRefreshCookieOptions } from '../../utils/cookieOptions.js';

const RESET_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const RESEND_COOLDOWN_MS = 55 * 1000; // 55s server guard (frontend 60s timer ke saath safe margin)
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/;

const COMMON_WEAK_PASSWORDS = new Set([
    'password@1',
    'password@123',
    'p@ssword1',
    'p@ssw0rd',
    'admin@123',
    'admin@1234',
    'qwerty@123',
    'welcome@123',
    'test@1234',
    '123456@aa',
    'abcd@1234',
]);

const forgotPasswordSchema = Joi.object({
    email: Joi.string().trim().lowercase().max(254).email().required().messages({
        'string.email': 'Please enter a valid email address',
        'any.required': 'Email is required',
    }),
});

const resetPasswordSchema = Joi.object({
    password: Joi.string()
        .min(8)
        .max(64)
        .pattern(PASSWORD_REGEX)
        .custom((val, helpers) => {
            if (Buffer.byteLength(val, 'utf8') > 72) {
                return helpers.message('Password is too long (maximum 72 bytes allowed).');
            }
            if (COMMON_WEAK_PASSWORDS.has(val.toLowerCase())) {
                return helpers.message(
                    'This password is too common. Please choose a stronger one.'
                );
            }
            return val;
        })
        .required()
        .messages({
            'string.min': 'Password must be at least 8 characters long',
            'string.max': 'Password cannot exceed 64 characters',
            'string.pattern.base':
                'Password must contain at least one uppercase, one lowercase, one number, and one special character.',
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

const passwordController = {
    // 1. POST /api/v1/auth/forgot-password
    async forgotPassword(req, res, next) {
        res.setHeader('Cache-Control', 'no-store');

        const { error, value } = forgotPasswordSchema.validate(req.body, {
            abortEarly: false,
            allowUnknown: false,
        });
        if (error) {
            return next(error);
        }

        const genericSuccessMessage =
            'If an account with that email exists, a password reset link has been sent.';

        try {
            const email = value.email;
            const user = await User.findOne({ email }).select(
                '_id full_name email accountStatus resetPasswordExpires'
            );

            // Missing user ya permanently blocked account: silent generic response (zero email enumeration)
            if (!user || user.accountStatus === 'blocked') {
                return res.status(200).json({
                    success: true,
                    message: genericSuccessMessage,
                });
            }

            // Per-email SMTP bombing shield (agar pichla link 55s ke andar gaya hai toh dubara mail mat bhejo)
            if (
                user.resetPasswordExpires &&
                user.resetPasswordExpires.getTime() - Date.now() >
                    RESET_TOKEN_TTL_MS - RESEND_COOLDOWN_MS
            ) {
                return res.status(200).json({
                    success: true,
                    message: genericSuccessMessage,
                });
            }

            const rawToken = crypto.randomBytes(32).toString('hex');
            const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');
            const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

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
        res.setHeader('Cache-Control', 'no-store');

        const rawToken = String(req.params?.token || '').trim();

        if (!/^[a-f0-9]{64}$/i.test(rawToken)) {
            return res.status(400).json({
                success: false,
                message: 'Password reset link is invalid or has expired.',
            });
        }

        const { error, value } = resetPasswordSchema.validate(req.body, {
            abortEarly: false,
            allowUnknown: false,
        });
        if (error) {
            return next(error);
        }

        try {
            const hashedToken = crypto.createHash('sha256').update(rawToken).digest('hex');

            // Step 1: Pehle token verify karo taaki fake tokens par bcrypt CPU waste na ho
            const candidateUser = await User.findOne({
                resetPasswordToken: hashedToken,
                resetPasswordExpires: { $gt: new Date() },
            }).select('_id email accountStatus +password_hash');

            if (!candidateUser) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Password reset link is invalid or has expired. Please request a new one.',
                });
            }

            if (candidateUser.accountStatus === 'blocked') {
                return res.status(403).json({
                    success: false,
                    message: 'This account is restricted. Please contact support.',
                });
            }

            // Password mein email username block karo
            const emailLocalPart = String(candidateUser.email || '').split('@')[0];
            if (
                emailLocalPart &&
                emailLocalPart.length >= 4 &&
                value.password.toLowerCase().includes(emailLocalPart.toLowerCase())
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'New password should not contain your email username.',
                });
            }

            // Same purana password reuse rokna
            if (candidateUser.password_hash) {
                const isSameAsOld = await bcrypt.compare(
                    value.password,
                    candidateUser.password_hash
                );
                if (isSameAsOld) {
                    return res.status(400).json({
                        success: false,
                        message: 'New password must be different from your current password.',
                    });
                }
            }

            const newPasswordHash = await bcrypt.hash(value.password, 12);

            // Step 2: Atomic single-use token consume (parallel race-condition 100% blocked)
            const updatedUser = await User.findOneAndUpdate(
                {
                    _id: candidateUser._id,
                    resetPasswordToken: hashedToken,
                    resetPasswordExpires: { $gt: new Date() },
                    accountStatus: { $ne: 'blocked' },
                },
                {
                    $set: { password_hash: newPasswordHash },
                    $unset: {
                        resetPasswordToken: 1,
                        resetPasswordExpires: 1,
                    },
                },
                { returnDocument: 'after' }
            ).select('_id');

            if (!updatedUser) {
                return res.status(400).json({
                    success: false,
                    message:
                        'Password reset link is invalid or has expired. Please request a new one.',
                });
            }

            // Saare active sessions invalidate karo
            await RefreshToken.deleteMany({ userId: updatedUser._id });
            res.clearCookie('refreshToken', getClearRefreshCookieOptions());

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