import { io } from 'socket.io-client';
import { getStoredToken } from './apiClient';

const SOCKET_URL = (import.meta.env.VITE_SOCKET_URL || '').replace(/\/$/, '') || undefined;

export const connectCoordinatorSocket = ({
  onNewNotification,
  onUnreadCount,
  onNotificationRead,
  onVolunteerLocationUpdated,
  onVolunteerAvailabilityUpdated,
  onDemoSimulationEvent,
  onConnectError,
  onStatusChange,
}) => {
  const token = getStoredToken();
  if (!token) return null;

  const socket = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
  });

  socket.io.on('reconnect_attempt', () => onStatusChange?.('error'));

  socket.on('connect', () => {
    onStatusChange?.('connected');
  });

  socket.on('disconnect', () => {
    onStatusChange?.('disconnected');
  });

  socket.on('connect_error', (err) => {
    onStatusChange?.('error');
    onConnectError?.(err?.message || 'Socket connection failed');
  });

  socket.on('notification:new', (notification) => {
    onNewNotification?.(notification);
    if (notification?._id) {
      socket.emit('notification:ack', { notificationId: notification._id });
    }
  });

  socket.on('notification:unread-count', (payload) => {
    if (typeof payload?.unreadCount === 'number') {
      onUnreadCount?.(payload.unreadCount);
    }
  });

  socket.on('notification:read', (payload) => {
    onNotificationRead?.(payload);
  });

  socket.on('volunteer:location:updated', (payload) => {
    onVolunteerLocationUpdated?.(payload);
  });

  socket.on('volunteer:availability:updated', (payload) => {
    onVolunteerAvailabilityUpdated?.(payload);
  });

  socket.on('demo:simulation:event', (payload) => {
    onDemoSimulationEvent?.(payload);
  });

  return socket;
};

export const connectVictimSessionSocket = ({
  sessionId,
  onStatusUpdate,
  onConnectError,
}) => {
  if (!sessionId) return null;

  const socket = io(SOCKET_URL, {
    auth: { sessionId },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
  });

  socket.on('victim:status', (payload) => {
    onStatusUpdate?.(payload);
  });

  socket.on('connect_error', (err) => {
    onConnectError?.(err?.message || 'Tracking socket connection failed');
  });

  return socket;
};
