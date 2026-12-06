import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
    {
        full_name: {
            type: String,
            required: [true, 'Full name is required'],
            trim: true,
            maxLength: [50, 'Name cannot exceed 50 characters'],
        },
        email: {
            type: String,
            required: [true, 'Email is required'],
            unique: true,
            trim: true,
            lowercase: true,
            index: true,
            match: [
                /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
                'Please enter a valid email address',
            ],
        },
        password_hash: {
            type: String,
            required: [true, 'Password is required'],
            select: false,
        },
        role: {
            type: String,
            enum: ['Customer', 'Admin'],
            default: 'Customer',
        },
        address: {
            fullName: { type: String, trim: true },
            phone: { type: String, match: /^[0-9]{10}$/ },
            pincode: { type: String, match: /^[0-9]{6}$/ },
            streetAddress: { type: String },
            city: { type: String },
            state: { type: String },
        },
        resetPasswordToken: {
            type: String,
            select: false,
            index: true,
            sparse: true,
        },
        resetPasswordExpires: {
            type: Date,
            select: false,
        },
    },
    {
        timestamps: true,
    }
);

const User = mongoose.model('User', userSchema, 'users');
export default User;