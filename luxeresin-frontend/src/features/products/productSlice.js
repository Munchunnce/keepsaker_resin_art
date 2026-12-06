import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axiosInstance from '../../services/axiosInstance';

export const fetchProducts = createAsyncThunk(
    'products/fetchAll',
    async (queryParams = {}, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get('/products', { params: queryParams });
            return response.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to fetch products');
        }
    }
);

export const fetchProductBySlug = createAsyncThunk(
    'products/fetchSingle',
    async (slug, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.get(`/products/${slug}`);
            return response.data;
        } catch (error) {
            return rejectWithValue(
                error.response?.data?.message || 'Failed to fetch product details'
            );
        }
    }
);

export const createProduct = createAsyncThunk(
    'product/createProduct',
    async (productData, { rejectWithValue }) => {
        try {
            const response = await axiosInstance.post('/products', productData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            return response.data;
        } catch (error) {
            return rejectWithValue(error.response?.data?.message || 'Failed to create artifact');
        }
    }
);

const DEFAULT_META = {
    totalProducts: 0,
    currentPage: 1,
    totalPages: 1,
    limit: 12,
};

const initialState = {
    items: [],
    meta: DEFAULT_META,
    loading: true,
    error: null,
    currentProduct: null,
    singleLoading: true,
    singleError: null,
};

const productSlice = createSlice({
    name: 'products',
    initialState,
    reducers: {
        clearSingleProduct: (state) => {
            state.currentProduct = null;
            state.singleLoading = true;
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(fetchProducts.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(fetchProducts.fulfilled, (state, action) => {
                const payload = action.payload;
                state.items =
                    payload?.products ||
                    payload?.data ||
                    (Array.isArray(payload) ? payload : []);
                state.meta = payload?.meta || {
                    ...DEFAULT_META,
                    totalProducts: state.items.length,
                };
                state.loading = false;
            })
            .addCase(fetchProducts.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            .addCase(fetchProductBySlug.pending, (state) => {
                state.singleLoading = true;
                state.singleError = null;
            })
            .addCase(fetchProductBySlug.fulfilled, (state, action) => {
                state.currentProduct = action.payload?.data || action.payload;
                state.singleLoading = false;
            })
            .addCase(fetchProductBySlug.rejected, (state, action) => {
                state.singleLoading = false;
                state.singleError = action.payload;
            })

            .addCase(createProduct.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(createProduct.fulfilled, (state, action) => {
                state.loading = false;
                const newProduct = action.payload?.data || action.payload;
                if (newProduct) {
                    state.items.unshift(newProduct);
                }
            })
            .addCase(createProduct.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            });
    },
});

export const { clearSingleProduct } = productSlice.actions;
export default productSlice.reducer;