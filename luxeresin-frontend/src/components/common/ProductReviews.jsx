import { useState, useEffect } from "react";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import axiosInstance from "../../services/axiosInstance.js";

const MAX_IMAGES = 3;
const MAX_IMAGE_MB = 5;
const MAX_VIDEO_MB = 15;
const MAX_VIDEO_SECONDS = 15;

// Browser mein video select karte hi exact seconds check karne ka helper
const getVideoDuration = (file) =>
  new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.preload = "metadata";
    const objectUrl = URL.createObjectURL(file);

    video.onloadedmetadata = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(video.duration);
    };
    video.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Invalid video file."));
    };
    video.src = objectUrl;
  });

// Cloudinary video URL se auto poster thumbnail nikalne ka helper
const getVideoPoster = (videoUrl) => {
  if (!videoUrl) return "";
  return videoUrl.replace(/\.[^/.]+$/, ".jpg");
};

const ProductReviews = ({ productId }) => {
  const { user, isAuthenticated } = useSelector((state) => state.auth);
  const userData = user?.user || user?.data || user;
  const currentUserId = userData?._id || userData?.id || null;
  const isAdmin = String(userData?.role || "").toLowerCase() === "admin";

  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState(null);

  // Form States
  const [rating, setRating] = useState(0);
  const [hoverRating, setHoverRating] = useState(0);
  const [comment, setComment] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  // Media States (Existing + Newly Selected)
  const [existingImages, setExistingImages] = useState([]); // [{ url, publicId }]
  const [newImages, setNewImages] = useState([]); // [{ file, previewUrl }]
  const [existingVideo, setExistingVideo] = useState(null); // { url, publicId, duration }
  const [removeExistingVideo, setRemoveExistingVideo] = useState(false);
  const [newVideo, setNewVideo] = useState(null); // { file, previewUrl, duration }

  // Modals
  const [reviewToDelete, setReviewToDelete] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);
  // Admin Official Reply States
    const [replyingReviewId, setReplyingReviewId] = useState(null);
    const [replyText, setReplyText] = useState('');
    const [submittingReply, setSubmittingReply] = useState(false);
    const [deletingReplyId, setDeletingReplyId] = useState(null);

  // Check if logged-in user already wrote a review
  const myExistingReview = reviews.find((rev) => {
    const revUserId = typeof rev.user === "object" ? rev.user?._id : rev.user;
    return (
      currentUserId && revUserId && String(revUserId) === String(currentUserId)
    );
  });

  useEffect(() => {
    const fetchReviews = async () => {
      setLoading(true);
      try {
        const response = await axiosInstance.get(
          `/product/${productId}/reviews`,
        );
        setReviews(
          Array.isArray(response.data?.data) ? response.data.data : [],
        );
      } catch (error) {
        console.error("Failed to fetch reviews", error);
      } finally {
        setLoading(false);
      }
    };

    if (productId) {
      fetchReviews();
    }
  }, [productId]);

  // Blob URL memory leak cleanup
  useEffect(() => {
    return () => {
      newImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
      if (newVideo?.previewUrl) URL.revokeObjectURL(newVideo.previewUrl);
    };
  }, [newImages, newVideo]);

  const resetForm = () => {
    newImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    if (newVideo?.previewUrl) URL.revokeObjectURL(newVideo.previewUrl);

    setEditingReviewId(null);
    setRating(0);
    setHoverRating(0);
    setComment("");
    setExistingImages([]);
    setNewImages([]);
    setExistingVideo(null);
    setRemoveExistingVideo(false);
    setNewVideo(null);
    setShowForm(false);
  };

  const handleOpenNewOrEdit = (revToEdit = null) => {
    if (!isAuthenticated) {
      return toast.error("Please log in to write or edit a review.");
    }

    if (showForm && !revToEdit) {
      resetForm();
      return;
    }

    const target = revToEdit || myExistingReview || null;
    if (target) {
      setEditingReviewId(target._id);
      setRating(target.rating || 0);
      setComment(target.comment || "");
      setExistingImages(Array.isArray(target.images) ? target.images : []);
      setExistingVideo(target.video?.url ? target.video : null);
      setRemoveExistingVideo(false);
      setNewImages([]);
      setNewVideo(null);
    } else {
      resetForm();
    }
    setShowForm(true);
  };

  const handleImageSelect = (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = "";
    if (!files.length) return;

    const currentCount = existingImages.length + newImages.length;
    const remainingSlots = MAX_IMAGES - currentCount;

    if (remainingSlots <= 0) {
      return toast.error(`Maximum ${MAX_IMAGES} photos allowed per review.`);
    }

    const validToAdd = [];
    for (const file of files.slice(0, remainingSlots)) {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
        toast.error(`${file.name}: Only JPG, PNG, or WEBP allowed.`);
        continue;
      }
      if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
        toast.error(`${file.name}: Image must be under ${MAX_IMAGE_MB}MB.`);
        continue;
      }
      validToAdd.push({
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (validToAdd.length > 0) {
      setNewImages((prev) => [...prev, ...validToAdd]);
    }
  };

  const handleVideoSelect = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (!["video/mp4", "video/webm", "video/quicktime"].includes(file.type)) {
      return toast.error("Only MP4, WEBM, or MOV videos are supported.");
    }

    if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
      return toast.error(`Video size must be under ${MAX_VIDEO_MB}MB.`);
    }

    try {
      const duration = await getVideoDuration(file);
      if (duration > MAX_VIDEO_SECONDS + 0.3) {
        return toast.error(
          `Video is ${Math.ceil(duration)}s long! Please trim it to ${MAX_VIDEO_SECONDS} seconds or less.`,
        );
      }

      if (newVideo?.previewUrl) URL.revokeObjectURL(newVideo.previewUrl);

      setNewVideo({
        file,
        previewUrl: URL.createObjectURL(file),
        duration: Number(duration.toFixed(1)),
      });
      setRemoveExistingVideo(false);
    } catch {
      toast.error("Could not read video file. Please try an MP4 clip.");
    }
  };

  const handleRemoveExistingImage = (publicId) => {
    setExistingImages((prev) =>
      prev.filter((img) => img.publicId !== publicId),
    );
  };

  const handleRemoveNewImage = (index) => {
    setNewImages((prev) => {
      const target = prev[index];
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((_, idx) => idx !== index);
    });
  };

  const handleRemoveVideo = () => {
    if (newVideo?.previewUrl) {
      URL.revokeObjectURL(newVideo.previewUrl);
      setNewVideo(null);
    } else if (existingVideo) {
      setExistingVideo(null);
      setRemoveExistingVideo(true);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (rating === 0) {
      return toast.error("Please select a star rating! 🌟");
    }
    if (comment.trim().length < 3) {
      return toast.error("Please write at least 3 characters in your review.");
    }

    const hasMediaToUpload = newImages.length > 0 || Boolean(newVideo?.file);

    setIsSubmitting(true);
    setUploadProgress(0);

    try {
      const formData = new FormData();
      formData.append("productId", productId);
      formData.append("rating", String(rating));
      formData.append("comment", comment.trim());
      formData.append(
        "keepImagePublicIds",
        JSON.stringify(existingImages.map((img) => img.publicId)),
      );
      formData.append(
        "removeVideo",
        !newVideo && !existingVideo ? "true" : "false",
      );

      newImages.forEach((item) => {
        formData.append("images", item.file);
      });
      if (newVideo?.file) {
        formData.append("video", newVideo.file);
      }

      const response = await axiosInstance.post("/product/review", formData, {
        timeout: 120000,
        onUploadProgress: (progressEvent) => {
          if (!hasMediaToUpload || !progressEvent.total) return;
          const percent = Math.min(
            100,
            Math.round((progressEvent.loaded * 100) / progressEvent.total),
          );
          setUploadProgress(percent);
        },
      });

      const savedReview = response.data?.data;
      toast.success(
        response.data?.message || "Review forged into the vault! 💎",
      );

      if (savedReview?._id) {
        setReviews((prev) => {
          const exists = prev.some((r) => r._id === savedReview._id);
          if (exists) {
            return prev.map((r) =>
              r._id === savedReview._id ? savedReview : r,
            );
          }
          return [savedReview, ...prev];
        });
      }

      resetForm();
    } catch (error) {
      console.error(
        "Review Submit Error:",
        error.code,
        error.message,
        error.response?.data,
      );
      const errorMsg =
        error.response?.data?.message ||
        (error.code === "ECONNABORTED"
          ? "Upload timed out. Refreshing review status..."
          : "Failed to submit review.");
      toast.error(errorMsg);

      if (!error.response) {
        try {
          const res = await axiosInstance.get(`/product/${productId}/reviews`);
          setReviews(Array.isArray(res.data?.data) ? res.data.data : []);
        } catch {
          // silent sync
        }
      }
    } finally {
      setIsSubmitting(false);
      setUploadProgress(0);
    }
  };

  const handleConfirmDelete = async () => {
    if (!reviewToDelete || deletingId) return;

    try {
      setDeletingId(reviewToDelete._id);
      await axiosInstance.delete(`/product/review/${reviewToDelete._id}`);
      setReviews((prev) => prev.filter((r) => r._id !== reviewToDelete._id));
      toast.success("Review deleted successfully.");

      if (editingReviewId === reviewToDelete._id) {
        resetForm();
      }
      setReviewToDelete(null);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to delete review.");
    } finally {
      setDeletingId(null);
    }
  };
  const handleOpenReplyBox = (rev) => {
        if (replyingReviewId === rev._id) {
            setReplyingReviewId(null);
            setReplyText('');
            return;
        }
        setReplyingReviewId(rev._id);
        setReplyText(rev.adminReply?.comment || '');
    };

    const handleSubmitReply = async (e, reviewId) => {
        e.preventDefault();
        if (submittingReply) return;

        const cleanReply = replyText.trim();
        if (cleanReply.length < 2) {
            return toast.error('Please write at least 2 characters for your reply.');
        }

        try {
            setSubmittingReply(true);
            const response = await axiosInstance.put(`/product/review/${reviewId}/reply`, {
                comment: cleanReply
            });

            const updatedReview = response.data?.data;
            if (updatedReview?._id) {
                setReviews((prev) =>
                    prev.map((r) => (r._id === updatedReview._id ? updatedReview : r))
                );
            }

            toast.success(response.data?.message || 'Official studio reply saved!');
            setReplyingReviewId(null);
            setReplyText('');
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to save studio reply.');
        } finally {
            setSubmittingReply(false);
        }
    };

    const handleDeleteReply = async (reviewId) => {
        if (deletingReplyId) return;

        try {
            setDeletingReplyId(reviewId);
            const response = await axiosInstance.delete(`/product/review/${reviewId}/reply`);
            const updatedReview = response.data?.data;

            if (updatedReview?._id) {
                setReviews((prev) =>
                    prev.map((r) => (r._id === updatedReview._id ? updatedReview : r))
                );
            }

            toast.success('Studio reply removed.');
            if (replyingReviewId === reviewId) {
                setReplyingReviewId(null);
                setReplyText('');
            }
        } catch (error) {
            toast.error(error.response?.data?.message || 'Failed to delete reply.');
        } finally {
            setDeletingReplyId(null);
        }
    };

  const StarIcon = ({ filled, onMouseEnter, onMouseLeave, onClick }) => (
    <svg
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onClick={onClick}
      className={`w-8 h-8 cursor-pointer transition-all duration-300 transform hover:scale-110 ${
        filled
          ? "text-[#D4AF37] drop-shadow-[0_0_8px_rgba(212,175,55,0.8)]"
          : "text-gray-600 hover:text-[#BF953F]/50"
      }`}
      fill="currentColor"
      viewBox="0 0 20 20"
    >
      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
    </svg>
  );

  const totalImagesCount = existingImages.length + newImages.length;

  return (
    <div className="mt-16 w-full max-w-5xl mx-auto relative group perspective-1000">
      {/* Header Area */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end border-b border-white/10 pb-4 mb-8 gap-4">
        <div>
          <h3 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] tracking-tight drop-shadow-md">
            Vault Testimonials
          </h3>
          <p className="text-xs text-gray-400 font-medium tracking-[0.2em] uppercase mt-2">
            {reviews.length} {reviews.length === 1 ? "Collector" : "Collectors"}{" "}
            Shared Their Experience
          </p>
        </div>
        {!isAdmin && (
            <button
                type="button"
                onClick={() => handleOpenNewOrEdit()}
                className="px-6 py-2.5 bg-[#0a0a0a] border border-[#D4AF37]/50 text-[#D4AF37] text-xs font-black uppercase tracking-widest rounded-sm hover:bg-[#D4AF37] hover:text-black transition-all duration-300 shadow-[0_0_15px_rgba(212,175,55,0.15)] cursor-pointer"
            >
                {showForm
                    ? 'Cancel'
                    : myExistingReview
                    ? 'Edit Your Review'
                    : 'Pen a Review'}
            </button>
        )}
      </div>

      {/* Write / Edit Review Form */}
      {showForm && (
        <div className="mb-12 relative z-10 w-full bg-[#050505]/90 backdrop-blur-xl rounded-xl border border-[#D4AF37]/30 p-6 sm:p-8 shadow-[0_10px_40px_rgba(0,0,0,0.8)]">
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-black uppercase tracking-[0.25em] text-[#D4AF37]">
                {editingReviewId
                  ? "Edit Your Verified Review"
                  : "New Verified Review"}
              </p>
              <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                Max {MAX_IMAGES} Photos • 1 Video ({MAX_VIDEO_SECONDS}s)
              </span>
            </div>

            {/* Star Picker */}
            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 mb-3">
                Artifact Rating *
              </label>
              <div className="flex space-x-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <StarIcon
                    key={star}
                    filled={star <= (hoverRating || rating)}
                    onMouseEnter={() => setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => setRating(star)}
                  />
                ))}
              </div>
            </div>

            {/* Comment */}
            <div>
              <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-gray-300 mb-2">
                Your Masterpiece Experience *
              </label>
              <textarea
                rows="4"
                className="w-full px-4 py-3 bg-[#0a0a0a] border border-white/10 rounded-sm text-white placeholder-gray-600 focus:outline-none focus:ring-1 focus:ring-[#D4AF37] focus:border-[#D4AF37] transition-all text-sm font-medium resize-none"
                placeholder="Describe the craftsmanship, gloss finish, packaging, and aura of this artifact..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={500}
                required
              />
              <p className="text-[10px] text-gray-500 text-right mt-1 font-mono">
                {comment.length}/500
              </p>
            </div>

            {/* Media Uploaders: Images + 15s Video */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-white/10">
              {/* Photos */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-300">
                    Add Photos ({totalImagesCount}/{MAX_IMAGES})
                  </label>
                  <span className="text-[10px] text-gray-500">
                    Max {MAX_IMAGE_MB}MB each
                  </span>
                </div>

                <div className="flex flex-wrap gap-3">
                  {existingImages.map((img) => (
                    <div
                      key={img.publicId}
                      className="relative w-20 h-20 rounded-lg overflow-hidden border border-[#D4AF37]/40"
                    >
                      <img
                        src={img.url}
                        alt="Review"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveExistingImage(img.publicId)}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/80 text-red-400 rounded-full text-[10px] font-black flex items-center justify-center hover:bg-red-600 hover:text-white cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  {newImages.map((item, idx) => (
                    <div
                      key={item.previewUrl}
                      className="relative w-20 h-20 rounded-lg overflow-hidden border border-emerald-500/40"
                    >
                      <img
                        src={item.previewUrl}
                        alt="New preview"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveNewImage(idx)}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/80 text-red-400 rounded-full text-[10px] font-black flex items-center justify-center hover:bg-red-600 hover:text-white cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  {totalImagesCount < MAX_IMAGES && (
                    <label className="w-20 h-20 rounded-lg border border-dashed border-white/20 hover:border-[#D4AF37] bg-[#0a0a0a] flex flex-col items-center justify-center text-gray-400 hover:text-[#D4AF37] cursor-pointer transition-colors">
                      <span className="text-lg">📷</span>
                      <span className="text-[9px] font-black uppercase mt-1">
                        Photo
                      </span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        multiple
                        onChange={handleImageSelect}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* 15s Video */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-300">
                    Add Short Video (Max {MAX_VIDEO_SECONDS}s)
                  </label>
                  <span className="text-[10px] text-gray-500">
                    MP4/WEBM • ≤{MAX_VIDEO_MB}MB
                  </span>
                </div>

                {newVideo || existingVideo ? (
                  <div className="relative rounded-lg overflow-hidden border border-[#D4AF37]/40 bg-black p-2">
                    <video
                      src={newVideo ? newVideo.previewUrl : existingVideo.url}
                      controls
                      className="w-full max-h-36 rounded object-contain bg-black"
                    />
                    <div className="flex items-center justify-between mt-2 px-1">
                      <span className="text-[10px] font-mono text-[#D4AF37]">
                        {newVideo
                          ? `New Clip (${newVideo.duration}s)`
                          : `Saved Clip (${existingVideo.duration || "≤15"}s)`}
                      </span>
                      <button
                        type="button"
                        onClick={handleRemoveVideo}
                        className="text-[10px] font-black uppercase tracking-wider text-red-400 hover:text-red-300 cursor-pointer"
                      >
                        Remove Video ✕
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-center gap-3 h-20 rounded-lg border border-dashed border-white/20 hover:border-[#D4AF37] bg-[#0a0a0a] text-gray-400 hover:text-[#D4AF37] cursor-pointer transition-colors px-4">
                    <span className="text-xl">🎬</span>
                    <div className="text-left">
                      <p className="text-[10px] font-black uppercase tracking-widest">
                        Upload 10–15s Clip
                      </p>
                      <p className="text-[10px] text-gray-500">
                        Show unboxing or resin shine
                      </p>
                    </div>
                    <input
                      type="file"
                      accept="video/mp4,video/webm,video/quicktime"
                      onChange={handleVideoSelect}
                      className="hidden"
                    />
                  </label>
                )}
              </div>
            </div>

            {/* LIVE MEDIA UPLOAD PROGRESS BAR */}
            {isSubmitting && (newImages.length > 0 || newVideo) && (
              <div className="bg-[#0a0a0a] border border-[#D4AF37]/30 rounded-lg p-4 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest">
                  <span className="text-[#FCF6BA]">
                    {uploadProgress < 100
                      ? "Uploading Photos & Video..."
                      : "Optimizing & Saving to Vault..."}
                  </span>
                  <span className="text-[#D4AF37] font-mono">
                    {uploadProgress < 100
                      ? `${uploadProgress}%`
                      : "Almost Done"}
                  </span>
                </div>

                <div className="w-full h-2 bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] rounded-full transition-all duration-300 shadow-[0_0_12px_rgba(212,175,55,0.75)] ${
                      uploadProgress === 100 ? "animate-pulse" : ""
                    }`}
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>

                <p className="text-[10px] text-gray-500">
                  {uploadProgress < 100
                    ? "Please keep this tab open while your media uploads."
                    : "Media received! Processing video compression on cloud..."}
                </p>
              </div>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={resetForm}
                className="px-5 py-3 bg-white/5 border border-white/10 text-gray-300 text-xs font-black uppercase tracking-widest rounded-sm hover:bg-white/10 cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-8 py-3 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black text-xs font-black uppercase tracking-widest rounded-sm disabled:opacity-50 transition-all shadow-[0_0_20px_rgba(212,175,55,0.3)] hover:shadow-[0_0_35px_rgba(212,175,55,0.6)] cursor-pointer"
              >
                {isSubmitting
                  ? uploadProgress > 0 && uploadProgress < 100
                    ? `Uploading ${uploadProgress}%...`
                    : "Finalizing..."
                  : editingReviewId
                    ? "Update Review"
                    : "Publish Review"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reviews List */}
      {loading ? (
        <div className="flex justify-center items-center py-10">
          <div className="w-8 h-8 border-2 border-[#D4AF37] border-t-transparent rounded-full animate-spin" />
        </div>
      ) : reviews.length === 0 ? (
        <div className="text-center py-16 bg-[#050505]/40 rounded-xl border border-dashed border-white/10">
          <p className="text-gray-400 font-medium tracking-wide">
            No collectors have reviewed this artifact yet.
          </p>
          <p className="text-[#D4AF37] text-xs font-black uppercase tracking-[0.2em] mt-2">
            Be the first to forge a legacy
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {reviews.map((rev) => {
            const revUserId =
              typeof rev.user === "object" ? rev.user?._id : rev.user;
            const isOwner =
              currentUserId &&
              revUserId &&
              String(revUserId) === String(currentUserId);
            const canDelete = isOwner || isAdmin;
            const reviewerName =
              rev.user?.full_name ||
              rev.user?.fullName ||
              rev.user?.name ||
              "Verified Collector";

            return (
              <div
                key={rev._id}
                className="bg-[#0a0a0a]/75 backdrop-blur-md p-6 rounded-xl border border-white/10 hover:border-[#D4AF37]/30 transition-all duration-300 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex justify-between items-start mb-4 gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-white text-sm font-bold tracking-wide capitalize">
                          {reviewerName}
                        </h4>
                        <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 rounded-sm">
                          ✓ Verified Buyer
                        </span>
                      </div>
                      <p className="text-[10px] text-gray-500 font-mono mt-1">
                        {new Date(rev.createdAt).toLocaleDateString("en-IN", {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </p>
                    </div>

                    <div className="flex space-x-1 flex-shrink-0">
                      {[...Array(5)].map((_, i) => (
                        <svg
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < rev.rating ? "text-[#D4AF37]" : "text-gray-700"
                          }`}
                          fill="currentColor"
                          viewBox="0 0 20 20"
                        >
                          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                        </svg>
                      ))}
                    </div>
                  </div>

                  <p className="text-gray-300 text-xs leading-relaxed font-medium">
                    "{rev.comment}"
                  </p>

                  {/* Review Photos */}
                  {Array.isArray(rev.images) && rev.images.length > 0 && (
                    <div className="flex flex-wrap gap-2.5 mt-4">
                      {rev.images.map((img) => (
                        <button
                          key={img.publicId || img.url}
                          type="button"
                          onClick={() => setLightboxImage(img.url)}
                          className="w-16 h-16 rounded-lg overflow-hidden border border-white/15 hover:border-[#D4AF37] transition-all cursor-pointer"
                        >
                          <img
                            src={img.url}
                            alt="Customer review"
                            loading="lazy"
                            className="w-full h-full object-cover hover:scale-110 transition-transform duration-300"
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Review Short Video (Zero bandwidth until Play) */}
                  {rev.video?.url && (
                    <div className="mt-4 rounded-lg overflow-hidden border border-white/10 bg-black">
                      <video
                        src={rev.video.url}
                        poster={getVideoPoster(rev.video.url)}
                        controls
                        preload="none"
                        playsInline
                        className="w-full max-h-56 object-contain bg-black"
                      />
                    </div>
                  )}
                </div>
                  {/* OFFICIAL STUDIO REPLY DISPLAY (Visible to Everyone) */}
                                    {rev.adminReply?.comment && replyingReviewId !== rev._id && (
                                        <div className="mt-4 bg-[#12100a] border-l-2 border-[#D4AF37] border border-[#D4AF37]/25 rounded-r-lg p-3.5 space-y-1.5">
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#FCF6BA]">
                                                        ✦ LuxeResin Studio
                                                    </span>
                                                    <span className="px-1.5 py-0.5 text-[8px] font-black uppercase tracking-wider bg-[#D4AF37]/15 text-[#D4AF37] border border-[#D4AF37]/30 rounded-sm">
                                                        Official Reply
                                                    </span>
                                                </div>
                                                {rev.adminReply.repliedAt && (
                                                    <span className="text-[9px] text-gray-500 font-mono">
                                                        {new Date(rev.adminReply.repliedAt).toLocaleDateString('en-IN', {
                                                            day: 'numeric',
                                                            month: 'short',
                                                            year: 'numeric'
                                                        })}
                                                    </span>
                                                )}
                                            </div>
                                            <p className="text-xs text-gray-200 leading-relaxed">
                                                {rev.adminReply.comment}
                                            </p>

                                            {isAdmin && (
                                                <div className="flex items-center justify-end gap-3 pt-1">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenReplyBox(rev)}
                                                        className="text-[10px] font-black uppercase tracking-wider text-[#D4AF37] hover:text-[#FCF6BA] cursor-pointer"
                                                    >
                                                        Edit Reply
                                                    </button>
                                                    <button
                                                        type="button"
                                                        disabled={deletingReplyId === rev._id}
                                                        onClick={() => handleDeleteReply(rev._id)}
                                                        className="text-[10px] font-black uppercase tracking-wider text-red-400 hover:text-red-300 cursor-pointer disabled:opacity-50"
                                                    >
                                                        {deletingReplyId === rev._id ? 'Removing...' : 'Remove Reply'}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* INLINE ADMIN REPLY FORM */}
                                    {isAdmin && replyingReviewId === rev._id && (
                                        <form
                                            onSubmit={(e) => handleSubmitReply(e, rev._id)}
                                            className="mt-4 bg-[#050505] border border-[#D4AF37]/35 rounded-lg p-3.5 space-y-3"
                                        >
                                            <div className="flex items-center justify-between">
                                                <span className="text-[10px] font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                                                    ✦ Official Studio Response
                                                </span>
                                                <span className="text-[10px] text-gray-500 font-mono">
                                                    {replyText.length}/500
                                                </span>
                                            </div>

                                            <textarea
                                                rows="3"
                                                maxLength={500}
                                                required
                                                placeholder="Thank the collector or address their feedback professionally..."
                                                value={replyText}
                                                onChange={(e) => setReplyText(e.target.value)}
                                                className="w-full px-3 py-2 bg-[#0d0d0d] border border-white/10 focus:border-[#D4AF37] rounded-sm text-xs text-white placeholder-gray-600 outline-none resize-none"
                                            />

                                            <div className="flex items-center justify-end gap-2">
                                                <button
                                                    type="button"
                                                    disabled={submittingReply}
                                                    onClick={() => {
                                                        setReplyingReviewId(null);
                                                        setReplyText('');
                                                    }}
                                                    className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-gray-400 bg-white/5 border border-white/10 rounded-sm hover:text-white cursor-pointer"
                                                >
                                                    Cancel
                                                </button>
                                                <button
                                                    type="submit"
                                                    disabled={submittingReply}
                                                    className="px-4 py-1.5 text-[10px] font-black uppercase tracking-widest bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black rounded-sm cursor-pointer disabled:opacity-50"
                                                >
                                                    {submittingReply ? 'Saving...' : 'Post Reply'}
                                                </button>
                                            </div>
                                        </form>
                                    )}

                                {/* Owner / Admin Actions */}
                                {(isOwner || canDelete || isAdmin) && (
                                    <div className="pt-3 border-t border-white/5 flex items-center justify-end gap-3 flex-wrap">
                                        {isAdmin && !rev.adminReply?.comment && replyingReviewId !== rev._id && (
                                            <button
                                                type="button"
                                                onClick={() => handleOpenReplyBox(rev)}
                                                className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-[#FCF6BA] bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 border border-[#D4AF37]/40 rounded-sm cursor-pointer transition-colors"
                                            >
                                                ✦ Studio Reply
                                            </button>
                                        )}
                                        {isOwner && (
                                            <button
                                                type="button"
                                                onClick={() => handleOpenNewOrEdit(rev)}
                                                className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-[#D4AF37] bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 border border-[#D4AF37]/30 rounded-sm cursor-pointer transition-colors"
                                            >
                                                Edit
                                            </button>
                                        )}
                                        {canDelete && (
                                            <button
                                                type="button"
                                                onClick={() => setReviewToDelete(rev)}
                                                className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded-sm cursor-pointer transition-colors"
                                            >
                                                Delete
                                            </button>
                                        )}
                                    </div>
                                )}

                {/* Owner / Admin Actions */}
                {/* {(isOwner || canDelete) && (
                  <div className="pt-3 border-t border-white/5 flex items-center justify-end gap-3">
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => handleOpenNewOrEdit(rev)}
                        className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-[#D4AF37] bg-[#D4AF37]/10 hover:bg-[#D4AF37]/20 border border-[#D4AF37]/30 rounded-sm cursor-pointer transition-colors"
                      >
                        Edit
                      </button>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() => setReviewToDelete(rev)}
                        className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest text-red-400 bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 rounded-sm cursor-pointer transition-colors"
                      >
                        Delete
                      </button>
                    )}
                  </div>
                )} */}
                
              </div>
            );
          })}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {reviewToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
          <div className="bg-[#0d0d0d] border border-red-500/35 rounded-2xl max-w-md w-full p-6 text-white shadow-2xl">
            <p className="text-[10px] font-black text-red-400 uppercase tracking-[0.25em]">
              Delete Review
            </p>
            <h4 className="text-lg font-black mt-1">
              Remove this review permanently?
            </h4>
            <p className="text-xs text-gray-400 mt-2 leading-relaxed">
              Is review ke saath upload ki gayi saari photos aur video bhi
              permanently delete ho jayengi.
            </p>
            <div className="flex justify-end gap-3 mt-6">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setReviewToDelete(null)}
                className="px-4 py-2 text-[10px] font-black uppercase tracking-widest bg-white/5 border border-white/15 text-gray-300 rounded-sm cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
                className="px-5 py-2 text-[10px] font-black uppercase tracking-widest bg-red-600 hover:bg-red-500 text-white rounded-sm cursor-pointer disabled:opacity-50"
              >
                {deletingId ? "Deleting..." : "Yes, Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl w-full bg-[#0a0a0a] border border-[#D4AF37]/40 rounded-xl p-3"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="absolute top-3 right-3 w-8 h-8 bg-black/80 text-white rounded-full font-bold hover:text-[#D4AF37] cursor-pointer"
            >
              ✕
            </button>
            <img
              src={lightboxImage}
              alt="Full review"
              className="w-full max-h-[80vh] object-contain rounded-lg"
            />
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductReviews;
