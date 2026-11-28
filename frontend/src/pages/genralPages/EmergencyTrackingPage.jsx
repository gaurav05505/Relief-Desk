import React, { useCallback, useEffect, useRef, useState } from 'react';
import TrackingHeader from '../../components/victim/TrackingHeader';
import EmergencyMap from '../../components/victim/EmergencyMap';
import ConversationTimeline from '../../components/victim/ConversationTimeline';
import MessageComposer from '../../components/victim/MessageComposer';
import { haversineDistanceMeters } from '../../components/coordinator/coordinatorUtils';

const formatClockTime = (dateValue = new Date()) => {
  const date = typeof dateValue === 'string' ? new Date(dateValue) : dateValue;
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
};

const buildInitialSummary = (emergencyData) => {
  if (emergencyData.message?.trim()) {
    return emergencyData.message.trim();
  }
  if (emergencyData.sosTriggered) {
    return emergencyData.issue?.label
      ? `Send SOS (${emergencyData.issue.label}) and your location`
      : 'Send SOS and your location';
  }
  if (emergencyData.issue?.label) {
    return `Need immediate ${emergencyData.issue.label} help`;
  }
  if (emergencyData.voiceMessage) {
    return 'Sent voice emergency alert';
  }
  return 'Emergency help requested';
};

const cleanVolunteerName = (name) =>
  typeof name === 'string' && name.trim()
    ? name.replace(/\s*\(Simulated\)\s*/gi, '').trim()
    : 'A responder';

const formatHumanVictimMessage = (event, victimCoords = null) => {
  if (!event) return null;
  const stage = event.stage;
  const name = cleanVolunteerName(event.volunteerName);
  const simNote = event.simulated ? ' (Demo Simulation)' : '';
  let resolvedEta = typeof event.etaMinutes === 'number' && event.etaMinutes > 0
    ? event.etaMinutes
    : null;
  if (
    resolvedEta === null &&
    event.responderLocation &&
    Array.isArray(victimCoords) &&
    victimCoords.length === 2
  ) {
    const respCoords = [event.responderLocation.longitude, event.responderLocation.latitude];
    const meters = haversineDistanceMeters(respCoords, victimCoords);
    if (typeof meters === 'number' && meters > 0) {
      resolvedEta = Math.max(1, Math.round(meters / 400));
    }
  }
  const hasEta = typeof resolvedEta === 'number' && resolvedEta > 0;
  const etaPhrase = hasEta
    ? event.simulated
      ? ` and should arrive in about ${resolvedEta} min (simulated)`
      : ` and should be with you in about ${resolvedEta} min`
    : '';

  switch (stage) {
    case 'request_received':
      return "We've received your request and are connecting you with the response team right now.";
    case 'ai_processing':
      return 'Understanding your emergency details and checking the closest available responders.';
    case 'incident_created':
      return 'Your alert is confirmed and has been sent directly to the coordinator.';
    case 'coordinator_reviewed':
      return 'Good news — a coordinator reviewed your request and is arranging help for you.';
    case 'volunteer_assigned':
      return `${name} has been matched to help you and is checking your details now.`;
    case 'assignment_accepted':
      return `${name} is coming to help you${etaPhrase}. You can see their live location on the map above.`;
    case 'volunteer_en_route':
      return event.text
        ? `${name} is on the way to you${etaPhrase}. You can watch their live location on the map above.`
        : null;
    case 'rescue_completed':
      return `${name} has reached your location and marked the assistance as completed${simNote}. Message us here if you still need help.`;
    case 'awaiting_fulfillment_verification':
      return 'Your responder submitted supply details — the coordinator is doing a quick final check.';
    case 'fulfillment_verified':
    case 'incident_resolved':
      return `Everything is confirmed and completed${simNote}. Stay safe — you can still reach out here anytime.`;
    default:
      return event.text || null;
  }
};

const buildInitialTimeline = (emergencyData) => {
  const createdTime = formatClockTime(emergencyData.createdAt || new Date());
  const items = [
    {
      id: `victim-init-${emergencyData.requestId}`,
      sender: 'victim',
      isInitial: true,
      text: buildInitialSummary(emergencyData),
      issueLabel: emergencyData.issue?.label ?? null,
      voiceMessage: emergencyData.voiceMessage ?? null,
      sosTriggered: Boolean(emergencyData.sosTriggered),
      locationText: emergencyData.locationText,
      timestamp: createdTime,
    },
    {
      id: `system-init-${emergencyData.requestId}`,
      sender: 'system',
      senderLabel: 'RD',
      updateType: 'received',
      text: emergencyData.backendSessionId
        ? "We've received your help request. Stay calm — our team is reviewing it now and finding nearby help."
        : "We saved your request, but couldn't connect to live dispatch right now. Please check your internet or call local emergency services if urgent.",
      timestamp: createdTime,
    },
  ];

  return items;
};

const EmergencyTrackingPage = ({
  emergencyData,
  organizationTitle = 'Organization',
  onBack,
  onSendFollowUp,
  onSocketSubscribe,
}) => {
  const [timeline, setTimeline] = useState(() => buildInitialTimeline(emergencyData));
  const [victimLocation, setVictimLocation] = useState(() => emergencyData.coordinates || null);
  const victimLocationRef = useRef(emergencyData.coordinates || null);
  const [responderLocation, setResponderLocation] = useState(null);
  const [lastResponderUpdate, setLastResponderUpdate] = useState(null);
  const [responderArrived, setResponderArrived] = useState(false);
  const [etaMinutes, setEtaMinutes] = useState(null);
  const [isSimulatedEta, setIsSimulatedEta] = useState(false);

  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceNote, setVoiceNote] = useState(null);
  const [gpsAttached, setGpsAttached] = useState(false);

  useEffect(() => {
    if (!isRecording) return;
    const timerId = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [isRecording]);

  /**
   * Handler ready for Socket.IO events from the Relief Desk backend:
   * - type: 'received' | 'processing' | 'volunteer_assigned' | 'volunteer_location' | 'eta' | 'coordinator_message' | 'resolved'
   */
  const handleIncomingSystemEvent = useCallback((event) => {
    if (!event) return;

    const nextVictimCoords =
      event.incidentLocation &&
      typeof event.incidentLocation.longitude === 'number' &&
      typeof event.incidentLocation.latitude === 'number'
        ? [event.incidentLocation.longitude, event.incidentLocation.latitude]
        : null;
    if (nextVictimCoords) {
      if (!victimLocationRef.current) {
        victimLocationRef.current = nextVictimCoords;
      }
      setVictimLocation((prev) => prev || nextVictimCoords);
    }
    if (event.responderLocation) {
      setResponderLocation(event.responderLocation);
      setLastResponderUpdate(Date.now());
    }
    if (event.responderStatus === 'arrived' || ['volunteer_arrived', 'rescue_completed', 'incident_resolved'].includes(event.stage)) {
      setResponderArrived(true);
    }
    if (typeof event.etaMinutes === 'number') {
      setEtaMinutes(event.etaMinutes);
      if (event.simulated) setIsSimulatedEta(true);
    }
    const displayText = formatHumanVictimMessage(
      event,
      victimLocationRef.current || nextVictimCoords,
    );
    if (displayText) {
      const nextId = event.id || `system-${Date.now()}`;
      setTimeline((prev) => {
        if (prev.some((item) => item.id === nextId)) return prev;
        return [
          ...prev,
          {
            id: nextId,
            sender: 'system',
            senderLabel: event.senderLabel || 'RD',
            updateType: event.type || 'coordinator_message',
            text: displayText,
            timestamp: formatClockTime(event.timestamp || new Date()),
          },
        ];
      });
    }
  }, []);

  useEffect(() => {
    if (!onSocketSubscribe) return undefined;
    const unsubscribe = onSocketSubscribe(emergencyData.requestId, handleIncomingSystemEvent);
    return () => {
      if (typeof unsubscribe === 'function') unsubscribe();
    };
  }, [emergencyData.requestId, handleIncomingSystemEvent, onSocketSubscribe]);

  const handleToggleRecording = () => {
    if (isRecording) {
      const capturedDuration = Math.max(1, recordingSeconds);
      setIsRecording(false);
      setRecordingSeconds(0);
      setVoiceNote({
        id: `voice-${Date.now()}`,
        durationSeconds: capturedDuration,
      });
    } else {
      setVoiceNote(null);
      setRecordingSeconds(0);
      setIsRecording(true);
    }
  };

  const handleSend = async () => {
    if (isSending) return;

    const trimmedText = message.trim();
    const activeVoice = isRecording
      ? { id: `voice-${Date.now()}`, durationSeconds: Math.max(1, recordingSeconds) }
      : voiceNote;

    if (!trimmedText && !activeVoice) return;

    setIsSending(true);
    const promptText =
      trimmedText ||
      (activeVoice
        ? `Victim sent a ${activeVoice.durationSeconds}s voice message.`
        : '');

    const history = timeline
      .filter((item) => item?.text)
      .slice(-6)
      .map((item) => ({
        role: item.sender === 'victim' ? 'user' : 'assistant',
        content: item.text,
      }));

    setTimeline((prev) => [
      ...prev,
      {
        id: `victim-${Date.now()}`,
        sender: 'victim',
        isInitial: false,
        text: trimmedText,
        voiceMessage: activeVoice,
        locationText: gpsAttached ? emergencyData.locationText : null,
        timestamp: formatClockTime(),
      },
    ]);

    setMessage('');
    setIsRecording(false);
    setRecordingSeconds(0);
    setVoiceNote(null);
    setGpsAttached(false);

    const outgoingPayload = {
      requestId: emergencyData.requestId,
      text: promptText,
      voiceMessage: activeVoice,
      gpsAttached,
      locationText: gpsAttached ? emergencyData.locationText : null,
      history,
      timestamp: new Date().toISOString(),
    };

    try {
      const response = onSendFollowUp
        ? await onSendFollowUp(outgoingPayload)
        : null;

      if (response?.reply) {
        setTimeline((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}`,
            sender: 'system',
            senderLabel: 'RD Support',
            updateType: 'assistant',
            text: response.reply,
            timestamp: formatClockTime(response.timestamp || new Date()),
          },
        ]);
      }
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div className="h-dvh w-full bg-[#111111] text-[#222222] overflow-hidden">
      <div className="mx-auto w-full sm:max-w-[440px] md:max-w-[520px] lg:max-w-[960px] h-full flex flex-col">
        <TrackingHeader
          title={organizationTitle}
          requestId={emergencyData.requestId}
          onBack={onBack}
        />

        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 lg:gap-5 lg:px-5 lg:pb-5">
          {/* Upper map on mobile/tablet, left column on desktop */}
          <div className="shrink-0 lg:col-span-6 lg:flex lg:flex-col">
            <EmergencyMap
              locationText={emergencyData.locationText}
              userCoordinates={victimLocation}
              responderLocation={responderLocation}
              etaMinutes={etaMinutes}
              isSimulated={isSimulatedEta}
              lastResponderUpdate={lastResponderUpdate}
              responderArrived={responderArrived}
            />
          </div>

          {/* Scrollable conversation + bottom composer */}
          <div className="flex-1 min-h-0 flex flex-col bg-[#D3D3D3] lg:col-span-6 lg:rounded-[26px] overflow-hidden">
            <ConversationTimeline items={timeline} />

            <div className="shrink-0 px-2.5 sm:px-3.5 sm:pb-3.5 lg:px-4 lg:pb-4">
              <MessageComposer
                message={message}
                onChange={setMessage}
                onSend={handleSend}
                isSending={isSending}
                isRecording={isRecording}
                recordingSeconds={recordingSeconds}
                onToggleRecording={handleToggleRecording}
                voiceNote={voiceNote}
                onDiscardVoiceNote={() => setVoiceNote(null)}
                gpsAttached={gpsAttached}
                onToggleGps={() => setGpsAttached((prev) => !prev)}
                allowIssueOnlySend={false}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default EmergencyTrackingPage;
