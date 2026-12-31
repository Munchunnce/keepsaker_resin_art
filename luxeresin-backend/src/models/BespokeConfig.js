import mongoose from 'mongoose';

const bespokeThemeSchema = new mongoose.Schema(
    {
        code: { type: String, required: true, trim: true, uppercase: true, maxLength: 40 },
        value: { type: String, required: true, trim: true, maxLength: 120 },
        label: { type: String, required: true, trim: true, maxLength: 80 },
        tag: { type: String, trim: true, maxLength: 40, default: 'Bespoke' },
        basePrice: { type: Number, required: true, min: 0, max: 1000000 },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const bespokeShapeSchema = new mongoose.Schema(
    {
        value: { type: String, required: true, trim: true, maxLength: 60 },
        label: { type: String, required: true, trim: true, maxLength: 60 },
        icon: { type: String, trim: true, maxLength: 10, default: '◯' },
        extraPrice: { type: Number, default: 0, min: 0, max: 500000 },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const bespokeSizeSchema = new mongoose.Schema(
    {
        label: { type: String, required: true, trim: true, maxLength: 80 },
        widthInches: { type: Number, required: true, min: 4, max: 72 },
        heightInches: { type: Number, required: true, min: 4, max: 72 },
        price: { type: Number, required: true, min: 0, max: 1000000 },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const bespokeAddonSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true, maxLength: 80 },
        description: { type: String, trim: true, maxLength: 160, default: '' },
        price: { type: Number, required: true, min: 0, max: 500000 },
        isActive: { type: Boolean, default: true },
        sortOrder: { type: Number, default: 0 },
    },
    { _id: true }
);

const bespokeConfigSchema = new mongoose.Schema(
    {
        configKey: {
            type: String,
            default: 'DEFAULT',
            unique: true,
            immutable: true,
        },
        themes: { type: [bespokeThemeSchema], default: [] },
        shapes: { type: [bespokeShapeSchema], default: [] },
        sizes: { type: [bespokeSizeSchema], default: [] },
        addons: { type: [bespokeAddonSchema], default: [] },

        // Dynamic Custom "Width x Height" Formula (Admin editable)
        customSizePricing: {
            enabled: { type: Boolean, default: true },
            ratePerSqInch: { type: Number, default: 18, min: 1, max: 10000 },
            minWidthInches: { type: Number, default: 6, min: 4, max: 48 },
            maxWidthInches: { type: Number, default: 48, min: 6, max: 72 },
            minHeightInches: { type: Number, default: 6, min: 4, max: 48 },
            maxHeightInches: { type: Number, default: 48, min: 6, max: 72 },
            minCustomSizePrice: { type: Number, default: 1499, min: 0, max: 1000000 },
        },

        // Anti-Bot & Business Rules (Admin editable)
        maxActiveUnpaidRequests: {
            type: Number,
            default: 2,
            min: 1,
            max: 10,
        },
        quoteValidityDays: {
            type: Number,
            default: 7,
            min: 1,
            max: 30,
        },
        allowCoupons: {
            type: Boolean,
            default: true,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    { timestamps: true }
);

const DEFAULT_BESPOKE_CONFIG = {
    configKey: 'DEFAULT',
    themes: [
        {
            code: 'VARMALA',
            value: 'Wedding Varmala Preservation',
            label: 'Wedding Varmala',
            tag: 'Most Popular',
            basePrice: 1200,
            isActive: true,
            sortOrder: 1,
        },
        {
            code: 'LOVE_STORY',
            value: 'Love Story Frame',
            label: 'Love Story Frame',
            tag: 'Couples & Romance',
            basePrice: 600,
            isActive: true,
            sortOrder: 2,
        },
        {
            code: 'BIRTHDAY',
            value: 'Birthday Keepsake',
            label: 'Birthday Keepsake',
            tag: 'Birthday Special',
            basePrice: 600,
            isActive: true,
            sortOrder: 3,
        },
        {
            code: 'NAMEPLATE',
            value: 'Luxury Nameplate',
            label: 'Luxury Nameplate',
            tag: 'Home Entrance',
            basePrice: 800,
            isActive: true,
            sortOrder: 4,
        },
        {
            code: 'BABY_BIRTH',
            value: 'Baby Birth Keepsake',
            label: 'Baby Birth Keepsake',
            tag: 'Newborn & Kids',
            basePrice: 900,
            isActive: true,
            sortOrder: 5,
        },
        {
            code: 'CUSTOM_VISION',
            value: 'Custom Studio Vision',
            label: 'Custom Studio Vision',
            tag: 'Your Unique Idea',
            basePrice: 1000,
            isActive: true,
            sortOrder: 6,
        },
    ],
    shapes: [
        { value: 'Round', label: 'Round', icon: '◯', extraPrice: 0, isActive: true, sortOrder: 1 },
        { value: 'Square', label: 'Square', icon: '▢', extraPrice: 0, isActive: true, sortOrder: 2 },
        { value: 'Rectangle', label: 'Rectangle', icon: '▭', extraPrice: 0, isActive: true, sortOrder: 3 },
        { value: 'Heart', label: 'Heart', icon: '♡', extraPrice: 200, isActive: true, sortOrder: 4 },
        { value: 'Arch', label: 'Arch', icon: '◠', extraPrice: 250, isActive: true, sortOrder: 5 },
    ],
    sizes: [
        { label: '12x12 Inches (Standard)', widthInches: 12, heightInches: 12, price: 1799, isActive: true, sortOrder: 1 },
        { label: '14x14 Inches (Medium)', widthInches: 14, heightInches: 14, price: 2499, isActive: true, sortOrder: 2 },
        { label: '12x18 Inches (Wall / Nameplate)', widthInches: 12, heightInches: 18, price: 2799, isActive: true, sortOrder: 3 },
        { label: '18x18 Inches (Large)', widthInches: 18, heightInches: 18, price: 3799, isActive: true, sortOrder: 4 },
        { label: '24x24 Inches (Grand)', widthInches: 24, heightInches: 24, price: 5999, isActive: true, sortOrder: 5 },
    ],
    addons: [
        {
            name: 'Warm LED Backlight',
            description: 'Hidden warm-white ambient LED glow with adapter',
            price: 499,
            isActive: true,
            sortOrder: 1,
        },
        {
            name: 'Wooden / Brass Easel Stand',
            description: 'Heavy-duty tabletop display stand',
            price: 399,
            isActive: true,
            sortOrder: 2,
        },
        {
            name: '24K Gold Leaf Border',
            description: 'Hand-gilded metallic champagne rim',
            price: 599,
            isActive: true,
            sortOrder: 3,
        },
        {
            name: 'Luxury Velvet Gift Box',
            description: 'Rigid keepsake presentation box with wax seal',
            price: 349,
            isActive: true,
            sortOrder: 4,
        },
    ],
    customSizePricing: {
        enabled: true,
        ratePerSqInch: 18,
        minWidthInches: 6,
        maxWidthInches: 48,
        minHeightInches: 6,
        maxHeightInches: 48,
        minCustomSizePrice: 1499,
    },
    maxActiveUnpaidRequests: 2,
    quoteValidityDays: 7,
    allowCoupons: true,
};

// Crash-proof singleton getter: First boot par auto-upsert karega (race-safe)
bespokeConfigSchema.statics.getActiveConfig = async function () {
    let config = await this.findOne({ configKey: 'DEFAULT' }).lean().maxTimeMS(3000);
    if (config) return config;

    config = await this.findOneAndUpdate(
        { configKey: 'DEFAULT' },
        { $setOnInsert: DEFAULT_BESPOKE_CONFIG },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    )
        .lean()
        .maxTimeMS(3000);

    return config;
};

const BespokeConfig = mongoose.model('BespokeConfig', bespokeConfigSchema);

export default BespokeConfig;