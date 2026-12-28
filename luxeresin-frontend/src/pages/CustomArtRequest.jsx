import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { submitCustomRequest } from '../features/customArt/customArtSlice';
import toast from 'react-hot-toast';

const MAX_FILE_SIZE_MB = 5;

const THEMES = [
    { value: 'Wedding Varmala Preservation', label: 'Wedding Varmala', tag: 'Most Popular', baseRange: [2999, 4499] },
    { value: 'Geode Wall Clock', label: 'Geode Wall Clock', tag: 'Luxury Decor', baseRange: [2499, 3999] },
    { value: 'Luxury Nameplate', label: 'Luxury Nameplate', tag: 'Home Entrance', baseRange: [1999, 3299] }
];

const SHAPES = [
    { value: 'Round', label: 'Round', icon: '◯' },
    { value: 'Square', label: 'Square', icon: '▢' },
    { value: 'Rectangle', label: 'Rectangle', icon: '▭' },
    { value: 'Hexagon', label: 'Hexagon', icon: '⬡' }
];

const DIMENSIONS = [
    { value: '12x12 Inches (Standard)', label: '12x12" (Standard)', multiplier: 1 },
    { value: '14x14 Inches (Medium)', label: '14x14" (Medium)', multiplier: 1.25 },
    { value: '18x18 Inches (Large)', label: '18x18" (Large)', multiplier: 1.65 },
    { value: '24x24 Inches (Grand)', label: '24x24" (Grand Masterpiece)', multiplier: 2.3 },
    { value: 'Custom Size', label: 'Custom Size (Specify below)', multiplier: null }
];

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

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

    const { loading } = useSelector((state) => state.customArt);
    const { isAuthenticated } = useSelector((state) => state.auth);

    const [image, setImage] = useState(null);
    const [previewUrl, setPreviewUrl] = useState(null);
    const [isDragging, setIsDragging] = useState(false);
    const [showFullPreview, setShowFullPreview] = useState(false);
    const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
    const [textTone, setTextTone] = useState('GOLD'); // Visual preview only

    const [formData, setFormData] = useState({
        theme: 'Wedding Varmala Preservation',
        shape: 'Round',
        dimensions: '12x12 Inches (Standard)',
        customText: '',
        description: ''
    });

    // MEMORY LEAK FIX: Purana Blob URL cleanup
    useEffect(() => {
        return () => {
            if (previewUrl) {
                URL.revokeObjectURL(previewUrl);
            }
        };
    }, [previewUrl]);

    const handleChange = (e) => {
        const { name, value } = e.target;
        if (name === 'customText' && value.length > 40) return;
        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const processSelectedFile = (file) => {
        if (!file) return;

        if (!file.type.startsWith('image/')) {
            toast.error('Please upload a valid image file (JPG, PNG, WEBP).');
            return;
        }

        if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
            toast.error(`Image size must be under ${MAX_FILE_SIZE_MB}MB.`);
            return;
        }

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
    toast.success('Reference photo removed.');
};

    // Dynamic Ballpark Estimate (Conversion Booster)
    const getEstimatedRange = () => {
        const themeObj = THEMES.find((t) => t.value === formData.theme) || THEMES[0];
        const sizeObj = DIMENSIONS.find((d) => d.value === formData.dimensions);

        if (!sizeObj || sizeObj.multiplier === null) {
            return 'Custom Quote';
        }

        const min = Math.round((themeObj.baseRange[0] * sizeObj.multiplier) / 100) * 100 - 1;
        const max = Math.round((themeObj.baseRange[1] * sizeObj.multiplier) / 100) * 100 - 1;
        return `₹${min.toLocaleString('en-IN')} – ₹${max.toLocaleString('en-IN')}`;
    };

    // Sharp Metallic Rim Wrapper (Fixes Hexagon clipped border bug)
    const getShapeClass = () => {
        switch (formData.shape) {
            case 'Round':
                return 'rounded-full aspect-square';
            case 'Square':
                return 'rounded-xl aspect-square';
            case 'Rectangle':
                return 'rounded-xl aspect-[4/3]';
            case 'Hexagon':
                return 'aspect-square [clip-path:polygon(50%_0%,100%_25%,100%_75%,50%_100%,0%_75%,0%_25%)]';
            default:
                return 'rounded-full aspect-square';
        }
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (loading) return;

        if (!isAuthenticated) {
            toast.error('Please login to submit your bespoke art commission.');
            navigate('/login');
            return;
        }

        if (!image) {
            toast.error('Please upload a reference image!');
            return;
        }

        const cleanDescription = formData.description.trim();
        if (cleanDescription.length < 10) {
            toast.error('Please add a bit more detail (at least 10 characters) for our artists.');
            return;
        }

        const data = new FormData();
        data.append('theme', formData.theme);
        data.append('shape', formData.shape);
        data.append('customText', formData.customText.trim());
        data.append('dimensions', formData.dimensions);
        data.append('description', cleanDescription);
        data.append('image', image);

        try {
            await dispatch(submitCustomRequest(data)).unwrap();
            toast.success('Your vision has been transmitted to our studio! 💎');
            navigate('/my-orders');
        } catch (error) {
            toast.error(getErrorMessage(error, 'Failed to submit request.'));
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

            {/* FULL-HEIGHT UNIFIED SKY BLUE & FLOWING CLOUDS BACKDROP */}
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
                        Preserve wedding varmalas, memories &amp; luxury decor in crystal-clear museum-grade resin
                    </p>
                </div>

                {/* CEO CONVERSION STRIP: HOW BESPOKE WORKS */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-12">
                    {[
                        { step: '01', title: 'Configure & Upload', desc: 'Pick mold shape, size & upload your reference photo.' },
                        { step: '02', title: 'Artist Quote in 24h', desc: 'Our resin specialists review & send an exact price quote.' },
                        { step: '03', title: '100% Prepaid & Track Live', desc: 'Approve quote, pay securely via LuxeResin Pay or Razorpay & watch live crafting stages.' }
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

                {!isAuthenticated && (
                    <div className="mb-8 p-4 sm:px-6 rounded-2xl bg-[#FFFDFB]/94 backdrop-blur-xl border border-white shadow-[0_18px_38px_-14px_rgba(16,42,92,0.45)] flex flex-col sm:flex-row items-center justify-between gap-3">
                        <p className="text-xs font-extrabold text-[#462E25]">
                            🔒 Login required to save your commission &amp; receive your studio quote.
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

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                    {/* LEFT COLUMN: 3D STICKY LIVE RESIN VISUALIZER */}
                    <div className="lg:col-span-5 lg:sticky lg:top-24">
                        <div className="bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.18)] flex flex-col items-center">
                            <div className="w-full flex items-center justify-between border-b border-[#462E25]/10 pb-4 mb-7">
                                <div>
                                    <p className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em]">
                                        Live Studio Preview
                                    </p>
                                    <p className="text-xs font-extrabold text-[#462E25]/75 mt-0.5">
                                        {formData.shape} • {formData.dimensions.split(' ')[0]}
                                    </p>
                                </div>

                                {previewUrl && (
                                    <button
                                        type="button"
                                        onClick={() => setShowFullPreview(true)}
                                        className="px-3.5 py-1.5 text-[10px] font-black uppercase tracking-widest bg-[#E5EFFA] hover:bg-[#2B5CA8] text-[#2B5CA8] hover:text-[#FFFDFB] border border-[#2B5CA8]/20 rounded-full transition-all cursor-pointer"
                                    >
                                        Inspect Photo ↗
                                    </button>
                                )}
                            </div>

                            {/* 3D MOLD STAGE */}
                            <div className="relative w-full max-w-[290px] py-4 flex items-center justify-center">
                                {/* Soft Sky & Pearl Halo Under Mold */}
                                <div className="pointer-events-none absolute inset-5 bg-[#6089C9]/28 blur-2xl rounded-full" />

                                {/* Outer 24K Champagne-Gold Rim (Works cleanly for Hexagon too) */}
                                <div
                                    className={`relative w-full p-[3.5px] bg-gradient-to-br from-[#FCF6BA] via-[#D4AF37] to-[#7A5438] shadow-[0_26px_55px_-12px_rgba(16,42,92,0.48),0_10px_25px_-10px_rgba(70,46,37,0.32)] transition-all duration-500 ${getShapeClass()}`}
                                >
                                    <div
                                        className={`relative w-full h-full overflow-hidden bg-[#1B4B9C] flex items-center justify-center ${getShapeClass()}`}
                                    >
                                        {previewUrl ? (
                                            <img
                                                src={previewUrl}
                                                alt="Bespoke Preview"
                                                className="w-full h-full object-cover transition-transform duration-700 hover:scale-105"
                                            />
                                        ) : (
                                            <div className="flex flex-col items-center justify-center text-center px-6 w-full h-full bg-gradient-to-br from-[#1B4B9C] via-[#2B5CA8] to-[#163A78]">
                                                <span className="text-4xl mb-3 drop-shadow-md">💎</span>
                                                <span className="text-[10px] font-black uppercase tracking-[0.22em] text-[#F7ECE6]">
                                                    {formData.shape} Resin Mold
                                                </span>
                                                <span className="text-[11px] font-medium text-[#DCE9FA]/85 mt-1.5">
                                                    Upload your reference photo to preview live
                                                </span>
                                            </div>
                                        )}

                                        {/* 3D Glass Resin Sheen Overlay */}
                                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#102A5C]/30 via-transparent to-white/25" />

                                        {/* LIVE CUSTOM ENGRAVING TEXT */}
                                        {formData.customText && (
                                            <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-6">
                                                <span
                                                    className={`text-xl sm:text-2xl font-black text-center leading-tight tracking-wide break-words ${
                                                        textTone === 'GOLD'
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

                            {/* Text Tone Preview Switch */}
                            {formData.customText && (
                                <div className="flex items-center gap-2 mt-4">
                                    <span className="text-[9px] font-black uppercase tracking-widest text-[#462E25]/60">
                                        Text Preview:
                                    </span>
                                    <button
                                        type="button"
                                        onClick={() => setTextTone('GOLD')}
                                        className={`px-3 py-1 text-[9px] font-black uppercase tracking-widest rounded-full border transition-all cursor-pointer ${
                                            textTone === 'GOLD'
                                                ? 'border-[#462E25] bg-[#462E25] text-[#FCF6BA] shadow-sm'
                                                : 'border-[#462E25]/15 bg-[#F4F8FD] text-[#462E25]/70 hover:border-[#462E25]/40'
                                        }`}
                                    >
                                        Gold Foil
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTextTone('WHITE')}
                                        className={`px-3 py-1 text-[9px] font-black uppercase tracking-widest rounded-full border transition-all cursor-pointer ${
                                            textTone === 'WHITE'
                                                ? 'border-[#2B5CA8] bg-[#2B5CA8] text-[#FFFDFB] shadow-sm'
                                                : 'border-[#462E25]/15 bg-[#F4F8FD] text-[#462E25]/70 hover:border-[#2B5CA8]/40'
                                        }`}
                                    >
                                        Pearl White
                                    </button>
                                </div>
                            )}

                            {/* LIVE BALLPARK ESTIMATE CARD */}
                            <div className="w-full mt-7 pt-5 border-t border-[#462E25]/12 flex items-center justify-between gap-4">
                                <div>
                                    <p className="text-[9px] font-extrabold uppercase tracking-[0.2em] text-[#462E25]/60">
                                        Estimated Investment
                                    </p>
                                    <p className="text-xl font-black text-[#462E25] mt-0.5">
                                        {getEstimatedRange()}
                                    </p>
                                </div>
                                <div className="text-right">
                                    <span className="inline-block px-3 py-1 text-[9px] font-black uppercase tracking-widest bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-full">
                                        Zero Upfront Fee
                                    </span>
                                    <p className="text-[10px] font-semibold text-[#462E25]/60 mt-1">
                                        Pay only after quote approval
                                    </p>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* RIGHT COLUMN: 3D CONFIGURATION FORM */}
                    <div className="lg:col-span-7">
                        <form
                            onSubmit={handleSubmit}
                            className="bg-[#FFFDFB]/94 backdrop-blur-xl p-6 sm:p-8 md:p-10 rounded-[28px] border border-white shadow-[0_32px_70px_-18px_rgba(12,35,82,0.52),0_12px_30px_-12px_rgba(70,46,37,0.16)] space-y-8"
                        >
                            {/* 1. ART THEME CARDS */}
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] block">
                                    1. Select Art Theme
                                </label>
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {THEMES.map((theme) => {
                                        const active = formData.theme === theme.value;
                                        return (
                                            <button
                                                key={theme.value}
                                                type="button"
                                                onClick={() =>
                                                    setFormData((prev) => ({ ...prev, theme: theme.value }))
                                                }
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
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* 2. INTERACTIVE SHAPE SELECTOR */}
                            <div className="space-y-3">
                                <label className="text-[10px] font-black text-[#2B5CA8] uppercase tracking-[0.25em] block">
                                    02. Choose Mold Shape
                                </label>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    {SHAPES.map((shape) => {
                                        const active = formData.shape === shape.value;
                                        return (
                                            <button
                                                key={shape.value}
                                                type="button"
                                                onClick={() =>
                                                    setFormData((prev) => ({ ...prev, shape: shape.value }))
                                                }
                                                className={`py-3.5 px-3 rounded-2xl border flex flex-col items-center justify-center gap-1.5 transition-all duration-200 cursor-pointer ${
                                                    active
                                                        ? 'bg-[#2B5CA8] border-[#2B5CA8] text-[#FFFDFB] shadow-[0_12px_24px_-8px_rgba(43,92,168,0.52)] -translate-y-0.5'
                                                        : 'bg-[#F4F8FD] border-[#462E25]/12 text-[#462E25]/75 hover:border-[#2B5CA8]/45 hover:text-[#2B5CA8] hover:bg-[#E5EFFA]/65'
                                                }`}
                                            >
                                                <span className="text-xl leading-none">{shape.icon}</span>
                                                <span className="text-[10px] font-black uppercase tracking-widest">
                                                    {shape.label}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* 3. CUSTOM TEXT & DIMENSIONS */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <div className="space-y-2">
                                    <div className="flex justify-between items-center">
                                        <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em]">
                                            03. Custom Engraving (Optional)
                                        </label>
                                        <span className="text-[10px] text-[#2B5CA8] font-bold font-mono">
                                            {formData.customText.length}/40
                                        </span>
                                    </div>
                                    <input
                                        type="text"
                                        name="customText"
                                        value={formData.customText}
                                        onChange={handleChange}
                                        maxLength={40}
                                        placeholder="e.g. Rahul & Priya • 12.11.2026"
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-4 py-3.5 text-sm font-semibold text-[#462E25] placeholder-[#462E25]/40 shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                                    />
                                </div>

                                <div className="space-y-2">
                                    <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em] block">
                                        04. Required Dimensions
                                    </label>
                                    <select
                                        name="dimensions"
                                        value={formData.dimensions}
                                        onChange={handleChange}
                                        className="w-full bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-4 py-3.5 text-sm text-[#462E25] font-bold shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all cursor-pointer"
                                    >
                                        {DIMENSIONS.map((dim) => (
                                            <option key={dim.value} value={dim.value}>
                                                {dim.label}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            </div>

                            {/* 4. SPECIAL REQUIREMENTS */}
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em] block">
                                    05. Artist Instructions &amp; Special Details *
                                </label>
                                <textarea
                                    name="description"
                                    value={formData.description}
                                    onChange={handleChange}
                                    required
                                    rows="3"
                                    placeholder="Share flower placement, preferred color palette (gold leaf, emerald, pearl white), LED backlight request, or target event date..."
                                    className="w-full bg-[#F4F8FD] border border-[#462E25]/15 rounded-xl px-4 py-3.5 text-sm font-medium text-[#462E25] placeholder-[#462E25]/40 resize-none shadow-[inset_0_2px_5px_rgba(27,75,156,0.06)] focus:bg-[#FFFDFB] focus:border-[#2B5CA8] focus:ring-2 focus:ring-[#356EC4]/20 outline-none transition-all"
                                />
                            </div>

                            {/* 5. DRAG & DROP REFERENCE IMAGE UPLOADER */}
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-[#462E25]/80 uppercase tracking-[0.2em] block">
                                    06. Reference Photo * (Max {MAX_FILE_SIZE_MB}MB)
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
                                            JPG, PNG or WEBP • High resolution recommended
                                        </span>
                                        <input
                                            type="file"
                                            onChange={handleImageChange}
                                            accept="image/*"
                                            className="hidden"
                                        />
                                    </label>
                                ) : (
                                    <div className="flex items-center justify-between gap-4 p-4 rounded-2xl bg-[#F4F8FD] border border-[#2B5CA8]/30 shadow-sm">
                                        <div className="flex items-center gap-3 min-w-0">
                                            <img
                                                src={previewUrl}
                                                alt="Selected"
                                                className="w-12 h-12 rounded-xl object-cover border border-white shadow-sm flex-shrink-0"
                                            />
                                            <div className="min-w-0">
                                                <p className="text-xs font-extrabold text-[#462E25] truncate">
                                                    {image.name}
                                                </p>
                                                <p className="text-[10px] text-[#2B5CA8] font-bold font-mono mt-0.5">
                                                    {(image.size / (1024 * 1024)).toFixed(2)} MB • Ready
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-2 flex-shrink-0">
                                            <label className="px-3 py-1.5 text-[10px] font-black uppercase tracking-widest bg-[#FFFDFB] hover:bg-[#E5EFFA] border border-[#462E25]/15 text-[#462E25] rounded-full transition-colors cursor-pointer">
                                                Change
                                                <input
                                                    type="file"
                                                    onChange={handleImageChange}
                                                    accept="image/*"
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

                            {/* BESPOKE POLICY & PRIVACY CONSENT */}
                            <div className="p-4 sm:p-5 rounded-2xl bg-[#E5EFFA]/65 border border-[#2B5CA8]/20 space-y-1.5">
                                <p className="text-[11px] font-medium text-[#462E25]/85 leading-relaxed">
                                    <span className="text-[#462E25] font-extrabold">Bespoke Commission Policy:</span>{' '}
                                    Requesting a studio quote is 100% free. Once you approve the quote and
                                    complete payment, custom resin artworks are handcrafted to your
                                    specifications (7–14 business days) and are{' '}
                                    <span className="text-[#462E25] font-extrabold">
                                        non-cancellable and non-refundable
                                    </span>
                                    .
                                </p>
                                <p className="text-[11px] font-medium text-[#462E25]/75 leading-relaxed">
                                    By submitting your vision and reference photo, you agree to LuxeResin
                                    Art&apos;s{' '}
                                    <Link
                                        to="/refund-policy"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                    >
                                        Refund Policy
                                    </Link>
                                    ,{' '}
                                    <Link
                                        to="/shipping-policy"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                    >
                                        Shipping Policy
                                    </Link>
                                    ,{' '}
                                    <Link
                                        to="/terms-and-conditions"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                    >
                                        Terms &amp; Conditions
                                    </Link>
                                    , and{' '}
                                    <Link
                                        to="/privacy-policy"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-[#2B5CA8] font-extrabold hover:text-[#462E25] underline transition-colors"
                                    >
                                        Privacy Policy
                                    </Link>
                                    .
                                </p>
                            </div>

                            {/* SUBMIT CTA */}
                            <button
                                type="submit"
                                disabled={loading}
                                className="btn-sheen relative overflow-hidden w-full py-4 sm:py-5 rounded-full bg-[#462E25] text-[#F7ECE6] font-extrabold uppercase tracking-[0.2em] text-xs sm:text-sm shadow-[0_18px_36px_-10px_rgba(16,32,68,0.55)] hover:bg-[#35221B] hover:-translate-y-0.5 transition-all duration-300 disabled:opacity-50 disabled:hover:translate-y-0 cursor-pointer"
                            >
                                {loading ? 'Transmitting Vision to Studio...' : 'Request Free Studio Quote'}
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
            </div>

            {/* FULL-SIZE IMAGE INSPECTOR MODAL (Mobile + Desktop Friendly) */}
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

            {/* Mini Selected Image Preview */}
            <div className="mt-4 p-2.5 rounded-xl bg-[#F4F8FD] border border-[#2B5CA8]/20 flex items-center gap-3 text-left">
                {previewUrl && (
                    <img
                        src={previewUrl}
                        alt="Photo to remove"
                        className="w-10 h-10 rounded-lg object-cover border border-white shrink-0"
                    />
                )}
                <p className="text-xs font-bold text-[#462E25] truncate">
                    {image.name}
                </p>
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