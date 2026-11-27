import React from 'react';
import {
  Clock,
  Flame,
  HardHat,
  HeartPulse,
  MapPin,
  ShieldAlert,
  Users,
  Waves,
} from 'lucide-react';
import {
  formatRelativeTime,
  formatShortId,
  getEffectiveMetricCount,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TYPE_LABELS,
  REVIEW_STATUS_LABELS,
  URGENCY_STYLES,
} from './coordinatorUtils';

const TYPE_ICONS = {
  flood: Waves,
  fire: Flame,
  rescue: HardHat,
  medical: HeartPulse,
};

const EmergencyCard = ({ incident, selected = false, onSelect }) => {
  const urgency = URGENCY_STYLES[incident.urgency] || URGENCY_STYLES.medium;
  const Icon = TYPE_ICONS[incident.type] || ShieldAlert;
  const affected = getEffectiveMetricCount(incident.affectedCount);
  const isCritical = incident.urgency === 'critical';

  return (
    <button
      type="button"
      onClick={() => onSelect?.(incident)}
      aria-pressed={selected}
      className={`w-full text-left rounded-[22px] p-4 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] ${
        selected
          ? 'bg-[#171717] ring-2 ring-[#FF8589] shadow-md'
          : 'bg-[#171717] hover:bg-[#1E1E1E] shadow-sm'
      } ${isCritical ? 'border-l-4 border-[#FF8589]' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 rounded-full bg-[#202020] text-white flex items-center justify-center shrink-0">
            <Icon
              className={`w-4 h-4 ${isCritical ? 'text-[#FF8589]' : 'text-white'}`}
              strokeWidth={1.9}
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-[#8E8E8E]">
                {formatShortId(incident._id)}
              </span>
              <span className="text-xs font-medium text-white">
                {INCIDENT_TYPE_LABELS[incident.type] || incident.type}
              </span>
            </div>
            <p className="text-[11px] text-[#777777] flex items-center gap-1 mt-0.5">
              <Clock className="w-3 h-3" aria-hidden="true" />
              {formatRelativeTime(incident.createdAt)}
            </p>
          </div>
        </div>

        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold ${urgency.badge}`}
        >
          {urgency.label}
        </span>
      </div>

      <p className="mt-3 text-[13px] text-[#E5E5E5] leading-snug line-clamp-2">
        {incident.summary || incident.description || 'Emergency report'}
      </p>

      <div className="mt-3 flex items-start gap-1.5 text-xs text-[#A8A8A8]">
        <MapPin className="w-3.5 h-3.5 text-[#FF8589] shrink-0 mt-0.5" aria-hidden="true" />
        <span className="line-clamp-1">
          {incident.locationText || 'Location pending verification'}
        </span>
      </div>

      <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[#C8C8C8]">
            {REVIEW_STATUS_LABELS[incident.reviewStatus] || incident.reviewStatus}
          </span>
          <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[#8E8E8E]">
            {INCIDENT_STATUS_LABELS[incident.status] || incident.status}
          </span>
        </div>

        {typeof affected === 'number' && affected > 0 && (
          <span className="inline-flex items-center gap-1 text-[#C8C8C8]">
            <Users className="w-3 h-3 text-[#FF8589]" aria-hidden="true" />
            {affected} affected
          </span>
        )}
      </div>
    </button>
  );
};

export default EmergencyCard;
