import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import axiosInstance from '../../services/axiosInstance';
import { logoutUser } from '../auth/authSlice';

const GUEST_STORAGE_KEY = 'lra_guest_wishlist_v1';
const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;
const MAX_GUEST_ITEMS = 50;

export const WISHLIST_COLLECTION_TAGS = [
    'Favorites',
    'Living Room',
    'Gift Ideas',
    'Wedding & Festive',
    'Bespoke Inspo',
];

const getEffectivePrice = (product) => {
    const base = Math.max(0, Number(product?.basePrice || 0));
    const disc = Math.max(0, Number(product?.discountPrice || 0));
    return disc > 0 && disc < base ? disc : base;
};

const createEmptySummary = () => ({
    totalItems: 0,
    maxItems: MAX_GUEST_ITEMS,
    totalValue: 0,
    totalSavingsFromDrops: 0,
    priceDropsCount: 0,
    backInStockCount: 0,
    tagCounts: WISHLIST_COLLECTION_TAGS.reduce((acc, t) => {
        acc[t] = 0;
        return acc;
    }, {}),
});

const DEFAULT_SHARE = {
    isShareEnabled: false,
    shareToken: null,
    shareTitle: 'My Curated Resin Art Vault',
    shareViewCount: 0,
    shareCreatedAt: null,
};

const sanitizeGuestProduct = (product) => {
    if (!product || !OBJECT_ID_REGEX.test(String(product._id || ''))) return null;
    const currentPrice = getEffectivePrice(product);
    return {
        productId: String(product._id),
        product: {
            _id: String(product._id),
            name: String(product.name || 'Resin Artifact').slice(0, 160),
            slug: String(product.slug || ''),
            description: String(product.description || '').slice(0, 300),
            images: Array.isArray(product.images) ? product.images.slice(0, 2) : [],
            basePrice: Number(product.basePrice || 0),
            discountPrice: Number(product.discountPrice || 0),
            colors: Array.isArray(product.colors) ? product.colors : [],
            sizes: Array.isArray(product.sizes) ? product.sizes : [],
            addons: Array.isArray(product.addons) ? product.addons : [],
            stock: Number(product.stock ?? 0),
            inStock: Boolean(product.inStock),
        },
        currentPrice,
        priceAtAdded: currentPrice,
        priceDropAmount: 0,
        priceDropPercent: 0,
        isBackInStock: false,
        collectionTag: 'Favorites',
        note: '',
        addedAt: new Date().toISOString(),
    };
};

export const readGuestWishlist = () => {
    try {
        const raw = localStorage.getItem(GUEST_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((entry) => OBJECT_ID_REGEX.test(String(entry?.productId || '')))
            .slice(0, MAX_GUEST_ITEMS);
    } catch {
        return [];
    }
};

const writeGuestWishlist = (items) => {
    try {
        localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_GUEST_ITEMS)));
    } catch {
        // Storage quota / private mode safe fallback
    }
};

const clearGuestWishlistStorage = () => {
    try {
        localStorage.removeItem(GUEST_STORAGE_KEY);
    } catch {
        // Ignore
    }
};

const buildGuestPayload = (guestItems) => {
    const summary = createEmptySummary();
    summary.totalItems = guestItems.length;
    for (const item of guestItems) {
        const price = Number(item.currentPrice || 0);
        summary.totalValue += price;
        const tag = WISHLIST_COLLECTION_TAGS.includes(item.collectionTag)
            ? item.collectionTag
            : 'Favorites';
        summary.tagCounts[tag] = (summary.tagCounts[tag] || 0) + 1;
    }
    summary.totalValue = Math.round(summary.totalValue);

    return {
        items: guestItems,
        itemIds: guestItems.map((i) => i.productId),
        summary,
        share: DEFAULT_SHARE,
        availableTags: WISHLIST_COLLECTION_TAGS,
    };
};

// 1. FETCH LOGGED-IN USER WISHLIST
export const fetchWishlist = createAsyncThunk(
    'wishlist/fetchWishlist',
    async (_, { rejectWithValue }) => {
        try {
            const res = await axiosInstance.get('/wishlist');
            return res.data?.data;
        } catch (err) {
            return rejectWithValue(err.response?.data?.message || 'Failed to load Collector\'s Vault');
        }
    }
);

// 2. GUEST-TO-USER AUTO-SYNC ON LOGIN (Zero item loss)
export const syncGuestWishlist = createAsyncThunk(
    'wishlist/syncGuestWishlist',
    async (_, { rejectWithValue }) => {
        try {
            const guestItems = readGuestWishlist();
            const validIds = guestItems
                .map((i) => String(i.productId))
                .filter((id) => OBJECT_ID_REGEX.test(id));

            if (validIds.length > 0) {
                const res = await axiosInstance.post('/wishlist/sync', {
                    productIds: validIds,
                });
                clearGuestWishlistStorage();
                return {
                    data: res.data?.data,
                    mergedCount: Number(res.data?.mergedCount || 0),
                };
            }

            const res = await axiosInstance.get('/wishlist');
            return {
                data: res.data?.data,
                mergedCount: 0,
            };
        } catch (err) {
            return rejectWithValue(err.response?.data?.message || 'Failed to sync Collector\'s Vault');
        }
    }
);

// 3. TOGGLE HEART (Works for BOTH Guests & Logged-In Collectors)
export const toggleWishlistItem = createAsyncThunk(
    'wishlist/toggleItem',
    async ({ product, collectionTag = 'Favorites', note = '' }, { getState, rejectWithValue }) => {
        const productId = String(product?._id || product?.productId || '');
        if (!OBJECT_ID_REGEX.test(productId)) {
            return rejectWithValue('Invalid artifact ID.');
        }

        const { isAuthenticated } = getState().auth;

        if (!isAuthenticated) {
            const current = readGuestWishlist();
            const existsIdx = current.findIndex((i) => i.productId === productId);
            let action = 'added';

            if (existsIdx !== -1) {
                current.splice(existsIdx, 1);
                action = 'removed';
            } else {
                if (current.length >= MAX_GUEST_ITEMS) {
                    return rejectWithValue(
                        `Your Vault can hold up to ${MAX_GUEST_ITEMS} artifacts.`
                    );
                }
                const entry = sanitizeGuestProduct(product);
                if (!entry) return rejectWithValue('Invalid artifact data.');
                current.unshift(entry);
            }

            writeGuestWishlist(current);
            return {
                action,
                message:
                    action === 'added'
                        ? "Saved to your Collector's Vault ♥"
                        : "Removed from your Collector's Vault",
                data: buildGuestPayload(current),
            };
        }

        try {
            const res = await axiosInstance.post('/wishlist/toggle', {
                productId,
                collectionTag,
                note,
            });
            return {
                action: res.data?.action,
                message: res.data?.message,
                data: res.data?.data,
            };
        } catch (err) {
            return rejectWithValue(err.response?.data?.message || 'Could not update your vault.');
        }
    }
);

// 4. UPDATE COLLECTION TAG OR GIFT NOTE (Logged-in)
export const updateWishlistItemMeta = createAsyncThunk(
    'wishlist/updateItemMeta',
    async ({ productId, collectionTag, note }, { rejectWithValue }) => {
        try {
            const res = await axiosInstance.patch(`/wishlist/items/${productId}`, {
                ...(collectionTag !== undefined ? { collectionTag } : {}),
                ...(note !== undefined ? { note } : {}),
            });
            return res.data;
        } catch (err) {
            return rejectWithValue(err.response?.data?.message || 'Failed to save note & tag.');
        }
    }
);

// 5. CLEAR ENTIRE VAULT
export const clearWishlist = createAsyncThunk(
    'wishlist/clearWishlist',
    async (_, { getState, rejectWithValue }) => {
        const { isAuthenticated } = getState().auth;

        if (!isAuthenticated) {
            clearGuestWishlistStorage();
            return buildGuestPayload([]);
        }

        try {
            const res = await axiosInstance.delete('/wishlist/clear');
            return res.data?.data;
        } catch (err) {
            return rejectWithValue(err.response?.data?.message || 'Failed to clear vault.');
        }
    }
);

// 6. MANAGE CRYPTOGRAPHIC GIFT-HINT SHARE LINK
export const manageWishlistShare = createAsyncThunk(
    'wishlist/manageShare',
    async ({ action, shareTitle }, { rejectWithValue }) => {
        try {
            const res = await axiosInstance.patch('/wishlist/share', {
                action,
                ...(shareTitle ? { shareTitle } : {}),
            });
            return res.data;
        } catch (err) {
            return rejectWithValue(err.response?.data?.message || 'Failed to update share settings.');
        }
    }
);

const initialGuestPayload = buildGuestPayload(readGuestWishlist());

const applyPayloadToState = (state, payload) => {
    if (!payload) return;
    state.items = Array.isArray(payload.items) ? payload.items : [];
    state.itemIds = Array.isArray(payload.itemIds)
        ? payload.itemIds
        : state.items.map((i) => i.productId);
    state.summary = payload.summary || createEmptySummary();
    state.share = payload.share || DEFAULT_SHARE;
    if (Array.isArray(payload.availableTags) && payload.availableTags.length > 0) {
        state.availableTags = payload.availableTags;
    }
};

const wishlistSlice = createSlice({
    name: 'wishlist',
    initialState: {
        items: initialGuestPayload.items,
        itemIds: initialGuestPayload.itemIds,
        summary: initialGuestPayload.summary,
        share: DEFAULT_SHARE,
        availableTags: WISHLIST_COLLECTION_TAGS,
        togglingIds: [],
        loading: false,
        shareLoading: false,
        error: null,
    },
    reducers: {
        setWishlistLive: (state, action) => {
            applyPayloadToState(state, action.payload);
        },
        hydrateGuestWishlist: (state) => {
            applyPayloadToState(state, buildGuestPayload(readGuestWishlist()));
        },
    },
    extraReducers: (builder) => {
        builder
            .addCase(fetchWishlist.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(fetchWishlist.fulfilled, (state, action) => {
                state.loading = false;
                applyPayloadToState(state, action.payload);
            })
            .addCase(fetchWishlist.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            .addCase(syncGuestWishlist.pending, (state) => {
                state.loading = true;
                state.error = null;
            })
            .addCase(syncGuestWishlist.fulfilled, (state, action) => {
                state.loading = false;
                applyPayloadToState(state, action.payload?.data);
            })
            .addCase(syncGuestWishlist.rejected, (state, action) => {
                state.loading = false;
                state.error = action.payload;
            })

            // 0ms Optimistic Heart Toggle + Automatic Rollback on Error
            .addCase(toggleWishlistItem.pending, (state, action) => {
                const pid = String(action.meta.arg?.product?._id || action.meta.arg?.product?.productId || '');
                if (!pid) return;
                if (!state.togglingIds.includes(pid)) {
                    state.togglingIds.push(pid);
                }
                const idx = state.itemIds.indexOf(pid);
                if (idx !== -1) {
                    state.itemIds.splice(idx, 1);
                } else if (state.itemIds.length < MAX_GUEST_ITEMS) {
                    state.itemIds.unshift(pid);
                }
            })
            .addCase(toggleWishlistItem.fulfilled, (state, action) => {
                const pid = String(action.meta.arg?.product?._id || action.meta.arg?.product?.productId || '');
                state.togglingIds = state.togglingIds.filter((id) => id !== pid);
                applyPayloadToState(state, action.payload?.data);
            })
            .addCase(toggleWishlistItem.rejected, (state, action) => {
                const pid = String(action.meta.arg?.product?._id || action.meta.arg?.product?.productId || '');
                state.togglingIds = state.togglingIds.filter((id) => id !== pid);
                // Exact rollback to last confirmed items
                state.itemIds = state.items.map((i) => i.productId);
                state.error = action.payload;
            })

            .addCase(updateWishlistItemMeta.fulfilled, (state, action) => {
                applyPayloadToState(state, action.payload?.data);
            })

            .addCase(clearWishlist.fulfilled, (state, action) => {
                applyPayloadToState(state, action.payload);
            })

            .addCase(manageWishlistShare.pending, (state) => {
                state.shareLoading = true;
            })
            .addCase(manageWishlistShare.fulfilled, (state, action) => {
                state.shareLoading = false;
                applyPayloadToState(state, action.payload?.data);
            })
            .addCase(manageWishlistShare.rejected, (state) => {
                state.shareLoading = false;
            })

            // Clean vault reset on logout
            .addCase(logoutUser.fulfilled, (state) => {
                applyPayloadToState(state, buildGuestPayload(readGuestWishlist()));
                state.togglingIds = [];
                state.loading = false;
                state.shareLoading = false;
                state.error = null;
            })
            .addCase(logoutUser.rejected, (state) => {
                applyPayloadToState(state, buildGuestPayload(readGuestWishlist()));
                state.togglingIds = [];
                state.loading = false;
                state.shareLoading = false;
                state.error = null;
            });
    },
});

export const { setWishlistLive, hydrateGuestWishlist } = wishlistSlice.actions;
export default wishlistSlice.reducer;