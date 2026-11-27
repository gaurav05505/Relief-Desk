import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import Notification from '../models/Notification.model.js';
import User from '../models/User.model.js';

let ioInstance = null;

export const getUserRoom = (userId) => `user:${userId.toString()}`;
export const getOrgRoom = (orgId) => `org:${orgId.toString()}`;

const extractHandshakeToken = (socket) => {
    const authToken = socket.handshake?.auth?.token;
    if (typeof authToken === 'string' && authToken.trim()) {
        return authToken.startsWith('Bearer ')
            ? authToken.slice(7).trim()
            : authToken.trim();
    }

    const authHeader = socket.handshake?.headers?.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        return authHeader.slice(7).trim();
    }

    return null;
};

export const authenticateSocket = async (socket, next) => {
    try {
        const token = extractHandshakeToken(socket);
        if (!token) {
            return next(new Error('Authentication required'));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        if (!decoded?.userId || !mongoose.isValidObjectId(decoded.userId)) {
            return next(new Error('Invalid token'));
        }

        const user = await User.findById(decoded.userId)
            .select('_id name email role orgIds')
            .lean();

        if (!user) {
            return next(new Error('Invalid token: user not found'));
        }

        socket.user = {
            _id: user._id,
            name: user.name,
            email: user.email,
            role: user.role,
            orgIds: Array.isArray(user.orgIds) ? user.orgIds : [],
        };

        return next();
    } catch (error) {
        if (error?.name === 'TokenExpiredError') {
            return next(new Error('Token expired'));
        }
        if (error?.name === 'JsonWebTokenError') {
            return next(new Error('Invalid token'));
        }
        console.error('[Socket.IO] Authentication error:', error.message);
        return next(new Error('Authentication failed'));
    }
};

export const initSocketServer = (httpServer, options = {}) => {
    if (ioInstance) {
        return ioInstance;
    }

    const io = new Server(httpServer, {
        cors: {
            origin: options.corsOrigin || '*',
            methods: ['GET', 'POST', 'PATCH'],
        },
        ...options.socketOptions,
    });

    io.use(authenticateSocket);

    io.on('connection', async (socket) => {
        const user = socket.user;
        const userRoom = getUserRoom(user._id);

        await socket.join(userRoom);
        for (const orgId of user.orgIds) {
            if (mongoose.isValidObjectId(orgId)) {
                await socket.join(getOrgRoom(orgId));
            }
        }

        try {
            const unreadCount = await Notification.countDocuments({
                recipientId: user._id,
                orgId: { $in: user.orgIds },
                isRead: false,
            });
            socket.emit('notification:unread-count', { unreadCount });
        } catch (error) {
            console.error(
                `[Socket.IO] Failed to sync unread count for user ${user._id}:`,
                error.message
            );
        }

        // Optional explicit client receipt confirmation (distinct from server emission & read)
        socket.on('notification:ack', async (payload = {}, callback) => {
            try {
                const notificationId = payload?.notificationId;
                if (!mongoose.isValidObjectId(notificationId)) {
                    if (typeof callback === 'function') {
                        callback({ ok: false, message: 'Invalid notificationId' });
                    }
                    return;
                }

                const now = new Date();
                const updated = await Notification.findOneAndUpdate(
                    {
                        _id: notificationId,
                        recipientId: user._id,
                        orgId: { $in: user.orgIds },
                    },
                    {
                        $set: {
                            deliveryStatus: 'delivered',
                            acknowledgedAt: now,
                        },
                    },
                    { returnDocument: 'after' }
                ).lean();

                if (typeof callback === 'function') {
                    callback({
                        ok: Boolean(updated),
                        acknowledgedAt: updated?.acknowledgedAt || null,
                    });
                }
            } catch (error) {
                console.error(
                    `[Socket.IO] notification:ack failed for user ${user._id}:`,
                    error.message
                );
                if (typeof callback === 'function') {
                    callback({ ok: false, message: 'Failed to acknowledge notification' });
                }
            }
        });

        socket.on('disconnect', () => {
            // Rooms are automatically cleaned up by Socket.IO
        });
    });

    ioInstance = io;
    return io;
};

export const getSocketServer = () => ioInstance;

export const closeSocketServer = async () => {
    if (!ioInstance) {
        return;
    }

    const current = ioInstance;
    ioInstance = null;
    await new Promise((resolve) => {
        current.close(() => resolve());
    });
};

export const countConnectedUserSockets = async (userId, io = ioInstance) => {
    if (!io || !userId) {
        return 0;
    }
    const sockets = await io.in(getUserRoom(userId)).fetchSockets();
    return sockets.length;
};

export const emitToUserRoom = async ({
    userId,
    event,
    payload,
    io = ioInstance,
}) => {
    if (!io || !userId) {
        return { emitted: false, connectedSockets: 0 };
    }

    const room = getUserRoom(userId);
    const sockets = await io.in(room).fetchSockets();
    if (sockets.length === 0) {
        return { emitted: false, connectedSockets: 0 };
    }

    io.to(room).emit(event, payload);
    return { emitted: true, connectedSockets: sockets.length };
};
