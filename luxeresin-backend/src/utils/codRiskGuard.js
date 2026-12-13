import StoreSettings from '../models/StoreSettings.js';

// Exact active statuses from backend/models/Order.js
const ACTIVE_COD_STATUSES = ['PLACED', 'PROCESSING', 'SHIPPED'];

export const evaluateCodEligibility = async ({
    user,
    totalAmount = 0,
    pincode = '',
    OrderModel = null,
}) => {
    const settings = await StoreSettings.getConfig();

    const policy = {
        codEnabled: settings.codEnabled,
        codMinOrderAmount: settings.codMinOrderAmount,
        codMaxOrderAmount: settings.codMaxOrderAmount,
        maxActiveCodOrdersPerUser: settings.maxActiveCodOrdersPerUser,
        blockedCodPincodes: settings.blockedCodPincodes || [],
    };

    if (!settings.codEnabled) {
        return {
            allowed: false,
            code: 'COD_DISABLED',
            reason: 'Cash on Delivery is temporarily unavailable. Please pay via Razorpay or LuxeResin Pay.',
            policy,
        };
    }

    if (user?.codBlocked || (user?.rtoCount || 0) >= settings.autoBlockRtoThreshold) {
        return {
            allowed: false,
            code: 'USER_COD_BLOCKED',
            reason: 'COD is disabled for this account due to prior unaccepted deliveries. Please use Online Payment or LuxeResin Pay.',
            policy,
        };
    }

    const numericTotal = Number(totalAmount) || 0;

    if (numericTotal > 0 && numericTotal < settings.codMinOrderAmount) {
        return {
            allowed: false,
            code: 'BELOW_MIN_AMOUNT',
            reason: `COD is available on orders of ₹${settings.codMinOrderAmount.toLocaleString('en-IN')} and above.`,
            policy,
        };
    }

    if (numericTotal > settings.codMaxOrderAmount) {
        return {
            allowed: false,
            code: 'ABOVE_MAX_AMOUNT',
            reason: `For security, COD is capped at ₹${settings.codMaxOrderAmount.toLocaleString('en-IN')}. Please use Razorpay or LuxeResin Pay for this order.`,
            policy,
        };
    }

    // O(1) Hash Set lookup from RAM cache
    const cleanPin = String(pincode || '').trim();
    if (cleanPin && settings.blockedPincodeSet?.has(cleanPin)) {
        return {
            allowed: false,
            code: 'PINCODE_BLOCKED',
            reason: `COD is not serviceable for PIN code ${cleanPin}. Prepaid insured delivery is available.`,
            policy,
        };
    }

    // O(log N) Partial B-Tree Index count (COD-only index on Order)
    if (user?._id && OrderModel) {
        const activeCodCount = await OrderModel.countDocuments({
            user: user._id,
            paymentMethod: 'COD',
            orderStatus: { $in: ACTIVE_COD_STATUSES },
        }).maxTimeMS(2500);

        if (activeCodCount >= settings.maxActiveCodOrdersPerUser) {
            return {
                allowed: false,
                code: 'MAX_ACTIVE_COD_REACHED',
                reason: `You already have ${activeCodCount} active COD orders in progress. Please use Online Payment or LuxeResin Pay.`,
                policy,
            };
        }
    }

    return {
        allowed: true,
        code: 'ELIGIBLE',
        reason: '',
        policy,
    };
};