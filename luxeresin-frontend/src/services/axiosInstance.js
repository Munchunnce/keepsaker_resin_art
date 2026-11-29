import axios from 'axios';

// Live .env mein galti se trailing '/' lag jaye toh bhi '//refresh' 404 nahi hoga
const BASE_URL = (
    import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1/auth'
).replace(/\/+$/, '');

// In routes par 401 aane par kabhi /refresh retry nahi chalna chahiye
const AUTH_EXCLUDED_ROUTES = [
    '/login',
    '/register',
    '/refresh',
    '/logout',
    '/forgot-password',
    '/reset-password',
];

const isExcludedAuthRoute = (url = '') =>
    AUTH_EXCLUDED_ROUTES.some((route) => url === route || url.startsWith(`${route}/`));

const axiosInstance = axios.create({
    baseURL: BASE_URL,
    withCredentials: true,
    timeout: 20000, // 20s timeout: Render/server cold-start safe, par UI hamesha hang nahi hoga
});

// THE VAULT: In-Memory Token Storage
let inMemoryAccessToken = null;

export const setAccessToken = (token) => {
    inMemoryAccessToken = token || null;
};
export const getAccessToken = () => inMemoryAccessToken;
export const clearAccessToken = () => {
    inMemoryAccessToken = null;
};

let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
    failedQueue.forEach((prom) => {
        if (error) prom.reject(error);
        else prom.resolve(token);
    });
    failedQueue = [];
};

// -------------------------------------------------------------
// REQUEST INTERCEPTOR
// -------------------------------------------------------------
axiosInstance.interceptors.request.use(
    (config) => {
        if (inMemoryAccessToken) {
            config.headers = config.headers || {};
            config.headers['Authorization'] = `Bearer ${inMemoryAccessToken}`;
        }
        return config;
    },
    (error) => Promise.reject(error)
);

// -------------------------------------------------------------
// RESPONSE INTERCEPTOR
// -------------------------------------------------------------
axiosInstance.interceptors.response.use(
    (response) => response,
    async (error) => {
        const originalRequest = error?.config;

        // Offline/cancelled request jahan config hi na ho, seedha reject karo
        if (!originalRequest) {
            return Promise.reject(error);
        }

        const shouldAttemptRefresh =
            error.response?.status === 401 &&
            !originalRequest._retry &&
            !isExcludedAuthRoute(originalRequest.url);

        if (shouldAttemptRefresh) {
            originalRequest._retry = true;

            if (isRefreshing) {
                return new Promise((resolve, reject) => {
                    failedQueue.push({ resolve, reject });
                })
                    .then((token) => {
                        originalRequest.headers = originalRequest.headers || {};
                        originalRequest.headers['Authorization'] = `Bearer ${token}`;
                        return axiosInstance(originalRequest);
                    })
                    .catch((err) => Promise.reject(err));
            }

            isRefreshing = true;

            try {
                const { data } = await axios.post(
                    `${BASE_URL}/refresh`,
                    {},
                    { withCredentials: true, timeout: 15000 }
                );

                if (!data?.access_token) {
                    throw new Error('Refresh response did not include an access token');
                }

                setAccessToken(data.access_token);
                processQueue(null, data.access_token);

                originalRequest.headers = originalRequest.headers || {};
                originalRequest.headers['Authorization'] = `Bearer ${data.access_token}`;
                return axiosInstance(originalRequest);
            } catch (refreshError) {
                processQueue(refreshError, null);
                clearAccessToken();
                return Promise.reject(refreshError);
            } finally {
                isRefreshing = false;
            }
        }

        return Promise.reject(error);
    }
);

export default axiosInstance;