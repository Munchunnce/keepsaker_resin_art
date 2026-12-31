const isSafeHttpUrl = (url = '') => {
    try {
        const parsed = new URL(String(url).trim());
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
};

const formatDateShort = (value) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
    });
};

// Normalizes Indian mobile numbers to E.164 digits without '+' (e.g. 919876543210)
export const normalizeIndianWhatsAppPhone = (rawPhone = '') => {
    const digits = String(rawPhone || '').replace(/\D/g, '');
    if (digits.length === 10 && /^[6-9]/.test(digits)) {
        return `91${digits}`;
    }
    if (digits.length === 11 && digits.startsWith('0') && /^0[6-9]/.test(digits)) {
        return `91${digits.slice(1)}`;
    }
    if (digits.length === 12 && digits.startsWith('91') && /^91[6-9]/.test(digits)) {
        return digits;
    }
    return '';
};

export const extractBespokePhone = (req) =>
    normalizeIndianWhatsAppPhone(
        req?.shippingAddress?.phone ||
            req?.user?.phone ||
            req?.user?.address?.phone ||
            ''
    );

export const getBespokeWhatsAppMeta = (req) => {
    const isPaid =
        req?.paymentStatus === 'COMPLETED' ||
        ['PAID', 'IN_MAKING', 'SHIPPED', 'DELIVERED'].includes(req?.status);
    const wipCount = Array.isArray(req?.wipPhotos) ? req.wipPhotos.length : 0;

    if (!isPaid && ['ACCEPTED', 'AWAITING_ADVANCE'].includes(req?.status)) {
        return { stage: 'QUOTE', label: 'WhatsApp Quote Ready' };
    }
    if (req?.status === 'SHIPPED' && req?.shipment?.awbNumber) {
        return { stage: 'SHIPPED', label: 'WhatsApp AWB Tracking' };
    }
    if (req?.status === 'DELIVERED') {
        return { stage: 'DELIVERED', label: 'WhatsApp Delivery Note' };
    }
    if (isPaid && wipCount > 0) {
        return { stage: 'WIP', label: 'WhatsApp WIP Photo Alert' };
    }
    if (isPaid) {
        return { stage: 'CRAFTING', label: 'WhatsApp Crafting Update' };
    }
    return { stage: 'GENERAL', label: 'WhatsApp Client' };
};

export const buildBespokeWhatsAppMessage = (req) => {
    const clientName =
        req?.shippingAddress?.fullName ||
        req?.user?.full_name ||
        req?.user?.name ||
        'there';
    const refId = `#${String(req?._id || '').slice(-6).toUpperCase()}`;
    const theme = req?.theme || 'Bespoke Resin Art';
    const shape = req?.shape || 'Custom';
    const dimensions = req?.dimensions || 'Custom Size';
    const quotePrice = Number(req?.estimatedPrice || 0);
    const origin =
        typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : 'https://luxeresinart.in';
    const vaultUrl = `${origin}/my-orders`;

    const { stage } = getBespokeWhatsAppMeta(req);

    if (stage === 'QUOTE') {
        const validTill = req?.quoteExpiresAt
            ? `\nQuote Valid Until: ${formatDateShort(req.quoteExpiresAt)}`
            : '';
        const noteLine = req?.adminNotes ? `\nStudio Note: ${req.adminNotes}` : '';
        return [
            `Hi ${clientName}! ✨`,
            `Your custom resin quote for *${theme}* (${shape}, ${dimensions}) — Ref *${refId}* is now *Verified & Approved* at *LuxeResin Art*.`,
            ``,
            `Verified Quote: *₹${quotePrice.toLocaleString('en-IN')}* (100% Prepaid, Insured Shipping Included)${validTill}${noteLine}`,
            ``,
            `Complete your payment securely via Razorpay or LuxeResin Pay here:`,
            vaultUrl,
            ``,
            `— Team LuxeResin Art 🎨`,
        ].join('\n');
    }

    if (stage === 'SHIPPED') {
        const courier = req?.shipment?.courierName || 'Courier Partner';
        const awb = req?.shipment?.awbNumber || '';
        const trackUrl = isSafeHttpUrl(req?.shipment?.trackingUrl)
            ? `\nTrack Package: ${req.shipment.trackingUrl.trim()}`
            : '';
        const estDelivery = req?.shipment?.estimatedDelivery
            ? `\nEst. Delivery: ${formatDateShort(req.shipment.estimatedDelivery)}`
            : '';
        return [
            `Hi ${clientName}! 🚚`,
            `Great news — your bespoke masterpiece *${theme}* (${refId}) has been safely packed and dispatched!`,
            ``,
            `Courier: *${courier}*`,
            `AWB / Tracking No: *${awb}*${estDelivery}${trackUrl}`,
            ``,
            `View live status & download your invoice anytime in Your Vault:`,
            vaultUrl,
            ``,
            `— Team LuxeResin Art ✨`,
        ].join('\n');
    }

    if (stage === 'WIP') {
        const latestPhoto = req.wipPhotos[req.wipPhotos.length - 1];
        const captionLine = latestPhoto?.caption
            ? `\nUpdate: "${latestPhoto.caption}"`
            : '';
        return [
            `Hi ${clientName}! 📸`,
            `We just uploaded a fresh *Studio Work-In-Progress photo* for your bespoke *${theme}* (${refId})!${captionLine}`,
            ``,
            `Check your live crafting progress in Your Vault:`,
            vaultUrl,
            ``,
            `— Team LuxeResin Art 🎨`,
        ].join('\n');
    }

    if (stage === 'DELIVERED') {
        return [
            `Hi ${clientName}! ✨`,
            `Your handcrafted *${theme}* (${refId}) from *LuxeResin Art* has been marked *Delivered*!`,
            ``,
            `We hope it looks stunning in your space. Feel free to reply here with a photo or review — we'd love to hear from you!`,
            ``,
            `— Team LuxeResin Art 💛`,
        ].join('\n');
    }

    if (stage === 'CRAFTING') {
        return [
            `Hi ${clientName}! 🎨`,
            `Thank you for confirming your bespoke *${theme}* (${shape}, ${dimensions}) — Ref *${refId}*.`,
            `Our studio artists have locked your slot and crafting is underway. We'll share live studio progress photos soon!`,
            ``,
            `Track live status: ${vaultUrl}`,
            ``,
            `— Team LuxeResin Art ✨`,
        ].join('\n');
    }

    return [
        `Hi ${clientName}! 🎨`,
        `We received your bespoke request for *${theme}* (${shape}, ${dimensions}) — Ref *${refId}* at *LuxeResin Art*.`,
        `Our studio team is reviewing your reference image and will share your verified quote shortly.`,
        ``,
        `— Team LuxeResin Art ✨`,
    ].join('\n');
};

export const openWhatsAppAlert = ({ phone = '', message = '' }) => {
    const cleanPhone = normalizeIndianWhatsAppPhone(phone);
    const encoded = encodeURIComponent(String(message || ''));
    const url = cleanPhone
        ? `https://wa.me/${cleanPhone}?text=${encoded}`
        : `https://wa.me/?text=${encoded}`;

    window.open(url, '_blank', 'noopener,noreferrer');
    return Boolean(cleanPhone);
};