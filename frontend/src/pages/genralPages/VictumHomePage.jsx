import React, { useCallback, useState } from 'react';
import VictimDashboard from '../../components/victim/VictimDashboard';
import EmergencyTrackingPage from './EmergencyTrackingPage';
import { apiRequest } from '../../services/apiClient';
import { connectVictimSessionSocket } from '../../services/socketClient';

const VictumHomePage = ({ onOpenCoordinator, onOpenVolunteer }) => {
  const [activeEmergency, setActiveEmergency] = useState(null);

  const backendSessionId = activeEmergency?.backendSessionId || '';

  const handleSocketSubscribe = useCallback((requestId, onSystemEvent) => {
    if (!backendSessionId) return undefined;

    const socket = connectVictimSessionSocket({
      sessionId: backendSessionId,
      onStatusUpdate: (evt) => {
        onSystemEvent?.(evt);
      },
    });

    // Fetch current snapshot in case early events fired before socket joined
    apiRequest(`/api/messages/session/${backendSessionId}/status`, { skipAuth: true })
      .then((res) => {
        const snap = res?.data;
        if (!snap) return;
        if (snap.incident?.incidentLocation) {
          onSystemEvent?.({
            id: `snap-inc-loc-${snap.incident.id}`,
            type: 'processing',
            stage:
              snap.incident.reviewStatus === 'approved'
                ? 'coordinator_reviewed'
                : 'incident_created',
            incidentLocation: snap.incident.incidentLocation,
          });
        } else if (snap.incident?.reviewStatus === 'approved') {
          onSystemEvent?.({
            id: `snap-inc-app-${snap.incident.id}`,
            type: 'processing',
            stage: 'coordinator_reviewed',
          });
        }
        if (snap.assignment) {
          const volLabel = snap.assignment.volunteerName || 'Your responder';
          const stageByStatus = {
            pending: 'volunteer_assigned',
            accepted: 'assignment_accepted',
            in_progress: 'volunteer_en_route',
            completed: 'rescue_completed',
          };
          onSystemEvent?.({
            id: `snap-asg-${snap.assignment.id}-${snap.assignment.status}`,
            type:
              snap.assignment.status === 'in_progress'
                ? 'volunteer_location'
                : 'volunteer_assigned',
            stage: stageByStatus[snap.assignment.status] || 'volunteer_assigned',
            volunteerName: volLabel,
            simulated: Boolean(snap.assignment.isSimulated),
            responderLocation: snap.assignment.responderLocation || null,
          });
        }
        if (snap.fulfillment?.status === 'verified' || snap.incident?.status === 'resolved') {
          onSystemEvent?.({
            id: `snap-ful-${snap.fulfillment?._id || snap.incident?.id || requestId}`,
            type: 'resolved',
            stage:
              snap.fulfillment?.status === 'verified'
                ? 'fulfillment_verified'
                : 'incident_resolved',
          });
        }
      })
      .catch(() => {});

    return () => {
      socket?.disconnect();
    };
  }, [backendSessionId]);

  const handleSendFollowUp = useCallback(async (outgoing) => {
    if (!outgoing?.text) return null;
    if (!backendSessionId) {
      return {
        reply:
          "I couldn't reach the server right now, so live updates are paused. If you're in immediate danger, please call local emergency services while keeping your location handy.",
      };
    }

    const res = await apiRequest(`/api/messages/session/${backendSessionId}/chat`, {
      method: 'POST',
      skipAuth: true,
      body: {
        message: outgoing.text,
        history: outgoing.history || [],
      },
    }).catch(() => null);

    return res?.data || null;
  }, [backendSessionId]);

  if (activeEmergency) {
    return (
      <EmergencyTrackingPage
        key={activeEmergency.requestId}
        emergencyData={activeEmergency}
        organizationTitle={activeEmergency.organizationTitle || 'Organization'}
        onBack={() => setActiveEmergency(null)}
        onSocketSubscribe={handleSocketSubscribe}
        onSendFollowUp={handleSendFollowUp}
      />
    );
  }

  return (
    <VictimDashboard
      onNavigateToTracking={setActiveEmergency}
      onOpenCoordinator={onOpenCoordinator}
      onOpenVolunteer={onOpenVolunteer}
    />
  );
};

export default VictumHomePage;
