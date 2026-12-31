import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
    fetchBespokeConfig,
    fetchMyCustomRequests,
    submitCustomRequest,
} from '../features/customArt/customArtSlice';
import toast from 'react-hot-toast';

const MAX_FILE_SIZE_MB = 5;
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const CUSTOM_SIZE_VALUE = '__CUSTOM_SIZE__';

const DEFAULT_CUSTOM_SIZE_PRICING = {
    enabled: true,
    ratePerSqInch: 18,
    minWidthInches: 6,
    maxWidthInches: 48,
    minHeightInches: 6,
    maxHeightInches: 48,
    minCustomSizePrice: 1499,
};

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const createIdempotencyKey = () => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return `bespoke_${crypto.randomUUID()}`;
    }
    return `bespoke_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
};

const formatDateInput = (dateObj) => {
    const year = dateObj.getFullYear();
    const month = String(dateObj.getMonth() + 1).padStart(2, '0');
    const day = String(dateObj.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

// SCULPTED 3D CLOUD PUFF CLUSTER (Home.jsx Unified Theme)
const CloudCluster = ({ className = '', scale = 1 }) => (
    <div
        className={`relative pointer-events-none ${className}`}
        style={{ transform: `scale(${scale})` }}
    >
        <div className="w-64 h-16 rounded-full bg-white/35 blur-[18px]" />
        <div className="absolute -top-7 left-10 w-36 h-20 rounded-full bg-white/45 blur-[16px]" />
        <div className="absolute -top-10 left-24 w-32 h-24 rounded-full bg-[#FFFDFB]/48 blur-[18px]" />
        <div className="absolute -top-4 right-8 w-28 h-16 rounded-full bg-[#E8F2FF]/38 blur-[16px]" />
        <div className="absolute top-5 left-6 w-52 h-10 rounded-full bg-[#1C468C]/25 blur-[18px]" />
    </div>
);

const CustomArtRequest = () => {
    const navigate = useNavigate();
    const dispatch = useDispatch();

    const { config, configLoading, configError, submitting, myMeta } = useSelector(
        (state) => state.customArt
    );
    const { isAuthenticated } = useSelector((state) => state.auth);

    // Synchronous anti-double-submit & idempotency refs
    const submitLockRef = useRef(false);
    const idempotencyKeyRef = useRef(createIdempotencyKey());

    const [image, setImage] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [showFullPreview, setShowFullPreview] = useState(false);
    const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);

    const [formData, setFormData] = useState({
        theme: '',
        shape: '',
        sizeSelection: '',
        widthInches: '12',
        heightInches: '18',
        customText: '',
        textTone: 'GOLD',
        selectedAddons: [],
        neededByDate: '',
        description: '',
        noRefundPolicyAccepted: false,
    });

    const themes = useMemo(() => config?.themes || [], [config]);
    const shapes = useMemo(() => config?.shapes || [], [config]);
    const sizes = useMemo(() => config?.sizes || [], [config]);
    const addons = useMemo(() => config?.addons || [], [config]);
    const customSizePricing = useMemo(
        () => config?.customSizePricing || DEFAULT_CUSTOM_SIZE_PRICING,
        [config]
    );

    const minDateStr = useMemo(() => formatDateInput(new Date()), []);
    const maxDateStr = useMemo(() => {
        const dt = new Date();
        dt.setFullYear(dt.getFullYear() + 1);
        return formatDateInput(dt);
    }, []);

    // Load live studio config on mount
    useEffect(() => {
        dispatch(fetchBespokeConfig());
    }, [dispatch]);

    // Load authenticated user's active unpaid slots upfront (anti-frustration quota UX)
    useEffect(() => {
        if (isAuthenticated) {
            dispatch(fetchMyCustomRequests());
        }
    }, [dispatch, isAuthenticated]);

    // Blob URL memory-leak cleanup
    useEffect(() => {
        return () => {
            if (previewUrl) {
                URL.revokeObjectURL(previewUrl);
            }
        };
    }, [previewUrl]);

    // Derived active selections (Zero setState-in-effect, zero cascading renders)
    const effectiveTheme = useMemo(() => {
        if (formData.theme && themes.some((t) => t.value === formData.theme)) {
            return formData.theme;
        }
        return themes[0]?.value || '';
    }, [formData.theme, themes]);

    const effectiveShape = useMemo(() => {
        if (formData.shape && shapes.some((s) => s.value === formData.shape)) {
            return formData.shape;
        }
        return shapes[0]?.value || '';
    }, [formData.shape, shapes]);

    const effectiveSizeSelection = useMemo(() => {
        if (formData.sizeSelection === CUSTOM_SIZE_VALUE && customSizePricing.enabled) {
            return CUSTOM_SIZE_VALUE;
        }
        if (formData.sizeSelection && sizes.some((s) => s.label === formData.sizeSelection)) {
            return formData.sizeSelection;
        }
        return sizes[0]?.label || (customSizePricing.enabled ? CUSTOM_SIZE_VALUE : '');
    }, [formData.sizeSelection, sizes, customSizePricing.enabled]);

    const isCustomSize = effectiveSizeSelection === CUSTOM_SIZE_VALUE;
    const activeUnpaidCount = Number(myMeta?.activeUnpaidCount || 0);
    const maxUnpaidAllowed = Number(
        config?.maxActiveUnpaidRequests || myMeta?.maxActiveUnpaidRequests || 2
    );
    const isQuotaReached = isAuthenticated && activeUnpaidCount >= maxUnpaidAllowed;

    const selectedThemeObj = useMemo(
        () => themes.find((t) => t.value === effectiveTheme) || null,
        [themes, effectiveTheme]
    );
    const selectedShapeObj = useMemo(
        () => shapes.find((s) => s.value === effectiveShape) || null,
        [shapes, effectiveShape]
    );
    const selectedSizeObj = useMemo(
        () => (isCustomSize ? null : sizes.find((s) => s.label === effectiveSizeSelection) || null),
        [sizes, effectiveSizeSelection, isCustomSize]
    );

    // 100% Dynamic Live Price Breakdown (Mirrors Backend Formula Exactly)
    const pricing = useMemo(() => {
        const themeBasePrice = Number(selectedThemeObj?.basePrice || 0);
        const shapeExtraPrice = Number(selectedShapeObj?.extraPrice || 0);

        let sizePrice = 0;
        let widthNum = Number(selectedSizeObj?.widthInches || 12);
        let heightNum = Number(selectedSizeObj?.heightInches || 12);
        let customDimensionsValid = true;

        if (isCustomSize) {
            const w = Number(formData.widthInches);
            const h = Number(formData.heightInches);
            const minW = Number(customSizePricing.minWidthInches || 6);
            const maxW = Number(customSizePricing.maxWidthInches || 48);
            const minH = Number(customSizePricing.minHeightInches || 6);
            const maxH = Number(customSizePricing.maxHeightInches || 48);

            if (
                !Number.isFinite(w) ||
                !Number.isFinite(h) ||
                w < minW ||
                w > maxW ||
                h < minH ||
                h > maxH
            ) {
                customDimensionsValid = false;
                widthNum = 12;
                heightNum = 12;
                sizePrice = Number(customSizePricing.minCustomSizePrice || 1499);
            } else {
                widthNum = Number(w.toFixed(1));
                heightNum = Number(h.toFixed(1));
                const rawAreaPrice = Math.round(
                    widthNum * heightNum * Number(customSizePricing.ratePerSqInch || 18)
                );
                sizePrice = Math.max(Number(customSizePricing.minCustomSizePrice || 1499), rawAreaPrice);
            }
        } else if (selectedSizeObj) {
            sizePrice = Number(selectedSizeObj.price || 0);
        }

        const addonMap = new Map(addons.map((a) => [a.name, Number(a.price || 0)]));
        const addonsTotal = formData.selectedAddons.reduce(
            (sum, name) => sum + (addonMap.get(name) || 0),
            0
        );

        const total = Math.round(themeBasePrice + shapeExtraPrice + sizePrice + addonsTotal);

        return {
            themeBasePrice,
            shapeExtraPrice,
            sizePrice,
            addonsTotal,
            total,
            widthNum,
            heightNum,
            areaSqIn: Math.round(widthNum * heightNum),
            customDimensionsValid,
        };
    }, [
        selectedThemeObj,
        selectedShapeObj,
        selectedSizeObj,
        isCustomSize,
        formData.widthInches,
        formData.heightInches,
        formData.selectedAddons,
        addons,
        customSizePricing,
    ]);

    const handleFieldChange = (e) => {
        const { name, value, type, checked } = e.target;
        if (name === 'customText' && value.length > 40) return;
        if (name === 'description' && value.length > 1500) return;

        idempotencyKeyRef.current = createIdempotencyKey();

        setFormData((prev) => ({
            ...prev,
            [name]: type === 'checkbox' ? checked : value,
        }));
    };

    const toggleAddon = (addonName) => {
        idempotencyKeyRef.current = createIdempotencyKey();
        setFormData((prev) => {
            const exists = prev.selectedAddons.includes(addonName);
            return {
                ...prev,
                selectedAddons: exists
                    ? prev.selectedAddons.filter((a) => a !== addonName)
                    : [...prev.selectedAddons, addonName],
            };
        });
    };

    const processSelectedFile = (file) => {
        if (!file) return;

        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
            toast.error('Please upload a genuine JPG, PNG, or WEBP image file.');
            return;
        }

        if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
            toast.error(`Image size must be under ${MAX_FILE_SIZE_MB}MB.`);
            return;
        }

        idempotencyKeyRef.current = createIdempotencyKey();
        setImage(file);
        setPreviewUrl(URL.createObjectURL(file));
    };

    const handleImageChange = (e) => {
        const file = e.target.files?.[0];
        processSelectedFile(file);
        e.target.value = '';
    };

    const handleDrop = (e) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        processSelectedFile(file);
    };

    const handleRemoveImage = () => {
        setImage(null);
        setPreviewUrl(null);
        setShowFullPreview(false);
        setShowRemoveConfirm(false);
        idempotencyKeyRef.current = createIdempotencyKey();
        toast.success('Reference photo removed.');
    };

    // Smart Live 3D Mold Geometry (Round, Square, Rectangle, Heart, Arch + Dynamic Width x Height Ratio)
    const moldVisual = useMemo(() => {
        const shapeKey = String(effectiveShape || '').toLowerCase();
        const clampedRatio = Math.min(1.65, Math.max(0.62, pricing.widthNum / pricing.heightNum));

        switch (shapeKey) {
            case 'round':
                return { className: 'rounded-full aspect-square', style: {} };
            case 'square':
                return { className: 'rounded-2xl aspect-square', style: {} };
            case 'rectangle':
                return {
                    className: 'rounded-2xl',
                    style: {
                        aspectRatio:
                            pricing.widthNum === pricing.heightNum ? '4 / 3' : `${clampedRatio}`,
                    },
                };
            case 'arch':
                return {
                    className: 'rounded-t-[999px] rounded-b-2xl',
                    style: {
                        aspectRatio:
                            pricing.widthNum === pricing.heightNum ? '4 / 5' : `${clampedRatio}`,
                    },
                };
            case 'heart':
                return {
                    className:
                        'aspect-square [clip-path:polygon(50%_92%,18%_66%,6%_48%,4%_32%,10%_18%,22%_10%,36%_10%,46%_18%,50%_26%,54%_18%,64%_10%,78%_10%,90%_18%,96%_32%,94%_48%,82%_66%)]',
                    style: {},
                };
            default:
                return {
                    className: 'rounded-2xl',
                    style: { aspectRatio: `${clampedRatio}` },
                };
        }
    }, [effectiveShape, pricing.widthNum, pricing.heightNum]);

    const liveDimensionTag = isCustomSize
        ? `${pricing.widthNum}" × ${pricing.heightNum}" (Custom)`
        : selectedSizeObj
          ? `${selectedSizeObj.widthInches}" × ${selectedSizeObj.heightInches}"`
          : 'Select Size';

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitLockRef.current || submitting) return;

        if (!isAuthenticated) {
            toast.error('Please login to submit your bespoke art commission.');
            navigate('/login');
            return;
        }

        if (isQuotaReached) {
            toast.error(
                `You already have ${activeUnpaidCount} unpaid bespoke request(s). Complete payment or withdraw one in My Orders first.`
            );
            return;
        }

        if (!config || !effectiveTheme || !effectiveShape || !effectiveSizeSelection) {
            toast.error('Please select theme, mold shape, and dimensions.');
            return;
        }

        if (isCustomSize && !pricing.customDimensionsValid) {
            toast.error(
                `Custom Width must be ${customSizePricing.minWidthInches}"–${customSizePricing.maxWidthInches}" and Height ${customSizePricing.minHeightInches}"–${customSizePricing.maxHeightInches}".`
            );
            return;
        }

        if (!image) {
            toast.error('Please upload a reference photo!');
            return;
        }

        const cleanDescription = formData.description.trim();
        if (cleanDescription.length < 10) {
            toast.error('Please add at least 10 characters of instructions for our studio artists.');
            return;
        }

        if (!formData.noRefundPolicyAccepted) {
            toast.error('Please accept the Bespoke Non-Cancellable & Non-Refundable Policy.');
            return;
        }

        submitLockRef.current = true;

        const data = new FormData();
        data.append('theme', effectiveTheme);
        data.append('shape', effectiveShape);
        data.append('isCustomSize', String(isCustomSize));
        if (isCustomSize) {
            data.append('widthInches', String(pricing.widthNum));
            data.append('heightInches', String(pricing.heightNum));
            data.append('dimensions', `${pricing.widthNum}x${pricing.heightNum} Inches (Custom)`);
        } else {
            data.append('sizeLabel', effectiveSizeSelection);
            data.append('dimensions', effectiveSizeSelection);
        }
        data.append('customText', formData.customText.trim());
        data.append('textTone', formData.textTone);
        data.append('selectedAddons', JSON.stringify(formData.selectedAddons));
        if (formData.neededByDate) {
            data.append('neededByDate', formData.neededByDate);
        }
        data.append('description', cleanDescription);
        data.append('noRefundPolicyAccepted', 'true');
        data.append('idempotencyKey', idempotencyKeyRef.current);
        data.append('image', image);

        try {
            await dispatch(submitCustomRequest(data)).unwrap();
            idempotencyKeyRef.current = createIdempotencyKey();
            toast.success('Your vision has been transmitted to our studio! 💎');
            navigate('/my-orders', { state: { tab: 'BESPOKE' } });
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to submit request.'));
        } finally {
            submitLockRef.current = false;
        }
    };

    return (
        <div className="relative min-h-screen py-12 md:py-20 bg-[#2C64BC] text-[#462E25] selection:bg-[#FFFDFB]/35 selection:text-[#1B4B9C] overflow-x-clip">
            <style>{`
                @keyframes cloudGlideLeft {
                    0% { transform: translate3d(0%, 0, 0); }
                    100% { transform: translate3d(-50%, 0, 0); }
                }
                @keyframes cloudGlideRight {
                    0% { transform: translate3d(-50%, 0, 0); }
                    100% { transform: translate3d(0%, 0, 0); }
                }
                @keyframes sheenSweep {
                    0% { transform: translateX(-140%) skewX(-20deg); }
                    100% { transform: translateX(240%) skewX(-20deg); }
                }
                @keyframes letterPop3D {
                    0% { opacity: 0; transform: translateY(24px) rotateX(-55deg) scale(0.92); }
                    100% { opacity: 1; transform: translateY(0) rotateX(0deg) scale(1); }
                }
                .letter-3d-pop {
                    display: inline-block;
                    opacity: 0;
                    animation: letterPop3D 0.65s cubic-bezier(0.22, 1, 0.36, 1) forwards;
                }
                .animate-cloud-band-slow { animation: cloudGlideLeft 52s linear infinite; }
                .animate-cloud-band-mid { animation: cloudGlideRight 38s linear infinite; }
                .animate-cloud-band-fast { animation: cloudGlideLeft 28s linear infinite; }

                .text-3d-sky {
                    color: #FFFDFB;
                    text-shadow:
                        0 1px 0 #DCE9FA,
                        0 2px 0 #A8C6F0,
                        0 3px 0 #6D9BDF,
                        0 4px 0 #3767B4,
                        0 5px 0 #214789,
                        0 14px 28px rgba(10, 29, 68, 0.62);
                }
                .text-3d-sky-accent {
                    color: #F7ECE6;
                    text-shadow:
                        0 1px 0 #E7D2C6,
                        0 2px 0 #C59F8B,
                        0 3px 0 #8F644F,
                        0 4px 0 #5C3D30,
                        0 12px 24px rgba(24, 18, 36, 0.58);
                }
                .btn-sheen::after {
                    content: "";
                    position: absolute;
                    inset: 0;
                    width: 45%;
                    background: linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent);
                    transform: translateX(-140%) skewX(-20deg);
                }
                .btn-sheen:hover::after {
                    animation: sheenSweep 0.85s ease-out;
                }
            `}</style>

            {/* UNIFIED SKY BLUE & FLOWING CLOUDS BACKDROP */}
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-gradient-to-b from-[#1B4B9C] via-[#346DC3] via-50% to-[#508AD9]"
            >
                <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-[780px] h-[340px] rounded-full bg-[#B9D8FF]/28 blur-[120px]" />

                <div className="absolute inset-x-0 top-[2%] h-52 flex w-[200%] will-change-transform animate-cloud-band-slow">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-6 left-[5%]" scale={1.15} />
                            <CloudCluster className="absolute top-20 left-[38%]" scale={0.85} />
                            <CloudCluster className="absolute top-6 left-[72%]" scale={1.1} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 top-[28%] h-52 flex w-[200%] will-change-transform animate-cloud-band-mid">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-12 left-[14%]" scale={1.2} />
                            <CloudCluster className="absolute top-4 left-[54%]" scale={0.95} />
                            <CloudCluster className="absolute top-16 left-[84%]" scale={1.05} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 top-[58%] h-56 flex w-[200%] will-change-transform animate-cloud-band-fast">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-10 left-[8%]" scale={1.2} />
                            <CloudCluster className="absolute top-22 left-[46%]" scale={0.95} />
                            <CloudCluster className="absolute top-8 left-[78%]" scale={1.15} />
                        </div>
                    ))}
                </div>

                <div className="absolute inset-x-0 bottom-[3%] h-48 flex w-[200%] will-change-transform animate-cloud-band-slow">
                    {[0, 1].map((panel) => (
                        <div key={panel} className="relative w-1/2 h-full shrink-0">
                            <CloudCluster className="absolute top-10 left-[6%]" scale={1.25} />
                            <CloudCluster className="absolute top-6 left-[44%]" scale={1.05} />
                            <CloudCluster className="absolute top-14 left-[76%]" scale={1.2} />
                        </div>
                    ))}
                </div>
            </div>

            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
                {/* HEADER */}
                <div className="text-center max-w-3xl mx-auto mb-12">
                    <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-[#FFFDFB]/92 border border-white backdrop-blur-xl shadow-[0_12px_28px_-10px_rgba(16,42,92,0.45)] mb-5">
                        <span className="relative flex h-2.5 w-2.5">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#356EC4] opacity-75" />
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#356EC4]" />
                        </span>
                        <span className="text-[11px] font-extrabold text-[#462E25] uppercase tracking-[0.26em]">
                            LuxeResin Bespoke Atelier
                        </span>
                    </div>

                    <h1
                        aria-label="Design Your Masterpiece"
                        className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.12] mb-4"
                        style={{ perspective: '900px' }}
                    >
                        <span
                            aria-hidden="true"
                            className="inline-flex flex-wrap justify-center gap-x-[0.28em]"
                        >
                            {[
                                { word: 'Design', cls: 'text-3d-sky', offset: 0 },
                                { word: 'Your', cls: 'text-3d-sky', offset: 7 },
                                { word: 'Masterpiece', cls: 'text-3d-sky-accent', offset: 12 },
                            ].map(({ word, cls, offset }) => (
                                <span key={word} className="inline-block whitespace-nowrap">
                                    {word.split('').map((char, idx) => (
                                        <span
                                            key={`${word}-${idx}`}
                                            className={`letter-3d-pop ${cls}`}
                                            style={{ animationDelay: `${(offset + idx) * 55}ms` }}
                                        >
                                            {char}
                                        </span>
                                    ))}
                                </span>
                            ))}
                        </span>
                    </h1>

                    <p className="text-xs sm:text-sm font-bold text-[#FFFDFB] uppercase tracking-[0.18em] drop-shadow-[0_2px_12px_rgba(12,35,82,0.72)]">
                        Preserve wedding varmalas, love stories, birthdays &amp; luxury keepsakes in museum-grade resin
                    </p>
                </div>

                {/* HOW BESPOKE WORKS */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-10">
                    {[
                        {
                            step: '01',
                            title: 'Configure & Upload',
                            desc: 'Pick theme, shape, exact Width × Height size & upload your reference photo.',
                        },
                        {
                            step: '02',
                            title: 'Studio Verification',
                            desc: 'Our artists inspect your reference and approve your verified final quote.',
                        },
                        {
                            step: '03',
                            title: 'Apply Coupon & Pay Full',
                            desc: 'Unlock eligible promo offers, pay 100% prepaid via Razorpay or LuxeResin Pay & track WIP live.',
                        },
                    ].map((item) => (
                        <div
                            key={item.step}
                            className="bg-[#FFFDFB]/90 backdrop-blur-xl p-5 rounded-2xl border border-white shadow-[0_18px_40px_-14px_rgba(16,42,92,0.42)] hover:-translate-y-0.5 transition-all duration-300 flex items-start gap-4"
                        >
                            <span className="text-xs font-black text-[#F7ECE6] bg-[#462E25] px-2.5 py-1.5 rounded-lg font-mono shadow-sm shrink-0">
                                {item.step}
                            </span>
                            <div>
                                <h3 className="text-xs font-black uppercase tracking-widest text-[#462E25]">
                                    {item.title}
                                </h3>
                                <p className="text-xs font-medium text-[#462E25]/75 mt-1 leading-relaxed">
                                    {item.desc}
                                </p>
                            </div>
                        </div>
                    ))}
                </div>

                {/* AUTH / ACTIVE QUOTA BANNERS */}
                {!isAuthenticated && (
                    <div className="mb-8 p-4 sm:px-6 rounded-2xl bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_18px_38px_-14px_rgba(16,42,92,0.45)] flex flex-col sm:flex-row items-center justify-between gap-3">
                        <p className="text-xs font-extrabold text-[#462E25]">
                            🔒 Login required to save your commission &amp; receive your verified studio quote.
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate('/login')}
                            className="px-5 py-2.5 bg-[#462E25] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] rounded-full hover:bg-[#35221B] shadow-md transition-all cursor-pointer"
                        >
                            Log In Now
                        </button>
                    </div>
                )}

                {isQuotaReached && (
                    <div className="mb-8 p-4 sm:px-6 rounded-2xl bg-amber-50/95 backdrop-blur-xl border border-amber-300 shadow-[0_18px_38px_-14px_rgba(16,42,92,0.42)] flex flex-col sm:flex-row items-center justify-between gap-3">
                        <div>
                            <p className="text-xs font-black uppercase tracking-wider text-amber-900">
                                Active Unpaid Quote Limit Reached ({activeUnpaidCount}/{maxUnpaidAllowed})
                            </p>
                            <p className="text-xs font-medium text-amber-800 mt-0.5">
                                Please complete full payment or withdraw an unpaid request before submitting a new bespoke order.
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate('/my-orders', { state: { tab: 'BESPOKE' } })}
                            className="px-5 py-2.5 bg-[#462E25] text-[#F7ECE6] text-[10px] font-extrabold uppercase tracking-[0.18em] rounded-full hover:bg-[#35221B] shadow-md transition-all shrink-0 cursor-pointer"
                        >
                            Manage My Quotes →
                        </button>
                    </div>
                )}

                {/* DYNAMIC CONFIG LOADING / ERROR FALLBACK */}
                {configLoading && !config ? (
                    <div className="bg-[#FFFDFB]/94 backdrop-blur-xl rounded-[28px] p-12 text-center border border-white shadow-2xl">
                        <div className="w-12 h-12 mx-auto rounded-full border-4 border-[#2B5CA8]/20 border-t-[#2B5CA8] animate-spin mb-4" />
                        <p className="text-xs font-black uppercase tracking-[0.22em] text-[#462E25]">
                            Loading Live Bespoke Studio Pricing...
                        </p>
                    </div>
                ) : configError && !config ? (
                    <div className="bg-[#FFFDFB]/94 backdrop-blur-xl rounded-[28px] p-10 text-center border border-white shadow-2xl max-w-lg mx-auto">
                        <p className="text-sm font-black text-[#462E25] mb-2">
                            Could not load studio configurator
                        </p>
                        <p className="text-xs font-medium text-[#462E25]/70 mb-5">{configError}</p>
                        <button
                            type="button"
                            onClick={() => dispatch(fetchBespokeConfig())}
                            className="px-6 py-2.5 rounded-full bg-[#462E25] text-[#F7ECE6] text-xs font-extrabold uppercase tracking-widest hover:bg-[#35221B] cursor-pointer"
                        >
                            Retry
                        </button>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                        {/* LEFT COLUMN: 3D STICKY LIVE RESIN VISUALIZER & DYNAMIC BREAKDOWN */}
                        <div className="lg:col-span-5 lg:sticky lg:top-24">
                            <div className="bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.18)] flex flex-col items-center">
                                <div className="w-full flex items-center justify-between border-b border-[#462E25]/10 pb-4 mb-6">
                                    <div>
                                        <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em]">
                                            Live Studio Preview
                                        </p>
                                        <p className="text-xs font-extrabold text-[#462E25]/75 mt-0.5">
                                            {effectiveShape || 'Mold'} • {liveDimensionTag}
                                        </p>
                                    </div>

                                    {previewUrl && (
                                        <button
                                            type="button"
                                            onClick={() => setShowFullPreview(true)}
                                            className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-widest bg-[#E5EFFA] hover:bg-[#2B5CA8] text-[#2B5CA8] hover:text-[#FFFDFB] border border-[#2B5CA8]/20 rounded-full transition-all cursor-pointer"
                                        >
                                            Inspect ↗
                                        </button>
                                    )}
                                </div>

                                {/* 3D MOLD STAGE */}
                                <div className="relative w-full max-w-[285px] min-h-[250px] py-3 flex items-center justify-center">
                                    <div className="pointer-events-none absolute inset-5 bg-[#6089C9]/28 blur-2xl rounded-full" />

                                    <div
                                        style={moldVisual.style}
                                        className={`relative w-full max-h-[285px] p-[3.5px] bg-gradient-to-br from-[#FCF6BA] via-[#D4AF37] to-[#7A5438] shadow-[0_26px_55px_-12px_rgba(16,42,92,0.48),0_10px_25px_-10px_rgba(70,46,37,0.32)] transition-all duration-500 ${moldVisual.className}`}
                                    >
                                        <div
                                            style={moldVisual.style}
                                            className={`relative w-full h-full overflow-hidden bg-[#1B4B9C] flex items-center justify-center ${moldVisual.className}`}
                                        >
                                            {previewUrl ? (
                                                <img
                                                    src={previewUrl}
                                                    alt="Bespoke Preview"
                                                    className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
                                                />
                                            ) : (
                                                <div className="flex flex-col items-center justify-center text-center px-6 w-full h-full bg-gradient-to-br from-[#1B4B9C] via-[#2B5CA8] to-[#163A78]">
                                                    <span className="text-4xl mb-2.5 drop-shadow-md">💎</span>
                                                    <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#F7ECE6]">
                                                        {effectiveShape || 'Resin'} Mold
                                                    </span>
                                                    <span className="text-[11px] font-medium text-[#DCE9FA]/85 mt-1.5">
                                                        Upload your photo to preview live
                                                    </span>
                                                </div>
                                            )}

                                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#102A5C]/30 via-transparent to-white/25" />

                                            {formData.customText && (
                                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-6">
                                                    <span
                                                        className={`text-xl sm:text-2xl font-black text-center leading-tight tracking-wide break-words ${
                                                            formData.textTone === 'GOLD'
                                                                ? 'text-transparent bg-clip-text bg-gradient-to-r from-[#E6C36A] via-[#FFF6C8] to-[#C89B3C] drop-shadow-[0_4px_10px_rgba(12,24,52,0.92)]'
                                                                : 'text-[#FFFDFB] drop-shadow-[0_4px_10px_rgba(12,24,52,0.92)]'
                                                        }`}
                                                    >
                                                        {formData.customText}
                                                    </span>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>

                                {/* ENGRAVING FINISH SWITCH (Saved to DB) */}
                                <div className="flex items-center gap-2 mt-3">
                                    <span className="text-[9px] font-black uppercase tracking-widest text-[#462E25]/60">
                                        Engraving Finish:
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setFormData((prev) => ({ ...prev, textTone: 'GOLD' }))
                                        }
                                        className={`px-3 py-1 text-[9px] font-black uppercase tracking-widest rounded-full border transition-all cursor-pointer ${
                                            formData.textTone === 'GOLD'
                                                ? 'border-[#462E25] bg-[#462E25] text-[#FCF6BA] shadow-sm'
                                                : 'border-[#462E25]/15 bg-[#F4F8FD] text-[#462E25]/70 hover:border-[#462E25]/40'
                                        }`}
                                    >
                                        Gold Foil
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setFormData((prev) => ({ ...prev, textTone: 'WHITE' }))
                                        }
                                        className={`px-3 py-1 text-[9px] font-black uppercase tracking-widest rounded-full border transition-all cursor-pointer ${
                                            formData.textTone === 'WHITE'
                                                ? 'border-[#2B5CA8] bg-[#2B5CA8] text-[#FFFDFB] shadow-sm'
                                                : 'border-[#462E25]/15 bg-[#F4F8FD] text-[#462E25]/70 hover:border-[#2B5CA8]/40'
                                        }`}
                                    >
                                        Pearl White
                                    </button>
                                </div>

                                {/* LIVE DYNAMIC PRICE BREAKDOWN */}
                                <div className="w-full mt-6 pt-5 border-t border-[#462E25]/12 space-y-2 text-xs">
                                    <div className="flex justify-between text-[#462E25]/75 font-semibold">
                                        <span>Art Theme ({selectedThemeObj?.label || '—'})</span>
                                        <span className="font-mono font-bold text-[#462E25]">
                                            ₹{pricing.themeBasePrice.toLocaleString('en-IN')}
                                        </span>
                                    </div>
                                    <div className="flex justify-between text-[#462E25]/75 font-semibold">
                                        <span>Size ({liveDimensionTag})</span>
                                        <span className="font-mono font-bold text-[#462E25]">
                                            ₹{pricing.sizePrice.toLocaleString('en-IN')}
                                        </span>
                                    </div>
                                    {pricing.shapeExtraPrice > 0 && (
                                        <div className="flex justify-between text-[#462E25]/75 font-semibold">
                                            <span>Specialty Mold ({effectiveShape})</span>
                                            <span className="font-mono font-bold text-[#462E25]">
                                                +₹{pricing.shapeExtraPrice.toLocaleString('en-IN')}
                                            </span>
                                        </div>
                                    )}
                                    {pricing.addonsTotal > 0 && (
                                        <div className="flex justify-between text-[#2B5CA8] font-bold">
                                            <span>Studio Add-ons ({formData.selectedAddons.length})</span>
                                            <span className="font-mono">
                                                +₹{pricing.addonsTotal.toLocaleString('en-IN')}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {/* TOTAL ESTIMATE CARD */}
                                <div className="w-full mt-4 pt-4 border-t border-dashed border-[#462E25]/18 flex items-center justify-between gap-4">
                                    <div>
                                        <p className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-[#462E25]/60">
                                            Estimated Studio Quote
                                        </p>
                                        <p className="text-2xl font-black text-[#462E25] mt-0.5 font-mono">
                                            ₹{pricing.total.toLocaleString('en-IN')}
                                        </p>
                                    </div>
                                    <div className="text-right">
                                        <span className="inline-block px-3 py-1 text-[9px] font-black uppercase tracking-widest bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full">
                                            Zero Upfront Fee
                                        </span>
                                        <p className="text-[10px] font-semibold text-[#462E25]/60 mt-1">
                                            Pay after artist verification
                                        </p>
                                    </div>
                                </div>

                                {config?.allowCoupons && (
                                    <div className="w-full mt-4 px-3.5 py-2.5 rounded-xl bg-[#E5EFFA]/75 border border-[#2B5CA8]/20 text-[11px] font-bold text-[#2B5CA8] text-center">
                                        🎟️ Eligible promo coupons can be applied at payment after quote approval
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* RIGHT COLUMN: DYNAMIC 3D CONFIGURATION FORM */}
                        <div className="lg:col-span-7">
                            <form
                                onSubmit={handleSubmit}
                                className="bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 md:p-10 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)] space-y-8"
                            >
                                {/* ACTIVE SLOTS HEADER PILL */}
                                {isAuthenticated && (
                                    <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-[#462E25]/10">
                                        <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#462E25]/65">
                                            Commission Request Form
                                        </span>
                                        <span
                                            className={`px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest border ${
                                                isQuotaReached
                                                    ? 'bg-red-50 text-red-700 border-red-200'
                                                    : 'bg-[#E5EFFA] text-[#2B5CA8] border-[#2B5CA8]/25'
                                            }`}
                                        >
                                            Active Unpaid Quotes: {activeUnpaidCount} / {maxUnpaidAllowed}
                                        </span>
                                    </div>
                                )}

                                {/* 01. DYNAMIC ART THEMES */}
                                <div className="space-y-3">
                                    <label className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] block">
                                        01. Select Art Theme
                                    </label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                        {themes.map((theme) => {
                                            const active = effectiveTheme === theme.value;
                                            return (
                                                <button
                                                    key={theme.code || theme.value}
                                                    type="button"
                                                    onClick={() => {
                                                        idempotencyKeyRef.current = createIdempotencyKey();
                                                        setFormData((prev) => ({
                                                            ...prev,
                                                            theme: theme.value,
                                                        }));
                                                    }}
                                                    className={`p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer ${
                                                        active
                                                            ? 'bg-[#462E25] border-[#462E25] shadow-[0_14px_28px_-10px_rgba(70,46,37,0.55)] -translate-y-0.5'
                                                            : 'bg-[#F4F8FD] border-[#462E25]/12 hover:border-[#2B5CA8]/45 hover:bg-[#E5EFFA]/65'
                                                    }`}
                                                >
                                                    <span
                                                        className={`text-[9px] font-black uppercase tracking-widest block mb-1 ${
                                                            active ? 'text-[#9EC0F0]' : 'text-[#2B5CA8]'
                                                        }`}
                                                    >
                                                        {theme.tag}
                                                    </span>
                                                    <span
                                                        className={`text-xs font-black block ${
                                                            active ? 'text-[#FFFDFB]' : 'text-[#462E25]'
                                                        }`}
                                                    >
                                                        {theme.label}
                                                    </span>
                                                    <span
                                                        className={`text-[10px] font-mono font-bold block mt-1.5 ${
                                                            active
                                                                ? 'text-[#FCF6BA]'
                                                                : 'text-[#462E25]/60'
                                                        }`}
                                                    >
                                                        Base ₹{Number(theme.basePrice || 0).toLocaleString('en-IN')}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* 02. DYNAMIC MOLD SHAPES */}
                                <div className="space-y-3">
                                    <label className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] block">
                                        02. Choose Mold Shape
                                    </label>
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                                        {shapes.map((shape) => {
                                            const active = effectiveShape === shape.value;
                                            return (
                                                <button
                                                    key={shape.value}
                                                    type="button"
                                                    onClick={() => {
                                                        idempotencyKeyRef.current = createIdempotencyKey();
                                                        setFormData((prev) => ({
                                                            ...prev,
                                                            shape: shape.value,
                                                        }));
                                                    }}
                                                    className={`py-3.5 px-2.5 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-all duration-200 cursor-pointer ${
                                                        active
                                                            ? 'bg-[#2B5CA8] border-[#2B5CA8] text-[#FFFDFB] shadow-[0_12px_24px_-8px_rgba(43,92,168,0.52)] -translate-y-0.5'
                                                            : 'bg-[#F4F8FD] border-[#462E25]/12 text-[#462E25]/75 hover:border-[#2B5CA8]/45 hover:text-[#2B5CA8] hover:bg-[#E5EFFA]/65'
                                                    }`}
                                                >
                                                    <span className="text-xl leading-none">{shape.icon}</span>
                                                    <span className="text-[10px] font-black uppercase tracking-wider">
                                                        {shape.label}
                                                    </span>
                                                    {Number(shape.extraPrice) > 0 && (
                                                        <span
                                                            className={`text-[9px] font-mono font-bold ${
                                                                active ? 'text-[#FCF6BA]' : 'text-[#2B5CA8]'
                                                            }`}
                                                        >
                                                            +₹{Number(shape.extraPrice).toLocaleString('en-IN')}
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* 03. DYNAMIC SIZE SELECTOR + CUSTOM WIDTH × HEIGHT */}
                                <div className="space-y-3">
                                    <label className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] block">
                                        03. Required Dimensions (Width × Height)
                                    </label>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        {sizes.map((size) => {
                                            const active = effectiveSizeSelection === size.label;
                                            return (
                                                <button
                                                    key={size.label}
                                                    type="button"
                                                    onClick={() => {
                                                        idempotencyKeyRef.current = createIdempotencyKey();
                                                        setFormData((prev) => ({
                                                            ...prev,
                                                            sizeSelection: size.label,
                                                        }));
                                                    }}
                                                    className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 text-left transition-all cursor-pointer ${
                                                        active
                                                            ? 'bg-[#462E25] border-[#462E25] text-[#FFFDFB] shadow-md'
                                                            : 'bg-[#F4F8FD] border-[#462E25]/12 text-[#462E25] hover:border-[#2B5CA8]/45'
                                                    }`}
                                                >
                                                    <div>
                                                        <p className="text-xs font-black">{size.label}</p>
                                                        <p
                                                            className={`text-[10px] font-semibold mt-0.5 ${
                                                                active ? 'text-[#DCE9FA]/80' : 'text-[#462E25]/60'
                                                            }`}
                                                        >
                                                            {size.widthInches}&quot; W × {size.heightInches}&quot; H
                                                        </p>
                                                    </div>
                                                    <span
                                                        className={`text-xs font-mono font-black shrink-0 ${
                                                            active ? 'text-[#FCF6BA]' : 'text-[#2B5CA8]'
                                                        }`}
                                                    >
                                                        ₹{Number(size.price || 0).toLocaleString('en-IN')}
                                                    </span>
                                                </button>
                                            );
                                        })}

                                        {customSizePricing.enabled && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    idempotencyKeyRef.current = createIdempotencyKey();
                                                    setFormData((prev) => {
                                                        const wNum = Number(prev.widthInches);
                                                        const hNum = Number(prev.heightInches);
                                                        const safeW =
                                                            Number.isFinite(wNum) &&
                                                            wNum >= customSizePricing.minWidthInches &&
                                                            wNum <= customSizePricing.maxWidthInches
                                                                ? prev.widthInches
                                                                : String(customSizePricing.minWidthInches || 12);
                                                        const safeH =
                                                            Number.isFinite(hNum) &&
                                                            hNum >= customSizePricing.minHeightInches &&
                                                            hNum <= customSizePricing.maxHeightInches
                                                                ? prev.heightInches
                                                                : String(customSizePricing.minHeightInches || 12);
                                                        return {
                                                            ...prev,
                                                            sizeSelection: CUSTOM_SIZE_VALUE,
                                                            widthInches: safeW,
                                                            heightInches: safeH,
                                                        };
                                                    });
                                                }}
                                                className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 text-left transition-all cursor-pointer ${
                                                    isCustomSize
                                                        ? 'bg-[#2B5CA8] border-[#2B5CA8] text-[#FFFDFB] shadow-md'
                                                        : 'bg-[#E5EFFA]/65 border-[#2B5CA8]/30 text-[#2B5CA8] hover:border-[#2B5CA8]'
                                                }`}
                                            >
                                                <div>
                                                    <p className="text-xs font-black">
                                                        Custom Size (Width × Height)
                                                    </p>
                                                    <p
                                                        className={`text-[10px] font-semibold mt-0.5 ${
                                                            isCustomSize
                                                                ? 'text-[#DCE9FA]'
                                                                : 'text-[#2B5CA8]/75'
                                                        }`}
                                                    >
                                                        Enter exact inches ({customSizePricing.minWidthInches}&quot;–{customSizePricing.maxWidthInches}&quot;)
                                                    </p>
                                                </div>
                                                <span
                                                    className={`text-[10px] font-mono font-black shrink-0 ${
                                                        isCustomSize ? 'text-[#FCF6BA]' : 'text-[#2B5CA8]'
                                                    }`}
                                                >
                                                    ₹{customSizePricing.ratePerSqInch}/sq.in
                                                </span>
                                            </button>
                                        )}
                                    </div>

                                    {isCustomSize && customSizePricing.enabled && (
                                        <div className="p-4 rounded-2xl bg-[#E5EFFA]/65 border border-[#2B5CA8]/25 grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <div>
                                                <label className="text-[10px] font-black uppercase tracking-widest text-[#462E25]/80 block mb-1.5">
                                                    Width (Inches: {customSizePricing.minWidthInches}–{customSizePricing.maxWidthInches})
                                                </label>
                                                <input
                                                    type="number"
                                                    step="0.5"
                                                    min={customSizePricing.minWidthInches}
                                                    max={customSizePricing.maxWidthInches}
                                                    name="widthInches"
                                                    value={formData.widthInches}
                                                    onChange={handleFieldChange}
                                                    className="w-full bg-[#FFFDFB] border border-[#2B5CA8]/30 rounded-xl px-4 py-2.5 text-sm font-bold font-mono text-[#462E25] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none"
                                                />
                                            </div>
                                            <div>
                                                <label className="text-[10px] font-black uppercase tracking-widest text-[#462E25]/80 block mb-1.5">
                                                    Height (Inches: {customSizePricing.minHeightInches}–{customSizePricing.maxHeightInches})
                                                </label>
                                                <input
                                                    type="number"
                                                    step="0.5"
                                                    min={customSizePricing.minHeightInches}
                                                    max={customSizePricing.maxHeightInches}
                                                    name="heightInches"
                                                    value={formData.heightInches}
                                                    onChange={handleFieldChange}
                                                    className="w-full bg-[#FFFDFB] border border-[#2B5CA8]/30 rounded-xl px-4 py-2.5 text-sm font-bold font-mono text-[#462E25] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none"
                                                />
                                            </div>
                                            <div className="sm:col-span-2 flex items-center justify-between text-[11px] font-bold">
                                                {pricing.customDimensionsValid ? (
                                                    <>
                                                        <span className="text-[#462E25]/75">
                                                            Area: {pricing.areaSqIn} sq. inches
                                                        </span>
                                                        <span className="text-[#2B5CA8] font-mono">
                                                            Size Price: ₹{pricing.sizePrice.toLocaleString('en-IN')}
                                                        </span>
                                                    </>
                                                ) : (
                                                    <span className="text-red-600">
                                                        Please enter width &amp; height within allowed studio range.
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* 04. OPTIONAL STUDIO ADD-ONS */}
                                {addons.length > 0 && (
                                    <div className="space-y-3">
                                        <label className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] block">
                                            04. Optional Luxury Add-ons
                                        </label>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                            {addons.map((addon) => {
                                                const active = formData.selectedAddons.includes(addon.name);
                                                return (
                                                    <button
                                                        key={addon.name}
                                                        type="button"
                                                        onClick={() => toggleAddon(addon.name)}
                                                        className={`p-3.5 rounded-2xl border text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                                                            active
                                                                ? 'bg-[#2B5CA8] border-[#2B5CA8] text-[#FFFDFB] shadow-md'
                                                                : 'bg-[#F4F8FD] border-[#462E25]/12 text-[#462E25] hover:border-[#2B5CA8]/45'
                                                        }`}
                                                    >
                                                        <div>
                                                            <p className="text-xs font-black flex items-center gap-1.5">
                                                                <span>{active ? '✓' : '+'}</span>
                                                                <span>{addon.name}</span>
                                                            </p>
                                                            {addon.description && (
                                                                <p
                                                                    className={`text-[10px] font-medium mt-0.5 leading-snug ${
                                                                        active
                                                                            ? 'text-[#DCE9FA]'
                                                                            : 'text-[#462E25]/65'
                                                                    }`}
                                                                >
                                                                    {addon.description}
                                                                </p>
                                                            )}
                                                        </div>
                                                        <span
                                                            className={`text-xs font-mono font-black shrink-0 ${
                                                                active ? 'text-[#FCF6BA]' : 'text-[#2B5CA8]'
                                                            }`}
                                                        >
                                                            +₹{Number(addon.price || 0).toLocaleString('en-IN')}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* 05. CUSTOM ENGRAVING & TARGET EVENT DATE */}
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    <div className="space-y-2">
                                        <div className="flex justify-between items-center">
                                            <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em]">
                                                05. Custom Engraving (Optional)
                                            </label>
                                            <span className="text-[10px] text-[#2B5CA8] font-bold font-mono">
                                                {formData.customText.length}/40
                                            </span>
                                        </div>
                                        <input
                                            type="text"
                                            name="customText"
                                            value={formData.customText}
                                            onChange={handleFieldChange}
                                            maxLength={40}
                                            placeholder="e.g. Rahul & Priya • 12.11.2026"
                                            className="w-full bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-4 py-3.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                                        />
                                    </div>

                                    <div className="space-y-2">
                                        <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em] block">
                                            06. Needed By / Event Date (Optional)
                                        </label>
                                        <input
                                            type="date"
                                            name="neededByDate"
                                            value={formData.neededByDate}
                                            min={minDateStr}
                                            max={maxDateStr}
                                            onChange={handleFieldChange}
                                            className="w-full bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-4 py-3.5 text-sm font-bold text-[#462E25] shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                                        />
                                    </div>
                                </div>

                                {/* 07. ARTIST INSTRUCTIONS */}
                                <div className="space-y-2">
                                    <div className="flex justify-between items-center">
                                        <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em]">
                                            07. Artist Instructions &amp; Special Details *
                                        </label>
                                        <span className="text-[10px] text-[#462E25]/55 font-mono">
                                            {formData.description.length}/1500
                                        </span>
                                    </div>
                                    <textarea
                                        name="description"
                                        value={formData.description}
                                        onChange={handleFieldChange}
                                        required
                                        rows="3"
                                        maxLength={1500}
                                        placeholder="Share flower placement, color palette (gold leaf, emerald, pearl white), photo arrangement, or special story notes..."
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-4 py-3.5 text-sm font-medium text-[#462E25] placeholder-[#462E25]/40 resize-none shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                                    />
                                </div>

                                {/* 08. REFERENCE IMAGE UPLOADER */}
                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em] block">
                                        08. Reference Photo * (JPG, PNG, WEBP • Max {MAX_FILE_SIZE_MB}MB)
                                    </label>

                                    {!image ? (
                                        <label
                                            onDragOver={(e) => {
                                                e.preventDefault();
                                                setIsDragging(true);
                                            }}
                                            onDragLeave={() => setIsDragging(false)}
                                            onDrop={handleDrop}
                                            className={`flex flex-col items-center justify-center p-8 rounded-2xl border-2 border-dashed transition-all cursor-pointer ${
                                                isDragging
                                                    ? 'border-[#2B5CA8] bg-[#DCE9FA]/75 scale-[1.01]'
                                                    : 'border-[#2B5CA8]/30 bg-[#F4F8FD] hover:border-[#2B5CA8] hover:bg-[#E5EFFA]/65'
                                            }`}
                                        >
                                            <span className="text-3xl mb-2">📸</span>
                                            <span className="text-xs font-black uppercase tracking-widest text-[#462E25]">
                                                Drop photo here or click to browse
                                            </span>
                                            <span className="text-[11px] font-medium text-[#462E25]/60 mt-1">
                                                High resolution recommended for artist accuracy
                                            </span>
                                            <input
                                                type="file"
                                                onChange={handleImageChange}
                                                accept="image/jpeg,image/png,image/webp"
                                                className="hidden"
                                            />
                                        </label>
                                    ) : (
                                        <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/30 shadow-sm">
                                            <div className="flex items-center gap-3 min-w-0">
                                                <img
                                                    src={previewUrl}
                                                    alt="Selected"
                                                    className="w-12 h-12 rounded-xl object-cover border border-white shadow-sm shrink-0"
                                                />
                                                <div className="min-w-0">
                                                    <p className="text-xs font-extrabold text-[#462E25] truncate">
                                                        {image.name}
                                                    </p>
                                                    <p className="text-[10px] text-[#2B5CA8] font-bold font-mono mt-0.5">
                                                        {(image.size / (1024 * 1024)).toFixed(2)} MB • Verified
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-2 shrink-0">
                                                <label className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest bg-[#FFFDFB] hover:bg-[#E5EFFA] border border-[#462E25]/15 text-[#462E25] rounded-full transition-colors cursor-pointer">
                                                    Change
                                                    <input
                                                        type="file"
                                                        onChange={handleImageChange}
                                                        accept="image/jpeg,image/png,image/webp"
                                                        className="hidden"
                                                    />
                                                </label>
                                                <button
                                                    type="button"
                                                    onClick={() => setShowRemoveConfirm(true)}
                                                    className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest bg-red-50 hover:bg-red-100 border border-red-200 text-red-600 rounded-full transition-colors cursor-pointer"
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* EXPLICIT NON-CANCELLABLE & NON-REFUNDABLE CONSENT */}
                                <div className="p-4 sm:p-5 rounded-2xl bg-[#E5EFFA]/65 border border-[#2B5CA8]/20 space-y-3">
                                    <label className="flex items-start gap-3 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            name="noRefundPolicyAccepted"
                                            checked={formData.noRefundPolicyAccepted}
                                            onChange={handleFieldChange}
                                            className="mt-1 w-4 h-4 accent-[#462E25] rounded cursor-pointer shrink-0"
                                        />
                                        <span className="text-[11px] font-medium text-[#462E25]/90 leading-relaxed">
                                            <span className="text-[#462E25] font-extrabold">
                                                Strict Bespoke Commission Policy:
                                            </span>{' '}
                                            Requesting a quote is 100% free and you may withdraw anytime{' '}
                                            <strong>before payment</strong>. Once you approve our verified quote
                                            and complete 100% prepaid payment, custom resin artworks are handcrafted
                                            exclusively for you and are{' '}
                                            <span className="text-red-700 font-extrabold">
                                                strictly non-cancellable and non-refundable
                                            </span>
                                            .
                                        </span>
                                    </label>
                                    <p className="text-[11px] font-medium text-[#462E25]/70 pl-7 leading-relaxed">
                                        By submitting, you also agree to our{' '}
                                        <Link
                                            to="/refund-policy"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#2B5CA8] font-extrabold underline"
                                        >
                                            Refund Policy
                                        </Link>
                                        ,{' '}
                                        <Link
                                            to="/shipping-policy"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#2B5CA8] font-extrabold underline"
                                        >
                                            Shipping Policy
                                        </Link>
                                        ,{' '}
                                        <Link
                                            to="/terms-and-conditions"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#2B5CA8] font-extrabold underline"
                                        >
                                            Terms &amp; Conditions
                                        </Link>
                                        , and{' '}
                                        <Link
                                            to="/privacy-policy"
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="text-[#2B5CA8] font-extrabold underline"
                                        >
                                            Privacy Policy
                                        </Link>
                                        .
                                    </p>
                                </div>

                                {/* SUBMIT CTA */}
                                <button
                                    type="submit"
                                    disabled={submitting || isQuotaReached}
                                    className="btn-sheen relative overflow-hidden w-full py-4 sm:py-5 rounded-full bg-[#462E25] text-[#F7ECE6] font-extrabold uppercase tracking-[0.2em] text-xs sm:text-sm shadow-[0_18px_36px_-10px_rgba(16,32,68,0.55)] hover:bg-[#35221B] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 cursor-pointer"
                                >
                                    {submitting
                                        ? 'Transmitting Vision to Studio...'
                                        : isQuotaReached
                                          ? 'Unpaid Quote Limit Reached'
                                          : 'Request Free Studio Quote'}
                                </button>

                                <div className="flex flex-wrap justify-center items-center gap-5 text-[10px] font-extrabold text-[#462E25]/65 uppercase tracking-widest pt-1">
                                    <span>
                                        <span className="text-[#2B5CA8]">✦</span> 100% Handmade in India
                                    </span>
                                    <span>
                                        <span className="text-[#2B5CA8]">✦</span> UV-Resistant Epoxy
                                    </span>
                                    <span>
                                        <span className="text-[#2B5CA8]">✦</span> Insured Delivery
                                    </span>
                                </div>
                            </form>
                        </div>
                    </div>
                )}
            </div>

            {/* FULL-SIZE IMAGE INSPECTOR MODAL */}
            {showFullPreview && previewUrl && (
                <div
                    onClick={() => setShowFullPreview(false)}
                    className="fixed inset-0 z-50 bg-[#0F2752]/75 backdrop-blur-md flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-[#FFFDFB] border border-white rounded-[24px] max-w-3xl w-full p-5 sm:p-6 relative shadow-[0_32px_80px_-15px_rgba(12,35,82,0.65)]"
                    >
                        <div className="flex items-center justify-between mb-4">
                            <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em]">
                                Original Uncropped Reference Photo
                            </p>
                            <button
                                type="button"
                                onClick={() => setShowFullPreview(false)}
                                className="w-8 h-8 rounded-full bg-[#E5EFFA] hover:bg-[#462E25] text-[#462E25] hover:text-[#F7ECE6] font-bold text-sm flex items-center justify-center transition-colors cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>
                        <img
                            src={previewUrl}
                            alt="Original Reference"
                            className="w-full max-h-[75vh] object-contain rounded-2xl bg-[#E5EFFA]/60"
                        />
                    </div>
                </div>
            )}

            {/* REMOVE PHOTO CONFIRMATION MODAL */}
            {showRemoveConfirm && image && (
                <div
                    onClick={() => setShowRemoveConfirm(false)}
                    className="fixed inset-0 z-50 bg-[#0F2752]/75 backdrop-blur-md flex items-center justify-center p-4"
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        className="bg-[#FFFDFB] border border-white rounded-[24px] max-w-sm w-full p-6 relative shadow-[0_32px_80px_-15px_rgba(12,35,82,0.65)] text-center"
                    >
                        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-2xl">
                            🗑️
                        </div>
                        <p className="text-[10px] font-black text-red-600 uppercase tracking-[0.25em] mb-1">
                            Confirm Removal
                        </p>
                        <h3 className="text-lg font-black text-[#462E25]">
                            Remove Reference Photo?
                        </h3>
                        <p className="text-xs font-medium text-[#462E25]/70 mt-1.5 leading-relaxed">
                            This will clear your selected image from the live resin preview.
                        </p>

                        <div className="mt-4 p-2.5 rounded-xl bg-[#F4F8FD] border border-[#2B5CA8]/20 flex items-center gap-3 text-left">
                            {previewUrl && (
                                <img
                                    src={previewUrl}
                                    alt="Photo to remove"
                                    className="w-10 h-10 rounded-lg object-cover border border-white shrink-0"
                                />
                            )}
                            <p className="text-xs font-bold text-[#462E25] truncate">{image.name}</p>
                        </div>

                        <div className="grid grid-cols-2 gap-3 mt-6">
                            <button
                                type="button"
                                onClick={() => setShowRemoveConfirm(false)}
                                className="py-3 px-4 rounded-full bg-[#E5EFFA] hover:bg-[#DCE9FA] text-[#462E25] text-[11px] font-extrabold uppercase tracking-[0.15em] transition-colors cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleRemoveImage}
                                className="py-3 px-4 rounded-full bg-red-600 hover:bg-red-700 text-[#FFFDFB] text-[11px] font-extrabold uppercase tracking-[0.15em] shadow-md transition-colors cursor-pointer"
                            >
                                Yes, Delete
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CustomArtRequest;