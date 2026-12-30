import mongoose from 'mongoose';

// Cart ke andar har ek item ka schema
const cartItemSchema = new mongoose.Schema({
    product: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true
    },
    quantity: {
        type: Number,
        required: true,
        min: 1,
        max: 100, // DB safety ceiling; controller enforces 20 per item config
        default: 1,
        validate: {
            validator: (v) => Number.isInteger(v) && v >= 1,
            message: 'Quantity must be a positive integer.'
        }
    },
    // --- CUSTOMIZATIONS JO USER NE SELECT KIYE ---
    selectedSize: {
        type: String,
        trim: true,
        maxLength: 60,
        default: 'Standard'
    },
    selectedColor: {
        type: String,
        trim: true,
        maxLength: 60,
        default: 'Default'
    },
    selectedAddons: {
        type: [String],
        default: [],
        validate: {
            validator: (arr) => Array.isArray(arr) && arr.length <= 15,
            message: 'Maximum 15 add-ons allowed per cart item.'
        }
    }
});

// Main Cart Schema (Ek User ka ek hi Cart hoga)
const cartSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
            immutable: true
        },
        items: {
            type: [cartItemSchema],
            default: [],
            validate: {
                validator: (arr) => Array.isArray(arr) && arr.length <= 50,
                message: 'Cart cannot hold more than 50 distinct items.'
            }
        },

        // --- ABANDONED CART RADAR TRACKING ---
        abandonedEmailSentAt: {
            type: Date,
            default: null
        },
        recoveryEmailCount: {
            type: Number,
            default: 0
        },
        lastRecoveryCoupon: {
            type: String,
            trim: true,
            default: null
        }
    },
    {
        timestamps: true
    }
);

// Fast 30-min+ abandoned cart queries ke liye index
cartSchema.index({ updatedAt: 1 });

const Cart = mongoose.model('Cart', cartSchema, 'carts');

export default Cart;