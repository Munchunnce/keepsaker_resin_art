import mongoose from 'mongoose';

const reviewMediaSchema = new mongoose.Schema(
    {
        url: { type: String, required: true },
        publicId: { type: String, required: true }
    },
    { _id: false }
);

const reviewSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            required: true
        },
        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Product',
            required: true
        },
        rating: {
            type: Number,
            required: true,
            min: 1,
            max: 5
        },
        comment: {
            type: String,
            required: true,
            trim: true,
            maxLength: 500
        },
        images: {
            type: [reviewMediaSchema],
            default: []
        },
        video: {
            url: { type: String, default: null },
            publicId: { type: String, default: null },
            duration: { type: Number, default: 0 }
        },
        adminReply: {
            comment: {
                type: String,
                trim: true,
                maxLength: 500,
                default: null
            },
            repliedAt: {
                type: Date,
                default: null
            },
            repliedBy: {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User',
                default: null
            }
        }
    },
    { timestamps: true }
);

// Ek customer ek product par sirf EK hi review de sakta hai
reviewSchema.index({ user: 1, product: 1 }, { unique: true });

const Review = mongoose.model('Review', reviewSchema, 'reviews');
export default Review;