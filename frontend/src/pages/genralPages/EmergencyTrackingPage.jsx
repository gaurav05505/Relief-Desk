import React, { useCallback, useEffect, useState } from 'react';
import TrackingHeader from '../../components/victim/TrackingHeader';
import EmergencyMap from '../../components/victim/EmergencyMap';
import ConversationTimeline from '../../components/victim/ConversationTimeline';
import MessageComposer from '../../components/victim/MessageComposer';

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
      text: 'Request staged locally. Connect Relief Desk Socket.IO to receive live coordinator updates.',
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
  const [responderLocation, setResponderLocation] = useState(null);
  const [etaMinutes, setEtaMinutes] = useState(null);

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

    if (event.responderLocation) {
      setResponderLocation(event.responderLocation);
    }
    if (typeof event.etaMinutes === 'number') {
      setEtaMinutes(event.etaMinutes);
    }
    if (event.text) {
      setTimeline((prev) => [
        ...prev,
        {
          id: event.id || `system-${Date.now()}`,
          sender: 'system',
          senderLabel: event.senderLabel || 'RD',
          updateType: event.type || 'coordinator_message',
          text: event.text,
          timestamp: formatClockTime(event.timestamp || new Date()),
        },
      ]);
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
    const outgoingPayload = {
      requestId: emergencyData.requestId,
      text: trimmedText,
      voiceMessage: activeVoice,
      gpsAttached,
      locationText: gpsAttached ? emergencyData.locationText : null,
      timestamp: new Date().toISOString(),
    };

    try {
      if (onSendFollowUp) {
        await onSendFollowUp(outgoingPayload);
      } else {
        await new Promise((resolve) => window.setTimeout(resolve, 350));
      }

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
              userCoordinates={emergencyData.coordinates || null}
              responderLocation={responderLocation}
              etaMinutes={etaMinutes}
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
