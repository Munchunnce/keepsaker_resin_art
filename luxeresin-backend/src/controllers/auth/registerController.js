import Joi from 'joi';
import bcrypt from 'bcrypt';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { RefreshToken, User } from '../../models/index.js';
import JwtService from '../../services/JwtService.js';
import { REFRESH_SECRET } from '../../config/index.js';
import { getRefreshCookieOptions } from '../../utils/cookieOptions.js';

const NAME_REGEX = /^[a-zA-Z\s.'-]+$/;

const DISPOSABLE_EMAIL_DOMAINS = new Set([
    'mailinator.com',
    'tempmail.com',
    'temp-mail.org',
    'guerrillamail.com',
    'guerrillamail.net',
    '10minutemail.com',
    'yopmail.com',
    'sharklasers.com',
    'trashmail.com',
    'fakeinbox.com',
    'dispostable.com',
    'getnada.com',
    'maildrop.cc',
    'mintemail.com',
    'throwawaymail.com',
    'mohmal.com',
    'emailondeck.com',
]);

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

const isDisposableEmail = (email) => {
    const domain = String(email || '').split('@')[1]?.toLowerCase() || '';
    if (!domain) return false;
    if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
    for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
        if (domain.endsWith(`.${blocked}`)) return true;
    }
    return false;
};

const registerSchema = Joi.object({
    name: Joi.string()
        .trim()
        .min(3)
        .max(60)
        .pattern(NAME_REGEX)
        .required()
        .messages({
            'string.min': 'Full name must be at least 3 characters long.',
            'string.max': 'Full name cannot exceed 60 characters.',
            'string.pattern.base':
                'Full name can only contain letters, spaces, dots, hyphens, and apostrophes.',
        }),
    email: Joi.string()
        .trim()
        .lowercase()
        .max(254)
        .email()
        .custom((val, helpers) => {
            if (isDisposableEmail(val)) {
                return helpers.message(
                    'Temporary/disposable emails are not allowed. Please use a real email.'
                );
            }
            return val;
        })
        .required(),
    password: Joi.string()
        .min(8)
        .max(64)
        .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,64}$/)
        .custom((val, helpers) => {
            if (Buffer.byteLength(val, 'utf8') > 72) {
                return helpers.message('Password is too long (maximum 72 bytes allowed).');
            }
            if (COMMON_WEAK_PASSWORDS.has(val.toLowerCase())) {
                return helpers.message('This password is too common. Please choose a stronger one.');
            }
            return val;
        })
        .required()
        .messages({
            'string.min': 'Password must be at least 8 characters long.',
            'string.max': 'Password cannot exceed 64 characters.',
            'string.pattern.base':
                'Password must contain at least one uppercase, one lowercase, one number, and one special character.',
        }),
    repeat_password: Joi.string()
        .valid(Joi.ref('password'))
        .required()
        .messages({
            'any.only': 'Passwords do not match',
            'any.required': 'Please confirm your password',
        }),
});

const registerController = {
    async register(req, res, next) {
        const { error, value } = registerSchema.validate(req.body, {
            abortEarly: false,
            allowUnknown: false,
        });
        if (error) {
            return next(error);
        }

        try {
            const cleanName = value.name.replace(/\s+/g, ' ').trim();
            if (cleanName.length < 3) {
                return next(
                    CustomErrorHandler.badRequest('Full name must be at least 3 characters long.')
                );
            }

            const email = value.email;
            const emailLocalPart = email.split('@')[0];
            if (
                emailLocalPart &&
                emailLocalPart.length >= 4 &&
                value.password.toLowerCase().includes(emailLocalPart.toLowerCase())
            ) {
                return next(
                    CustomErrorHandler.badRequest('Password should not contain your email username.')
                );
            }

            const exist = await User.exists({ email });
            if (exist) {
                return next(CustomErrorHandler.alreadyExists('Email is already registered'));
            }

            const hashedPassword = await bcrypt.hash(value.password, 12);

            const user = new User({
                full_name: cleanName,
                email,
                password_hash: hashedPassword,
            });

            const savedUser = await user.save();

            const access_token = JwtService.sign({
                _id: savedUser._id,
                role: savedUser.role,
            });

            const refresh_token = JwtService.sign(
                { _id: savedUser._id, role: savedUser.role },
                REFRESH_SECRET,
                '7d'
            );

            await RefreshToken.create({
                token: refresh_token,
                userId: savedUser._id,
            });

            res.cookie('refreshToken', refresh_token, getRefreshCookieOptions());

            return res.status(201).json({
                success: true,
                message: 'User registered successfully',
                access_token,
                token: access_token,
            });
        } catch (err) {
            if (err.code === 11000) {
                return next(CustomErrorHandler.alreadyExists('Email is already registered'));
            }
            return next(err);
        }
    },
};

export default registerController;