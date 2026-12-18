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
            unique: true, // Unique khud O(log N) B-Tree index banata hai
            trim: true,
            lowercase: true,
            maxLength: [100, 'Email cannot exceed 100 characters'],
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
            fullName: { type: String, trim: true, maxLength: 80 },
            phone: { type: String, trim: true, match: /^[0-9]{10}$/ },
            pincode: { type: String, trim: true, match: /^[0-9]{6}$/ },
            streetAddress: { type: String, trim: true, maxLength: 200 },
            city: { type: String, trim: true, maxLength: 60 },
            state: { type: String, trim: true, maxLength: 60 },
        },

        // --- COD RISK & RTO GUARD (Admin / System Controlled Only) ---
        rtoCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        codBlocked: {
            type: Boolean,
            default: false,
        },
        codBlockedReason: {
            type: String,
            trim: true,
            maxLength: 200,
            default: '',
        },

        // --- ACCOUNT STATUS & LIVE PRESENCE (Admin Controlled) ---
        accountStatus: {
            type: String,
            enum: ['active', 'suspended', 'blocked'],
            default: 'active',
            index: true,
        },
        blockReason: {
            type: String,
            trim: true,
            maxLength: 300,
            default: '',
        },
        blockedAt: {
            type: Date,
            default: null,
        },
        lastSeenAt: {
            type: Date,
            default: Date.now,
            index: true,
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
        toJSON: {
            transform: (_doc, ret) => {
                delete ret.password_hash;
                delete ret.resetPasswordToken;
                delete ret.resetPasswordExpires;
                return ret;
            },
        },
    }
);

// Partial B-Tree Index: Sirf blocked users index honge (Zero Atlas M0 RAM waste)
userSchema.index(
    { codBlocked: 1 },
    { partialFilterExpression: { codBlocked: true } }
);

const User = mongoose.model('User', userSchema, 'users');
export default User;