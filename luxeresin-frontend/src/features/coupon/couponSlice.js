import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axiosInstance from '../../services/axiosInstance';
import { logoutUser } from '../auth/authSlice';

// 1. FETCH ALL COUPONS (ADMIN)
export const fetchCoupons = createAsyncThunk(
    'coupon/fetchCoupons',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/admin/coupon');
            return Array.isArray(response.data?.data) ? response.data.data : [];
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to fetch coupons');
        }
    }
);

// 2. CREATE COUPON (ADMIN)
export const createCoupon = createAsyncThunk(
    'coupon/createCoupon',
    async (couponData, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post('/admin/coupon', couponData);
            return response.data?.data || null;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to forge coupon');
        }
    }
);

// 3. DELETE COUPON (ADMIN)
export const deleteCoupon = createAsyncThunk(
    'coupon/deleteCoupon',
    async (id, { rejectWithValue }) => {
        const cleanId = String(id || '').trim();
        if (!cleanId) {
            return rejectWithValue('Invalid coupon ID');
        }
        try {
            await axiosInstance.delete(`/admin/coupon/${encodeURIComponent(cleanId)}`);
            return cleanId;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to delete coupon');
        }
    }
);

const resetCouponState = (state) => {
    state.coupons = [];
    state.loading = false;
    state.deletingId = null;
    state.error = null;
    state.latestFetchRequestId = null;
};

const couponSlice = createSlice({
    name: 'coupon',
    initialState: {
        coupons: [],
        loading: false,
        deletingId: null,
        error: null,
        latestFetchRequestId: null,
    },
    reducers: {
        clearCouponsState: (state) => {
            resetCouponState(state);
        },
    },
    extraReducers: (builder) => {
        builder
            // Fetch Coupons (Stale out-of-order response guard)
            .addCase(fetchCoupons.pending, (state, action) => {
                state.loading = true;
                state.error = null;
                state.latestFetchRequestId = action.meta.requestId;
            })
            .addCase(fetchCoupons.fulfilled, (state, action) => {
                if (action.meta.requestId !== state.latestFetchRequestId) return;
                state.loading = false;
                state.coupons = Array.isArray(action.payload) ? action.payload : [];
            })
            .addCase(fetchCoupons.rejected, (state, action) => {
                if (action.meta.requestId !== state.latestFetchRequestId) return;
                state.loading = false;
                state.error = action.payload;
            })

            // Create Coupon (Duplicate-safe unshift)
            .addCase(createCoupon.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(createCoupon.fulfilled, (state, action) => {
                state.loading = false;
                const created = action.payload;
                if (created?._id) {
                    const exists = state.coupons.some((c) => c._id === created._id);
                    if (!exists) {
                        state.coupons.unshift(created);
                    }
                }
            })
            .addCase(createCoupon.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            // Delete Coupon (Full lifecycle tracking)
            .addCase(deleteCoupon.pending, (state, action) => {
                state.deletingId = action.meta.arg || null;
                state.error = null;
            })
            .addCase(deleteCoupon.fulfilled, (state, action) => {
                state.deletingId = null;
                state.coupons = state.coupons.filter((c) => c._id !== action.payload);
            })
            .addCase(deleteCoupon.rejected, (state, action) => {
                state.deletingId = null;
                state.error = action.payload;
            })

            // LOGOUT AUTO-CLEANUP (Admin coupons shared browser memory mein kabhi leak nahi honge)
            .addCase(logoutUser.fulfilled, resetCouponState)
            .addCase(logoutUser.rejected, resetCouponState);
    },
});

export const { clearCouponsState } = couponSlice.actions;
export default couponSlice.reducer;