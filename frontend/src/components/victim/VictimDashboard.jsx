import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { apiRequest, buildQueryString } from '../../services/apiClient';
import { useGeolocation } from '../../hooks/useGeolocation';
import VictimHeader from './VictimHeader';
import LocationMapCard from './LocationMapCard';
import QuickIssues from './QuickIssues';
import { QUICK_ISSUES } from './quickIssuesData';
import EmergencySlider from './EmergencySlider';
import MessageComposer from './MessageComposer';
import QuickIssueNotification from './QuickIssueNotification';

const createRequestId = () => `RD-${Date.now().toString(36).toUpperCase().slice(-6)}`;

const VictimDashboard = ({
  organizationTitle = 'Organization',
  locationText = 'Near Bus Stand, Knowledge Park III, Greater Noida',
  onEmergencyTrigger,
  onQuickIssueConfirm,
  onSendMessage,
  onNavigateToTracking,
  onOpenCoordinator,
  onOpenVolunteer,
  onSettingsOpen,
}) => {
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [pendingIssueId, setPendingIssueId] = useState(null);
  const [sliderTriggered, setSliderTriggered] = useState(false);
  const [message, setMessage] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voiceNote, setVoiceNote] = useState(null);
  const [gpsPreference, setGpsPreference] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statusFeedback, setStatusFeedback] = useState(null);
  const [orgContext, setOrgContext] = useState(null);
  const [availableOrgs, setAvailableOrgs] = useState([]);

  const {
    coordinates,
    latitude,
    longitude,
    accuracy,
    status: geoStatus,
    error: geoError,
    refreshLocation,
  } = useGeolocation({ autoLocate: true });

  const gpsAttached = Boolean(coordinates && gpsPreference);

  const resolvedTitle = orgContext?.name || organizationTitle;
  const resolvedLocationText =
    coordinates && locationText === 'Near Bus Stand, Knowledge Park III, Greater Noida'
      ? `GPS ${coordinates[1].toFixed(5)}, ${coordinates[0].toFixed(5)}`
      : locationText;

  useEffect(() => {
    let cancelled = false;
    const loadOrg = async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const requestedSlug = params.get('org') || params.get('orgSlug') || '';
        const useDemo = params.get('demo') === 'true';
        const savedSlug = !useDemo && !requestedSlug
          ? window.localStorage.getItem('rd_victim_org_slug') || ''
          : '';
        const activeCoordOrgId = !useDemo && !requestedSlug && !savedSlug
          ? window.localStorage.getItem('rd_active_org_id') || ''
          : '';

        const [ctxRes, listRes] = await Promise.all([
          apiRequest(
            `/api/messages/org-context${buildQueryString({
              ...(requestedSlug
                ? { orgSlug: requestedSlug }
                : savedSlug
                  ? { orgSlug: savedSlug }
                  : activeCoordOrgId
                    ? { orgId: activeCoordOrgId }
                    : {}),
              ...(useDemo ? { demo: 'true' } : {}),
            })}`,
            { skipAuth: true },
          ),
          apiRequest('/api/messages/organizations', { skipAuth: true }).catch(() => null),
        ]);
        if (!cancelled && ctxRes?.data?.slug) {
          setOrgContext(ctxRes.data);
        }
        if (!cancelled && Array.isArray(listRes?.data)) {
          setAvailableOrgs(listRes.data);
        }
      } catch {
        // Optional when backend is offline or no org exists yet
      }
    };
    loadOrg();
    return () => {
      cancelled = true;
    };
  }, []);

  const switchOrganization = async (slug) => {
    if (!slug) return;
    try {
      const res = await apiRequest(
        `/api/messages/org-context${buildQueryString({ orgSlug: slug })}`,
        { skipAuth: true },
      );
      if (res?.data?.slug) {
        setOrgContext(res.data);
        window.localStorage.setItem('rd_victim_org_slug', res.data.slug);
        setStatusFeedback(`Connected to ${res.data.name}.`);
      }
    } catch {
      setStatusFeedback('Unable to switch organization. Check backend server.');
    }
  };

  const switchToDemoOrg = async () => {
    try {
      const res = await apiRequest('/api/messages/org-context?demo=true', {
        skipAuth: true,
      });
      if (res?.data?.slug) {
        setOrgContext(res.data);
        window.localStorage.setItem('rd_victim_org_slug', res.data.slug);
        setStatusFeedback(`Connected to ${res.data.name}.`);
      }
    } catch {
      setStatusFeedback('Unable to load Demo NGO. Check backend server.');
    }
  };

  const submitEmergencyToApi = async ({ rawText }) => {
    if (!rawText?.trim()) return null;
    try {
      let targetSlug = orgContext?.slug || '';
      if (!targetSlug) {
        const params = new URLSearchParams(window.location.search);
        const requestedSlug = params.get('org') || params.get('orgSlug') || '';
        const useDemo = params.get('demo') === 'true';
        const ctxRes = await apiRequest(
          `/api/messages/org-context${buildQueryString({
            ...(requestedSlug ? { orgSlug: requestedSlug } : {}),
            ...(useDemo ? { demo: 'true' } : {}),
          })}`,
          { skipAuth: true },
        ).catch(() => null);
        if (ctxRes?.data?.slug) {
          targetSlug = ctxRes.data.slug;
          setOrgContext(ctxRes.data);
        }
      }
      if (!targetSlug) return null;

      const body = {
        orgSlug: targetSlug,
        rawText: rawText.trim(),
        language: 'en',
        ...(gpsAttached && typeof latitude === 'number' && typeof longitude === 'number'
          ? {
              location: { latitude, longitude },
              locationText: resolvedLocationText,
            }
          : {}),
      };
      const res = await apiRequest('/api/messages', {
        method: 'POST',
        body,
        skipAuth: true,
      });
      return res?.data || null;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!isRecording) return;
    const timerId = window.setInterval(() => {
      setRecordingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timerId);
  }, [isRecording]);

  useEffect(() => {
    if (!statusFeedback) return;
    const timeoutId = window.setTimeout(() => setStatusFeedback(null), 3500);
    return () => window.clearTimeout(timeoutId);
  }, [statusFeedback]);

  useEffect(() => {
    if (!settingsOpen && !pendingIssueId) return;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setSettingsOpen(false);
        setPendingIssueId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [settingsOpen, pendingIssueId]);

  const selectedIssueObj = QUICK_ISSUES.find((item) => item.id === selectedIssue) || null;
  const pendingIssueObj = QUICK_ISSUES.find((item) => item.id === pendingIssueId) || null;

  const handleSelectIssue = (issueId) => {
    setPendingIssueId(issueId);
  };

  const handleAcceptIssue = async () => {
    if (!pendingIssueObj) return;
    setSelectedIssue(pendingIssueObj.id);
    if (coordinates) setGpsPreference(true);
    setPendingIssueId(null);

    const apiResult = await submitEmergencyToApi({
      rawText: `Urgent ${pendingIssueObj.label} emergency reported near ${resolvedLocationText}`,
    });

    const payload = {
      requestId: createRequestId(),
      triggerType: 'quick_issue',
      issue: pendingIssueObj,
      message: '',
      voiceMessage: null,
      sosTriggered: false,
      locationText: resolvedLocationText,
      coordinates: gpsAttached || coordinates ? coordinates : null,
      gpsAttached: Boolean(gpsAttached && coordinates),
      orgSlug: orgContext?.slug || null,
      organizationTitle: resolvedTitle,
      backendSessionId: apiResult?.sessionId || null,
      backendMessageId: apiResult?.messageId || null,
      createdAt: new Date().toISOString(),
    };

    onQuickIssueConfirm?.(payload);
    if (onNavigateToTracking) {
      onNavigateToTracking(payload);
    } else {
      setStatusFeedback(
        apiResult
          ? `Help request submitted for ${pendingIssueObj.label}.`
          : `Help request staged for ${pendingIssueObj.label} (${resolvedLocationText}).`,
      );
    }
  };

  const handleRejectIssue = () => {
    if (pendingIssueObj) {
      setStatusFeedback(`Cancelled ${pendingIssueObj.label} help request.`);
    }
    setPendingIssueId(null);
  };

  const handleEmergencyTrigger = async () => {
    setSliderTriggered(true);
    const trimmed = message.trim();
    const sosText = trimmed
      ? `SOS EMERGENCY: ${trimmed}`
      : selectedIssueObj?.label
        ? `SOS EMERGENCY (${selectedIssueObj.label}) at ${resolvedLocationText}`
        : `SOS EMERGENCY at ${resolvedLocationText}`;

    const apiResult = await submitEmergencyToApi({ rawText: sosText });

    const payload = {
      requestId: createRequestId(),
      triggerType: 'sos',
      issue: selectedIssueObj,
      message: trimmed,
      voiceMessage: voiceNote,
      sosTriggered: true,
      locationText: resolvedLocationText,
      coordinates: coordinates || null,
      gpsAttached: Boolean(coordinates),
      orgSlug: orgContext?.slug || null,
      organizationTitle: resolvedTitle,
      backendSessionId: apiResult?.sessionId || null,
      backendMessageId: apiResult?.messageId || null,
      createdAt: new Date().toISOString(),
    };

    onEmergencyTrigger?.(payload);
    onNavigateToTracking?.(payload);
  };

  const handleEmergencyReset = () => {
    setSliderTriggered(false);
  };

  const handleToggleGps = async () => {
    if (!coordinates) {
      const detected = await refreshLocation();
      if (detected) {
        setGpsPreference(true);
        setStatusFeedback(
          `GPS attached (${detected[1].toFixed(4)}, ${detected[0].toFixed(4)}).`,
        );
      } else {
        setGpsPreference(false);
        setStatusFeedback(
          geoError || 'GPS unavailable. You can still submit your request manually.',
        );
      }
      return;
    }

    setGpsPreference((prev) => {
      const next = !prev;
      setStatusFeedback(
        next
          ? `GPS attached (${coordinates[1].toFixed(4)}, ${coordinates[0].toFixed(4)}).`
          : 'GPS coordinates detached from message.',
      );
      return next;
    });
  };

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
    setIsSending(true);

    const trimmedText = message.trim();
    const activeVoice = isRecording
      ? { id: `voice-${Date.now()}`, durationSeconds: Math.max(1, recordingSeconds) }
      : voiceNote;

    const apiResult = !onSendMessage && trimmedText
      ? await submitEmergencyToApi({ rawText: trimmedText })
      : null;

    const payload = {
      requestId: createRequestId(),
      triggerType: activeVoice && !trimmedText ? 'voice' : 'message',
      issue: selectedIssueObj,
      message: trimmedText,
      voiceMessage: activeVoice,
      sosTriggered: false,
      locationText: resolvedLocationText,
      coordinates: gpsAttached && coordinates ? coordinates : null,
      gpsAttached: Boolean(gpsAttached && coordinates),
      orgSlug: orgContext?.slug || null,
      organizationTitle: resolvedTitle,
      backendSessionId: apiResult?.sessionId || null,
      backendMessageId: apiResult?.messageId || null,
      createdAt: new Date().toISOString(),
    };

    try {
      if (onSendMessage) {
        await onSendMessage(payload);
      } else if (!apiResult) {
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }

      setMessage('');
      setIsRecording(false);
      setRecordingSeconds(0);
      setVoiceNote(null);

      if (onNavigateToTracking) {
        onNavigateToTracking(payload);
      } else {
        setStatusFeedback('Message staged locally (placeholder — connect backend to submit).');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleOpenSettings = () => {
    setSettingsOpen(true);
    onSettingsOpen?.();
  };

  return (
    <div className="min-h-dvh w-full bg-[#111111] text-[#222222] overflow-x-hidden">
      <div className="mx-auto w-full sm:max-w-[440px] md:max-w-[500px] lg:max-w-[900px] min-h-dvh flex flex-col">
        <VictimHeader title={resolvedTitle} onSettingsClick={handleOpenSettings} />
        <main className="flex-1 flex flex-col bg-[#D3D3D3] rounded-t-[32px] lg:rounded-[32px] lg:mb-6 pt-3.5 px-3.5 sm:px-4 sm:pb-4 lg:p-6">
          {statusFeedback && (
            <div
              role="status"
              aria-live="polite"
              className="mb-3 rounded-2xl bg-[#181818] text-white px-3.5 py-2 text-xs flex items-center justify-between gap-2 shadow-sm"
            >
              <span>{statusFeedback}</span>
              <button
                type="button"
                onClick={() => setStatusFeedback(null)}
                aria-label="Dismiss notification"
                className="text-[#8E8E8E] hover:text-white transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex-1 flex flex-col lg:grid lg:grid-cols-12 lg:gap-6 lg:items-stretch">
            <div className="flex flex-col gap-4 lg:col-span-7 lg:gap-5">
              <LocationMapCard
                locationText={resolvedLocationText}
                gpsAttached={gpsAttached}
                coordinates={coordinates}
                accuracy={accuracy}
                geoStatus={geoStatus}
                onRefreshLocation={refreshLocation}
              />
              <QuickIssues selectedIssue={selectedIssue} onSelectIssue={handleSelectIssue} />
            </div>

            <div className="flex-1 flex flex-col justify-between mt-4 lg:mt-0 lg:col-span-5 lg:gap-5">
              <EmergencySlider
                isTriggered={sliderTriggered}
                onTrigger={handleEmergencyTrigger}
                onReset={handleEmergencyReset}
              />

              <div className="mt-auto pt-5 -mx-1 sm:mx-0 lg:pt-0">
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
                  onToggleGps={handleToggleGps}
                  selectedIssueLabel={selectedIssueObj?.label ?? null}
                />
              </div>
            </div>
          </div>
        </main>
      </div>

      <QuickIssueNotification
        issue={pendingIssueObj}
        locationText={locationText}
        onAccept={handleAcceptIssue}
        onReject={handleRejectIssue}
      />

      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="settings-dialog-title"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-[26px] bg-[#181818] p-5 text-white shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
              <h2 id="settings-dialog-title" className="text-base font-medium">
                Settings
              </h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="w-8 h-8 rounded-full bg-[#242424] text-white flex items-center justify-center hover:bg-[#2f2f2f] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-3 text-sm text-[#C8C8C8] leading-relaxed">
              {orgContext?.isDemo
                ? `Connected to ${orgContext.name}. Submissions trigger the controlled Live Demo simulation.`
                : `Connected to ${orgContext?.name || 'Organization'}. Real emergencies are routed directly to this organization's Coordinator Dashboard.`}
            </p>
            {availableOrgs.length > 0 && (
              <div className="mt-3 space-y-1.5">
                <label
                  htmlFor="victim-org-select"
                  className="block text-xs font-medium text-[#A0A0A0]"
                >
                  Target Organization
                </label>
                <select
                  id="victim-org-select"
                  value={orgContext?.slug || ''}
                  onChange={(e) => {
                    switchOrganization(e.target.value);
                  }}
                  className="w-full h-10 rounded-xl bg-[#242424] px-3 text-sm text-white border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                >
                  {availableOrgs.map((org) => (
                    <option key={org.slug} value={org.slug}>
                      {org.name} ({org.slug}){org.isDemo ? ' [Demo]' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {!orgContext?.isDemo && (
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  switchToDemoOrg();
                }}
                className="mt-4 w-full rounded-full bg-[#242424] py-2.5 text-sm font-medium text-[#FF8589] border border-[#FF8589]/40 hover:bg-[#2f2f2f] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
              >
                Use Demo NGO (Live Simulation)
              </button>
            )}
            {onOpenVolunteer && (
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  onOpenVolunteer();
                }}
                className="mt-4 w-full rounded-full bg-[#242424] py-2.5 text-sm font-medium text-white hover:bg-[#2f2f2f] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
              >
                Open Volunteer Portal
              </button>
            )}
            {onOpenCoordinator && (
              <button
                type="button"
                onClick={() => {
                  setSettingsOpen(false);
                  onOpenCoordinator();
                }}
                className="mt-2.5 w-full rounded-full bg-[#242424] py-2.5 text-sm font-medium text-white hover:bg-[#2f2f2f] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
              >
                Open Coordinator Dashboard
              </button>
            )}
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="mt-2.5 w-full rounded-full bg-[#FF8589] py-2.5 text-sm font-medium text-white hover:bg-[#ff7277] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default VictimDashboard;
