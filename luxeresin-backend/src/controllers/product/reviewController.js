import { Review, Product, Order } from '../../models/index.js';
import CustomErrorHandler from '../../services/CustomErrorHandler.js';
import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import Joi from 'joi';
import {
    CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET,
} from '../../config/index.js';

cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
});

const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_VIDEO_SECONDS = 15.5;
const OBJECT_ID_REGEX = /^[0-9a-fA-F]{24}$/;

const cleanupLocalFiles = (filesObj) => {
    if (!filesObj) return;
    Object.values(filesObj)
        .flat()
        .forEach((file) => {
            if (file?.path && fs.existsSync(file.path)) {
                try {
                    fs.unlinkSync(file.path);
                } catch (e) {
                    console.error('Temp file cleanup failed:', e);
                }
            }
        });
};

const destroyFromCloudinary = async (publicId, resourceType = 'image') => {
    if (!publicId) return;
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    } catch (err) {
        console.error(`Cloudinary delete failed (${publicId}):`, err);
    }
};

const recalculateProductRating = async (productId) => {
    const allReviews = await Review.find({ product: productId }).select('rating');
    const totalReviews = allReviews.length;
    const averageRating =
        totalReviews === 0
            ? 0
            : Number(
                  (allReviews.reduce((sum, item) => sum + item.rating, 0) / totalReviews).toFixed(1)
              );

    await Product.findByIdAndUpdate(productId, {
        averageRating,
        totalReviews,
    });
};

const reviewController = {
    // 1. ADD / EDIT REVIEW (Images + Strict 15s Video)
    async addReview(req, res, next) {
        const uploadedImages = [];
        let uploadedVideo = null;

        try {
            // 403 Forbidden (axios retry loop nahi chalega, aur finally temp files clean karega)
            if (String(req.user.role || '').toLowerCase() === 'admin') {
                return next(
                    CustomErrorHandler.forbidden('Admin accounts cannot submit customer reviews.')
                );
            }

            const reviewSchema = Joi.object({
                rating: Joi.number().min(1).max(5).required(),
                comment: Joi.string().trim().min(3).max(500).required(),
                productId: Joi.string().regex(OBJECT_ID_REGEX).required(),
                keepImagePublicIds: Joi.string().optional().allow(''),
                removeVideo: Joi.string().valid('true', 'false').optional(),
            });

            const { error, value } = reviewSchema.validate(req.body);
            if (error) return next(error);

            const hasPurchased = await Order.findOne({
                user: req.user._id,
                orderStatus: 'DELIVERED',
                'orderItems.productId': value.productId,
            });

            if (!hasPurchased) {
                return next(
                    CustomErrorHandler.badRequest(
                        'You can only review products that have been delivered to you.'
                    )
                );
            }

            const newImageFiles = req.files?.images || [];
            const newVideoFile = req.files?.video?.[0] || null;

            for (const imgFile of newImageFiles) {
                if (imgFile.size > MAX_IMAGE_BYTES) {
                    return next(
                        CustomErrorHandler.badRequest('Each review image must be under 5MB.')
                    );
                }
            }

            const existingReview = await Review.findOne({
                user: req.user._id,
                product: value.productId,
            });

            let keptImages = [];
            let removedOldImages = [];
            if (existingReview) {
                let keepIds = [];
                if (value.keepImagePublicIds) {
                    try {
                        const parsed = JSON.parse(value.keepImagePublicIds);
                        if (Array.isArray(parsed)) keepIds = parsed;
                    } catch {
                        keepIds = [];
                    }
                } else if (newImageFiles.length === 0) {
                    keepIds = (existingReview.images || []).map((img) => img.publicId);
                }

                keptImages = (existingReview.images || []).filter((img) =>
                    keepIds.includes(img.publicId)
                );
                removedOldImages = (existingReview.images || []).filter(
                    (img) => !keepIds.includes(img.publicId)
                );
            }

            if (keptImages.length + newImageFiles.length > MAX_IMAGES) {
                return next(
                    CustomErrorHandler.badRequest(
                        `You can upload a maximum of ${MAX_IMAGES} images per review.`
                    )
                );
            }

            for (const imgFile of newImageFiles) {
                const cloudImg = await cloudinary.uploader.upload(imgFile.path, {
                    folder: 'luxeresin_reviews/images',
                    quality: 'auto',
                    fetch_format: 'auto',
                });
                uploadedImages.push({
                    url: cloudImg.secure_url,
                    publicId: cloudImg.public_id,
                });
            }

            if (newVideoFile) {
                const cloudVid = await cloudinary.uploader.upload(newVideoFile.path, {
                    folder: 'luxeresin_reviews/videos',
                    resource_type: 'video',
                    quality: 'auto',
                    timeout: 120000,
                });

                const duration = Number(cloudVid.duration || 0);
                if (duration > MAX_VIDEO_SECONDS) {
                    await destroyFromCloudinary(cloudVid.public_id, 'video');
                    for (const img of uploadedImages) {
                        await destroyFromCloudinary(img.publicId, 'image');
                    }
                    return next(
                        CustomErrorHandler.badRequest(
                            `Video is ${Math.ceil(duration)}s long. Maximum allowed duration is 15 seconds.`
                        )
                    );
                }

                uploadedVideo = {
                    url: cloudVid.secure_url,
                    publicId: cloudVid.public_id,
                    duration: Number(duration.toFixed(1)),
                };
            }

            const finalImages = [...keptImages, ...uploadedImages];
            const shouldRemoveOldVideo = value.removeVideo === 'true' || Boolean(uploadedVideo);

            let savedReview;
            if (existingReview) {
                const oldVideoPublicId = existingReview.video?.publicId || null;

                existingReview.rating = value.rating;
                existingReview.comment = value.comment;
                existingReview.images = finalImages;

                if (uploadedVideo) {
                    existingReview.video = uploadedVideo;
                } else if (value.removeVideo === 'true') {
                    existingReview.video = { url: null, publicId: null, duration: 0 };
                }

                savedReview = await existingReview.save();

                for (const oldImg of removedOldImages) {
                    await destroyFromCloudinary(oldImg.publicId, 'image');
                }
                if (shouldRemoveOldVideo && oldVideoPublicId) {
                    await destroyFromCloudinary(oldVideoPublicId, 'video');
                }
            } else {
                const newReview = new Review({
                    user: req.user._id,
                    product: value.productId,
                    rating: value.rating,
                    comment: value.comment,
                    images: finalImages,
                    video: uploadedVideo || { url: null, publicId: null, duration: 0 },
                });
                savedReview = await newReview.save();
            }

            await recalculateProductRating(value.productId);

            const populatedReview = await Review.findById(savedReview._id).populate(
                'user',
                'name fullName full_name'
            );

            return res.status(existingReview ? 200 : 201).json({
                success: true,
                message: existingReview
                    ? 'Review updated successfully! ✨'
                    : 'Review posted successfully! 💎',
                data: populatedReview,
            });
        } catch (err) {
            for (const img of uploadedImages) {
                await destroyFromCloudinary(img.publicId, 'image');
            }
            if (uploadedVideo?.publicId) {
                await destroyFromCloudinary(uploadedVideo.publicId, 'video');
            }
            return next(err);
        } finally {
            cleanupLocalFiles(req.files);
        }
    },

    // 2. GET ALL REVIEWS OF A PRODUCT
    async getProductReviews(req, res, next) {
        try {
            const reviews = await Review.find({ product: req.params.productId })
                .populate('user', 'name fullName full_name')
                .sort({ createdAt: -1 });

            return res.status(200).json({
                success: true,
                data: reviews,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 2B. CHECK VERIFIED BUYER REVIEW ELIGIBILITY (Auth-Protected Pre-Check)
    async canReview(req, res, next) {
        try {
            const { productId } = req.params;
            if (!OBJECT_ID_REGEX.test(String(productId || ''))) {
                return next(CustomErrorHandler.badRequest('Invalid product ID format.'));
            }

            if (String(req.user.role || '').toLowerCase() === 'admin') {
                return res.status(200).json({
                    success: true,
                    data: {
                        canReview: false,
                        hasDeliveredOrder: false,
                        hasReviewed: false,
                        activeOrderStatus: null,
                        reason: 'ADMIN_NOT_ALLOWED',
                    },
                });
            }

            const [deliveredOrder, existingReview, activeOrder] = await Promise.all([
                Order.exists({
                    user: req.user._id,
                    orderStatus: 'DELIVERED',
                    'orderItems.productId': productId,
                }),
                Review.exists({
                    user: req.user._id,
                    product: productId,
                }),
                Order.findOne({
                    user: req.user._id,
                    orderStatus: { $in: ['PLACED', 'PROCESSING', 'SHIPPED'] },
                    'orderItems.productId': productId,
                    $nor: [
                        {
                            paymentMethod: 'ONLINE',
                            paymentStatus: { $in: ['PENDING', 'FAILED'] },
                        },
                    ],
                })
                    .sort({ createdAt: -1 })
                    .select('orderStatus')
                    .lean(),
            ]);

            const hasDeliveredOrder = Boolean(deliveredOrder);
            const hasReviewed = Boolean(existingReview);
            const activeOrderStatus =
                !hasDeliveredOrder && activeOrder ? activeOrder.orderStatus : null;

            return res.status(200).json({
                success: true,
                data: {
                    canReview: hasDeliveredOrder,
                    hasDeliveredOrder,
                    hasReviewed,
                    activeOrderStatus,
                    reason: hasDeliveredOrder
                        ? 'ELIGIBLE'
                        : activeOrderStatus
                        ? 'ORDER_IN_TRANSIT'
                        : 'NOT_DELIVERED',
                },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 3. DELETE REVIEW (Owner OR Admin + Cloudinary Cleanup)
    async deleteReview(req, res, next) {
        try {
            const { reviewId } = req.params;
            const review = await Review.findById(reviewId);

            if (!review) {
                return next(CustomErrorHandler.notFound('Review not found!'));
            }

            const isOwner = review.user.toString() === req.user._id.toString();
            const isAdmin = String(req.user.role || '').toLowerCase() === 'admin';

            if (!isOwner && !isAdmin) {
                return next(
                    CustomErrorHandler.forbidden('You are not authorized to delete this review.')
                );
            }

            if (Array.isArray(review.images) && review.images.length > 0) {
                for (const img of review.images) {
                    await destroyFromCloudinary(img.publicId, 'image');
                }
            }
            if (review.video?.publicId) {
                await destroyFromCloudinary(review.video.publicId, 'video');
            }

            const productId = review.product;
            await Review.findByIdAndDelete(reviewId);
            await recalculateProductRating(productId);

            return res.status(200).json({
                success: true,
                message: 'Review deleted successfully.',
                data: { _id: reviewId },
            });
        } catch (err) {
            return next(err);
        }
    },

    // 4. ADMIN OFFICIAL REPLY
    async replyToReview(req, res, next) {
        const replySchema = Joi.object({
            comment: Joi.string().trim().min(2).max(500).required(),
        });

        const { error, value } = replySchema.validate(req.body);
        if (error) return next(error);

        try {
            const { reviewId } = req.params;
            const review = await Review.findById(reviewId);

            if (!review) {
                return next(CustomErrorHandler.notFound('Review not found!'));
            }

            const isEditing = Boolean(review.adminReply?.comment);

            review.adminReply = {
                comment: value.comment,
                repliedAt: new Date(),
                repliedBy: req.user._id,
            };

            await review.save();

            const populatedReview = await Review.findById(review._id).populate(
                'user',
                'name fullName full_name'
            );

            return res.status(200).json({
                success: true,
                message: isEditing
                    ? 'Studio reply updated successfully! ✨'
                    : 'Official studio reply posted! 💎',
                data: populatedReview,
            });
        } catch (err) {
            return next(err);
        }
    },

    // 5. ADMIN REPLY DELETE
    async deleteAdminReply(req, res, next) {
        try {
            const { reviewId } = req.params;
            const review = await Review.findById(reviewId);

            if (!review) {
                return next(CustomErrorHandler.notFound('Review not found!'));
            }

            review.adminReply = {
                comment: null,
                repliedAt: null,
                repliedBy: null,
            };

            await review.save();

            const populatedReview = await Review.findById(review._id).populate(
                'user',
                'name fullName full_name'
            );

            return res.status(200).json({
                success: true,
                message: 'Studio reply removed.',
                data: populatedReview,
            });
        } catch (err) {
            return next(err);
        }
    },
};

export default reviewController;