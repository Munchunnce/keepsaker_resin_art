import mongoose from 'mongoose';

export const WISHLIST_COLLECTION_TAGS = [
    'Favorites',
    'Living Room',
    'Gift Ideas',
    'Wedding & Festive',
    'Bespoke Inspo',
];

const wishlistItemSchema = new mongoose.Schema(
    {
        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Product',
            required: true,
        },
        // Price-Drop Radar: Save karte waqt ka exact price snapshot
        priceAtAdded: {
            type: Number,
            required: true,
            min: 0,
        },
        // Back-in-Stock Radar: Save karte waqt stock status snapshot
        inStockAtAdded: {
            type: Boolean,
            default: true,
        },
        collectionTag: {
            type: String,
            enum: WISHLIST_COLLECTION_TAGS,
            default: 'Favorites',
        },
        note: {
            type: String,
            trim: true,
            maxlength: 140,
            default: '',
        },
        addedAt: {
            type: Date,
            default: Date.now,
        },
    },
    { _id: false }
);

const wishlistSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true,
            unique: true,
        },
        items: {
            type: [wishlistItemSchema],
            default: [],
        },

        // --- REVOKABLE PUBLIC "GIFT HINT" VAULT SHARE ---
        isShareEnabled: {
            type: Boolean,
            default: false,
        },
        shareToken: {
            type: String,
            trim: true,
            default: undefined,
        },
        shareTitle: {
            type: String,
            trim: true,
            maxlength: 80,
            default: 'My Curated Resin Art Vault',
        },
        shareViewCount: {
            type: Number,
            default: 0,
            min: 0,
        },
        shareCreatedAt: {
            type: Date,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// O(log N) Public Share Lookup + Product Demand Analytics Index
wishlistSchema.index(
    { shareToken: 1 },
    { unique: true, partialFilterExpression: { shareToken: { $type: 'string' } } }
);
wishlistSchema.index({ 'items.product': 1 });

const Wishlist = mongoose.model('Wishlist', wishlistSchema, 'wishlists');

export default Wishlist;