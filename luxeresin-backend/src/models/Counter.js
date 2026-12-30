import mongoose from 'mongoose';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const KEY_REGEX = /^[a-z0-9_-]{3,40}$/i;

const counterSchema = new mongoose.Schema(
    {
        _id: {
            type: String,
            required: true,
            trim: true,
            match: [KEY_REGEX, 'Invalid counter key format'],
        },
        seq: {
            type: Number,
            default: 0,
            min: 0,
        },
    },
    {
        timestamps: true,
        versionKey: false,
    }
);

// Indian Financial Year code in IST (e.g., Dec 2026 -> "2627", Apr 2027 -> "2728")
export const getIndianFinancialYearCode = (date = new Date()) => {
    const parsed = date instanceof Date ? date : new Date(date);
    const validDate = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    const istDate = new Date(validDate.getTime() + IST_OFFSET_MS);
    const year = istDate.getUTCFullYear();
    const month = istDate.getUTCMonth(); // 0 = Jan, 3 = Apr

    const startYear = month >= 3 ? year : year - 1;
    const endYear = startYear + 1;

    return `${String(startYear).slice(-2)}${String(endYear).slice(-2)}`;
};

// Atomic O(1) Sequence Generator (ACID Session + Concurrent first-upsert E11000 safe)
counterSchema.statics.getNextSequence = async function (key, { session = null } = {}) {
    const cleanKey = String(key || '').trim();
    if (!KEY_REGEX.test(cleanKey)) {
        throw new Error('Invalid counter key');
    }

    const queryOptions = {
        upsert: true,
        returnDocument: 'after',
        ...(session ? { session } : {}),
    };

    try {
        const doc = await this.findOneAndUpdate(
            { _id: cleanKey },
            { $inc: { seq: 1 } },
            queryOptions
        )
            .lean()
            .maxTimeMS(2500);

        return doc.seq;
    } catch (err) {
        // Non-transactional rare race condition: 2 parallel requests creating a brand-new FY counter at the exact same ms
        // (Inside an ACID session, rethrow so session.withTransaction handles retry cleanly)
        if (err?.code === 11000 && !session) {
            const retryDoc = await this.findOneAndUpdate(
                { _id: cleanKey },
                { $inc: { seq: 1 } },
                { returnDocument: 'after' }
            )
                .lean()
                .maxTimeMS(2500);

            if (retryDoc) return retryDoc.seq;
        }
        throw err;
    }
};

// GST-compliant <=16 char sequential Invoice Number (e.g., LRA-2627-00001)
counterSchema.statics.getNextInvoiceNumber = async function ({
    session = null,
    date = new Date(),
} = {}) {
    const fyCode = getIndianFinancialYearCode(date);
    const seq = await this.getNextSequence(`invoice_${fyCode}`, { session });
    const paddedSeq = String(seq).padStart(5, '0');
    return `LRA-${fyCode}-${paddedSeq}`;
};

const Counter = mongoose.model('Counter', counterSchema, 'counters');

export default Counter;