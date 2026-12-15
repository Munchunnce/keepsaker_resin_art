import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../features/auth/authSlice';
import productReducer from '../features/products/productSlice';
import cartReducer from '../features/cart/cartSlice';
import orderReducer from '../features/order/orderSlice';
import customArtReducer from '../features/customArt/customArtSlice';
import couponReducer from '../features/coupon/couponSlice';
import categoryReducer from '../features/category/categorySlice';
import wishlistReducer from '../features/wishlist/wishlistSlice';


const store = configureStore({
    reducer: {
        auth: authReducer,
        products: productReducer,
        cart: cartReducer,
        order: orderReducer,
        customArt: customArtReducer,
        coupon: couponReducer,
        category: categoryReducer,
        wishlist: wishlistReducer,
    },
    // PRO-SECURITY FIX: Production mein React DevTools block kar do!
    // devTools: import.meta.env.VITE_NODE_ENV !== 'production',
    // Vite standard flag: production build mein Redux DevTools 100% disabled
    devTools: !import.meta.env.PROD,
});

export default store;