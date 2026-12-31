import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axiosInstance from '../../services/axiosInstance';
import { logoutUser } from '../auth/authSlice';

const ACTIVE_UNPAID_STATUSES = new Set([
    'PENDING',
    'REVIEWING',
    'ACCEPTED',
    'AWAITING_ADVANCE',
]);

const countActiveUnpaid = (list = []) => {
    const now = Date.now();
    return list.filter(
        (r) =>
            ACTIVE_UNPAID_STATUSES.has(r?.status) &&
            r?.paymentStatus !== 'COMPLETED' &&
            r?.paymentStatus !== 'REFUNDED' &&
            (!r?.quoteExpiresAt || new Date(r.quoteExpiresAt).getTime() > now)
    ).length;
};

const upsertById = (list, item, prependIfMissing = false) => {
    if (!item?._id) return;
    const idx = list.findIndex((r) => r._id === item._id);
    if (idx !== -1) {
        list[idx] = item;
    } else if (prependIfMissing) {
        list.unshift(item);
    }
};

// 0. Public Dynamic Bespoke Config (Themes, Shapes, Sizes, Prices, Add-ons)
export const fetchBespokeConfig = createAsyncThunk(
    'customArt/fetchConfig',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/custom-art/config');
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to load studio configuration'
            );
        }
    }
);

// 1. Customer Request Submit (Supports FormData + Idempotency Header)
export const submitCustomRequest = createAsyncThunk(
    'customArt/submitRequest',
    async (payload, { rejectWithValue }) => {
        try {
            const isFormData = payload instanceof FormData;
            const formData = isFormData ? payload : payload?.formData;
            const idempotencyKey = isFormData
                ? formData.get('idempotencyKey')
                : payload?.idempotencyKey;

            const headers = {};
            if (idempotencyKey) {
                headers['x-idempotency-key'] = String(idempotencyKey);
            }

            const response = await axiosInstance.post('/custom-art', formData, { headers });
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to submit request'
            );
        }
    }
);

// 2. Customer Apni Requests + Unpaid Quota Meta Dekhe
export const fetchMyCustomRequests = createAsyncThunk(
    'customArt/fetchMyRequests',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/custom-art/my-requests');
            return {
                requests: Array.isArray(response.data?.data) ? response.data.data : [],
                meta: response.data?.meta || null,
            };
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to fetch your requests'
            );
        }
    }
);

// 2B. Customer Withdraw Unpaid Quote (Frees active slot; blocked once paid)
export const withdrawCustomArtRequest = createAsyncThunk(
    'customArt/withdrawRequest',
    async (id, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.put(`/custom-art/${id}/withdraw`);
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to withdraw request'
            );
        }
    }
);

// 2C. Preview Coupon on Approved Quote
export const applyBespokeCoupon = createAsyncThunk(
    'customArt/applyCoupon',
    async ({ id, code }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(`/custom-art/${id}/apply-coupon`, {
                code,
            });
            return {
                requestId: id,
                message: response.data?.message,
                ...response.data?.data,
            };
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to apply coupon'
            );
        }
    }
);

// 3A. Create Razorpay Order for 100% Full Payment (Optional Coupon Supported)
export const createCustomArtPaymentOrder = createAsyncThunk(
    'customArt/createPaymentOrder',
    async ({ id, shippingAddress, couponCode = null }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(`/custom-art/${id}/create-payment`, {
                shippingAddress,
                ...(couponCode ? { couponCode } : {}),
            });
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to initiate Razorpay payment'
            );
        }
    }
);

// 3B. Verify Razorpay Signature & Confirm Full Paid Order
export const verifyCustomArtPayment = createAsyncThunk(
    'customArt/verifyPayment',
    async ({ id, verificationData }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(
                `/custom-art/${id}/verify-payment`,
                verificationData
            );
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Payment verification failed'
            );
        }
    }
);

// 3C. Pay Full Quote via LuxeResin Pay (6-Digit PIN + Optional Coupon)
export const payCustomArtWithWallet = createAsyncThunk(
    'customArt/payWithWallet',
    async ({ id, walletPin, shippingAddress, couponCode = null }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(`/custom-art/${id}/pay-wallet`, {
                walletPin,
                shippingAddress,
                ...(couponCode ? { couponCode } : {}),
            });
            return {
                request: response.data?.data,
                walletBalanceInRupees: response.data?.walletBalanceInRupees,
                message: response.data?.message,
            };
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'LuxeResin Pay payment failed'
            );
        }
    }
);

// 4. Admin Saari Requests Dekhe
export const fetchAdminCustomRequests = createAsyncThunk(
    'customArt/fetchAdminRequests',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/admin/custom-art');
            return Array.isArray(response.data?.data) ? response.data.data : [];
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to fetch requests'
            );
        }
    }
);

// 5. Admin Status/Price Update Kare
export const updateAdminCustomRequest = createAsyncThunk(
    'customArt/updateRequest',
    async ({ id, updateData }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.put(`/admin/custom-art/${id}`, updateData);
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to update request'
            );
        }
    }
);

// 6. Admin Dynamic Config Read & Update
export const fetchAdminBespokeConfig = createAsyncThunk(
    'customArt/fetchAdminConfig',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/admin/custom-art/config');
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to load admin bespoke config'
            );
        }
    }
);

export const updateAdminBespokeConfig = createAsyncThunk(
    'customArt/updateAdminConfig',
    async (configPayload, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.put('/admin/custom-art/config', configPayload);
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to save bespoke configuration'
            );
        }
    }
);

// 7. Admin Dispatch / Shipment Tracking
export const updateCustomArtShipment = createAsyncThunk(
    'customArt/updateShipment',
    async ({ id, shipmentData }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.patch(
                `/admin/custom-art/${id}/shipment`,
                shipmentData
            );
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to update shipment tracking'
            );
        }
    }
);

// 8. Admin Studio WIP Photos Upload & Delete
export const uploadCustomArtWipPhoto = createAsyncThunk(
    'customArt/uploadWipPhoto',
    async ({ id, formData }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(
                `/admin/custom-art/${id}/wip-photo`,
                formData
            );
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to upload studio WIP photo'
            );
        }
    }
);

export const deleteCustomArtWipPhoto = createAsyncThunk(
    'customArt/deleteWipPhoto',
    async ({ id, photoId }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.delete(
                `/admin/custom-art/${id}/wip-photo/${photoId}`
            );
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to delete WIP photo'
            );
        }
    }
);

const resetUserScopedState = (state) => {
    state.requests = [];
    state.myRequests = [];
    state.adminConfig = null;
    state.adminLoaded = false;
    state.myMeta = {
        activeUnpaidCount: 0,
        maxActiveUnpaidRequests: state.config?.maxActiveUnpaidRequests || 2,
        allowCoupons: state.config?.allowCoupons ?? true,
    };
    state.loading = false;
    state.submitting = false;
    state.actionLoading = false;
    state.error = null;
    state.adminError = null;
};

const customArtSlice = createSlice({
    name: 'customArt',
    initialState: {
        requests: [],
        myRequests: [],
        myMeta: {
            activeUnpaidCount: 0,
            maxActiveUnpaidRequests: 2,
            allowCoupons: true,
        },
        config: null,
        adminConfig: null,
        configLoading: false,
        configError: null,
        adminLoaded: false,
        loading: false,
        submitting: false,
        actionLoading: false,
        error: null,
        adminError: null,
    },
    reducers: {
        clearCustomArtError: (state) => {
            state.error = null;
            state.adminError = null;
            state.configError = null;
        },
        updateCustomArtLive: (state, action) => {
            const updated = action.payload;
            if (!updated?._id) return;

            const myIdx = state.myRequests.findIndex((r) => r._id === updated._id);
            if (myIdx !== -1) {
                state.myRequests[myIdx] = updated;
                state.myMeta.activeUnpaidCount = countActiveUnpaid(state.myRequests);
            }

            if (state.adminLoaded) {
                upsertById(state.requests, updated, true);
            } else {
                upsertById(state.requests, updated, false);
            }
        },
    },
    extraReducers: (builder) => {
        builder
            // Public Config
            .addCase(fetchBespokeConfig.pending, (state) => {
                state.configLoading = true;
                state.configError = null;
            })
            .addCase(fetchBespokeConfig.fulfilled, (state, action) => {
                state.configLoading = false;
                state.configError = null;
                state.config = action.payload || null;
                if (action.payload?.maxActiveUnpaidRequests) {
                    state.myMeta.maxActiveUnpaidRequests = action.payload.maxActiveUnpaidRequests;
                }
                if (typeof action.payload?.allowCoupons === 'boolean') {
                    state.myMeta.allowCoupons = action.payload.allowCoupons;
                }
            })
            .addCase(fetchBespokeConfig.rejected, (state, action) => {
                state.configLoading = false;
                state.configError = action.payload;
            })

            // Submit Request
            .addCase(submitCustomRequest.pending, (state) => {
                state.loading = true;
                state.submitting = true;
                state.error = null;
            })
            .addCase(submitCustomRequest.fulfilled, (state, action) => {
                state.loading = false;
                state.submitting = false;
                state.error = null;
                const created = action.payload;
                if (!created?._id) return;

                upsertById(state.myRequests, created, true);
                state.myMeta.activeUnpaidCount = countActiveUnpaid(state.myRequests);

                if (state.adminLoaded) {
                    upsertById(state.requests, created, true);
                }
            })
            .addCase(submitCustomRequest.rejected, (state, action) => {
                state.loading = false;
                state.submitting = false;
                state.error = action.payload;
            })

            // Fetch My Requests
            .addCase(fetchMyCustomRequests.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(fetchMyCustomRequests.fulfilled, (state, action) => {
                state.loading = false;
                state.error = null;
                const list = action.payload?.requests || [];
                state.myRequests = list;
                state.myMeta = {
                    activeUnpaidCount:
                        action.payload?.meta?.activeUnpaidCount ?? countActiveUnpaid(list),
                    maxActiveUnpaidRequests:
                        action.payload?.meta?.maxActiveUnpaidRequests ??
                        state.config?.maxActiveUnpaidRequests ??
                        2,
                    allowCoupons:
                        action.payload?.meta?.allowCoupons ?? state.config?.allowCoupons ?? true,
                };
            })
            .addCase(fetchMyCustomRequests.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            // Withdraw Unpaid Request
            .addCase(withdrawCustomArtRequest.pending, (state) => {
                state.actionLoading = true;
                state.error = null;
            })
            .addCase(withdrawCustomArtRequest.fulfilled, (state, action) => {
                state.actionLoading = false;
                const updated = action.payload;
                if (!updated?._id) return;
                upsertById(state.myRequests, updated, false);
                upsertById(state.requests, updated, false);
                state.myMeta.activeUnpaidCount = countActiveUnpaid(state.myRequests);
            })
            .addCase(withdrawCustomArtRequest.rejected, (state, action) => {
                state.actionLoading = false;
                state.error = action.payload;
            })

            // Verify Razorpay Payment
            .addCase(verifyCustomArtPayment.fulfilled, (state, action) => {
                state.error = null;
                const updated = action.payload;
                if (!updated?._id) return;
                upsertById(state.myRequests, updated, false);
                upsertById(state.requests, updated, false);
                state.myMeta.activeUnpaidCount = countActiveUnpaid(state.myRequests);
            })
            .addCase(verifyCustomArtPayment.rejected, (state, action) => {
                state.error = action.payload;
            })

            // Pay with LuxeResin Pay Wallet
            .addCase(payCustomArtWithWallet.pending, (state) => {
                state.actionLoading = true;
                state.error = null;
            })
            .addCase(payCustomArtWithWallet.fulfilled, (state, action) => {
                state.actionLoading = false;
                const updated = action.payload?.request;
                if (!updated?._id) return;
                upsertById(state.myRequests, updated, false);
                upsertById(state.requests, updated, false);
                state.myMeta.activeUnpaidCount = countActiveUnpaid(state.myRequests);
            })
            .addCase(payCustomArtWithWallet.rejected, (state, action) => {
                state.actionLoading = false;
                state.error = action.payload;
            })

            // Admin Fetch All Requests
            .addCase(fetchAdminCustomRequests.pending, (state) => {
                state.loading = true;
                state.adminError = null;
            })
            .addCase(fetchAdminCustomRequests.fulfilled, (state, action) => {
                state.loading = false;
                state.adminError = null;
                state.adminLoaded = true;
                state.requests = Array.isArray(action.payload) ? action.payload : [];
            })
            .addCase(fetchAdminCustomRequests.rejected, (state, action) => {
                state.loading = false;
                state.adminError = action.payload;
            })

            // Admin Update Request / Shipment / WIP Photos
            .addCase(updateAdminCustomRequest.fulfilled, (state, action) => {
                state.adminError = null;
                const updated = action.payload;
                if (!updated?._id) return;
                upsertById(state.requests, updated, false);
                upsertById(state.myRequests, updated, false);
                state.myMeta.activeUnpaidCount = countActiveUnpaid(state.myRequests);
            })
            .addCase(updateAdminCustomRequest.rejected, (state, action) => {
                state.adminError = action.payload;
            })
            .addCase(updateCustomArtShipment.fulfilled, (state, action) => {
                const updated = action.payload;
                if (!updated?._id) return;
                upsertById(state.requests, updated, false);
                upsertById(state.myRequests, updated, false);
            })
            .addCase(uploadCustomArtWipPhoto.fulfilled, (state, action) => {
                const updated = action.payload;
                if (!updated?._id) return;
                upsertById(state.requests, updated, false);
                upsertById(state.myRequests, updated, false);
            })
            .addCase(deleteCustomArtWipPhoto.fulfilled, (state, action) => {
                const updated = action.payload;
                if (!updated?._id) return;
                upsertById(state.requests, updated, false);
                upsertById(state.myRequests, updated, false);
            })

            // Admin Dynamic Config
            .addCase(fetchAdminBespokeConfig.fulfilled, (state, action) => {
                state.adminConfig = action.payload || null;
            })
            .addCase(updateAdminBespokeConfig.fulfilled, (state, action) => {
                const updated = action.payload;
                if (!updated) return;
                state.adminConfig = updated;
                // Keep public config mirror synced immediately
                state.config = {
                    themes: (updated.themes || []).filter((t) => t.isActive !== false),
                    shapes: (updated.shapes || []).filter((s) => s.isActive !== false),
                    sizes: (updated.sizes || []).filter((s) => s.isActive !== false),
                    addons: (updated.addons || []).filter((a) => a.isActive !== false),
                    customSizePricing: updated.customSizePricing,
                    maxActiveUnpaidRequests: updated.maxActiveUnpaidRequests,
                    quoteValidityDays: updated.quoteValidityDays,
                    allowCoupons: Boolean(updated.allowCoupons),
                };
            })

            .addCase(logoutUser.fulfilled, resetUserScopedState)
            .addCase(logoutUser.rejected, resetUserScopedState);
    },
});

export const { clearCustomArtError, updateCustomArtLive } = customArtSlice.actions;
export default customArtSlice.reducer;