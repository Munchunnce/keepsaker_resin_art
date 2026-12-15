import mongoose from 'mongoose';

// 1. Size aur uske hisaab se price modifier (negative price exploit blocked)
const sizeSchema = new mongoose.Schema(
    {
        sizeLabel: { type: String, required: true, trim: true, maxlength: 60 },
        priceModifier: { type: Number, required: true, default: 0, min: 0 },
    },
    { _id: false }
);

// 2. Add-ons aur unka extra charge (negative price exploit blocked)
const addonSchema = new mongoose.Schema(
    {
        addonName: { type: String, required: true, trim: true, maxlength: 80 },
        extraPrice: { type: Number, required: true, default: 0, min: 0 },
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
            maxlength: 160,
        },
        slug: {
            type: String,
            required: [true, 'Product slug is required'],
            unique: true,
            lowercase: true,
            trim: true,
        },
        description: {
            type: String,
            required: [true, 'Product description is required'],
            trim: true,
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
            validate: {
                validator: (arr) =>
                    Array.isArray(arr) &&
                    arr.length > 0 &&
                    arr.every(
                        (url) =>
                            typeof url === 'string' &&
                            url.trim().length > 0 &&
                            !/^\s*(javascript|data|vbscript):/i.test(url)
                    ),
                message: 'At least one safe, valid product image URL is required.',
            },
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
            validate: {
                validator: Number.isInteger,
                message: 'Lead time days must be a whole number.',
            },
        },
        stock: {
            type: Number,
            default: 1,
            min: 0,
            validate: {
                validator: Number.isInteger,
                message: 'Stock must be a whole number.',
            },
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
            min: 0,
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

// Data Integrity Guard: discount validation + stock/inStock auto-sync
productSchema.pre('validate', async function () {
    if (this.discountPrice > 0 && this.discountPrice >= this.basePrice) {
        this.invalidate(
            'discountPrice',
            'Discount price must be strictly less than base price.'
        );
    }

    // Agar stock 0 ho jaye toh automatically out-of-stock mark karo
    // (stock 0 se zyada hone par admin manual inStock: false override rakh sakta hai)
    if (typeof this.stock === 'number' && this.stock <= 0) {
        this.inStock = false;
    }
});

productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ category: 1, isActive: 1 });

const Product = mongoose.model('Product', productSchema, 'products');

export default Product;