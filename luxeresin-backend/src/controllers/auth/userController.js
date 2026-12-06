import Joi from 'joi';
import { User } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';

const userController = {
    async me(req, res, next) {
        try {
            const user = await User.findOne({ _id: req.user._id })
                .select('-password_hash -updatedAt -__v')
                .lean();

            if (!user) {
                return next(CustomErrorHandler.notFound('User not found'));
            }

            res.status(200).json({
                success: true,
                user,
            });
        } catch {
            return next(CustomErrorHandler.internal('Error fetching user profile'));
        }
    },

    async updateAddress(req, res, next) {
        const addressSchema = Joi.object({
            fullName: Joi.string().trim().required(),
            phone: Joi.string().regex(/^[0-9]{10}$/).required(),
            pincode: Joi.string().regex(/^[0-9]{6}$/).required(),
            streetAddress: Joi.string().trim().required(),
            city: Joi.string().trim().required(),
            state: Joi.string().trim().required(),
        });

        const { error, value } = addressSchema.validate(req.body);
        if (error) return next(error);

        try {
            const updatedUser = await User.findByIdAndUpdate(
                req.user._id,
                { address: value },
                { returnDocument: 'after', runValidators: true }
            ).select('-password_hash -updatedAt -__v');

            if (!updatedUser) {
                return next(CustomErrorHandler.notFound('User not found'));
            }

            return res.status(200).json({
                success: true,
                message: 'Address saved successfully for future checkouts!',
                data: updatedUser,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default userController;