import { io } from 'socket.io-client';
import { apiRequest, buildQueryString } from './apiClient';

const VOLUNTEER_TOKEN_KEY = 'rd_volunteer_token';
const SOCKET_URL =
  (import.meta.env.VITE_SOCKET_URL || '').replace(/\/$/, '') || undefined;

export const getVolunteerToken = () => {
  try {
    return window.localStorage.getItem(VOLUNTEER_TOKEN_KEY);
  } catch {
    return null;
  }
};

export const setVolunteerToken = (token) => {
  try {
    if (token) {
      window.localStorage.setItem(VOLUNTEER_TOKEN_KEY, token);
    } else {
      window.localStorage.removeItem(VOLUNTEER_TOKEN_KEY);
    }
  } catch {
    // Ignore restricted storage environments
  }
};

const volunteerRequest = (path, options = {}) => {
  const token = getVolunteerToken();
  return apiRequest(path, {
    ...options,
    skipAuth: true,
    headers: {
      ...(options.headers || {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
};

export const loginVolunteer = async ({ email, password }) => {
  const res = await apiRequest('/api/volunteers/login', {
    method: 'POST',
    body: { email, password },
    skipAuth: true,
  });
  if (res?.token) {
    setVolunteerToken(res.token);
  }
  return res;
};

export const registerVolunteer = async ({
  name,
  email,
  password,
  phone,
  inviteToken,
  skills,
  equipment,
  declaredCapacity,
  location,
  locationText,
}) => {
  const res = await apiRequest('/api/volunteers/register', {
    method: 'POST',
    body: {
      name,
      email,
      password,
      phone,
      inviteToken,
      ...(Array.isArray(skills) && skills.length > 0 ? { skills } : {}),
      equipment,
      ...(declaredCapacity && Object.keys(declaredCapacity).length > 0
        ? { declaredCapacity }
        : {}),
      location,
      ...(locationText ? { locationText } : {}),
    },
    skipAuth: true,
  });
  if (res?.token) {
    setVolunteerToken(res.token);
  }
  return res;
};

export const fetchVolunteerProfile = () =>
  volunteerRequest('/api/volunteers/me');

export const updateVolunteerProfile = (payload) =>
  volunteerRequest('/api/volunteers/me', {
    method: 'PATCH',
    body: payload,
  });

export const updateVolunteerAvailability = (availability) =>
  volunteerRequest('/api/volunteers/me/availability', {
    method: 'PATCH',
    body: { availability },
  });

export const logoutVolunteer = () => {
  setVolunteerToken(null);
};

export const getMyVolunteerAssignments = (status = '') =>
  volunteerRequest(
    `/api/assignments/volunteer/me${buildQueryString(status ? { status } : {})}`,
  );

export const respondToVolunteerAssignment = (
  assignmentId,
  { action, rejectionReason },
) =>
  volunteerRequest(`/api/assignments/${assignmentId}/respond`, {
    method: 'PATCH',
    body:
      action === 'reject' && rejectionReason
        ? { action, rejectionReason }
        : { action },
  });

export const startVolunteerAssignment = (assignmentId) =>
  volunteerRequest(`/api/assignments/${assignmentId}/start`, {
    method: 'PATCH',
  });

export const completeVolunteerAssignment = (
  assignmentId,
  { verifiedRescuedCount, verifiedFulfilledResources } = {},
) => {
  const body = {};
  if (
    typeof verifiedRescuedCount === 'number' &&
    Number.isFinite(verifiedRescuedCount)
  ) {
    body.verifiedRescuedCount = verifiedRescuedCount;
  }
  if (
    Array.isArray(verifiedFulfilledResources) &&
    verifiedFulfilledResources.length > 0
  ) {
    body.verifiedFulfilledResources = verifiedFulfilledResources;
  }

  return volunteerRequest(`/api/assignments/${assignmentId}/complete`, {
    method: 'PATCH',
    body,
  });
};

export const reportVolunteerResourceFulfillment = (incidentId, payload) =>
  volunteerRequest(`/api/incidents/${incidentId}/fulfillments`, {
    method: 'POST',
    body: payload,
  });

export const listVolunteerNotifications = (params = {}) =>
  volunteerRequest(`/api/notifications${buildQueryString(params)}`);

export const getVolunteerUnreadCount = () =>
  volunteerRequest('/api/notifications/unread-count');

export const markVolunteerNotificationRead = (notificationId) =>
  volunteerRequest(`/api/notifications/${notificationId}/read`, {
    method: 'PATCH',
  });

export const markAllVolunteerNotificationsRead = () =>
  volunteerRequest('/api/notifications/read-all', {
    method: 'PATCH',
    body: {},
  });

export const listIncidentResourceFulfillments = (incidentId, params = {}) =>
  volunteerRequest(
    `/api/incidents/${incidentId}/fulfillments${buildQueryString(params)}`,
  );

export const cancelVolunteerResourceFulfillment = (
  incidentId,
  fulfillmentId,
  { cancellationReason } = {},
) =>
  volunteerRequest(
    `/api/incidents/${incidentId}/fulfillments/${fulfillmentId}/cancel`,
    {
      method: 'PATCH',
      body: cancellationReason ? { cancellationReason } : {},
    },
  );

export const connectVolunteerSocket = ({
  onNewNotification,
  onUnreadCount,
  onVolunteerLocationUpdated,
  onStatusChange,
}) => {
  const token = getVolunteerToken();
  if (!token) return null;

  const socket = io(SOCKET_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnectionAttempts: 5,
  });

  socket.on('connect', () => onStatusChange?.('connected'));
  socket.on('disconnect', () => onStatusChange?.('disconnected'));
  socket.on('connect_error', () => onStatusChange?.('error'));

  socket.on('notification:new', (notif) => {
    onNewNotification?.(notif);
    if (notif?._id) {
      socket.emit('notification:ack', { notificationId: notif._id });
    }
  });

  socket.on('notification:unread-count', (payload) => {
    if (typeof payload?.unreadCount === 'number') {
      onUnreadCount?.(payload.unreadCount);
    }
  });

  socket.on('volunteer:location:updated', (payload) => {
    onVolunteerLocationUpdated?.(payload);
  });

  return socket;
};
