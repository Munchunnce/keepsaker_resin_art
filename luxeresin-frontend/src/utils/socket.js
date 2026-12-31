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

// Standalone socket factory (kept backward-compatible for any isolated consumers)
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

// Reference-counted Shared Socket Singleton (1 WebSocket per browser tab)
let sharedSocket = null;
let sharedRefCount = 0;

export const acquireSharedSocket = () => {
    if (!sharedSocket || !sharedSocket.active) {
        sharedSocket = createAuthenticatedSocket();
        sharedRefCount = 0;
    }
    sharedRefCount += 1;

    let released = false;
    const release = () => {
        if (released) return;
        released = true;
        sharedRefCount = Math.max(0, sharedRefCount - 1);
        if (sharedRefCount === 0 && sharedSocket) {
            sharedSocket.disconnect();
            sharedSocket = null;
        }
    };

    return { socket: sharedSocket, release };
};

// Immediate hard teardown (used on force-logout / account restriction)
export const destroySharedSocket = () => {
    sharedRefCount = 0;
    if (sharedSocket) {
        sharedSocket.disconnect();
        sharedSocket = null;
    }
};