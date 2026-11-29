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

// 3. Customer Address + UTR Number ke sath Quote Accept Karega
export const acceptCustomArtQuote = createAsyncThunk(
    'customArt/acceptQuote',
    async ({ id, paymentData }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.put(`/custom-art/${id}/accept`, paymentData);
            return response.data?.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to confirm order');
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

// Shared helper: Logout par sirf browser ki temporary Redux memory saaf karega (DB safe rahega)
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
    },
    extraReducers: (builder) => {
        builder
            // 1. Submit Custom Request (Customer)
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

            // 2. Fetch My Requests (Customer)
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

            // 3. Accept Quote (Customer — list ko bina flash kiye update + sync)
            .addCase(acceptCustomArtQuote.fulfilled, (state, action) => {
                state.error = null;
                const updated = action.payload;
                if (!updated?._id) return;

                const myIndex = state.myRequests.findIndex((req) => req._id === updated._id);
                if (myIndex !== -1) {
                    state.myRequests[myIndex] = updated;
                }

                const adminIndex = state.requests.findIndex((req) => req._id === updated._id);
                if (adminIndex !== -1) {
                    state.requests[adminIndex] = updated;
                }
            })
            .addCase(acceptCustomArtQuote.rejected, (state, action) => {
                state.error = action.payload;
            })

            // 4. Fetch All Requests (Admin — alag adminError)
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

            // 5. Update Request (Admin — dono lists sync + alag adminError)
            .addCase(updateAdminCustomRequest.fulfilled, (state, action) => {
                state.adminError = null;
                const updated = action.payload;
                if (!updated?._id) return;

                const adminIndex = state.requests.findIndex((req) => req._id === updated._id);
                if (adminIndex !== -1) {
                    state.requests[adminIndex] = updated;
                }

                const myIndex = state.myRequests.findIndex((req) => req._id === updated._id);
                if (myIndex !== -1) {
                    state.myRequests[myIndex] = updated;
                }
            })
            .addCase(updateAdminCustomRequest.rejected, (state, action) => {
                state.adminError = action.payload;
            })

            // 6. Logout Auto-Cleanup
            .addCase(logoutUser.fulfilled, resetCustomArtState)
            .addCase(logoutUser.rejected, resetCustomArtState);
    },
});

export const { clearCustomArtError } = customArtSlice.actions;
export default customArtSlice.reducer;