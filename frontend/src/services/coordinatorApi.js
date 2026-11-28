import { apiRequest, buildQueryString } from './apiClient';

// Incidents
export const listIncidents = (params = {}) =>
  apiRequest(`/api/incidents${buildQueryString(params)}`);

export const getIncidentById = (incidentId) =>
  apiRequest(`/api/incidents/${incidentId}`);

export const updateIncident = (incidentId, payload) =>
  apiRequest(`/api/incidents/${incidentId}`, {
    method: 'PATCH',
    body: payload,
  });

export const reviewIncident = (incidentId, { reviewStatus, reason }) =>
  apiRequest(`/api/incidents/${incidentId}/review`, {
    method: 'PATCH',
    body: reason ? { reviewStatus, reason } : { reviewStatus },
  });

export const resolveDuplicateIncident = (
  incidentId,
  { decision, canonicalIncidentId, reason },
) =>
  apiRequest(`/api/incidents/${incidentId}/duplicate-resolution`, {
    method: 'PATCH',
    body: {
      decision,
      ...(canonicalIncidentId ? { canonicalIncidentId } : {}),
      ...(reason ? { reason } : {}),
    },
  });

export const updateIncidentStatus = (incidentId, { status, reason }) =>
  apiRequest(`/api/incidents/${incidentId}/status`, {
    method: 'PATCH',
    body: reason ? { status, reason } : { status },
  });

// Assignments
export const createAssignment = ({ incidentId, volunteerId }) =>
  apiRequest('/api/assignments', {
    method: 'POST',
    body: { incidentId, volunteerId },
  });

export const getIncidentAssignments = (incidentId) =>
  apiRequest(`/api/assignments/incident/${incidentId}`);

export const cancelAssignment = (assignmentId, { cancellationReason } = {}) =>
  apiRequest(`/api/assignments/${assignmentId}/cancel`, {
    method: 'PATCH',
    body: cancellationReason ? { cancellationReason } : {},
  });

// Volunteers & Invitations
export const listOrgVolunteers = (params = {}) =>
  apiRequest(`/api/volunteers${buildQueryString(params)}`);

export const getOrgVolunteerById = (volunteerId) =>
  apiRequest(`/api/volunteers/${volunteerId}`);

export const verifyOrgVolunteerCapacity = (volunteerId, verifiedCapacity) =>
  apiRequest(`/api/volunteers/${volunteerId}/verified-capacity`, {
    method: 'PATCH',
    body: { verifiedCapacity },
  });

export const listVolunteerInvitations = (params = {}) =>
  apiRequest(`/api/volunteers/invitations${buildQueryString(params)}`);

export const revokeVolunteerInvitation = (invitationId) =>
  apiRequest(`/api/volunteers/invitations/${invitationId}/revoke`, {
    method: 'PATCH',
  });

export const createVolunteerInvitation = ({
  orgId,
  email,
  maxUses = 1,
  expiresInHours = 48,
}) =>
  apiRequest('/api/volunteers/invitations', {
    method: 'POST',
    body: {
      orgId,
      ...(email ? { email } : {}),
      maxUses,
      expiresInHours,
    },
  });

// Resource Fulfillments (incident-scoped)
export const listResourceFulfillments = (incidentId, params = {}) =>
  apiRequest(
    `/api/incidents/${incidentId}/fulfillments${buildQueryString(params)}`,
  );

export const createResourceFulfillment = (incidentId, payload) =>
  apiRequest(`/api/incidents/${incidentId}/fulfillments`, {
    method: 'POST',
    body: payload,
  });

export const verifyResourceFulfillment = (incidentId, fulfillmentId) =>
  apiRequest(
    `/api/incidents/${incidentId}/fulfillments/${fulfillmentId}/verify`,
    {
      method: 'PATCH',
      body: {},
    },
  );

export const rejectResourceFulfillment = (
  incidentId,
  fulfillmentId,
  { rejectionReason },
) =>
  apiRequest(
    `/api/incidents/${incidentId}/fulfillments/${fulfillmentId}/reject`,
    {
      method: 'PATCH',
      body: { rejectionReason },
    },
  );

export const cancelResourceFulfillment = (
  incidentId,
  fulfillmentId,
  { cancellationReason } = {},
) =>
  apiRequest(
    `/api/incidents/${incidentId}/fulfillments/${fulfillmentId}/cancel`,
    {
      method: 'PATCH',
      body: cancellationReason ? { cancellationReason } : {},
    },
  );

// Notifications
export const listNotifications = (params = {}) =>
  apiRequest(`/api/notifications${buildQueryString(params)}`);

export const getUnreadNotificationCount = () =>
  apiRequest('/api/notifications/unread-count');

export const markNotificationRead = (notificationId) =>
  apiRequest(`/api/notifications/${notificationId}/read`, {
    method: 'PATCH',
  });

export const markAllNotificationsRead = (filters = {}) =>
  apiRequest('/api/notifications/read-all', {
    method: 'PATCH',
    body: filters,
  });

// Audit Logs
export const listAuditLogs = (params = {}) =>
  apiRequest(`/api/audit-logs${buildQueryString(params)}`);

// Demo Simulation Controls (Coordinator/Admin only; dev-gated)
export const getDemoStatus = () => apiRequest('/api/demo/status');
export const startDemoSimulation = () =>
  apiRequest('/api/demo/start', { method: 'POST', body: {} });
export const pauseDemoSimulation = () =>
  apiRequest('/api/demo/pause', { method: 'POST', body: {} });
export const resumeDemoSimulation = () =>
  apiRequest('/api/demo/resume', { method: 'POST', body: {} });
export const resetDemoSimulation = () =>
  apiRequest('/api/demo/reset', { method: 'POST', body: {} });
export const configureDemoSimulation = (payload) =>
  apiRequest('/api/demo/config', { method: 'PATCH', body: payload });
export const enterDemoCoordinator = () =>
  apiRequest('/api/demo/enter-coordinator', {
    method: 'POST',
    body: {},
    skipAuth: true,
  });

export const getEntityAuditHistory = (entityType, entityId, params = {}) =>
  apiRequest(
    `/api/audit-logs/entity/${entityType}/${entityId}${buildQueryString(params)}`,
  );
