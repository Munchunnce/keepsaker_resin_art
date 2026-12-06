import { io } from 'socket.io-client';
import { getAccessToken } from '../services/axiosInstance';

export const getSocketUrl = () => {
    const rawUrl =
        import.meta.env.VITE_SOCKET_URL ||
        import.meta.env.VITE_API_BASE_URL ||
        'http://localhost:5000';

    try {
        return new URL(rawUrl).origin;
    } catch {
        return rawUrl.replace(/\/api\/v1(\/auth)?\/?$/, '');
    }
};

// Har connect aur auto-reconnect par latest in-memory JWT bhejega (private user_<id> & admins_room ke liye mandatory)
export const createAuthenticatedSocket = () =>
    io(getSocketUrl(), {
        withCredentials: true,
        auth: (cb) => {
            cb({ token: getAccessToken() || '' });
        },
        reconnection: true,
        reconnectionAttempts: 10,
        reconnectionDelay: 1500,
    });