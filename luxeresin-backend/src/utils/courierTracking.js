// O(1) Hash Map for major Indian D2C courier tracking URLs
const COURIER_URL_BUILDERS = new Map([
    ['delhivery', (awb) => `https://www.delhivery.com/track/package/${encodeURIComponent(awb)}`],
    ['bluedart', (awb) => `https://www.bluedart.com/tracking?trackno=${encodeURIComponent(awb)}`],
    ['blue dart', (awb) => `https://www.bluedart.com/tracking?trackno=${encodeURIComponent(awb)}`],
    ['dtdc', (awb) => `https://www.dtdc.in/tracking.asp?strCnno=${encodeURIComponent(awb)}`],
    ['shiprocket', (awb) => `https://shiprocket.co/tracking/${encodeURIComponent(awb)}`],
    ['indiapost', (awb) => `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?consignmentno=${encodeURIComponent(awb)}`],
    ['india post', (awb) => `https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx?consignmentno=${encodeURIComponent(awb)}`],
    ['xpressbees', (awb) => `https://www.xpressbees.com/shipment/tracking?awbNo=${encodeURIComponent(awb)}`],
    ['ecomexpress', (awb) => `https://ecomexpress.in/tracking/?awb_field=${encodeURIComponent(awb)}`],
    ['ecom express', (awb) => `https://ecomexpress.in/tracking/?awb_field=${encodeURIComponent(awb)}`],
    ['shadowfax', (awb) => `https://tracker.shadowfax.in/#/track/${encodeURIComponent(awb)}`],
]);

export const SUPPORTED_COURIERS = Object.freeze([
    'Delhivery',
    'Blue Dart',
    'DTDC',
    'Shiprocket',
    'India Post',
    'XpressBees',
    'Ecom Express',
    'Shadowfax',
]);

export const isSafeHttpsUrl = (url = '') => {
    try {
        const parsed = new URL(String(url).trim());
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
};

export const resolveTrackingUrl = ({ courierName = '', awbNumber = '', customTrackingUrl = '' }) => {
    const trimmedCustom = String(customTrackingUrl || '').trim();
    if (trimmedCustom) {
        if (!isSafeHttpsUrl(trimmedCustom)) {
            throw new Error('Tracking URL must be a valid https:// link.');
        }
        return trimmedCustom;
    }

    const cleanAwb = String(awbNumber || '').trim();
    const normalizedCourier = String(courierName || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');

    const builder = COURIER_URL_BUILDERS.get(normalizedCourier);
    return builder && cleanAwb ? builder(cleanAwb) : '';
};