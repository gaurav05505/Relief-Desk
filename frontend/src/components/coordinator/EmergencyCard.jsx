import React from 'react';
import { Flame, HardHat, HeartPulse, ShieldAlert, Waves } from 'lucide-react';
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

const EmergencyCard = ({ incident, selected = false, onSelect, agePulse }) => {
  const urgency = URGENCY_STYLES[incident.urgency] || URGENCY_STYLES.medium;
  const Icon = TYPE_ICONS[incident.type] || ShieldAlert;
  const affected = getEffectiveMetricCount(incident.affectedCount);
  const isCritical = incident.urgency === 'critical';
  const reportCount = Number(incident.reportCount) || incident.aiExtraction?.reports?.length || 1;
  const age = formatRelativeTime(incident.createdAt);
  const ageMinutes = age.endsWith('m ago')
    ? Number.parseInt(age, 10)
    : age.endsWith('h ago')
      ? Number.parseInt(age, 10) * 60
      : age === 'Just now' || age === '—'
        ? 0
        : 1440;
  void agePulse;

  return (
    <button
      type="button"
      onClick={() => onSelect?.(incident)}
      aria-pressed={selected}
      className={`rd-incident-row urgency-${incident.urgency || 'medium'} ${selected ? 'is-selected' : ''} ${isCritical ? 'is-critical' : ''} ${ageMinutes >= 30 ? 'is-overdue' : ''}`}
    >
      <span className="rd-row-urgency" aria-hidden="true" />
      <span className="rd-row-icon"><Icon aria-hidden="true" /></span>
      <span className="rd-row-main">
        <span className="rd-row-title">{INCIDENT_TYPE_LABELS[incident.type] || incident.type} · {incident.locationText || incident.summary || 'Location pending review'}</span>
        <span className="rd-row-meta"><span>{formatShortId(incident._id)}</span><i />{reportCount} REPORT{reportCount === 1 ? '' : 'S'}<i />{age.toUpperCase()}</span>
      </span>
      <span className="rd-row-state">
        <span className={`rd-urgency-chip urgency-${incident.urgency || 'medium'}`}>{urgency.label}</span>
        <span className="rd-review-chip">{incident.reviewStatus === 'pending_review' ? 'NEEDS REVIEW' : REVIEW_STATUS_LABELS[incident.reviewStatus] || INCIDENT_STATUS_LABELS[incident.status] || incident.status}</span>
        {typeof affected === 'number' && affected > 0 && <span className="rd-affected-count">{affected} affected</span>}
      </span>
    </button>
  );
};

export default EmergencyCard;
