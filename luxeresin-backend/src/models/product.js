import mongoose from 'mongoose';

// 1. Size aur uske hisaab se price modifier
const sizeSchema = new mongoose.Schema(
    {
        sizeLabel: { type: String, required: true },
        priceModifier: { type: Number, required: true, default: 0 },
    },
    { _id: false }
);

// 2. Add-ons aur unka extra charge
const addonSchema = new mongoose.Schema(
    {
        addonName: { type: String, required: true },
        extraPrice: { type: Number, required: true, default: 0 },
    },
    { _id: false }
);

// 3. Main Product Schema
const productSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Product name is required'],
            trim: true,
        },
        slug: {
            type: String,
            required: [true, 'Product slug is required'],
            unique: true,
            lowercase: true,
        },
        description: {
            type: String,
            required: [true, 'Product description is required'],
        },
        category: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Category',
            required: true,
        },

        // --- PRICING & OFFERS ---
        basePrice: {
            type: Number,
            required: [true, 'Base price is required'],
            min: 1,
        },
        discountPrice: {
            type: Number,
            default: 0,
            min: 0,
        },
        discountPercentage: {
            type: Number,
            default: 0,
            min: 0,
            max: 100,
        },

        images: {
            type: [String],
            required: true,
        },

        // --- CUSTOMIZATION MATRIX ---
        colors: { type: [String], default: [] },
        sizes: [sizeSchema],
        addons: [addonSchema],

        // --- INVENTORY & TIMING ---
        leadTimeDays: {
            type: Number,
            default: 5,
            min: 1,
        },
        stock: {
            type: Number,
            default: 1,
            min: 0,
        },
        inStock: {
            type: Boolean,
            default: true,
        },

        // --- RATINGS & REVIEWS SUMMARY ---
        averageRating: {
            type: Number,
            default: 0,
            min: 0,
            max: 5,
        },
        totalReviews: {
            type: Number,
            default: 0,
        },

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ category: 1, isActive: 1 });

const Product = mongoose.model('Product', productSchema, 'products');

export default Product;