import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { isOriginAllowed, socketCorsOptions } from '../config/cors.config.js';
import Notification from '../models/Notification.model.js';
import User from '../models/User.model.js';
import Volunteer from '../models/Volunteer.model.js';

let ioInstance = null;

export const getUserRoom = (userId) => `user:${userId.toString()}`;
export const getOrgRoom = (orgId) => `org:${orgId.toString()}`;
export const getVictimSessionRoom = (sessionId) =>
    `victim:${String(sessionId).trim().toLowerCase()}`;

const isValidCoordinatePair = (longitude, latitude) =>
    typeof longitude === 'number' &&
    typeof latitude === 'number' &&
    Number.isFinite(longitude) &&
    Number.isFinite(latitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90;

export const emitToOrgRoom = ({ orgId, event, payload, io = ioInstance }) => {
    if (!io || !orgId) {
        return { emitted: false };
    }
    const room = getOrgRoom(orgId);
    io.to(room).emit(event, payload);
    return { emitted: true, room };
};

export const emitToVictimSession = ({ sessionId, event, payload, io = ioInstance }) => {
    if (!io || !sessionId || !/^[a-f0-9]{64}$/i.test(String(sessionId).trim())) {
        return { emitted: false };
    }
    const room = getVictimSessionRoom(sessionId);
    io.to(room).emit(event, payload);
    return { emitted: true, room };
};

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
            const rawSessionId = socket.handshake?.auth?.sessionId;
            const sessionId =
                typeof rawSessionId === 'string' ? rawSessionId.trim().toLowerCase() : '';
            if (sessionId && /^[a-f0-9]{64}$/.test(sessionId)) {
                socket.victimSessionId = sessionId;
                socket.user = null;
                return next();
            }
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
        cors: options.corsOrigin
            ? {
                  origin: options.corsOrigin,
                  methods: socketCorsOptions.methods,
                  allowedHeaders: socketCorsOptions.allowedHeaders,
                  credentials: true,
              }
            : socketCorsOptions,
        allowRequest: (req, callback) => {
            if (options.corsOrigin) {
                return callback(null, true);
            }
            const origin = req.headers?.origin;
            if (isOriginAllowed(origin)) {
                return callback(null, true);
            }
            return callback('Origin not allowed by CORS', false);
        },
        ...options.socketOptions,
    });

    io.use(authenticateSocket);

    io.on('connection', async (socket) => {
        if (!socket.user && socket.victimSessionId) {
            await socket.join(getVictimSessionRoom(socket.victimSessionId));
            return;
        }

        const user = socket.user;
        const userRoom = getUserRoom(user._id);

        // Register socket event handlers synchronously before any async room/count awaits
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

        // Authenticated volunteer live geolocation update (GeoJSON Point, org-scoped only, disabled when offline)
        socket.on('volunteer:location:update', async (payload = {}, callback) => {
            const respond = (result) => {
                if (typeof callback === 'function') {
                    callback(result);
                }
            };

            try {
                if (user.role !== 'volunteer') {
                    return respond({
                        ok: false,
                        code: 'FORBIDDEN',
                        message: 'Forbidden: only volunteers can stream live location updates',
                    });
                }

                let longitude = payload?.longitude;
                let latitude = payload?.latitude;
                if (
                    Array.isArray(payload?.coordinates) &&
                    payload.coordinates.length === 2
                ) {
                    [longitude, latitude] = payload.coordinates;
                }

                longitude = Number(longitude);
                latitude = Number(latitude);
                if (!isValidCoordinatePair(longitude, latitude)) {
                    return respond({
                        ok: false,
                        code: 'INVALID_COORDINATES',
                        message: 'Invalid coordinates: expected finite longitude (-180..180) and latitude (-90..90)',
                    });
                }

                const volunteer = await Volunteer.findOne({ userId: user._id });
                if (!volunteer) {
                    return respond({
                        ok: false,
                        code: 'NOT_FOUND',
                        message: 'Volunteer profile not found',
                    });
                }

                if (volunteer.availability === 'offline') {
                    return respond({
                        ok: false,
                        code: 'VOLUNTEER_OFFLINE',
                        message: 'Live location tracking is stopped while volunteer is offline',
                    });
                }

                const now = new Date();
                volunteer.location = {
                    type: 'Point',
                    coordinates: [longitude, latitude],
                };
                volunteer.locationUpdatedAt = now;
                await volunteer.save();

                const broadcastPayload = {
                    volunteerId: volunteer._id.toString(),
                    name: volunteer.name,
                    availability: volunteer.availability,
                    activeAssignmentId: volunteer.activeAssignmentId?.toString() || null,
                    location: volunteer.location,
                    locationUpdatedAt: now.toISOString(),
                };

                io.to(getOrgRoom(volunteer.orgId)).emit(
                    'volunteer:location:updated',
                    broadcastPayload
                );

                return respond({
                    ok: true,
                    location: volunteer.location,
                    locationUpdatedAt: broadcastPayload.locationUpdatedAt,
                });
            } catch (error) {
                console.error(
                    `[Socket.IO] volunteer:location:update failed for user ${user._id}:`,
                    error.message
                );
                return respond({
                    ok: false,
                    code: 'SERVER_ERROR',
                    message: 'Failed to update volunteer location',
                });
            }
        });

        socket.on('disconnect', () => {
            // Rooms are automatically cleaned up by Socket.IO
        });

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
