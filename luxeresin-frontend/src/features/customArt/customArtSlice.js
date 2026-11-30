import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axiosInstance from '../../services/axiosInstance';
import { logoutUser } from '../auth/authSlice';

// 1. Customer Request Bheje
export const submitCustomRequest = createAsyncThunk(
    'customArt/submitRequest',
    async (formData, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post('/custom-art', formData);
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to submit request');
        }
    }
);

// 2. Customer Apni Requests Dekhe
export const fetchMyCustomRequests = createAsyncThunk(
    'customArt/fetchMyRequests',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/custom-art/my-requests');
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to fetch your requests');
        }
    }
);

// 3A. Create Razorpay Order for 100% Full Payment
export const createCustomArtPaymentOrder = createAsyncThunk(
    'customArt/createPaymentOrder',
    async ({ id, shippingAddress }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(`/custom-art/${id}/create-payment`, {
                shippingAddress,
            });
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to initiate Razorpay payment');
        }
    }
);

// 3B. Verify Razorpay Signature & Confirm Full Paid Order
export const verifyCustomArtPayment = createAsyncThunk(
    'customArt/verifyPayment',
    async ({ id, verificationData }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post(`/custom-art/${id}/verify-payment`, verificationData);
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Payment verification failed');
        }
    }
);

// 4. Admin Saari Requests Dekhe
export const fetchAdminCustomRequests = createAsyncThunk(
    'customArt/fetchAdminRequests',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/admin/custom-art');
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to fetch requests');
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
            return rejectWithValue(error.response?.data?.message || 'Failed to update request');
        }
    }
);

const resetCustomArtState = (state) => {
    state.requests = [];
    state.myRequests = [];
    state.loading = false;
    state.error = null;
    state.adminError = null;
};

const customArtSlice = createSlice({
    name: 'customArt',
    initialState: {
        requests: [],
        myRequests: [],
        loading: false,
        error: null,
        adminError: null,
    },
    reducers: {
        clearCustomArtError: (state) => {
            state.error = null;
            state.adminError = null;
        },
        updateCustomArtLive: (state, action) => {
            const updated = action.payload;
            if (!updated?._id) return;

            const myIdx = state.myRequests.findIndex((r) => r._id === updated._id);
            if (myIdx !== -1) state.myRequests[myIdx] = updated;

            const adminIdx = state.requests.findIndex((r) => r._id === updated._id);
            if (adminIdx !== -1) state.requests[adminIdx] = updated;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(submitCustomRequest.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(submitCustomRequest.fulfilled, (state, action) => {
                state.loading = false;
                state.error = null;
                const created = action.payload;
                if (!created?._id) return;

                if (!state.myRequests.some((req) => req._id === created._id)) {
                    state.myRequests.unshift(created);
                }
                if (!state.requests.some((req) => req._id === created._id)) {
                    state.requests.unshift(created);
                }
            })
            .addCase(submitCustomRequest.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            .addCase(fetchMyCustomRequests.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(fetchMyCustomRequests.fulfilled, (state, action) => {
                state.loading = false;
                state.error = null;
                state.myRequests = Array.isArray(action.payload) ? action.payload : [];
            })
            .addCase(fetchMyCustomRequests.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            .addCase(verifyCustomArtPayment.fulfilled, (state, action) => {
                state.error = null;
                const updated = action.payload;
                if (!updated?._id) return;

                const myIndex = state.myRequests.findIndex((req) => req._id === updated._id);
                if (myIndex !== -1) state.myRequests[myIndex] = updated;

                const adminIndex = state.requests.findIndex((req) => req._id === updated._id);
                if (adminIndex !== -1) state.requests[adminIndex] = updated;
            })
            .addCase(verifyCustomArtPayment.rejected, (state, action) => {
                state.error = action.payload;
            })

            .addCase(fetchAdminCustomRequests.pending, (state) => {
                state.loading = true;
                state.adminError = null;
            })
            .addCase(fetchAdminCustomRequests.fulfilled, (state, action) => {
                state.loading = false;
                state.adminError = null;
                state.requests = Array.isArray(action.payload) ? action.payload : [];
            })
            .addCase(fetchAdminCustomRequests.rejected, (state, action) => {
                state.loading = false;
                state.adminError = action.payload;
            })

            .addCase(updateAdminCustomRequest.fulfilled, (state, action) => {
                state.adminError = null;
                const updated = action.payload;
                if (!updated?._id) return;

                const adminIndex = state.requests.findIndex((req) => req._id === updated._id);
                if (adminIndex !== -1) state.requests[adminIndex] = updated;

                const myIndex = state.myRequests.findIndex((req) => req._id === updated._id);
                if (myIndex !== -1) state.myRequests[myIndex] = updated;
            })
            .addCase(updateAdminCustomRequest.rejected, (state, action) => {
                state.adminError = action.payload;
            })

            .addCase(logoutUser.fulfilled, resetCustomArtState)
            .addCase(logoutUser.rejected, resetCustomArtState);
    },
});

export const { clearCustomArtError, updateCustomArtLive } = customArtSlice.actions;
export default customArtSlice.reducer;