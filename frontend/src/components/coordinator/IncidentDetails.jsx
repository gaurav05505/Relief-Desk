import React from 'react';
import {
  Brain,
  FileSearch,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  X,
} from 'lucide-react';
import {
  formatDateTime,
  formatShortId,
  getEffectiveMetricCount,
  getIncidentCoordinates,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
  URGENCY_STYLES,
} from './coordinatorUtils';
import IncidentVerification from './IncidentVerification';
import VolunteerAssignment from './VolunteerAssignment';

const IncidentDetails = ({
  incident,
  loading = false,
  error = '',
  allIncidents = [],
  knownVolunteers = [],
  onIncidentUpdated,
  onClose,
  onOpenResources,
}) => {
  if (!incident && !loading && !error) {
    return (
      <aside
        aria-label="Incident details placeholder"
        className="min-h-[360px] lg:min-h-[386px] bg-[#171717] rounded-[24px] p-6 shadow-md flex flex-col items-center justify-center text-center"
      >
        <span className="w-11 h-11 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center mb-3">
          <FileSearch className="w-5 h-5" strokeWidth={1.9} aria-hidden="true" />
        </span>
        <h2 className="text-sm font-medium text-white">No Incident Selected</h2>
        <p className="mt-1.5 max-w-xs text-xs text-[#8E8E8E] leading-relaxed">
          Select an emergency from the map or request queue to inspect AI extraction,
          location details, and coordinator actions.
        </p>
      </aside>
    );
  }

  const urgency = URGENCY_STYLES[incident?.urgency] || URGENCY_STYLES.medium;
  const coords = getIncidentCoordinates(incident);
  const reports = incident?.aiExtraction?.reports || [];
  const affected = getEffectiveMetricCount(incident?.affectedCount);
  const trapped = getEffectiveMetricCount(incident?.trappedCount);
  const injured = getEffectiveMetricCount(incident?.injuredCount);
  const shortages = incident?.resourceShortages || [];

  const nearbyIncidents = coords
    ? allIncidents
        .filter((other) => {
          if (!other || other._id === incident?._id) return false;
          const otherCoords = getIncidentCoordinates(other);
          if (!otherCoords) return false;
          const dLon = Math.abs(otherCoords[0] - coords[0]);
          const dLat = Math.abs(otherCoords[1] - coords[1]);
          return dLon < 0.08 && dLat < 0.08;
        })
        .slice(0, 3)
    : [];

  return (
    <aside
      aria-label="Incident details and verification"
      className="bg-[#171717] rounded-[24px] p-4 sm:p-5 text-white shadow-md space-y-4"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-[#8E8E8E]">
              {incident ? formatShortId(incident._id) : 'Loading'}
            </span>
            {incident && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${urgency.badge}`}
              >
                {urgency.label}
              </span>
            )}
            {incident && (
              <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[10.5px] text-[#C8C8C8]">
                {INCIDENT_STATUS_LABELS[incident.status] || incident.status}
              </span>
            )}
          </div>
          <h2 className="mt-1.5 text-base font-semibold text-white leading-snug">
            {incident?.summary || 'Incident Details'}
          </h2>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close incident details"
            className="w-8 h-8 rounded-full bg-[#202020] text-white flex items-center justify-center hover:bg-[#2a2a2a] shrink-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {loading && (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#8E8E8E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#FF8589]" />
          Loading full incident context...
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 p-3 text-xs text-[#FF8589]"
        >
          {error}
        </div>
      )}

      {incident && (
        <>
          {/* Victim Information */}
          <section className="bg-[#202020] rounded-[20px] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs uppercase tracking-wider font-medium text-[#8E8E8E] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[#FF8589]" />
                Victim Information
              </h3>
              <span className="text-[11px] text-[#777777]">
                {formatDateTime(incident.createdAt)}
              </span>
            </div>

            {reports.length > 0 ? (
              <div className="space-y-2">
                {reports.map((report) => (
                  <div
                    key={report.messageId}
                    className="bg-[#171717] rounded-2xl p-3 text-xs text-[#E5E5E5] leading-relaxed"
                  >
                    <p>{report.rawText}</p>
                    <p className="mt-1 text-[10.5px] text-[#777777]">
                      Submitted {formatDateTime(report.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#E0E0E0] leading-relaxed">
                {incident.description || incident.summary}
              </p>
            )}

            <div className="flex items-start gap-2 text-xs text-[#C8C8C8] pt-1">
              <MapPin className="w-3.5 h-3.5 text-[#FF8589] shrink-0 mt-0.5" />
              <span>{incident.locationText || 'No location text provided'}</span>
            </div>
          </section>

          {/* AI Analysis */}
          <section className="bg-[#202020] rounded-[20px] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs uppercase tracking-wider font-medium text-[#8E8E8E] flex items-center gap-1.5">
                <Brain className="w-3.5 h-3.5 text-[#FF8589]" />
                AI Analysis
              </h3>
              <span className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[10.5px] text-[#C8C8C8] capitalize">
                Confidence: {incident.aiExtraction?.confidenceLevel || incident.confidenceLevel || 'medium'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="bg-[#171717] rounded-xl p-2.5">
                <p className="text-[10.5px] text-[#777777]">Category</p>
                <p className="font-medium text-white mt-0.5">
                  {INCIDENT_TYPE_LABELS[incident.type] || incident.type}
                </p>
              </div>
              <div className="bg-[#171717] rounded-xl p-2.5">
                <p className="text-[10.5px] text-[#777777]">Review Status</p>
                <p className="font-medium text-white mt-0.5">
                  {REVIEW_STATUS_LABELS[incident.reviewStatus] || incident.reviewStatus}
                </p>
              </div>
              <div className="bg-[#171717] rounded-xl p-2.5">
                <p className="text-[10.5px] text-[#777777]">People Affected</p>
                <p className="font-medium text-white mt-0.5">
                  {affected ?? '—'}
                  {trapped ? ` (${trapped} trapped)` : ''}
                  {injured ? ` • ${injured} injured` : ''}
                </p>
              </div>
              <div className="bg-[#171717] rounded-xl p-2.5">
                <p className="text-[10.5px] text-[#777777]">Location Source</p>
                <p className="font-medium text-white mt-0.5 capitalize">
                  {(incident.location?.source || incident.locationSource || 'none').replace('_', ' ')}
                </p>
              </div>
            </div>

            {coords && (
              <p className="text-[11px] text-[#8E8E8E]">
                Coordinates: {coords[1].toFixed(5)}, {coords[0].toFixed(5)}
              </p>
            )}

            {(incident.duplicateCandidateId || incident.duplicateOf) && (
              <div className="rounded-xl bg-[#171717] p-2.5 text-xs text-[#FF8589]">
                {incident.duplicateOf
                  ? `Confirmed duplicate of ${formatShortId(incident.duplicateOf)}`
                  : `Possible duplicate of ${formatShortId(incident.duplicateCandidateId)}`}
              </div>
            )}

            {nearbyIncidents.length > 0 && (
              <div className="pt-1">
                <p className="text-[11px] text-[#8E8E8E] mb-1">Nearby incidents</p>
                <div className="space-y-1">
                  {nearbyIncidents.map((near) => (
                    <p key={near._id} className="text-xs text-[#C8C8C8] truncate">
                      • {formatShortId(near._id)} — {near.summary}
                    </p>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Resource Shortages Snapshot */}
          {shortages.length > 0 && (
            <section className="bg-[#202020] rounded-[20px] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs uppercase tracking-wider font-medium text-[#8E8E8E] flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-[#FF8589]" />
                  Resource Requirements
                </h3>
                {onOpenResources && (
                  <button
                    type="button"
                    onClick={onOpenResources}
                    className="text-[11px] font-medium text-[#FF8589] hover:underline cursor-pointer"
                  >
                    Manage Resources
                  </button>
                )}
              </div>
              <div className="space-y-1.5">
                {shortages.map((item) => (
                  <div
                    key={item.resource}
                    className="bg-[#171717] rounded-xl px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="capitalize text-white">{item.resource.replace(/_/g, ' ')}</span>
                    <span className="text-[#C8C8C8]">
                      {item.fulfilled}/{item.required} {item.unit}
                      {item.remaining > 0 && (
                        <span className="text-[#FF8589] ml-1.5">
                          ({item.remaining} short)
                        </span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Coordinator Actions */}
          <IncidentVerification
            incident={incident}
            allIncidents={allIncidents}
            onIncidentUpdated={onIncidentUpdated}
          />

          {/* Volunteer Assignment */}
          <VolunteerAssignment
            incident={incident}
            knownVolunteers={knownVolunteers}
            onAssignmentChanged={() => onIncidentUpdated?.(null)}
          />
        </>
      )}
    </aside>
  );
};

export default IncidentDetails;
