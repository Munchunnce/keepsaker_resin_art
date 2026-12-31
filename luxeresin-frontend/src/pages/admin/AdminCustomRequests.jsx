import { useEffect, useMemo, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import {
    fetchAdminCustomRequests,
    updateAdminCustomRequest,
    fetchAdminBespokeConfig,
    updateAdminBespokeConfig,
    updateCustomArtShipment,
    uploadCustomArtWipPhoto,
    deleteCustomArtWipPhoto,
    updateCustomArtLive,
} from '../../features/customArt/customArtSlice';
import { acquireSharedSocket } from '../../utils/socket';
import {
    canDownloadBespokeInvoice,
    downloadBespokeInvoicePdf,
} from '../../utils/downloadInvoice';
import {
    extractBespokePhone,
    getBespokeWhatsAppMeta,
    buildBespokeWhatsAppMessage,
    openWhatsAppAlert,
} from '../../utils/whatsappAlert';
import toast from 'react-hot-toast';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_WIP_SIZE_MB = 5;

const getErrorMessage = (err, fallback) =>
    typeof err === 'string'
        ? err
        : err?.response?.data?.message || err?.message || fallback;

const isSafeHttpUrl = (url = '') => {
    try {
        const parsed = new URL(String(url).trim());
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
};

const formatShortDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

const toDateInputValue = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toISOString().slice(0, 10);
};

// ============================================================================
// 1. INDIVIDUAL BESPOKE COMMISSION CARD (Same Dark/Gold Luxury UI, Pro Smooth)
// ============================================================================
const BespokeRequestCard = ({
    req,
    onUpdate,
    onUpdateShipment,
    onUploadWip,
    onDeleteWip,
}) => {
    const isPaid =
        req.paymentStatus === 'COMPLETED' ||
        ['PAID', 'IN_MAKING', 'SHIPPED', 'DELIVERED'].includes(req.status);
    const isLegacyAdvance = req.status === 'ADVANCE_PAID' && !isPaid;
    const isClosedUnpaid = !isPaid && ['REJECTED', 'CANCELLED'].includes(req.status);

    const paidAmount = Number(req.amountPaid || req.advancePaid || 0);
    const systemEstimate = Number(req.systemCalculatedEstimate || 0);
    const quotedPrice = Number(req.estimatedPrice || 0);
    const effectiveTotal = Number(req.finalPayableAmount || quotedPrice || 0);
    const paymentRef = req.razorpayPaymentId || req.utrNumber;
    const paymentMethodLabel =
        req.paymentMethod === 'LUXERESIN_PAY' ? 'LuxeResin Pay' : 'Razorpay';

    const [status, setStatus] = useState(req.status || 'PENDING');
    const [estimatedPrice, setEstimatedPrice] = useState(
        quotedPrice > 0 ? String(quotedPrice) : systemEstimate > 0 ? String(systemEstimate) : ''
    );
    const [adminNotes, setAdminNotes] = useState(req.adminNotes || '');
    const [extendValidityDays, setExtendValidityDays] = useState('7');
    const [updating, setUpdating] = useState(false);

    // Shipment Tracking inline form
    const [showShipmentForm, setShowShipmentForm] = useState(false);
    const [shipmentForm, setShipmentForm] = useState({
        courierName: req.shipment?.courierName || '',
        awbNumber: req.shipment?.awbNumber || '',
        trackingUrl: req.shipment?.trackingUrl || '',
        estimatedDelivery: toDateInputValue(req.shipment?.estimatedDelivery),
    });
    const [savingShipment, setSavingShipment] = useState(false);

    // WIP Studio Photos inline upload
    const [wipCaption, setWipCaption] = useState('');
    const [uploadingWip, setUploadingWip] = useState(false);
    const [deletingPhotoId, setDeletingPhotoId] = useState(null);
    const [downloadingInvoice, setDownloadingInvoice] = useState(false);

    const wipPhotos = Array.isArray(req.wipPhotos) ? req.wipPhotos : [];
    const selectedAddons = Array.isArray(req.selectedAddons) ? req.selectedAddons : [];
    const safeRefImage = isSafeHttpUrl(req.referenceImage) ? req.referenceImage : '';
    const safeTrackingUrl = isSafeHttpUrl(req.shipment?.trackingUrl) ? req.shipment.trackingUrl : '';

    // 1-Click WhatsApp Client Alert Meta
    const clientWhatsAppPhone = extractBespokePhone(req);
    const whatsAppMeta = getBespokeWhatsAppMeta(req);

    const handleSendWhatsApp = () => {
        const message = buildBespokeWhatsAppMessage(req);
        const hadPhone = openWhatsAppAlert({ phone: clientWhatsAppPhone, message });
        if (!hadPhone) {
            toast('Opening WhatsApp — pick the client contact to send.', { icon: '💬' });
        }
    };

    const handleCopyWhatsAppMessage = async () => {
        try {
            const message = buildBespokeWhatsAppMessage(req);
            await navigator.clipboard.writeText(message);
            toast.success('WhatsApp message copied! 📋');
        } catch {
            toast.error('Could not copy message.');
        }
    };

    const handleSave = async (e) => {
        e.preventDefault();
        if (updating) return;

        const numericPrice = isPaid ? req.estimatedPrice : Math.round(Number(estimatedPrice) || 0);
        if (!isPaid && status === 'ACCEPTED' && numericPrice < 1) {
            toast.error('Please enter a valid verified quote price before accepting.');
            return;
        }

        setUpdating(true);
        const payload = {
            status,
            adminNotes: adminNotes.trim(),
        };
        if (!isPaid) {
            payload.estimatedPrice = numericPrice;
            if (status === 'ACCEPTED') {
                payload.extendValidityDays = Math.min(
                    30,
                    Math.max(1, Number(extendValidityDays) || 7)
                );
            }
        }

        await onUpdate(req._id, payload);
        setUpdating(false);
    };

    const handleShipmentSubmit = async (e) => {
        e.preventDefault();
        if (savingShipment) return;

        const cleanCourier = shipmentForm.courierName.trim();
        const cleanAwb = shipmentForm.awbNumber.trim();
        const cleanUrl = shipmentForm.trackingUrl.trim();

        if (cleanCourier.length < 2 || cleanAwb.length < 3) {
            toast.error('Enter valid Courier Name and AWB Number.');
            return;
        }
        if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
            toast.error('Tracking URL must start with https:// or http://');
            return;
        }

        setSavingShipment(true);
        const ok = await onUpdateShipment(req._id, {
            courierName: cleanCourier,
            awbNumber: cleanAwb,
            trackingUrl: cleanUrl,
            estimatedDelivery: shipmentForm.estimatedDelivery || null,
        });
        setSavingShipment(false);
        if (ok) setShowShipmentForm(false);
    };

    const handleWipFileChange = async (e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || uploadingWip) return;

        if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
            toast.error('Only JPG, PNG, or WEBP images are allowed.');
            return;
        }
        if (file.size > MAX_WIP_SIZE_MB * 1024 * 1024) {
            toast.error(`WIP photo must be under ${MAX_WIP_SIZE_MB}MB.`);
            return;
        }

        const formData = new FormData();
        formData.append('image', file);
        if (wipCaption.trim()) {
            formData.append('caption', wipCaption.trim().slice(0, 160));
        }

        setUploadingWip(true);
        const ok = await onUploadWip(req._id, formData);
        setUploadingWip(false);
        if (ok) setWipCaption('');
    };

    const handleDownloadBespokeInvoice = async () => {
        if (!req?._id || downloadingInvoice) return;
        try {
            setDownloadingInvoice(true);
            await downloadBespokeInvoicePdf(req);
            toast.success('Bespoke Invoice PDF downloaded! 📄');
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to download invoice PDF.'));
        } finally {
            setDownloadingInvoice(false);
        }
    };

    const handleRemoveWip = async (photoId) => {
        if (deletingPhotoId) return;
        setDeletingPhotoId(photoId);
        await onDeleteWip(req._id, photoId);
        setDeletingPhotoId(null);
    };

    return (
        <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-6 sm:p-8 shadow-xl hover:border-[#D4AF37]/30 transition-all duration-300">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                {/* 1. LEFT: REFERENCE IMAGE, CUSTOMER INFO & WIP STUDIO PHOTOS */}
                <div className="lg:col-span-4 flex flex-col justify-between space-y-4">
                    <div>
                        <div className="w-full aspect-square rounded-xl overflow-hidden border border-white/10 bg-[#111] mb-4 relative group">
                            {safeRefImage ? (
                                <>
                                    <img
                                        src={safeRefImage}
                                        alt={req.theme}
                                        loading="lazy"
                                        decoding="async"
                                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                                    />
                                    <a
                                        href={safeRefImage}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="absolute bottom-3 right-3 bg-black/80 text-[#D4AF37] text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded border border-[#D4AF37]/30 hover:bg-[#D4AF37] hover:text-black transition-colors"
                                    >
                                        View Full Image ↗
                                    </a>
                                </>
                            ) : (
                                <div className="w-full h-full flex items-center justify-center text-gray-500 text-xs">
                                    No Image
                                </div>
                            )}
                            <span className="absolute top-3 left-3 bg-black/75 text-white/90 text-[10px] font-mono font-black px-2.5 py-1 rounded border border-white/15">
                                #{req._id?.slice(-6).toUpperCase()}
                            </span>
                        </div>

                        <div className="bg-[#111111] p-4 rounded-xl border border-white/5 space-y-1">
                            <p className="text-[10px] font-black text-gray-500 uppercase tracking-[0.2em] mb-1">
                                Requested By
                            </p>
                            <p className="text-sm font-bold text-white">
                                {req.user?.full_name || req.user?.name || 'Valued Client'}
                            </p>
                            <p className="text-xs text-gray-400 break-all">
                                {req.user?.email || 'No email'}
                            </p>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 mt-2 border-t border-white/5">
                                <p className="text-[10px] text-gray-500 font-bold uppercase tracking-wider">
                                    Submitted: {formatShortDate(req.createdAt)}
                                </p>
                                {req.neededByDate && (
                                    <span className="text-[10px] font-black text-amber-300 bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 rounded">
                                        Event: {formatShortDate(req.neededByDate)}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* STUDIO WIP PROGRESS PHOTOS (Paid Orders Only — Max 4) */}
                    {isPaid && (
                        <div className="bg-[#111111] p-4 rounded-xl border border-white/10 space-y-3">
                            <div className="flex items-center justify-between">
                                <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.2em]">
                                    📸 Studio WIP Proof ({wipPhotos.length}/4)
                                </p>
                            </div>

                            {wipPhotos.length > 0 && (
                                <div className="grid grid-cols-2 gap-2">
                                    {wipPhotos.map((photo) => (
                                        <div
                                            key={photo._id}
                                            className="relative rounded-lg overflow-hidden border border-white/10 bg-black group"
                                        >
                                            <a
                                                href={isSafeHttpUrl(photo.url) ? photo.url : '#'}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="block aspect-square"
                                            >
                                                <img
                                                    src={photo.url}
                                                    alt={photo.caption || 'WIP Progress'}
                                                    loading="lazy"
                                                    decoding="async"
                                                    className="w-full h-full object-cover"
                                                />
                                            </a>
                                            {photo.caption && (
                                                <p className="text-[9px] text-gray-300 px-1.5 py-1 truncate bg-black/80">
                                                    {photo.caption}
                                                </p>
                                            )}
                                            <button
                                                type="button"
                                                disabled={deletingPhotoId === photo._id}
                                                onClick={() => handleRemoveWip(photo._id)}
                                                title="Delete WIP Photo"
                                                className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-black/80 hover:bg-red-600 text-white text-[10px] font-black flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
                                            >
                                                ✕
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            )}

                            {wipPhotos.length < 4 && (
                                <div className="space-y-2 pt-1">
                                    <input
                                        type="text"
                                        value={wipCaption}
                                        onChange={(e) => setWipCaption(e.target.value)}
                                        maxLength={160}
                                        placeholder="Stage caption (e.g. Base resin pour done)"
                                        className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3 py-2 text-[11px] text-white outline-none"
                                    />
                                    <label
                                        className={`block w-full text-center py-2 rounded-lg border border-dashed border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest text-[#D4AF37] hover:bg-[#D4AF37]/10 transition-colors cursor-pointer ${
                                            uploadingWip ? 'opacity-50 pointer-events-none' : ''
                                        }`}
                                    >
                                        {uploadingWip ? 'Uploading Photo...' : '+ Upload WIP Photo'}
                                        <input
                                            type="file"
                                            accept="image/jpeg,image/png,image/webp"
                                            onChange={handleWipFileChange}
                                            className="hidden"
                                        />
                                    </label>
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* 2. MIDDLE: ART SPECS, PAYMENT PROOF, SHIPPING & AWB TRACKING */}
                <div className="lg:col-span-4 flex flex-col justify-between space-y-5">
                    <div>
                        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3 mb-4">
                            <div>
                                <span className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.2em] block">
                                    {req.theme}
                                </span>
                                <h3 className="text-xl font-black text-white tracking-tight">
                                    {req.shape} Frame
                                </h3>
                                {req.invoiceNumber && (
                                    <span className="inline-block mt-1 text-[10px] font-mono font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 rounded">
                                        {req.invoiceNumber}
                                    </span>
                                )}
                            </div>
                            <span
                                className={`px-3 py-1 text-[10px] font-black uppercase tracking-widest rounded border shrink-0 ${
                                    isPaid || isLegacyAdvance
                                        ? 'bg-green-500/10 text-green-400 border-green-500/30'
                                        : req.status === 'ACCEPTED'
                                          ? 'bg-[#D4AF37]/10 text-[#D4AF37] border-[#D4AF37]/30'
                                          : isClosedUnpaid
                                            ? 'bg-red-500/10 text-red-400 border-red-500/30'
                                            : 'bg-white/5 text-gray-300 border-white/10'
                                }`}
                            >
                                {req.status?.replace(/_/g, ' ')}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 mb-3">
                            <div className="bg-[#111] p-3 rounded-lg border border-white/5">
                                <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest">
                                    Dimensions
                                </p>
                                <p className="text-xs font-bold text-gray-200 mt-0.5">
                                    {req.dimensions}
                                </p>
                                {req.isCustomSize && req.widthInches && req.heightInches && (
                                    <p className="text-[10px] font-mono text-[#D4AF37] mt-0.5">
                                        {req.widthInches}&quot; W × {req.heightInches}&quot; H
                                    </p>
                                )}
                            </div>
                            <div className="bg-[#111] p-3 rounded-lg border border-white/5">
                                <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest">
                                    Engraving ({req.textTone === 'WHITE' ? 'Pearl White' : 'Gold Foil'})
                                </p>
                                <p className="text-xs font-bold text-[#D4AF37] mt-0.5 break-words">
                                    {req.customText || 'None'}
                                </p>
                            </div>
                        </div>

                        {/* SELECTED STUDIO ADD-ONS */}
                        {selectedAddons.length > 0 && (
                            <div className="bg-[#111] p-3 rounded-lg border border-white/5 mb-3">
                                <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest mb-1.5">
                                    Selected Studio Add-ons
                                </p>
                                <div className="flex flex-wrap gap-1.5">
                                    {selectedAddons.map((addon, i) => (
                                        <span
                                            key={`${addon.name}-${i}`}
                                            className="px-2 py-0.5 text-[10px] font-bold rounded bg-[#D4AF37]/10 text-[#FCF6BA] border border-[#D4AF37]/25"
                                        >
                                            {addon.name} (+₹{Number(addon.price || 0).toLocaleString('en-IN')})
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* SYSTEM DYNAMIC ESTIMATE BREAKDOWN */}
                        {systemEstimate > 0 && (
                            <div className="bg-[#111] p-3 rounded-lg border border-[#D4AF37]/20 mb-3">
                                <div className="flex items-center justify-between">
                                    <span className="text-[9px] font-black text-gray-400 uppercase tracking-widest">
                                        System Config Estimate
                                    </span>
                                    <span className="text-xs font-mono font-black text-[#D4AF37]">
                                        ₹{systemEstimate.toLocaleString('en-IN')}
                                    </span>
                                </div>
                                {req.priceBreakdown && (
                                    <p className="text-[10px] text-gray-500 mt-1 font-mono">
                                        Theme ₹{req.priceBreakdown.themeBasePrice || 0} + Size ₹
                                        {req.priceBreakdown.sizePrice || 0}
                                        {req.priceBreakdown.shapeExtraPrice > 0
                                            ? ` + Shape ₹${req.priceBreakdown.shapeExtraPrice}`
                                            : ''}
                                        {req.priceBreakdown.addonsTotal > 0
                                            ? ` + Add-ons ₹${req.priceBreakdown.addonsTotal}`
                                            : ''}
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="bg-[#111] p-3.5 rounded-lg border border-white/5 mb-4">
                            <p className="text-[9px] font-black text-gray-500 uppercase tracking-widest mb-1">
                                Customer Vision / Instructions
                            </p>
                            <p className="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap">
                                {req.description}
                            </p>
                        </div>

                        {/* FULL PAYMENT PROOF BOX */}
                        {isPaid || paymentRef ? (
                            <div className="bg-green-950/20 border border-green-500/30 rounded-xl p-4 mb-4 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="text-[10px] font-black uppercase tracking-[0.18em] text-green-400">
                                        {isPaid
                                            ? `✅ 100% Paid (${paymentMethodLabel})`
                                            : '✅ Legacy Advance Paid'}
                                    </span>
                                    <span className="text-sm font-black text-white font-mono">
                                        ₹{paidAmount.toLocaleString('en-IN')}
                                    </span>
                                </div>
                                {req.couponCode && Number(req.discountAmount) > 0 && (
                                    <div className="flex justify-between text-[10px] font-bold text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded border border-emerald-500/20">
                                        <span>Coupon: {req.couponCode}</span>
                                        <span>
                                            -₹{Number(req.discountAmount).toLocaleString('en-IN')}
                                        </span>
                                    </div>
                                )}
                                {paymentRef && (
                                    <div className="bg-black/60 p-2.5 rounded border border-green-500/20 flex items-center justify-between gap-2">
                                        <span className="text-[10px] text-gray-400 font-bold uppercase tracking-wider shrink-0">
                                            Ref ID:
                                        </span>
                                        <span className="text-xs font-mono font-black text-[#D4AF37] tracking-wider select-all truncate">
                                            {paymentRef}
                                        </span>
                                    </div>
                                )}
                                <p className="text-[10px] text-gray-400 font-bold flex justify-between">
                                    <span>Balance Due:</span>
                                    <span className="text-emerald-400 font-mono">
                                        ₹{Math.max(0, effectiveTotal - paidAmount).toLocaleString('en-IN')}
                                    </span>
                                </p>
                                {canDownloadBespokeInvoice(req) && (
                                    <button
                                        type="button"
                                        disabled={downloadingInvoice}
                                        onClick={handleDownloadBespokeInvoice}
                                        className="w-full mt-2 py-2 px-3 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                        {downloadingInvoice
                                            ? 'Generating PDF...'
                                            : '📄 Download Bespoke Invoice PDF'}
                                    </button>
                                )}
                            </div>
                        ) : (
                            <div className="bg-[#111] border border-white/5 rounded-xl p-3.5 mb-4 text-center">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                                    {isClosedUnpaid
                                        ? `Closed (${req.status})`
                                        : '⏳ Awaiting 100% Prepaid Payment'}
                                </p>
                                {req.quoteExpiresAt && req.status === 'ACCEPTED' && (
                                    <p className="text-[10px] text-amber-400/90 mt-1">
                                        Quote valid until: {formatShortDate(req.quoteExpiresAt)}
                                    </p>
                                )}
                            </div>
                        )}

                        {/* SHIPPING ADDRESS BOX */}
                        {req.shippingAddress && req.shippingAddress.address && (
                            <div className="bg-[#111111] border border-[#D4AF37]/30 rounded-xl p-4 mb-4">
                                <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.2em] mb-2">
                                    📍 Delivery Address
                                </p>
                                <p className="text-xs font-bold text-white">
                                    {req.shippingAddress.fullName}
                                </p>
                                <p className="text-xs font-bold text-[#D4AF37] mt-0.5">
                                    📞 {req.shippingAddress.phone}
                                </p>
                                <p className="text-xs text-gray-300 mt-1.5 leading-relaxed">
                                    {req.shippingAddress.address}, {req.shippingAddress.city}
                                    {req.shippingAddress.state ? `, ${req.shippingAddress.state}` : ''} -{' '}
                                    <span className="font-bold text-white">
                                        {req.shippingAddress.pincode}
                                    </span>
                                </p>
                            </div>
                        )}

                        {/* COURIER / AWB DISPATCH TRACKING (Paid Orders) */}
                        {isPaid && (
                            <div className="bg-[#111111] border border-white/10 rounded-xl p-4 space-y-3">
                                <div className="flex items-center justify-between">
                                    <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.2em]">
                                        🚚 Dispatch &amp; AWB Tracking
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => setShowShipmentForm((v) => !v)}
                                        className="text-[10px] font-black uppercase tracking-wider text-gray-300 hover:text-[#D4AF37] cursor-pointer"
                                    >
                                        {showShipmentForm
                                            ? 'Close'
                                            : req.shipment?.awbNumber
                                              ? 'Edit AWB'
                                              : '+ Add AWB'}
                                    </button>
                                </div>

                                {req.shipment?.awbNumber && !showShipmentForm && (
                                    <div className="text-xs space-y-1 text-gray-300">
                                        <p>
                                            <span className="text-gray-500">Courier:</span>{' '}
                                            <strong className="text-white">
                                                {req.shipment.courierName}
                                            </strong>
                                        </p>
                                        <p className="font-mono">
                                            <span className="text-gray-500 font-sans">AWB:</span>{' '}
                                            <strong className="text-[#D4AF37] select-all">
                                                {req.shipment.awbNumber}
                                            </strong>
                                        </p>
                                        {safeTrackingUrl && (
                                            <a
                                                href={safeTrackingUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="inline-block text-[10px] font-black uppercase tracking-wider text-[#D4AF37] underline mt-1"
                                            >
                                                Open Tracking Link ↗
                                            </a>
                                        )}
                                    </div>
                                )}

                                {showShipmentForm && (
                                    <form onSubmit={handleShipmentSubmit} className="space-y-2.5">
                                        <input
                                            type="text"
                                            required
                                            placeholder="Courier (e.g. BlueDart, Delhivery)"
                                            value={shipmentForm.courierName}
                                            onChange={(e) =>
                                                setShipmentForm((p) => ({
                                                    ...p,
                                                    courierName: e.target.value,
                                                }))
                                            }
                                            className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3 py-2 text-xs text-white outline-none"
                                        />
                                        <input
                                            type="text"
                                            required
                                            placeholder="AWB / Tracking Number"
                                            value={shipmentForm.awbNumber}
                                            onChange={(e) =>
                                                setShipmentForm((p) => ({
                                                    ...p,
                                                    awbNumber: e.target.value,
                                                }))
                                            }
                                            className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3 py-2 text-xs font-mono text-white outline-none"
                                        />
                                        <input
                                            type="url"
                                            placeholder="Tracking URL (https://...)"
                                            value={shipmentForm.trackingUrl}
                                            onChange={(e) =>
                                                setShipmentForm((p) => ({
                                                    ...p,
                                                    trackingUrl: e.target.value,
                                                }))
                                            }
                                            className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3 py-2 text-xs text-white outline-none"
                                        />
                                        <div>
                                            <label className="text-[9px] font-bold uppercase tracking-wider text-gray-500 block mb-1">
                                                Est. Delivery (Optional)
                                            </label>
                                            <input
                                                type="date"
                                                value={shipmentForm.estimatedDelivery}
                                                onChange={(e) =>
                                                    setShipmentForm((p) => ({
                                                        ...p,
                                                        estimatedDelivery: e.target.value,
                                                    }))
                                                }
                                                className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3 py-2 text-xs text-white outline-none"
                                            />
                                        </div>
                                        <button
                                            type="submit"
                                            disabled={savingShipment}
                                            className="w-full py-2.5 bg-[#D4AF37] text-black text-[10px] font-black uppercase tracking-widest rounded-lg hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
                                        >
                                            {savingShipment
                                                ? 'Saving Dispatch...'
                                                : 'Save & Mark Shipped'}
                                        </button>
                                    </form>
                                )}
                            </div>
                        )}
                    </div>
                </div>

                {/* 3. RIGHT: ADMIN QUOTATION, STATUS FORM & 1-CLICK WHATSAPP ALERT */}
                <div className="lg:col-span-4 bg-[#111111] p-5 rounded-xl border border-white/5 flex flex-col justify-between gap-4">
                    <form onSubmit={handleSave} className="space-y-4">
                        <div className="flex items-center justify-between border-b border-white/10 pb-3">
                            <h4 className="text-xs font-black uppercase tracking-[0.2em] text-[#D4AF37]">
                                Admin Action &amp; Quote
                            </h4>
                            {isPaid && (
                                <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    🔒 Non-Refundable
                                </span>
                            )}
                        </div>

                        <div>
                            <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 block mb-1.5">
                                Order Status
                            </label>
                            <select
                                value={status}
                                onChange={(e) => setStatus(e.target.value)}
                                className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3.5 py-2.5 text-xs font-bold text-white outline-none"
                            >
                                {!isPaid ? (
                                    <>
                                        <option value="PENDING">Pending (Need to Review)</option>
                                        <option value="REVIEWING">Reviewing</option>
                                        <option value="ACCEPTED">
                                            Accepted (Ready for 100% Payment)
                                        </option>
                                        <option value="REJECTED">Rejected</option>
                                        <option value="CANCELLED">Cancelled (Unpaid Only)</option>
                                    </>
                                ) : (
                                    <>
                                        <option value="PAID">Full Paid (Verified)</option>
                                        <option value="IN_MAKING">In Making (Work Started)</option>
                                        <option value="SHIPPED">Shipped</option>
                                        <option value="DELIVERED">Delivered</option>
                                    </>
                                )}
                            </select>
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-1.5">
                                <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                                    Verified Quote Price (₹) {isPaid && '— Locked'}
                                </label>
                                {!isPaid && systemEstimate > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => setEstimatedPrice(String(systemEstimate))}
                                        className="text-[9px] font-black uppercase tracking-wider text-[#D4AF37] hover:underline cursor-pointer"
                                    >
                                        Use Est. ₹{systemEstimate.toLocaleString('en-IN')}
                                    </button>
                                )}
                            </div>
                            <input
                                type="number"
                                min="0"
                                placeholder="e.g. 5000"
                                value={estimatedPrice}
                                disabled={isPaid}
                                onChange={(e) => setEstimatedPrice(e.target.value)}
                                className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3.5 py-2.5 text-sm font-black font-mono text-[#D4AF37] outline-none disabled:opacity-50"
                            />
                        </div>

                        {!isPaid && status === 'ACCEPTED' && (
                            <div>
                                <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 block mb-1.5">
                                    Quote Validity (Days)
                                </label>
                                <input
                                    type="number"
                                    min="1"
                                    max="30"
                                    value={extendValidityDays}
                                    onChange={(e) => setExtendValidityDays(e.target.value)}
                                    className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3.5 py-2 text-xs font-bold font-mono text-white outline-none"
                                />
                            </div>
                        )}

                        <div>
                            <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 block mb-1.5">
                                Studio Notes for Customer
                            </label>
                            <textarea
                                rows="3"
                                maxLength={1500}
                                placeholder="Write timeline, artist confirmation, or crafting notes..."
                                value={adminNotes}
                                onChange={(e) => setAdminNotes(e.target.value)}
                                className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg p-3 text-xs text-white outline-none"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={updating}
                            className="w-full py-3.5 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black uppercase tracking-[0.2em] text-xs rounded-lg hover:opacity-90 transition-all shadow-lg cursor-pointer disabled:opacity-50"
                        >
                            {updating ? 'Updating Vault...' : 'Update Request'}
                        </button>
                    </form>

                    {/* 1-CLICK WHATSAPP CLIENT ALERT STRIP */}
                    {!isClosedUnpaid && (
                        <div className="pt-3 border-t border-white/10 space-y-2">
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handleSendWhatsApp}
                                    className="flex-1 py-2.5 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500 text-emerald-300 hover:text-black border border-emerald-500/40 text-[10px] font-black uppercase tracking-[0.16em] transition-colors cursor-pointer"
                                >
                                    💬 {whatsAppMeta.label} ↗
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCopyWhatsAppMessage}
                                    title="Copy ready-made message"
                                    className="px-3 py-2.5 rounded-lg bg-white/5 hover:bg-white/15 text-gray-300 hover:text-white border border-white/10 text-[10px] font-black uppercase tracking-wider transition-colors cursor-pointer"
                                >
                                    Copy
                                </button>
                            </div>
                            <p className="text-[9px] text-gray-500 font-semibold">
                                {clientWhatsAppPhone
                                    ? `Direct WhatsApp ready (+${clientWhatsAppPhone})`
                                    : 'No phone saved yet — opens WhatsApp to pick contact'}
                            </p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
};

// ============================================================================
// 2. DYNAMIC BESPOKE STUDIO PRICING & CONFIG EDITOR (Admin Control Center)
// ============================================================================
const BespokeConfigEditor = ({ initialConfig, onSave }) => {
    const [saving, setSaving] = useState(false);

    const [themes, setThemes] = useState(() =>
        (initialConfig?.themes || []).map((t) => ({ ...t }))
    );
    const [shapes, setShapes] = useState(() =>
        (initialConfig?.shapes || []).map((s) => ({ ...s }))
    );
    const [sizes, setSizes] = useState(() =>
        (initialConfig?.sizes || []).map((s) => ({ ...s }))
    );
    const [addons, setAddons] = useState(() =>
        (initialConfig?.addons || []).map((a) => ({ ...a }))
    );
    const [customSizePricing, setCustomSizePricing] = useState(() => ({
        enabled: initialConfig?.customSizePricing?.enabled ?? true,
        ratePerSqInch: initialConfig?.customSizePricing?.ratePerSqInch ?? 18,
        minWidthInches: initialConfig?.customSizePricing?.minWidthInches ?? 6,
        maxWidthInches: initialConfig?.customSizePricing?.maxWidthInches ?? 48,
        minHeightInches: initialConfig?.customSizePricing?.minHeightInches ?? 6,
        maxHeightInches: initialConfig?.customSizePricing?.maxHeightInches ?? 48,
        minCustomSizePrice: initialConfig?.customSizePricing?.minCustomSizePrice ?? 1499,
    }));
    const [maxActiveUnpaidRequests, setMaxActiveUnpaidRequests] = useState(
        initialConfig?.maxActiveUnpaidRequests ?? 2
    );
    const [quoteValidityDays, setQuoteValidityDays] = useState(
        initialConfig?.quoteValidityDays ?? 7
    );
    const [allowCoupons, setAllowCoupons] = useState(initialConfig?.allowCoupons ?? true);

    const updateListItem = (setter, index, field, value) => {
        setter((prev) =>
            prev.map((item, idx) => (idx === index ? { ...item, [field]: value } : item))
        );
    };

    const removeListItem = (setter, index) => {
        setter((prev) => prev.filter((_, idx) => idx !== index));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving) return;

        const payload = {
            themes: themes.map((t, idx) => {
                const label = String(t.label || '').trim();
                const value = String(t.value || label).trim();
                const fallbackCode = value
                    .toUpperCase()
                    .replace(/[^A-Z0-9]+/g, '_')
                    .replace(/^_|_$/g, '')
                    .slice(0, 32);
                return {
                    code: String(t.code || fallbackCode || `THEME_${idx + 1}`)
                        .trim()
                        .toUpperCase(),
                    value,
                    label,
                    tag: String(t.tag || '').trim(),
                    basePrice: Math.max(0, Number(t.basePrice) || 0),
                    isActive: Boolean(t.isActive),
                    sortOrder: idx + 1,
                };
            }),
            shapes: shapes.map((s, idx) => {
                const label = String(s.label || '').trim();
                return {
                    value: String(s.value || label).trim(),
                    label,
                    icon: String(s.icon || '◯').trim(),
                    extraPrice: Math.max(0, Number(s.extraPrice) || 0),
                    isActive: Boolean(s.isActive),
                    sortOrder: idx + 1,
                };
            }),
            sizes: sizes.map((s, idx) => ({
                label: String(s.label || '').trim(),
                widthInches: Number(s.widthInches) || 12,
                heightInches: Number(s.heightInches) || 12,
                price: Math.max(0, Number(s.price) || 0),
                isActive: Boolean(s.isActive),
                sortOrder: idx + 1,
            })),
            addons: addons.map((a, idx) => ({
                name: String(a.name || '').trim(),
                description: String(a.description || '').trim(),
                price: Math.max(0, Number(a.price) || 0),
                isActive: Boolean(a.isActive),
                sortOrder: idx + 1,
            })),
            customSizePricing: {
                enabled: Boolean(customSizePricing.enabled),
                ratePerSqInch: Math.max(1, Number(customSizePricing.ratePerSqInch) || 18),
                minWidthInches: Math.max(4, Number(customSizePricing.minWidthInches) || 6),
                maxWidthInches: Math.min(72, Number(customSizePricing.maxWidthInches) || 48),
                minHeightInches: Math.max(4, Number(customSizePricing.minHeightInches) || 6),
                maxHeightInches: Math.min(72, Number(customSizePricing.maxHeightInches) || 48),
                minCustomSizePrice: Math.max(0, Number(customSizePricing.minCustomSizePrice) || 0),
            },
            maxActiveUnpaidRequests: Math.min(
                10,
                Math.max(1, parseInt(maxActiveUnpaidRequests, 10) || 2)
            ),
            quoteValidityDays: Math.min(30, Math.max(1, parseInt(quoteValidityDays, 10) || 7)),
            allowCoupons: Boolean(allowCoupons),
        };

        setSaving(true);
        await onSave(payload);
        setSaving(false);
    };

    return (
        <form onSubmit={handleSubmit} className="space-y-8">
            {/* A. ANTI-BOT, QUOTE VALIDITY & COUPON RULES */}
            <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-6 space-y-5">
                <h2 className="text-xs font-black uppercase tracking-[0.22em] text-[#D4AF37] border-b border-white/10 pb-3">
                    01. Studio Guards &amp; Business Rules
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                    <div className="bg-[#111] p-4 rounded-xl border border-white/5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 block mb-2">
                            Max Active Unpaid Quotes / User
                        </label>
                        <input
                            type="number"
                            min="1"
                            max="10"
                            value={maxActiveUnpaidRequests}
                            onChange={(e) => setMaxActiveUnpaidRequests(e.target.value)}
                            className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3.5 py-2.5 text-sm font-black font-mono text-[#D4AF37] outline-none"
                        />
                        <p className="text-[10px] text-gray-500 mt-1.5">
                            Anti-bot cap: user must pay or withdraw before placing more.
                        </p>
                    </div>

                    <div className="bg-[#111] p-4 rounded-xl border border-white/5">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 block mb-2">
                            Default Quote Validity (Days)
                        </label>
                        <input
                            type="number"
                            min="1"
                            max="30"
                            value={quoteValidityDays}
                            onChange={(e) => setQuoteValidityDays(e.target.value)}
                            className="w-full bg-[#050505] border border-white/15 focus:border-[#D4AF37] rounded-lg px-3.5 py-2.5 text-sm font-black font-mono text-[#D4AF37] outline-none"
                        />
                        <p className="text-[10px] text-gray-500 mt-1.5">
                            Prevents stale quotes from being paid months later.
                        </p>
                    </div>

                    <div className="bg-[#111] p-4 rounded-xl border border-white/5 flex flex-col justify-between">
                        <label className="text-[10px] font-black uppercase tracking-widest text-gray-400 block mb-2">
                            Promo Coupons on Bespoke
                        </label>
                        <label className="inline-flex items-center gap-3 cursor-pointer mt-1">
                            <input
                                type="checkbox"
                                checked={allowCoupons}
                                onChange={(e) => setAllowCoupons(e.target.checked)}
                                className="w-4 h-4 accent-[#D4AF37] cursor-pointer"
                            />
                            <span className="text-xs font-bold text-white">
                                {allowCoupons ? 'Enabled at Payment Step' : 'Disabled'}
                            </span>
                        </label>
                        <p className="text-[10px] text-gray-500 mt-2">
                            Applies only after you verify and accept a quote.
                        </p>
                    </div>
                </div>
            </div>

            {/* B. DYNAMIC PRESET SIZES & PRICES */}
            <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div>
                        <h2 className="text-xs font-black uppercase tracking-[0.22em] text-[#D4AF37]">
                            02. Preset Sizes &amp; Dynamic Prices
                        </h2>
                        <p className="text-[11px] text-gray-500 mt-0.5">
                            Create, edit, increase/decrease size prices — reflects live on Customer page.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() =>
                            setSizes((prev) => [
                                ...prev,
                                {
                                    label: '16x16 Inches',
                                    widthInches: 16,
                                    heightInches: 16,
                                    price: 3199,
                                    isActive: true,
                                },
                            ])
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer"
                    >
                        + Add Size
                    </button>
                </div>

                <div className="space-y-3">
                    {sizes.map((size, idx) => (
                        <div
                            key={idx}
                            className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-[#111] p-3.5 rounded-xl border border-white/5 items-end"
                        >
                            <div className="md:col-span-4">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Size Label
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={size.label}
                                    onChange={(e) =>
                                        updateListItem(setSizes, idx, 'label', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs font-bold text-white outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Width (in)
                                </label>
                                <input
                                    type="number"
                                    step="0.5"
                                    min="4"
                                    max="72"
                                    required
                                    value={size.widthInches}
                                    onChange={(e) =>
                                        updateListItem(setSizes, idx, 'widthInches', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono font-bold text-white outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Height (in)
                                </label>
                                <input
                                    type="number"
                                    step="0.5"
                                    min="4"
                                    max="72"
                                    required
                                    value={size.heightInches}
                                    onChange={(e) =>
                                        updateListItem(setSizes, idx, 'heightInches', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono font-bold text-white outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Price (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    required
                                    value={size.price}
                                    onChange={(e) =>
                                        updateListItem(setSizes, idx, 'price', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono font-black text-[#D4AF37] outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2 flex items-center justify-between gap-2 pb-1">
                                <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-gray-300 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={size.isActive !== false}
                                        onChange={(e) =>
                                            updateListItem(setSizes, idx, 'isActive', e.target.checked)
                                        }
                                        className="accent-[#D4AF37]"
                                    />
                                    Active
                                </label>
                                {sizes.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => removeListItem(setSizes, idx)}
                                        className="px-2.5 py-1.5 rounded bg-red-500/10 hover:bg-red-500/25 text-red-400 text-[10px] font-black uppercase cursor-pointer"
                                    >
                                        Del
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>

                {/* CUSTOM WIDTH x HEIGHT FORMULA */}
                <div className="mt-4 pt-4 border-t border-white/10">
                    <div className="flex items-center justify-between mb-3">
                        <p className="text-[11px] font-black uppercase tracking-widest text-white">
                            Custom Width × Height Formula
                        </p>
                        <label className="inline-flex items-center gap-2 text-xs font-bold text-[#D4AF37] cursor-pointer">
                            <input
                                type="checkbox"
                                checked={customSizePricing.enabled}
                                onChange={(e) =>
                                    setCustomSizePricing((p) => ({ ...p, enabled: e.target.checked }))
                                }
                                className="accent-[#D4AF37]"
                            />
                            Enable Custom Sizing
                        </label>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-3 bg-[#111] p-4 rounded-xl border border-white/5">
                        {[
                            { key: 'ratePerSqInch', label: '₹ / Sq. Inch' },
                            { key: 'minCustomSizePrice', label: 'Min Price (₹)' },
                            { key: 'minWidthInches', label: 'Min W (in)' },
                            { key: 'maxWidthInches', label: 'Max W (in)' },
                            { key: 'minHeightInches', label: 'Min H (in)' },
                            { key: 'maxHeightInches', label: 'Max H (in)' },
                        ].map((f) => (
                            <div key={f.key}>
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    {f.label}
                                </label>
                                <input
                                    type="number"
                                    value={customSizePricing[f.key]}
                                    onChange={(e) =>
                                        setCustomSizePricing((p) => ({
                                            ...p,
                                            [f.key]: e.target.value,
                                        }))
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-2.5 py-2 text-xs font-mono font-bold text-[#D4AF37] outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* C. DYNAMIC ART THEMES */}
            <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <h2 className="text-xs font-black uppercase tracking-[0.22em] text-[#D4AF37]">
                        03. Art Themes &amp; Base Prices
                    </h2>
                    <button
                        type="button"
                        onClick={() =>
                            setThemes((prev) => [
                                ...prev,
                                {
                                    code: `THEME_${prev.length + 1}`,
                                    label: 'New Theme',
                                    value: 'New Bespoke Theme',
                                    tag: 'Special',
                                    basePrice: 800,
                                    isActive: true,
                                },
                            ])
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest transition-colors cursor-pointer"
                    >
                        + Add Theme
                    </button>
                </div>

                <div className="space-y-3">
                    {themes.map((theme, idx) => (
                        <div
                            key={idx}
                            className="grid grid-cols-1 md:grid-cols-12 gap-3 bg-[#111] p-3.5 rounded-xl border border-white/5 items-end"
                        >
                            <div className="md:col-span-3">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Card Label
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={theme.label}
                                    onChange={(e) =>
                                        updateListItem(setThemes, idx, 'label', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs font-bold text-white outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-3">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Full Theme Name
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={theme.value}
                                    onChange={(e) =>
                                        updateListItem(setThemes, idx, 'value', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs text-gray-200 outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Tag
                                </label>
                                <input
                                    type="text"
                                    value={theme.tag || ''}
                                    onChange={(e) =>
                                        updateListItem(setThemes, idx, 'tag', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs text-gray-300 outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2">
                                <label className="text-[9px] font-bold uppercase text-gray-500 block mb-1">
                                    Base Price (₹)
                                </label>
                                <input
                                    type="number"
                                    min="0"
                                    required
                                    value={theme.basePrice}
                                    onChange={(e) =>
                                        updateListItem(setThemes, idx, 'basePrice', e.target.value)
                                    }
                                    className="w-full bg-[#050505] border border-white/15 rounded-lg px-3 py-2 text-xs font-mono font-black text-[#D4AF37] outline-none focus:border-[#D4AF37]"
                                />
                            </div>
                            <div className="md:col-span-2 flex items-center justify-between gap-2 pb-1">
                                <label className="inline-flex items-center gap-1.5 text-[10px] font-bold text-gray-300 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={theme.isActive !== false}
                                        onChange={(e) =>
                                            updateListItem(setThemes, idx, 'isActive', e.target.checked)
                                        }
                                        className="accent-[#D4AF37]"
                                    />
                                    Active
                                </label>
                                {themes.length > 1 && (
                                    <button
                                        type="button"
                                        onClick={() => removeListItem(setThemes, idx)}
                                        className="px-2.5 py-1.5 rounded bg-red-500/10 hover:bg-red-500/25 text-red-400 text-[10px] font-black uppercase cursor-pointer"
                                    >
                                        Del
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            {/* D. SHAPES & STUDIO ADD-ONS */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* SHAPES */}
                <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                        <h2 className="text-xs font-black uppercase tracking-[0.22em] text-[#D4AF37]">
                            04. Mold Shapes
                        </h2>
                        <button
                            type="button"
                            onClick={() =>
                                setShapes((prev) => [
                                    ...prev,
                                    { label: 'Oval', value: 'Oval', icon: '⬭', extraPrice: 150, isActive: true },
                                ])
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest cursor-pointer"
                        >
                            + Shape
                        </button>
                    </div>
                    <div className="space-y-2.5">
                        {shapes.map((shape, idx) => (
                            <div
                                key={idx}
                                className="grid grid-cols-12 gap-2 bg-[#111] p-3 rounded-xl border border-white/5 items-center"
                            >
                                <input
                                    type="text"
                                    value={shape.icon || ''}
                                    onChange={(e) =>
                                        updateListItem(setShapes, idx, 'icon', e.target.value)
                                    }
                                    className="col-span-2 bg-[#050505] border border-white/15 rounded-lg px-2 py-1.5 text-center text-sm text-white outline-none"
                                />
                                <input
                                    type="text"
                                    required
                                    value={shape.label}
                                    onChange={(e) => {
                                        const val = e.target.value;
                                        setShapes((prev) =>
                                            prev.map((item, i) =>
                                                i === idx ? { ...item, label: val, value: val } : item
                                            )
                                        );
                                    }}
                                    className="col-span-4 bg-[#050505] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none"
                                />
                                <input
                                    type="number"
                                    min="0"
                                    value={shape.extraPrice}
                                    onChange={(e) =>
                                        updateListItem(setShapes, idx, 'extraPrice', e.target.value)
                                    }
                                    placeholder="+₹"
                                    className="col-span-3 bg-[#050505] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-[#D4AF37] outline-none"
                                />
                                <div className="col-span-3 flex items-center justify-end gap-2">
                                    <input
                                        type="checkbox"
                                        checked={shape.isActive !== false}
                                        onChange={(e) =>
                                            updateListItem(setShapes, idx, 'isActive', e.target.checked)
                                        }
                                        className="accent-[#D4AF37]"
                                    />
                                    {shapes.length > 1 && (
                                        <button
                                            type="button"
                                            onClick={() => removeListItem(setShapes, idx)}
                                            className="text-red-400 hover:text-red-300 text-xs font-black cursor-pointer"
                                        >
                                            ✕
                                        </button>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>

                {/* STUDIO ADD-ONS */}
                <div className="bg-[#0a0a0a] border border-white/10 rounded-2xl p-6 space-y-4">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                        <h2 className="text-xs font-black uppercase tracking-[0.22em] text-[#D4AF37]">
                            05. Optional Add-ons
                        </h2>
                        <button
                            type="button"
                            onClick={() =>
                                setAddons((prev) => [
                                    ...prev,
                                    { name: 'Premium Add-on', description: '', price: 399, isActive: true },
                                ])
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#D4AF37]/15 hover:bg-[#D4AF37] text-[#D4AF37] hover:text-black border border-[#D4AF37]/40 text-[10px] font-black uppercase tracking-widest cursor-pointer"
                        >
                            + Add-on
                        </button>
                    </div>
                    <div className="space-y-2.5">
                        {addons.map((addon, idx) => (
                            <div
                                key={idx}
                                className="bg-[#111] p-3 rounded-xl border border-white/5 space-y-2"
                            >
                                <div className="grid grid-cols-12 gap-2 items-center">
                                    <input
                                        type="text"
                                        required
                                        value={addon.name}
                                        onChange={(e) =>
                                            updateListItem(setAddons, idx, 'name', e.target.value)
                                        }
                                        placeholder="Add-on name"
                                        className="col-span-6 bg-[#050505] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white outline-none"
                                    />
                                    <input
                                        type="number"
                                        min="0"
                                        required
                                        value={addon.price}
                                        onChange={(e) =>
                                            updateListItem(setAddons, idx, 'price', e.target.value)
                                        }
                                        placeholder="₹ Price"
                                        className="col-span-3 bg-[#050505] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-[#D4AF37] outline-none"
                                    />
                                    <div className="col-span-3 flex items-center justify-end gap-2">
                                        <input
                                            type="checkbox"
                                            checked={addon.isActive !== false}
                                            onChange={(e) =>
                                                updateListItem(
                                                    setAddons,
                                                    idx,
                                                    'isActive',
                                                    e.target.checked
                                                )
                                            }
                                            className="accent-[#D4AF37]"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => removeListItem(setAddons, idx)}
                                            className="text-red-400 hover:text-red-300 text-xs font-black cursor-pointer"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                </div>
                                <input
                                    type="text"
                                    value={addon.description || ''}
                                    onChange={(e) =>
                                        updateListItem(setAddons, idx, 'description', e.target.value)
                                    }
                                    placeholder="Short description shown to customer"
                                    className="w-full bg-[#050505] border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] text-gray-300 outline-none"
                                />
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="flex justify-end">
                <button
                    type="submit"
                    disabled={saving}
                    className="px-8 py-4 bg-gradient-to-r from-[#BF953F] via-[#FCF6BA] to-[#B38728] text-black font-black uppercase tracking-[0.2em] text-xs rounded-xl hover:opacity-90 transition-all shadow-lg cursor-pointer disabled:opacity-50"
                >
                    {saving ? 'Publishing Live Config...' : 'Save & Publish Studio Pricing'}
                </button>
            </div>
        </form>
    );
};

// ============================================================================
// 3. MAIN ADMIN BESPOKE CONSOLE (Live Socket.IO + Pro Filtering + Config Tab)
// ============================================================================
const AdminCustomRequests = () => {
    const dispatch = useDispatch();
    const { requests = [], adminConfig, loading, adminError } = useSelector(
        (state) => state.customArt
    );

    const [activeTab, setActiveTab] = useState('REQUESTS');
    const [statusFilter, setStatusFilter] = useState('ALL');
    const [searchQuery, setSearchQuery] = useState('');

    // Keep latest requests snapshot in ref for smart realtime toast detection (no re-subscribes)
    const requestsRef = useRef(requests);
    useEffect(() => {
        requestsRef.current = requests;
    }, [requests]);

    useEffect(() => {
        dispatch(fetchAdminCustomRequests());
        dispatch(fetchAdminBespokeConfig());
    }, [dispatch]);

    // REALTIME PRIVATE ADMIN SOCKET LISTENER (Zero Refresh Required)
    useEffect(() => {
        const { socket, release } = acquireSharedSocket();

        const handleCustomArtUpdated = (updatedReq) => {
            if (!updatedReq?._id) return;

            const prevReq = requestsRef.current.find((r) => r._id === updatedReq._id);
            dispatch(updateCustomArtLive(updatedReq));

            const shortId = updatedReq._id.slice(-6).toUpperCase();
            const customerName =
                updatedReq.user?.full_name || updatedReq.user?.name || 'Customer';

            if (!prevReq) {
                toast.success(
                    `🎨 New Bespoke Quote #${shortId} from ${customerName} (${updatedReq.theme})`,
                    { id: `bespoke-new-${updatedReq._id}`, duration: 5500 }
                );
                return;
            }

            if (
                prevReq.paymentStatus !== 'COMPLETED' &&
                updatedReq.paymentStatus === 'COMPLETED'
            ) {
                const paidAmt = Number(
                    updatedReq.amountPaid ||
                        updatedReq.finalPayableAmount ||
                        updatedReq.estimatedPrice ||
                        0
                );
                const method =
                    updatedReq.paymentMethod === 'LUXERESIN_PAY' ? 'LuxeResin Pay' : 'Razorpay';
                toast.success(
                    `💰 Bespoke #${shortId} Paid! ₹${paidAmt.toLocaleString('en-IN')} via ${method}`,
                    { id: `bespoke-paid-${updatedReq._id}`, duration: 6000 }
                );
                return;
            }

            if (prevReq.status !== 'CANCELLED' && updatedReq.status === 'CANCELLED') {
                toast(`ℹ️ Unpaid quote #${shortId} was withdrawn by ${customerName}.`, {
                    id: `bespoke-withdrawn-${updatedReq._id}`,
                });
            }
        };

        socket.on('custom-art-updated', handleCustomArtUpdated);

        return () => {
            socket.off('custom-art-updated', handleCustomArtUpdated);
            release();
        };
    }, [dispatch]);

    const handleUpdateRequest = async (id, updateData) => {
        try {
            await dispatch(updateAdminCustomRequest({ id, updateData })).unwrap();
            toast.success('Bespoke request updated live! ✨');
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to update request'));
        }
    };

    const handleUpdateShipment = async (id, shipmentData) => {
        try {
            await dispatch(updateCustomArtShipment({ id, shipmentData })).unwrap();
            toast.success('AWB tracking attached & customer notified! 🚚');
            return true;
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to update shipment'));
            return false;
        }
    };

    const handleUploadWip = async (id, formData) => {
        try {
            await dispatch(uploadCustomArtWipPhoto({ id, formData })).unwrap();
            toast.success('Studio WIP photo uploaded live! 📸');
            return true;
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to upload WIP photo'));
            return false;
        }
    };

    const handleDeleteWip = async (id, photoId) => {
        try {
            await dispatch(deleteCustomArtWipPhoto({ id, photoId })).unwrap();
            toast.success('WIP photo removed.');
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to remove WIP photo'));
        }
    };

    const handleSaveConfig = async (payload) => {
        try {
            await dispatch(updateAdminBespokeConfig(payload)).unwrap();
            toast.success('Dynamic Bespoke Studio pricing published live! 🚀');
        } catch (err) {
            toast.error(getErrorMessage(err, 'Failed to save studio configuration'));
        }
    };

    const counts = useMemo(() => {
        const list = Array.isArray(requests) ? requests : [];
        return {
            ALL: list.length,
            REVIEW: list.filter((r) => ['PENDING', 'REVIEWING'].includes(r.status)).length,
            AWAITING: list.filter((r) => ['ACCEPTED', 'AWAITING_ADVANCE'].includes(r.status)).length,
            ACTIVE_PAID: list.filter((r) =>
                ['PAID', 'ADVANCE_PAID', 'IN_MAKING'].includes(r.status)
            ).length,
            DISPATCHED: list.filter((r) => ['SHIPPED', 'DELIVERED'].includes(r.status)).length,
            CLOSED: list.filter((r) => ['REJECTED', 'CANCELLED'].includes(r.status)).length,
        };
    }, [requests]);

    const filteredRequests = useMemo(() => {
        const list = Array.isArray(requests) ? requests : [];
        const q = searchQuery.trim().toLowerCase();

        return list.filter((req) => {
            if (statusFilter === 'REVIEW' && !['PENDING', 'REVIEWING'].includes(req.status)) {
                return false;
            }
            if (
                statusFilter === 'AWAITING' &&
                !['ACCEPTED', 'AWAITING_ADVANCE'].includes(req.status)
            ) {
                return false;
            }
            if (
                statusFilter === 'ACTIVE_PAID' &&
                !['PAID', 'ADVANCE_PAID', 'IN_MAKING'].includes(req.status)
            ) {
                return false;
            }
            if (statusFilter === 'DISPATCHED' && !['SHIPPED', 'DELIVERED'].includes(req.status)) {
                return false;
            }
            if (statusFilter === 'CLOSED' && !['REJECTED', 'CANCELLED'].includes(req.status)) {
                return false;
            }

            if (!q) return true;
            const hay = [
                req._id,
                req.invoiceNumber,
                req.theme,
                req.shape,
                req.dimensions,
                req.user?.full_name,
                req.user?.name,
                req.user?.email,
            ]
                .filter(Boolean)
                .join(' ')
                .toLowerCase();

            return hay.includes(q);
        });
    }, [requests, statusFilter, searchQuery]);

    if (loading && requests.length === 0) {
        return (
            <div className="py-20 text-center text-gray-400 font-bold uppercase tracking-widest text-xs animate-pulse">
                Loading Bespoke Vault...
            </div>
        );
    }

    if (adminError && requests.length === 0) {
        return (
            <div className="py-20 text-center text-red-500 font-bold uppercase tracking-widest text-xs">
                {adminError}
            </div>
        );
    }

    return (
        <div className="space-y-8">
            {/* HEADER + MODE SWITCH */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-white/10 pb-6">
                <div>
                    <div className="flex items-center gap-2">
                        <p className="text-[10px] font-black text-[#D4AF37] uppercase tracking-[0.25em]">
                            VIP Customizations • Live Sync
                        </p>
                        <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    </div>
                    <h1 className="text-3xl font-black text-white tracking-tight mt-1">
                        Bespoke Art Studio Console
                    </h1>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <div className="bg-[#111] border border-white/10 p-1 rounded-xl flex items-center gap-1">
                        <button
                            type="button"
                            onClick={() => setActiveTab('REQUESTS')}
                            className={`px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all cursor-pointer ${
                                activeTab === 'REQUESTS'
                                    ? 'bg-[#D4AF37] text-black shadow'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            Commissions ({counts.ALL})
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveTab('CONFIG')}
                            className={`px-4 py-2 rounded-lg text-[11px] font-black uppercase tracking-widest transition-all cursor-pointer ${
                                activeTab === 'CONFIG'
                                    ? 'bg-[#D4AF37] text-black shadow'
                                    : 'text-gray-400 hover:text-white'
                            }`}
                        >
                            ⚙ Sizes &amp; Pricing
                        </button>
                    </div>
                </div>
            </div>

            {activeTab === 'CONFIG' ? (
                adminConfig ? (
                    <BespokeConfigEditor
                        key={adminConfig.updatedAt || 'bespoke-config'}
                        initialConfig={adminConfig}
                        onSave={handleSaveConfig}
                    />
                ) : (
                    <div className="py-16 text-center text-gray-400 text-xs font-bold uppercase tracking-widest">
                        Loading Studio Pricing Configuration...
                    </div>
                )
            ) : (
                <>
                    {/* FILTER PILLS & SEARCH BAR */}
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div className="flex flex-wrap gap-2">
                            {[
                                { key: 'ALL', label: `All (${counts.ALL})` },
                                { key: 'REVIEW', label: `Needs Quote (${counts.REVIEW})` },
                                { key: 'AWAITING', label: `Awaiting Pay (${counts.AWAITING})` },
                                { key: 'ACTIVE_PAID', label: `Paid / Making (${counts.ACTIVE_PAID})` },
                                { key: 'DISPATCHED', label: `Shipped / Done (${counts.DISPATCHED})` },
                                { key: 'CLOSED', label: `Closed (${counts.CLOSED})` },
                            ].map((pill) => (
                                <button
                                    key={pill.key}
                                    type="button"
                                    onClick={() => setStatusFilter(pill.key)}
                                    className={`px-3.5 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest border transition-all cursor-pointer ${
                                        statusFilter === pill.key
                                            ? 'bg-[#D4AF37]/15 text-[#D4AF37] border-[#D4AF37]/50'
                                            : 'bg-[#111] text-gray-400 border-white/10 hover:text-white'
                                    }`}
                                >
                                    {pill.label}
                                </button>
                            ))}
                        </div>

                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder="Search client, #ref, theme..."
                            className="w-full md:w-64 bg-[#111] border border-white/15 focus:border-[#D4AF37] rounded-xl px-4 py-2 text-xs text-white placeholder-gray-500 outline-none"
                        />
                    </div>

                    {filteredRequests.length === 0 ? (
                        <div className="bg-[#0a0a0a] border border-white/5 rounded-2xl p-16 text-center">
                            <span className="text-4xl block mb-3">🎨</span>
                            <p className="text-gray-400 font-bold uppercase tracking-widest text-xs">
                                No matching custom requests found.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-6">
                            {filteredRequests.map((req) => (
                                <BespokeRequestCard
                                    key={`${req._id}-${req.status}-${req.estimatedPrice}-${req.paymentStatus}-${req.updatedAt}`}
                                    req={req}
                                    onUpdate={handleUpdateRequest}
                                    onUpdateShipment={handleUpdateShipment}
                                    onUploadWip={handleUploadWip}
                                    onDeleteWip={handleDeleteWip}
                                />
                            ))}
                        </div>
                    )}
                </>
            )}
        </div>
    );
};

export default AdminCustomRequests;