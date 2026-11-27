import React from 'react';
import {
  CheckCircle2,
  MapPin,
  Navigation,
  UserPlus,
  Wrench,
} from 'lucide-react';
import {
  formatDistance,
  formatShortId,
  getInitials,
  INCIDENT_TYPE_LABELS,
} from './coordinatorUtils';

const AVAILABILITY_BADGES = {
  available: { label: 'Available', pill: 'bg-[#FF8589] text-[#171717]' },
  assigned: {
    label: 'Assigned',
    pill: 'bg-[#2A2020] text-[#FF8589] border border-[#FF8589]/45',
  },
  busy: { label: 'Busy', pill: 'bg-[#2A2020] text-[#FF8589]' },
  offline: { label: 'Offline', pill: 'bg-[#202020] text-[#8E8E8E]' },
};

const VolunteerCard = ({
  volunteer,
  selected = false,
  distanceMeters = null,
  canQuickAssign = false,
  assigning = false,
  onInspect,
  onQuickAssign,
}) => {
  const statusKey = volunteer.activeAssignment
    ? 'assigned'
    : volunteer.availability || 'offline';
  const badge = AVAILABILITY_BADGES[statusKey] || AVAILABILITY_BADGES.offline;
  const distanceLabel = formatDistance(distanceMeters);
  const coords = volunteer.location?.coordinates;

  return (
    <article
      className={`bg-[#171717] rounded-[22px] p-4 text-white shadow-sm flex flex-col justify-between gap-3.5 transition ${
        selected ? 'ring-2 ring-[#FF8589]' : ''
      }`}
    >
      <div className="space-y-3">
        {/* Top Row: Avatar + Name + ID + Availability */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-full bg-[#202020] text-[#FF8589] text-sm font-semibold flex items-center justify-center shrink-0">
              {getInitials(volunteer.name)}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">
                {volunteer.name}
              </h3>
              <p className="text-[11px] text-[#8E8E8E]">
                ID {formatShortId(volunteer.id)}
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-full px-2.5 py-1 text-[10.5px] font-semibold ${badge.pill}`}
          >
            {badge.label}
          </span>
        </div>

        {/* Skills & Equipment */}
        {(volunteer.skills?.length > 0 || volunteer.equipment?.length > 0) && (
          <div className="space-y-2">
            {volunteer.skills?.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {volunteer.skills.map((skill) => (
                  <span
                    key={skill}
                    className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[11px] text-[#E0E0E0]"
                  >
                    {skill.replace(/_/g, ' ')}
                  </span>
                ))}
              </div>
            )}

            {volunteer.equipment?.length > 0 && (
              <p className="text-xs text-[#A8A8A8] flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-[#777777] shrink-0" aria-hidden="true" />
                <span className="truncate">{volunteer.equipment.join(', ')}</span>
              </p>
            )}
          </div>
        )}

        {/* Location & Distance */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A8A8A8]">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-[#FF8589] shrink-0" aria-hidden="true" />
            <span className="truncate">
              {coords?.length === 2
                ? `${coords[1].toFixed(4)}, ${coords[0].toFixed(4)}`
                : 'Location not synced'}
            </span>
          </span>

          {distanceLabel && (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#202020] px-2.5 py-0.5 text-[11px] text-[#FF8589]">
              <Navigation className="w-3 h-3" aria-hidden="true" />
              {distanceLabel}
            </span>
          )}
        </div>

        {/* Current Assignment */}
        {volunteer.activeAssignment && (
          <div className="rounded-2xl bg-[#202020] px-3.5 py-2.5 text-xs text-[#C8C8C8] flex items-start gap-2">
            <CheckCircle2
              className="w-4 h-4 text-[#FF8589] shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-white font-medium truncate">
                {volunteer.activeAssignment.incidentSummary || 'Active Incident'}
              </p>
              <p className="text-[11px] text-[#8E8E8E] mt-0.5 capitalize">
                {INCIDENT_TYPE_LABELS[volunteer.activeAssignment.incidentType] ||
                  volunteer.activeAssignment.incidentType ||
                  'Incident'}{' '}
                • {volunteer.activeAssignment.status.replace('_', ' ')}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Touch-friendly actions (>= 44px) */}
      <div className="flex items-center gap-2.5 pt-1">
        <button
          type="button"
          onClick={() => onInspect?.(volunteer)}
          className="flex-1 h-11 rounded-full bg-[#202020] text-xs font-medium text-white hover:bg-[#2A2A2A] active:scale-[0.99] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
        >
          View Details
        </button>

        {canQuickAssign && volunteer.availability === 'available' && !volunteer.activeAssignment && (
          <button
            type="button"
            disabled={assigning}
            onClick={() => onQuickAssign?.(volunteer)}
            className="h-11 px-4 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] hover:bg-[#ff7277] active:scale-[0.99] disabled:opacity-50 inline-flex items-center gap-1.5 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            {assigning ? 'Assigning...' : 'Assign'}
          </button>
        )}
      </div>
    </article>
  );
};

export default VolunteerCard;
