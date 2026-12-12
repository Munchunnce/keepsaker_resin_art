import mongoose from 'mongoose';

const CONFIG_KEY = 'GLOBAL_CONFIG';
const CACHE_TTL_MS = 60 * 1000; // 60 seconds RAM TTL
const MAX_BLOCKED_PINCODES = 500;

const storeSettingsSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            default: CONFIG_KEY,
            unique: true,
            immutable: true
        },
        codEnabled: {
            type: Boolean,
            default: true
        },
        codMinOrderAmount: {
            type: Number,
            default: 499,
            min: 0,
            max: 100000
        },
        codMaxOrderAmount: {
            type: Number,
            default: 5000,
            min: 0,
            max: 500000
        },
        maxActiveCodOrdersPerUser: {
            type: Number,
            default: 2,
            min: 1,
            max: 20
        },
        autoBlockRtoThreshold: {
            type: Number,
            default: 2,
            min: 1,
            max: 20
        },
        blockedCodPincodes: {
            type: [
                {
                    type: String,
                    trim: true,
                    match: [/^[0-9]{6}$/, 'Each blocked PIN code must be exactly 6 digits']
                }
            ],
            default: [],
            validate: {
                validator: (arr) => arr.length <= MAX_BLOCKED_PINCODES,
                message: `Cannot block more than ${MAX_BLOCKED_PINCODES} PIN codes`
            }
        }
    },
    {
        timestamps: true,
        versionKey: false
    }
);

// --- IN-MEMORY O(1) CACHE & SINGLE-FLIGHT LOCK ---
let cachedSnapshot = null;
let cacheExpiresAt = 0;
let inflightQuery = null;

const buildSnapshot = (doc) => {
    const cleanPincodes = Array.isArray(doc.blockedCodPincodes) ? doc.blockedCodPincodes : [];
    return Object.freeze({
        key: doc.key || CONFIG_KEY,
        codEnabled: Boolean(doc.codEnabled),
        codMinOrderAmount: Number(doc.codMinOrderAmount ?? 499),
        codMaxOrderAmount: Number(doc.codMaxOrderAmount ?? 5000),
        maxActiveCodOrdersPerUser: Number(doc.maxActiveCodOrdersPerUser ?? 2),
        autoBlockRtoThreshold: Number(doc.autoBlockRtoThreshold ?? 2),
        blockedCodPincodes: Object.freeze([...cleanPincodes]),
        blockedPincodeSet: new Set(cleanPincodes), // O(1) Hash Lookup
        updatedAt: doc.updatedAt || null
    });
};

// Fast Read: O(1) RAM hit -> Single-Flight Atlas M0 fallback
storeSettingsSchema.statics.getConfig = async function ({ forceRefresh = false } = {}) {
    const now = Date.now();
    if (!forceRefresh && cachedSnapshot && now < cacheExpiresAt) {
        return cachedSnapshot;
    }

    if (inflightQuery) {
        return inflightQuery;
    }

    inflightQuery = (async () => {
        try {
            const doc = await this.findOneAndUpdate(
                { key: CONFIG_KEY },
                { $setOnInsert: { key: CONFIG_KEY } },
                { upsert: true, new: true, setDefaultsOnInsert: true }
            )
                .lean()
                .maxTimeMS(3000);

            cachedSnapshot = buildSnapshot(doc);
            cacheExpiresAt = Date.now() + CACHE_TTL_MS;
            return cachedSnapshot;
        } catch (err) {
            // Graceful Degradation: Atlas momentary glitch par stale cache serve karo
            if (cachedSnapshot) {
                return cachedSnapshot;
            }
            throw err;
        } finally {
            inflightQuery = null;
        }
    })();

    return inflightQuery;
};

// Atomic Admin Update + Instant Cache Refresh (Zero stale reads)
storeSettingsSchema.statics.updateConfig = async function (updates = {}) {
    const doc = await this.findOneAndUpdate(
        { key: CONFIG_KEY },
        { $set: updates, $setOnInsert: { key: CONFIG_KEY } },
        { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    )
        .lean()
        .maxTimeMS(3000);

    cachedSnapshot = buildSnapshot(doc);
    cacheExpiresAt = Date.now() + CACHE_TTL_MS;
    return cachedSnapshot;
};

storeSettingsSchema.statics.invalidateCache = function () {
    cachedSnapshot = null;
    cacheExpiresAt = 0;
};

const StoreSettings = mongoose.model('StoreSettings', storeSettingsSchema, 'store_settings');

export default StoreSettings;