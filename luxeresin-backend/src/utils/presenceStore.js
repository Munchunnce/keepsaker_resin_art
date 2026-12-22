import { User } from '../models/index.js';

// Map<userIdString, Set<socketId>> -> Handles multiple browser tabs accurately
const onlineMap = new Map();

export const getOnlineUserIds = () => Array.from(onlineMap.keys());
export const getOnlineCount = () => onlineMap.size;
export const isUserOnline = (userId) => onlineMap.has(String(userId));

export const broadcastPresence = (io) => {
  if (!io) return;
  io.to('admins_room').emit('presence:update', {
    onlineCount: onlineMap.size,
    onlineUserIds: Array.from(onlineMap.keys()),
    timestamp: Date.now(),
  });
};

export const registerUserSocket = (io, userId, socketId, role = 'customer') => {
  if (!userId || !socketId) return;
  const uid = String(userId);

  if (String(role).toLowerCase() === 'admin') {
    return;
  }

  if (!onlineMap.has(uid)) {
    onlineMap.set(uid, new Set());
  }
  onlineMap.get(uid).add(socketId);
  broadcastPresence(io);
};

export const unregisterUserSocket = async (io, userId, socketId) => {
  if (!userId || !socketId) return;
  const uid = String(userId);
  const sockets = onlineMap.get(uid);
  if (!sockets) return;

  sockets.delete(socketId);
  if (sockets.size === 0) {
    onlineMap.delete(uid);
    try {
      await User.findByIdAndUpdate(uid, { lastSeenAt: new Date() });
    } catch {
      // Non-blocking presence update
    }
    broadcastPresence(io);
  }
};

export const forceDisconnectUser = (io, userId, reason = '') => {
  if (!io || !userId) return;
  const uid = String(userId);

  io.to(`user_${uid}`).emit('account:force_logout', {
    reason:
      reason ||
      'Your account access has been restricted by LuxeResin Admin.',
  });

  const sockets = onlineMap.get(uid);
  if (sockets) {
    sockets.forEach((sid) => {
      const sock = io.sockets.sockets.get(sid);
      if (sock) sock.disconnect(true);
    });
    onlineMap.delete(uid);
    broadcastPresence(io);
  }
};