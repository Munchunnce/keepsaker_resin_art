import { useState, useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { useSelector } from "react-redux";
import toast from "react-hot-toast";
import axiosInstance from "../../services/axiosInstance.js";

const MAX_IMAGES = 3;
const MAX_IMAGE_MB = 5;
const MAX_VIDEO_MB = 15;
const MAX_VIDEO_SECONDS = 15;

const RATING_LABELS = {
  1: "Needs Improvement",
  2: "Fair",
  3: "Good Finish",
  4: "Loved It",
  5: "Absolute Masterpiece",
};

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
  if (typeof videoUrl !== "string" || !videoUrl) return "";
  return videoUrl.replace(/\.[^/.]+$/, ".jpg");
};

const isSafeMediaUrl = (url) => {
  if (typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
};

const formatReviewDate = (dateVal) => {
  if (!dateVal) return "";
  const parsed = new Date(dateVal);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

const getInitials = (name) => {
  const parts = String(name || "VC")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "VC";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const getErrorMessage = (err, fallback) =>
  typeof err === "string"
    ? err
    : err?.response?.data?.message || err?.message || fallback;

// Top-level Star Components (React Compiler & ESLint Clean)
const StarRatingButton = ({
  star,
  filled,
  onMouseEnter,
  onMouseLeave,
  onClick,
}) => (
  <button
    type="button"
    onMouseEnter={onMouseEnter}
    onMouseLeave={onMouseLeave}
    onClick={onClick}
    aria-label={`Rate ${star} out of 5 stars`}
    className="p-0.5 cursor-pointer transition-transform duration-200 hover:scale-115 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#356EC4]/40 rounded-md"
  >
    <svg
      className={`w-8 h-8 transition-colors duration-200 ${
        filled
          ? "text-amber-500 drop-shadow-[0_2px_6px_rgba(245,158,11,0.35)]"
          : "text-[#462E25]/20 hover:text-amber-400/60"
      }`}
      fill="currentColor"
      viewBox="0 0 20 20"
    >
      <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
    </svg>
  </button>
);

const ReadOnlyStars = ({ value = 0, sizeClass = "w-4 h-4" }) => {
  const safeVal = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
  return (
    <div
      className="inline-flex items-center gap-0.5"
      aria-label={`${safeVal} out of 5 stars`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <svg
          key={i}
          className={`${sizeClass} ${
            i <= safeVal ? "text-amber-500" : "text-[#462E25]/18"
          }`}
          fill="currentColor"
          viewBox="0 0 20 20"
        >
          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
        </svg>
      ))}
    </div>
  );
};

const ProductReviews = ({ productId }) => {
  const { user, isAuthenticated } = useSelector((state) => state.auth || {});
  const userData = user?.user || user?.data || user;
  const currentUserId = userData?._id || userData?.id || null;
  const isAdmin = String(userData?.role || "").toLowerCase() === "admin";

  const [reviews, setReviews] = useState([]);
  // const [loading, setLoading] = useState(true);
  const [loadedProductId, setLoadedProductId] = useState(null);
  const loading = Boolean(productId) && loadedProductId !== productId;
  const [showForm, setShowForm] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState(null);
  const [activeFilter, setActiveFilter] = useState("ALL"); // 'ALL' | 'WITH_MEDIA' | 5..1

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
  const [newVideo, setNewVideo] = useState(null); // { file, previewUrl, duration }

  // Modals
  const [reviewToDelete, setReviewToDelete] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [checkingEligibility, setCheckingEligibility] = useState(false);
  const [eligibilityModal, setEligibilityModal] = useState(null);

  // Admin Official Reply States
  const [replyingReviewId, setReplyingReviewId] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [submittingReply, setSubmittingReply] = useState(false);
  const [deletingReplyId, setDeletingReplyId] = useState(null);

  const isMountedRef = useRef(true);
  const latestMediaRef = useRef({ newImages: [], newVideo: null });

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Latest blob URLs ko ref mein track karo aur sirf unmount par revoke karo
  useEffect(() => {
    latestMediaRef.current = { newImages, newVideo };
  }, [newImages, newVideo]);

  useEffect(() => {
    return () => {
      latestMediaRef.current.newImages.forEach((img) => {
        if (img?.previewUrl) URL.revokeObjectURL(img.previewUrl);
      });
      if (latestMediaRef.current.newVideo?.previewUrl) {
        URL.revokeObjectURL(latestMediaRef.current.newVideo.previewUrl);
      }
    };
  }, []);

  // Escape key se active modals safely close karo
  useEffect(() => {
    if (!lightboxImage && !reviewToDelete && !eligibilityModal) return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== "Escape") return;
      if (lightboxImage) {
        setLightboxImage(null);
      } else if (eligibilityModal) {
        setEligibilityModal(null);
      } else if (reviewToDelete && !deletingId) {
        setReviewToDelete(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [lightboxImage, reviewToDelete, deletingId, eligibilityModal]);

  useEffect(() => {
    if (!productId) return undefined;

    let active = true;
    const fetchReviews = async () => {
      try {
        const response = await axiosInstance.get(
          `/product/${productId}/reviews`
        );
        if (active) {
          setReviews(
            Array.isArray(response.data?.data) ? response.data.data : []
          );
        }
      } catch (error) {
        console.error("Failed to fetch reviews", error);
      } finally {
        if (active) setLoadedProductId(productId);
      }
    };

    fetchReviews();

    return () => {
      active = false;
    };
  }, [productId]);
  // useEffect(() => {
  //   let active = true;
  //   const fetchReviews = async () => {
  //     setLoading(true);
  //     try {
  //       const response = await axiosInstance.get(
  //         `/product/${productId}/reviews`
  //       );
  //       if (active) {
  //         setReviews(
  //           Array.isArray(response.data?.data) ? response.data.data : []
  //         );
  //       }
  //     } catch (error) {
  //       console.error("Failed to fetch reviews", error);
  //     } finally {
  //       if (active) setLoading(false);
  //     }
  //   };

  //   if (productId) {
  //     fetchReviews();
  //   } else {
  //     setLoading(false);
  //   }

  //   return () => {
  //     active = false;
  //   };
  // }, [productId]);

  // Check if logged-in user already wrote a review
  const myExistingReview = reviews.find((rev) => {
    const revUserId = typeof rev?.user === "object" ? rev.user?._id : rev?.user;
    return (
      currentUserId && revUserId && String(revUserId) === String(currentUserId)
    );
  });

  // Live Rating Summary & Star Breakdown (Zero extra API calls)
  const ratingStats = useMemo(() => {
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    let totalScore = 0;
    let mediaCount = 0;

    for (const rev of reviews) {
      const r = Math.max(1, Math.min(5, Math.round(Number(rev?.rating) || 0)));
      if (counts[r] !== undefined) counts[r] += 1;
      totalScore += Number(rev?.rating) || 0;

      const hasPhotos = Array.isArray(rev?.images) && rev.images.length > 0;
      const hasVideo = Boolean(rev?.video?.url);
      if (hasPhotos || hasVideo) mediaCount += 1;
    }

    const total = reviews.length;
    const average = total > 0 ? totalScore / total : 0;

    return { total, average, counts, mediaCount };
  }, [reviews]);

  const filteredReviews = useMemo(() => {
    if (activeFilter === "ALL") return reviews;
    if (activeFilter === "WITH_MEDIA") {
      return reviews.filter(
        (rev) =>
          (Array.isArray(rev?.images) && rev.images.length > 0) ||
          Boolean(rev?.video?.url)
      );
    }
    return reviews.filter(
      (rev) => Math.round(Number(rev?.rating) || 0) === activeFilter
    );
  }, [reviews, activeFilter]);

  const revokeDraftMedia = () => {
    newImages.forEach((img) => {
      if (img?.previewUrl) URL.revokeObjectURL(img.previewUrl);
    });
    if (newVideo?.previewUrl) {
      URL.revokeObjectURL(newVideo.previewUrl);
    }
  };

  const resetForm = () => {
    revokeDraftMedia();
    setEditingReviewId(null);
    setRating(0);
    setHoverRating(0);
    setComment("");
    setExistingImages([]);
    setNewImages([]);
    setExistingVideo(null);
    setNewVideo(null);
    setShowForm(false);
  };

  const handleOpenNewOrEdit = async (revToEdit = null) => {
    if (!isAuthenticated) {
      setEligibilityModal({
        type: "LOGIN_REQUIRED",
        activeOrderStatus: null,
      });
      return;
    }

    if (showForm && !revToEdit) {
      resetForm();
      return;
    }

    const target = revToEdit || myExistingReview || null;
    if (target) {
      revokeDraftMedia();
      setEditingReviewId(target._id);
      setRating(target.rating || 0);
      setHoverRating(0);
      setComment(target.comment || "");
      setExistingImages(Array.isArray(target.images) ? target.images : []);
      setExistingVideo(target.video?.url ? target.video : null);
      setNewImages([]);
      setNewVideo(null);
      setShowForm(true);
      return;
    }

    if (checkingEligibility) return;

    try {
      setCheckingEligibility(true);
      const res = await axiosInstance.get(`/product/${productId}/can-review`);
      if (!isMountedRef.current) return;

      const eligibility = res.data?.data;
      if (eligibility?.canReview) {
        resetForm();
        setShowForm(true);
      } else {
        setEligibilityModal({
          type: eligibility?.reason || "NOT_DELIVERED",
          activeOrderStatus: eligibility?.activeOrderStatus || null,
        });
      }
    } catch (error) {
      if (!isMountedRef.current) return;
      if (error?.response?.status === 401) {
        setEligibilityModal({
          type: "LOGIN_REQUIRED",
          activeOrderStatus: null,
        });
        return;
      }
      // Graceful fallback agar endpoint temporarily unreachable ho (submit-time check still active)
      resetForm();
      setShowForm(true);
    } finally {
      if (isMountedRef.current) setCheckingEligibility(false);
    }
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
          `Video is ${Math.ceil(duration)}s long! Please trim it to ${MAX_VIDEO_SECONDS} seconds or less.`
        );
      }

      if (newVideo?.previewUrl) URL.revokeObjectURL(newVideo.previewUrl);

      if (isMountedRef.current) {
        setNewVideo({
          file,
          previewUrl: URL.createObjectURL(file),
          duration: Number(duration.toFixed(1)),
        });
      }
    } catch {
      toast.error("Could not read video file. Please try an MP4 clip.");
    }
  };

  const handleRemoveExistingImage = (publicId) => {
    setExistingImages((prev) =>
      prev.filter((img) => img.publicId !== publicId)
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
        JSON.stringify(existingImages.map((img) => img.publicId))
      );
      formData.append(
        "removeVideo",
        !newVideo && !existingVideo ? "true" : "false"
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
          if (!hasMediaToUpload || !progressEvent.total || !isMountedRef.current)
            return;
          const percent = Math.min(
            100,
            Math.round((progressEvent.loaded * 100) / progressEvent.total)
          );
          setUploadProgress(percent);
        },
      });

      const savedReview = response.data?.data;
      toast.success(
        response.data?.message || "Review forged into the vault! 💎"
      );

      if (savedReview?._id && isMountedRef.current) {
        setReviews((prev) => {
          const exists = prev.some((r) => r._id === savedReview._id);
          if (exists) {
            return prev.map((r) =>
              r._id === savedReview._id ? savedReview : r
            );
          }
          return [savedReview, ...prev];
        });
      }

      if (isMountedRef.current) resetForm();
    } catch (error) {
      //(submit-time fallback)
      const serverMsg = error.response?.data?.message || "";
      if (/delivered/i.test(serverMsg)) {
        if (isMountedRef.current) {
          setShowForm(false);
          setEligibilityModal({
            type: "NOT_DELIVERED",
            activeOrderStatus: null,
          });
        }
        return;
      }
      console.error(
        "Review Submit Error:",
        error.code,
        error.message,
        error.response?.data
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
          if (isMountedRef.current) {
            setReviews(Array.isArray(res.data?.data) ? res.data.data : []);
          }
        } catch {
          // silent sync
        }
      }
    } finally {
      if (isMountedRef.current) {
        setIsSubmitting(false);
        setUploadProgress(0);
      }
    }
  };

  const handleConfirmDelete = async () => {
    if (!reviewToDelete || deletingId) return;

    try {
      setDeletingId(reviewToDelete._id);
      await axiosInstance.delete(`/product/review/${reviewToDelete._id}`);
      if (isMountedRef.current) {
        setReviews((prev) => prev.filter((r) => r._id !== reviewToDelete._id));
        if (editingReviewId === reviewToDelete._id) {
          resetForm();
        }
        setReviewToDelete(null);
      }
      toast.success("Review deleted successfully.");
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete review."));
    } finally {
      if (isMountedRef.current) setDeletingId(null);
    }
  };

  const handleOpenReplyBox = (rev) => {
    if (replyingReviewId === rev._id) {
      setReplyingReviewId(null);
      setReplyText("");
      return;
    }
    setReplyingReviewId(rev._id);
    setReplyText(rev.adminReply?.comment || "");
  };

  const handleSubmitReply = async (e, reviewId) => {
    e.preventDefault();
    if (submittingReply) return;

    const cleanReply = replyText.trim();
    if (cleanReply.length < 2) {
      return toast.error("Please write at least 2 characters for your reply.");
    }

    try {
      setSubmittingReply(true);
      const response = await axiosInstance.put(
        `/product/review/${reviewId}/reply`,
        {
          comment: cleanReply,
        }
      );

      const updatedReview = response.data?.data;
      if (updatedReview?._id && isMountedRef.current) {
        setReviews((prev) =>
          prev.map((r) => (r._id === updatedReview._id ? updatedReview : r))
        );
      }

      toast.success(response.data?.message || "Official studio reply saved!");
      if (isMountedRef.current) {
        setReplyingReviewId(null);
        setReplyText("");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to save studio reply."));
    } finally {
      if (isMountedRef.current) setSubmittingReply(false);
    }
  };

  const handleDeleteReply = async (reviewId) => {
    if (deletingReplyId) return;

    try {
      setDeletingReplyId(reviewId);
      const response = await axiosInstance.delete(
        `/product/review/${reviewId}/reply`
      );
      const updatedReview = response.data?.data;

      if (updatedReview?._id && isMountedRef.current) {
        setReviews((prev) =>
          prev.map((r) => (r._id === updatedReview._id ? updatedReview : r))
        );
      }

      toast.success("Studio reply removed.");
      if (isMountedRef.current && replyingReviewId === reviewId) {
        setReplyingReviewId(null);
        setReplyText("");
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to delete reply."));
    } finally {
      if (isMountedRef.current) setDeletingReplyId(null);
    }
  };

  const totalImagesCount = existingImages.length + newImages.length;
  const activeRatingLabel = RATING_LABELS[hoverRating || rating] || "";

  return (
    <section className="w-full relative">
      <div className="relative overflow-hidden bg-[#FFFDFB]/95 backdrop-blur-xl rounded-[30px] border border-white p-6 sm:p-8 lg:p-10 text-[#462E25] shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)]">
        {/* Top Unified Sky-to-Espresso Accent Line */}
        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

        {/* HEADER AREA */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end border-b border-[#462E25]/10 pb-6 mb-8 gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20 mb-2.5">
              <span className="w-2 h-2 rounded-full bg-[#356EC4]" />
              <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                Verified Collector Impressions
              </span>
            </div>

            <h3 className="text-2xl sm:text-3xl font-black text-[#462E25] tracking-tight">
              Vault Testimonials
            </h3>

            <p className="text-xs font-bold text-[#462E25]/65 uppercase tracking-[0.18em] mt-1.5">
              {reviews.length}{" "}
              {reviews.length === 1 ? "Collector" : "Collectors"} Shared Their
              Experience
            </p>
          </div>

          {!isAdmin && (
            <button
              type="button"
              disabled={checkingEligibility}
              onClick={() => handleOpenNewOrEdit()}
              className={`px-6 py-3 rounded-full text-xs font-extrabold uppercase tracking-[0.18em] transition-all duration-300 cursor-pointer shrink-0 disabled:opacity-60 disabled:cursor-wait ${
                showForm
                  ? "bg-[#E5EFFA] text-[#462E25] hover:bg-[#DCE9FA] border border-[#2B5CA8]/25"
                  : "btn-sheen relative overflow-hidden bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] hover:-translate-y-0.5"
              }`}
            >
              {checkingEligibility
                ? "Checking..."
                : showForm
                ? "✕ Cancel"
                : myExistingReview
                ? "✎ Edit Your Review"
                : "✦ Pen a Review"}
            </button>
          )}
        </div>

        {/* EXECUTIVE RATING BREAKDOWN + FILTER BAR */}
        {!loading && reviews.length > 0 && (
          <div className="mb-8 p-5 sm:p-6 rounded-[24px] bg-[#F4F8FD] border border-[#2B5CA8]/18 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Average Score */}
            <div className="lg:col-span-4 flex items-center gap-4 lg:border-r lg:border-[#462E25]/10 lg:pr-6">
              <div className="w-20 h-20 rounded-2xl bg-[#FFFDFB] border border-white shadow-sm flex flex-col items-center justify-center shrink-0">
                <span className="text-3xl font-black text-[#462E25] font-mono leading-none">
                  {ratingStats.average.toFixed(1)}
                </span>
                <span className="text-[9px] font-black uppercase tracking-widest text-[#2B5CA8] mt-1">
                  Out of 5
                </span>
              </div>
              <div>
                <ReadOnlyStars value={ratingStats.average} sizeClass="w-5 h-5" />
                <p className="text-xs font-extrabold text-[#462E25] mt-1.5">
                  Based on {ratingStats.total}{" "}
                  {ratingStats.total === 1 ? "review" : "reviews"}
                </p>
                <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                  ✓ 100% Verified LuxeResin Buyers
                </p>
              </div>
            </div>

            {/* 5★ to 1★ Interactive Bars */}
            <div className="lg:col-span-5 space-y-1.5">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = ratingStats.counts[star] || 0;
                const pct =
                  ratingStats.total > 0
                    ? Math.round((count / ratingStats.total) * 100)
                    : 0;
                const isSelected = activeFilter === star;

                return (
                  <button
                    key={star}
                    type="button"
                    disabled={count === 0 && !isSelected}
                    onClick={() =>
                      setActiveFilter(isSelected ? "ALL" : star)
                    }
                    className={`w-full flex items-center gap-2.5 text-left rounded-lg px-2 py-0.5 transition-colors ${
                      isSelected
                        ? "bg-[#E5EFFA] ring-1 ring-[#2B5CA8]/30"
                        : count > 0
                        ? "hover:bg-[#FFFDFB] cursor-pointer"
                        : "opacity-45 cursor-default"
                    }`}
                  >
                    <span className="text-[11px] font-black text-[#462E25] w-7 shrink-0">
                      {star} ★
                    </span>
                    <div className="flex-1 h-2 rounded-full bg-[#DCE9FA] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#1B4B9C] to-[#508AD9] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-bold text-[#462E25]/65 font-mono w-7 text-right shrink-0">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Quick Filter Pills */}
            <div className="lg:col-span-3 flex flex-wrap lg:flex-col gap-2">
              <button
                type="button"
                onClick={() => setActiveFilter("ALL")}
                className={`px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                  activeFilter === "ALL"
                    ? "bg-[#462E25] text-[#F7ECE6] border-[#462E25]"
                    : "bg-[#FFFDFB] text-[#462E25] border-[#2B5CA8]/20 hover:border-[#1B4B9C]"
                }`}
              >
                All Reviews ({ratingStats.total})
              </button>

              {ratingStats.mediaCount > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setActiveFilter(
                      activeFilter === "WITH_MEDIA" ? "ALL" : "WITH_MEDIA"
                    )
                  }
                  className={`px-4 py-2 rounded-full text-[10px] font-black uppercase tracking-wider border transition-all cursor-pointer ${
                    activeFilter === "WITH_MEDIA"
                      ? "bg-[#1B4B9C] text-[#FFFDFB] border-[#1B4B9C]"
                      : "bg-[#FFFDFB] text-[#1B4B9C] border-[#2B5CA8]/25 hover:bg-[#E5EFFA]"
                  }`}
                >
                  📷 With Photos / Video ({ratingStats.mediaCount})
                </button>
              )}
            </div>
          </div>
        )}

        {/* WRITE / EDIT REVIEW FORM */}
        {showForm && (
          <div className="mb-10 bg-[#F4F8FD] rounded-[24px] border border-[#2B5CA8]/25 p-5 sm:p-7 shadow-[inset_0_2px_10px_rgba(27,75,156,0.05)]">
            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#462E25]/10">
                <p className="text-xs font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                  {editingReviewId
                    ? "✎ Edit Your Verified Review"
                    : "✦ New Verified Review"}
                </p>
                <span className="px-3 py-1 rounded-full bg-[#FFFDFB] border border-[#2B5CA8]/15 text-[10px] text-[#462E25]/70 font-extrabold uppercase tracking-wider">
                  Max {MAX_IMAGES} Photos • 1 Video ({MAX_VIDEO_SECONDS}s)
                </span>
              </div>

              {/* Star Picker */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75">
                    Artifact Rating *
                  </label>
                  {activeRatingLabel && (
                    <span className="text-xs font-extrabold text-[#1B4B9C]">
                      {activeRatingLabel}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <StarRatingButton
                      key={star}
                      star={star}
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
                <label className="block text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75 mb-2">
                  Your Masterpiece Experience *
                </label>
                <textarea
                  rows="4"
                  className="w-full px-4 py-3.5 bg-[#FFFDFB] border border-[#462E25]/15 rounded-2xl text-[#462E25] placeholder-[#462E25]/40 focus:outline-none focus:ring-2 focus:ring-[#356EC4]/25 focus:border-[#2B5CA8] transition-all text-sm font-medium resize-none"
                  placeholder="Describe the craftsmanship, gloss finish, packaging, and aura of this artifact..."
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={500}
                  required
                />
                <p className="text-[10px] font-bold text-[#462E25]/55 text-right mt-1 font-mono">
                  {comment.length}/500
                </p>
              </div>

              {/* Media Uploaders: Images + 15s Video */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-[#462E25]/10">
                {/* Photos */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75">
                      Add Photos ({totalImagesCount}/{MAX_IMAGES})
                    </label>
                    <span className="text-[10px] font-semibold text-[#462E25]/55">
                      Max {MAX_IMAGE_MB}MB each
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-3">
                    {existingImages.map((img) => (
                      <div
                        key={img.publicId}
                        className="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-[#2B5CA8]/40 bg-[#FFFDFB] shadow-sm"
                      >
                        <img
                          src={img.url}
                          alt="Review"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            handleRemoveExistingImage(img.publicId)
                          }
                          aria-label="Remove existing photo"
                          className="absolute top-1 right-1 w-5 h-5 bg-[#462E25]/90 text-white rounded-full text-[10px] font-black flex items-center justify-center hover:bg-red-600 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ))}

                    {newImages.map((item, idx) => (
                      <div
                        key={item.previewUrl}
                        className="relative w-20 h-20 rounded-xl overflow-hidden border-2 border-emerald-500/60 bg-[#FFFDFB] shadow-sm"
                      >
                        <img
                          src={item.previewUrl}
                          alt="New preview"
                          className="w-full h-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveNewImage(idx)}
                          aria-label="Remove selected photo"
                          className="absolute top-1 right-1 w-5 h-5 bg-[#462E25]/90 text-white rounded-full text-[10px] font-black flex items-center justify-center hover:bg-red-600 cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ))}

                    {totalImagesCount < MAX_IMAGES && (
                      <label className="w-20 h-20 rounded-xl border-2 border-dashed border-[#2B5CA8]/35 hover:border-[#1B4B9C] bg-[#FFFDFB] hover:bg-[#E5EFFA]/50 flex flex-col items-center justify-center text-[#2B5CA8] cursor-pointer transition-colors">
                        <span className="text-lg">📷</span>
                        <span className="text-[9px] font-black uppercase mt-0.5">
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
                    <label className="text-[10px] font-black uppercase tracking-[0.2em] text-[#462E25]/75">
                      Add Short Video (Max {MAX_VIDEO_SECONDS}s)
                    </label>
                    <span className="text-[10px] font-semibold text-[#462E25]/55">
                      MP4/WEBM • ≤{MAX_VIDEO_MB}MB
                    </span>
                  </div>

                  {newVideo || existingVideo ? (
                    <div className="relative rounded-2xl overflow-hidden border border-[#2B5CA8]/30 bg-[#FFFDFB] p-2.5 shadow-sm">
                      <video
                        src={newVideo ? newVideo.previewUrl : existingVideo.url}
                        controls
                        className="w-full max-h-36 rounded-xl object-contain bg-[#0F2752]"
                      />
                      <div className="flex items-center justify-between mt-2 px-1">
                        <span className="text-[10px] font-mono font-bold text-[#1B4B9C]">
                          {newVideo
                            ? `New Clip (${newVideo.duration}s)`
                            : `Saved Clip (${existingVideo.duration || "≤15"}s)`}
                        </span>
                        <button
                          type="button"
                          onClick={handleRemoveVideo}
                          className="text-[10px] font-black uppercase tracking-wider text-red-600 hover:text-red-700 cursor-pointer"
                        >
                          Remove Video ✕
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="flex items-center justify-center gap-3 h-20 rounded-2xl border-2 border-dashed border-[#2B5CA8]/35 hover:border-[#1B4B9C] bg-[#FFFDFB] hover:bg-[#E5EFFA]/50 text-[#462E25] cursor-pointer transition-colors px-4">
                      <span className="text-xl">🎬</span>
                      <div className="text-left">
                        <p className="text-[10px] font-black uppercase tracking-widest text-[#1B4B9C]">
                          Upload 10–15s Clip
                        </p>
                        <p className="text-[10px] font-medium text-[#462E25]/60">
                          Show unboxing or mirror resin shine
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
                <div className="bg-[#FFFDFB] border border-[#2B5CA8]/25 rounded-2xl p-4 space-y-2.5 shadow-sm">
                  <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-widest">
                    <span className="text-[#1B4B9C]">
                      {uploadProgress < 100
                        ? "Uploading Photos & Video..."
                        : "Optimizing & Saving to Vault..."}
                    </span>
                    <span className="text-[#462E25] font-mono">
                      {uploadProgress < 100
                        ? `${uploadProgress}%`
                        : "Almost Done"}
                    </span>
                  </div>

                  <div className="w-full h-2.5 bg-[#DCE9FA] rounded-full overflow-hidden">
                    <div
                      className={`h-full bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25] rounded-full transition-all duration-300 ${
                        uploadProgress === 100 ? "animate-pulse" : ""
                      }`}
                      style={{ width: `${uploadProgress}%` }}
                    />
                  </div>

                  <p className="text-[10px] font-semibold text-[#462E25]/60">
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
                  className="px-5 py-3 bg-[#FFFDFB] border border-[#462E25]/15 text-[#462E25] text-xs font-extrabold uppercase tracking-widest rounded-full hover:bg-[#E5EFFA] cursor-pointer disabled:opacity-50 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="btn-sheen relative overflow-hidden px-8 py-3 bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-[0.18em] rounded-full disabled:opacity-50 transition-all shadow-[0_14px_28px_-10px_rgba(16,32,68,0.5)] cursor-pointer"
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

        {/* REVIEWS LIST */}
        {loading ? (
          <div className="flex flex-col justify-center items-center py-12 gap-3">
            <div className="w-9 h-9 border-4 border-[#DCE9FA] border-t-[#1B4B9C] rounded-full animate-spin" />
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-[#462E25]/60">
              Loading Collector Impressions...
            </p>
          </div>
        ) : reviews.length === 0 ? (
          <div className="text-center py-14 px-6 bg-[#F4F8FD] rounded-[24px] border-2 border-dashed border-[#2B5CA8]/25">
            <p className="text-2xl mb-2">✦</p>
            <p className="text-sm font-extrabold text-[#462E25]">
              No collectors have reviewed this artifact yet.
            </p>
            <p className="text-[#2B5CA8] text-[11px] font-black uppercase tracking-[0.2em] mt-1.5">
              Be the first to share your studio unboxing
            </p>
          </div>
        ) : filteredReviews.length === 0 ? (
          <div className="text-center py-12 px-6 bg-[#F4F8FD] rounded-[24px] border border-[#2B5CA8]/20">
            <p className="text-xs font-extrabold uppercase tracking-widest text-[#462E25]/70">
              No reviews match this filter yet.
            </p>
            <button
              type="button"
              onClick={() => setActiveFilter("ALL")}
              className="mt-4 px-5 py-2 rounded-full bg-[#462E25] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-widest cursor-pointer"
            >
              Show All Reviews
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {filteredReviews.map((rev) => {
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
              const safeImages = Array.isArray(rev.images)
                ? rev.images.filter((img) => isSafeMediaUrl(img?.url))
                : [];
              const safeVideoUrl = isSafeMediaUrl(rev.video?.url)
                ? rev.video.url
                : "";

              return (
                <article
                  key={rev._id}
                  className="bg-[#F4F8FD]/90 hover:bg-[#FFFDFB] p-5 sm:p-6 rounded-[24px] border border-[#2B5CA8]/18 hover:border-[#2B5CA8]/40 shadow-sm hover:shadow-[0_18px_36px_-14px_rgba(16,42,92,0.28)] transition-all duration-300 flex flex-col justify-between gap-4"
                >
                  <div>
                    {/* Top Row: Avatar, Name, Date & Stars */}
                    <div className="flex justify-between items-start mb-4 gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#1B4B9C] to-[#508AD9] text-[#FFFDFB] text-xs font-black flex items-center justify-center shrink-0 shadow-sm">
                          {getInitials(reviewerName)}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="text-[#462E25] text-sm font-black tracking-tight capitalize truncate">
                              {reviewerName}
                            </h4>
                            <span className="px-2 py-0.5 text-[9px] font-black uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full shrink-0">
                              ✓ Verified Buyer
                            </span>
                          </div>
                          <p className="text-[10px] font-bold text-[#462E25]/55 font-mono mt-0.5">
                            {formatReviewDate(rev.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 pt-0.5">
                        <ReadOnlyStars value={rev.rating} sizeClass="w-3.5 h-3.5" />
                      </div>
                    </div>

                    {/* Comment */}
                    <p className="text-[#462E25]/85 text-xs sm:text-sm leading-relaxed font-medium">
                      &ldquo;{rev.comment}&rdquo;
                    </p>

                    {/* Review Photos */}
                    {safeImages.length > 0 && (
                      <div className="flex flex-wrap gap-2.5 mt-4">
                        {safeImages.map((img) => (
                          <button
                            key={img.publicId || img.url}
                            type="button"
                            onClick={() => setLightboxImage(img.url)}
                            aria-label="Inspect review photo"
                            className="w-16 h-16 rounded-xl overflow-hidden border-2 border-white shadow-sm hover:border-[#2B5CA8] transition-all cursor-pointer bg-[#E5EFFA]"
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
                    {safeVideoUrl && (
                      <div className="mt-4 rounded-2xl overflow-hidden border border-[#2B5CA8]/20 bg-[#0F2752] shadow-sm">
                        <video
                          src={safeVideoUrl}
                          poster={getVideoPoster(safeVideoUrl)}
                          controls
                          preload="none"
                          playsInline
                          className="w-full max-h-56 object-contain bg-[#0F2752]"
                        />
                      </div>
                    )}

                    {/* OFFICIAL STUDIO REPLY DISPLAY (Visible to Everyone) */}
                    {rev.adminReply?.comment && replyingReviewId !== rev._id && (
                      <div className="mt-4 bg-[#FFFDFB] border border-[#2B5CA8]/22 border-l-4 border-l-[#1B4B9C] rounded-2xl p-4 space-y-1.5 shadow-sm">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-black uppercase tracking-[0.18em] text-[#1B4B9C]">
                              ✦ LuxeResin Studio
                            </span>
                            <span className="px-2 py-0.5 text-[8px] font-black uppercase tracking-wider bg-[#E5EFFA] text-[#1B4B9C] rounded-full">
                              Official Reply
                            </span>
                          </div>
                          {rev.adminReply.repliedAt && (
                            <span className="text-[9px] font-bold text-[#462E25]/50 font-mono">
                              {formatReviewDate(rev.adminReply.repliedAt)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-medium text-[#462E25]/85 leading-relaxed">
                          {rev.adminReply.comment}
                        </p>

                        {isAdmin && (
                          <div className="flex items-center justify-end gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() => handleOpenReplyBox(rev)}
                              className="text-[10px] font-black uppercase tracking-wider text-[#2B5CA8] hover:text-[#462E25] cursor-pointer"
                            >
                              Edit Reply
                            </button>
                            <button
                              type="button"
                              disabled={deletingReplyId === rev._id}
                              onClick={() => handleDeleteReply(rev._id)}
                              className="text-[10px] font-black uppercase tracking-wider text-red-600 hover:text-red-700 cursor-pointer disabled:opacity-50"
                            >
                              {deletingReplyId === rev._id
                                ? "Removing..."
                                : "Remove Reply"}
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* INLINE ADMIN REPLY FORM */}
                    {isAdmin && replyingReviewId === rev._id && (
                      <form
                        onSubmit={(e) => handleSubmitReply(e, rev._id)}
                        className="mt-4 bg-[#FFFDFB] border border-[#2B5CA8]/30 rounded-2xl p-4 space-y-3 shadow-sm"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase tracking-[0.18em] text-[#1B4B9C]">
                            ✦ Official Studio Response
                          </span>
                          <span className="text-[10px] font-bold text-[#462E25]/55 font-mono">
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
                          className="w-full px-3.5 py-2.5 bg-[#F4F8FD] border border-[#462E25]/15 focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 rounded-xl text-xs font-medium text-[#462E25] placeholder-[#462E25]/40 outline-none resize-none"
                        />

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={submittingReply}
                            onClick={() => {
                              setReplyingReviewId(null);
                              setReplyText("");
                            }}
                            className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-[#462E25] bg-[#E5EFFA] rounded-full hover:bg-[#DCE9FA] cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={submittingReply}
                            className="px-4 py-1.5 text-[10px] font-extrabold uppercase tracking-wider bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] rounded-full cursor-pointer disabled:opacity-50"
                          >
                            {submittingReply ? "Saving..." : "Post Reply"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>

                  {/* Owner / Admin Actions */}
                  {(isOwner || canDelete || isAdmin) && (
                    <div className="pt-3 border-t border-[#462E25]/10 flex items-center justify-end gap-2.5 flex-wrap">
                      {isAdmin &&
                        !rev.adminReply?.comment &&
                        replyingReviewId !== rev._id && (
                          <button
                            type="button"
                            onClick={() => handleOpenReplyBox(rev)}
                            className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-[#1B4B9C] bg-[#E5EFFA] hover:bg-[#1B4B9C] hover:text-[#FFFDFB] border border-[#2B5CA8]/25 rounded-full cursor-pointer transition-colors"
                          >
                            ✦ Studio Reply
                          </button>
                        )}
                      {isOwner && (
                        <button
                          type="button"
                          onClick={() => handleOpenNewOrEdit(rev)}
                          className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-[#462E25] bg-[#FFFDFB] hover:bg-[#462E25] hover:text-[#F7ECE6] border border-[#462E25]/20 rounded-full cursor-pointer transition-colors"
                        >
                          Edit
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setReviewToDelete(rev)}
                          className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-red-600 bg-red-50 hover:bg-red-600 hover:text-white border border-red-200 rounded-full cursor-pointer transition-colors"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* VERIFIED COLLECTOR ELIGIBILITY POPUP */}
      {eligibilityModal && (
        <div
          onClick={() => setEligibilityModal(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Review eligibility notice"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-[#0F2752]/75 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative overflow-hidden bg-[#FFFDFB] border border-white rounded-[28px] max-w-md w-full p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)]"
          >
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#1B4B9C] via-[#508AD9] to-[#462E25]" />

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#E5EFFA] border border-[#2B5CA8]/20 mb-3">
              <span className="w-2 h-2 rounded-full bg-[#1B4B9C]" />
              <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#1B4B9C]">
                {eligibilityModal.type === "LOGIN_REQUIRED"
                  ? "Collector Access"
                  : eligibilityModal.type === "ORDER_IN_TRANSIT"
                  ? `Order ${eligibilityModal.activeOrderStatus || "In Progress"}`
                  : "Verified Collectors Only"}
              </span>
            </div>

            <h4 className="text-xl font-black text-[#462E25] tracking-tight">
              {eligibilityModal.type === "LOGIN_REQUIRED"
                ? "Sign in to pen a review"
                : eligibilityModal.type === "ORDER_IN_TRANSIT"
                ? "Almost ready for your review!"
                : "Available after order delivery"}
            </h4>

            <p className="text-xs sm:text-sm font-medium text-[#462E25]/75 mt-2.5 leading-relaxed">
              {eligibilityModal.type === "LOGIN_REQUIRED"
                ? "Please sign in to your LuxeResin Art account so we can verify your delivered order before publishing your impression."
                : eligibilityModal.type === "ORDER_IN_TRANSIT"
                ? `Your handcrafted artifact is currently ${String(
                    eligibilityModal.activeOrderStatus || "being prepared"
                  ).toLowerCase()}. Once it is delivered, you can share your star rating, photos, and unboxing clip.`
                : "To keep every LuxeResin Art review 100% authentic, only collectors whose order for this artifact has been delivered can post a review."}
            </p>

            <div className="flex flex-wrap justify-end gap-2.5 mt-6 pt-4 border-t border-[#462E25]/10">
              <button
                type="button"
                onClick={() => setEligibilityModal(null)}
                className="px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider bg-[#E5EFFA] hover:bg-[#DCE9FA] text-[#462E25] rounded-full cursor-pointer transition-colors"
              >
                Got It
              </button>

              {eligibilityModal.type === "LOGIN_REQUIRED" ? (
                <Link
                  to="/login"
                  onClick={() => setEligibilityModal(null)}
                  className="px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] rounded-full shadow-sm transition-colors"
                >
                  Sign In →
                </Link>
              ) : (
                <Link
                  to="/my-orders"
                  onClick={() => setEligibilityModal(null)}
                  className="px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider bg-[#462E25] hover:bg-[#35221B] text-[#F7ECE6] rounded-full shadow-sm transition-colors"
                >
                  Track My Orders →
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {reviewToDelete && (
        <div
          onClick={() => !deletingId && setReviewToDelete(null)}
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[75] flex items-center justify-center bg-[#0F2752]/75 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative overflow-hidden bg-[#FFFDFB] border border-white rounded-[28px] max-w-md w-full p-6 sm:p-7 text-[#462E25] shadow-[0_32px_80px_-15px_rgba(12,35,82,0.68)]"
          >
            <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-red-500 via-rose-500 to-[#462E25]" />
            <p className="text-[10px] font-black text-red-600 uppercase tracking-[0.24em]">
              Delete Review
            </p>
            <h4 className="text-xl font-black mt-1 text-[#462E25]">
              Remove this review permanently?
            </h4>
            <p className="text-xs font-medium text-[#462E25]/75 mt-2 leading-relaxed">
              Is review ke saath upload ki gayi saari photos aur video bhi
              permanently delete ho jayengi.
            </p>
            <div className="flex justify-end gap-2.5 mt-6 pt-4 border-t border-[#462E25]/10">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setReviewToDelete(null)}
                className="px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider bg-[#E5EFFA] hover:bg-[#DCE9FA] text-[#462E25] rounded-full cursor-pointer transition-colors disabled:opacity-45"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
                className="px-5 py-2.5 text-xs font-extrabold uppercase tracking-wider bg-red-600 hover:bg-red-700 text-white rounded-full shadow-sm cursor-pointer disabled:opacity-50 transition-colors"
              >
                {deletingId ? "Deleting..." : "Yes, Delete"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FULLSCREEN REVIEW IMAGE LIGHTBOX */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Review photo fullscreen preview"
          className="fixed inset-0 z-[80] bg-[#0B1E42]/88 backdrop-blur-lg flex items-center justify-center p-4 sm:p-8"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl w-full bg-[#FFFDFB] border-2 border-white rounded-[26px] p-3 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              aria-label="Close photo preview"
              className="absolute top-4 right-4 z-10 w-9 h-9 bg-[#FFFDFB]/95 hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] border border-[#462E25]/15 rounded-full font-black text-xs flex items-center justify-center shadow-md transition-colors cursor-pointer"
            >
              ✕
            </button>
            <img
              src={lightboxImage}
              alt="Full review"
              className="w-full max-h-[80vh] object-contain rounded-[18px] bg-[#F4F8FD]"
            />
          </div>
        </div>
      )}
    </section>
  );
};

export default ProductReviews;