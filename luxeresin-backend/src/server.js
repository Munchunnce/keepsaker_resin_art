import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { APP_PORT } from './config/index.js';
import connectDatabase from './config/database.js';
import routes from './routes/index.js';
import errorHandler from './middlewares/errorHandler.js';

// --- Enterprise Middlewares ---
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import walletController from './controllers/wallet/walletController.js';
import {
    registerUserSocket,
    unregisterUserSocket,
    broadcastPresence,
} from './utils/presenceStore.js';

const app = express();

// Reverse Proxy Trust (Render / Railway / Nginx par rate-limiter & req.ip ke liye mandatory)
app.set('trust proxy', 1);

// Dynamic Allowed Origins (Trailing slash safe: Local + Live Frontend URL)
const allowedOrigins = [
    ...(process.env.NODE_ENV !== 'production'
        ? ['http://localhost:3000', 'http://localhost:5173']
        : []),
    process.env.CLIENT_URL
]
    .filter(Boolean)
    .map((url) => url.trim().replace(/\/$/, ''));

// Crash-Safe Cookie Parser for Socket.IO Handshake (Zero extra dependency)
const parseCookies = (cookieHeader = '') => {
    const cookies = {};
    cookieHeader.split(';').forEach((part) => {
        const [rawKey, ...rawVal] = part.trim().split('=');
        if (!rawKey) return;
        const joined = rawVal.join('=');
        try {
            cookies[rawKey] = decodeURIComponent(joined);
        } catch {
            cookies[rawKey] = joined;
        }
    });
    return cookies;
};

// Express app ko HTTP server mein wrap kiya Socket.io ke liye
const server = http.createServer(app);

// Socket.io Server Setup with CORS
const io = new Server(server, {
    cors: {
        origin: allowedOrigins,
        credentials: true
    }
});

// ZERO-TRUST SOCKET AUTH MIDDLEWARE
// Client ka bheja hua userId kabhi trust mat karo — verified JWT se asli userId nikalo
io.use((socket, next) => {
    try {
        const cookies = parseCookies(socket.handshake.headers?.cookie || '');
        const token =
            socket.handshake.auth?.token ||
            cookies.accessToken ||
            cookies.token ||
           cookies.access_token;

        if (token && process.env.JWT_SECRET) {
            const decoded = jwt.verify(token, process.env.JWT_SECRET);
            const verifiedUserId = decoded?._id || decoded?.id || decoded?.userId;
            if (verifiedUserId) {
                socket.userId = String(verifiedUserId);
                socket.userRole = String(decoded?.role || 'customer').toLowerCase();
            }
        }
    } catch {
        // Expired/invalid token par connection crash mat karo; bas private room access mat do
        socket.userId = null;
    }
    next();
});

// 'io' instance ko app mein daal diya taaki wallet/order controllers use kar sakein
app.set('io', io);

io.on('connection', (socket) => {
    console.log('⚡ User connected to Live Socket:', socket.id);

    // Verified user ko sirf uske apne private room mein auto-join karwao
    if (socket.userId) {
        socket.join(`user_${socket.userId}`);

        if (socket.userRole === 'admin') {
            socket.join('admins_room');
            broadcastPresence(io);
        } else {
            registerUserSocket(io, socket.userId, socket.id, socket.userRole);
        }
    }

    // Verified admin jab Customers Vault khole toh instant sync le sake
    socket.on('presence:sync', () => {
        if (socket.userRole === 'admin') {
            broadcastPresence(io);
        }
    });

    socket.on('disconnect', () => {
        if (socket.userId && socket.userRole !== 'admin') {
            unregisterUserSocket(io, socket.userId, socket.id);
        }
        console.log('User disconnected:', socket.id);
    });
});

// ==========================================
// 1. GLOBAL MIDDLEWARES (Order is important)
// ==========================================

app.use(helmet());

app.use(
    cors({
        origin: allowedOrigins,
        credentials: true
    })
);

// Morgan hamesha webhook route se UPAR rakhein taaki Razorpay webhook hits bhi log hon
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// Production Health Check Endpoint
app.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok', uptime: Math.floor(process.uptime()) });
});

// Razorpay Webhook MUST stay BEFORE express.json() for raw HMAC signature verification
app.post(
    '/api/v1/auth/wallet/webhook/razorpay',
    express.raw({ type: 'application/json', limit: '1mb' }),
    walletController.handleRazorpayWebhook
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// ==========================================
// 2. ROUTES
// ==========================================
app.use('/api/v1/auth', routes);

// ==========================================
// 3. ERROR HANDLER (Must be the last middleware)
// ==========================================
app.use(errorHandler);

// ==========================================
// 4. SERVER STARTUP & GRACEFUL SHUTDOWN
// ==========================================
const startServer = async () => {
    try {
        await connectDatabase();

        const PORT = process.env.PORT || APP_PORT || 5000;
        
        server.listen(PORT, () => {
            console.log(`🚀 Server running on port ${PORT}`);
            console.log(`⚡ Socket.io is active with private user rooms`);
        });
    } catch (error) {
        console.error('❌ Server startup failed:', error.message);
        process.exitCode = 1;
    }
};

const gracefulShutdown = (signal) => {
    console.log(`🛑 ${signal} received. Closing server gracefully...`);
    server.close(async () => {
        try {
            await mongoose.connection.close();
            console.log('✅ HTTP server and MongoDB connection closed.');
            process.exit(0);
        } catch (err) {
            console.error('❌ Error during shutdown:', err.message);
            process.exit(1);
        }
    });
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

startServer();