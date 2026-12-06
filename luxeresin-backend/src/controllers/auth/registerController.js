import Joi from 'joi';
import bcrypt from 'bcrypt';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { RefreshToken, User } from '../../models/index.js';
import JwtService from '../../services/JwtService.js';
import { REFRESH_SECRET } from '../../config/index.js';
import { getRefreshCookieOptions } from '../../utils/cookieOptions.js';

const registerController = {
    async register(req, res, next) {
        const registerSchema = Joi.object({
            name: Joi.string().trim().min(3).max(30).required(),
            email: Joi.string().trim().email().required(),
            password: Joi.string()
                .min(6)
                .max(64)
                .pattern(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{6,64}$/)
                .required()
                .messages({
                    'string.pattern.base':
                        'Password must contain at least one uppercase, one lowercase, one number, and one special character.',
                }),
            repeat_password: Joi.string()
                .valid(Joi.ref('password'))
                .required()
                .messages({ 'any.only': 'Passwords do not match' }),
        });

        const { error, value } = registerSchema.validate(req.body, { abortEarly: false });
        if (error) {
            return next(error);
        }

        try {
            const email = value.email.trim().toLowerCase();
            const exist = await User.findOne({ email });

            if (exist) {
                return next(CustomErrorHandler.alreadyExists('Email is already registered'));
            }

            const hashedPassword = await bcrypt.hash(value.password, 12);

            const user = new User({
                full_name: value.name,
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