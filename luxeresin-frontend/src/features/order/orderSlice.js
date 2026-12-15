import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axiosInstance from '../../services/axiosInstance';
import { fetchCart } from '../cart/cartSlice';
import { logoutUser } from '../auth/authSlice';

// 1. PLACE ORDER THUNK
export const placeOrder = createAsyncThunk(
    'order/placeOrder',
    async (orderData, { dispatch, rejectWithValue }) => {
        try {
            const response = await axiosInstance.post('/order/checkout', orderData);
            dispatch(fetchCart());
            return response.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to place order');
        }
    }
);

// 2. FETCH MY ORDERS THUNK
export const fetchMyOrders = createAsyncThunk(
    'order/fetchMyOrders',
    async (_, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/order/my-orders');
            return response.data.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to load orders');
        }
    }
);

// 3. FETCH ALL ORDERS (ADMIN ONLY — Paginated + Search + Status Filter)
export const fetchAllOrders = createAsyncThunk(
    'order/fetchAllOrders',
    async (params = {}, { rejectWithValue }) => {
        try {
            const { page = 1, limit = 10, status = 'ALL', search = '' } = params;
            const queryParams = { page, limit };

            if (status && status !== 'ALL') {
                queryParams.status = status;
            }
            if (typeof search === 'string' && search.trim()) {
                queryParams.search = search.trim();
            }

            const response = await axiosInstance.get('/order/all', {
                params: queryParams,
            });
            return response.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to fetch admin orders');
        }
    }
);

// 4. UPDATE ORDER STATUS (ADMIN ONLY)
export const updateOrderStatus = createAsyncThunk(
    'order/updateOrderStatus',
    async ({ id, orderStatus }, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.put(`/order/${id}/status`, { orderStatus });
            return response.data.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to update status');
        }
    }
);

const DEFAULT_STATUS_COUNTS = {
    ALL: 0,
    PLACED: 0,
    PROCESSING: 0,
    SHIPPED: 0,
    DELIVERED: 0,
    RTO: 0,
    CANCELLED: 0,
};

const DEFAULT_ADMIN_META = {
    totalOrders: 0,
    currentPage: 1,
    totalPages: 1,
    limit: 10,
    statusCounts: DEFAULT_STATUS_COUNTS,
};

const orderSlice = createSlice({
    name: 'order',
    initialState: {
        currentOrder: null,
        myOrders: [],
        allOrders: [],
        adminMeta: DEFAULT_ADMIN_META,
        loading: false,
        error: null,
        adminError: null,
    },
    reducers: {
        clearCurrentOrder: (state) => {
            state.currentOrder = null;
        },
        updateOrderLive: (state, action) => {
            const updatedOrder = action.payload;
            if (!updatedOrder?._id) return;

            const myIndex = state.myOrders.findIndex((o) => o._id === updatedOrder._id);
            if (myIndex !== -1) {
                state.myOrders[myIndex] = updatedOrder;
            }

            const allIndex = state.allOrders.findIndex((o) => o._id === updatedOrder._id);
            if (allIndex !== -1) {
                state.allOrders[allIndex] = updatedOrder;
            }
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(placeOrder.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(placeOrder.fulfilled, (state, action) => {
                state.loading = false;
                state.error = null;
                state.currentOrder = action.payload?.data || null;
            })
            .addCase(placeOrder.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            .addCase(fetchMyOrders.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(fetchMyOrders.fulfilled, (state, action) => {
                state.loading = false;
                state.error = null;
                state.myOrders = Array.isArray(action.payload) ? action.payload : [];
            })
            .addCase(fetchMyOrders.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            .addCase(fetchAllOrders.pending, (state) => {
                state.loading = true;
                state.adminError = null;
            })
            .addCase(fetchAllOrders.fulfilled, (state, action) => {
                state.loading = false;
                state.adminError = null;
                const payload = action.payload;
                state.allOrders = Array.isArray(payload?.data)
                    ? payload.data
                    : Array.isArray(payload)
                    ? payload
                    : [];
                const incomingMeta = payload?.meta || {};
                state.adminMeta = {
                    ...DEFAULT_ADMIN_META,
                    ...incomingMeta,
                    totalOrders: incomingMeta.totalOrders ?? state.allOrders.length,
                    statusCounts: {
                        ...DEFAULT_STATUS_COUNTS,
                        ...(incomingMeta.statusCounts || {}),
                    },
                };
            })
            .addCase(fetchAllOrders.rejected, (state, action) => {
                state.loading = false;
                state.adminError = action.payload;
            })

            .addCase(updateOrderStatus.fulfilled, (state, action) => {
                const updatedOrder = action.payload;
                if (!updatedOrder?._id) return;

                const index = state.allOrders.findIndex((o) => o._id === updatedOrder._id);
                if (index !== -1) {
                    state.allOrders[index] = updatedOrder;
                }

                const myIndex = state.myOrders.findIndex((o) => o._id === updatedOrder._id);
                if (myIndex !== -1) {
                    state.myOrders[myIndex] = updatedOrder;
                }
            })

            .addCase(logoutUser.fulfilled, (state) => {
                state.currentOrder = null;
                state.myOrders = [];
                state.allOrders = [];
                state.adminMeta = DEFAULT_ADMIN_META;
                state.loading = false;
                state.error = null;
                state.adminError = null;
            })
            .addCase(logoutUser.rejected, (state) => {
                state.currentOrder = null;
                state.myOrders = [];
                state.allOrders = [];
                state.adminMeta = DEFAULT_ADMIN_META;
                state.loading = false;
                state.error = null;
                state.adminError = null;
            });
    },
});

export const { clearCurrentOrder, updateOrderLive } = orderSlice.actions;
export default orderSlice.reducer;