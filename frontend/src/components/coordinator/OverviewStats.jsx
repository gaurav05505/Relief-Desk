import React from 'react';
import { Activity, CheckCircle2, Clock3, Users } from 'lucide-react';

const OverviewStats = ({
  incidents = [],
  totalIncidentsCount = null,
  knownVolunteers = [],
  volunteersLoaded = false,
  loading = false,
  onSelectFilter,
  onSelectVolunteers,
}) => {
  const activeCount = incidents.filter((inc) =>
    ['open', 'active', 'awaiting_volunteer', 'dispatched'].includes(inc.status),
  ).length;

  const pendingVerificationCount = incidents.filter(
    (inc) =>
      inc.reviewStatus === 'pending_review' ||
      inc.reviewStatus === 'possible_duplicate' ||
      inc.status === 'pending_review',
  ).length;

  const availableVolunteersCount = knownVolunteers.filter(
    (vol) => vol.availability === 'available',
  ).length;

  const resolvedCount = incidents.filter((inc) =>
    ['resolved', 'closed'].includes(inc.status),
  ).length;
  const criticalActiveCount = incidents.filter((inc) =>
    inc.urgency === 'critical' && ['open', 'active', 'awaiting_volunteer', 'dispatched'].includes(inc.status),
  ).length;

  const stats = [
    {
      id: 'active',
      label: 'Active',
      value: loading ? '—' : activeCount,
      hint: `${typeof totalIncidentsCount === 'number' ? totalIncidentsCount : incidents.length} incidents tracked`,
      icon: Activity,
      accent: criticalActiveCount > 0,
      action: () => onSelectFilter?.('active'),
    },
    {
      id: 'pending',
      label: 'Pending review',
      value: loading ? '—' : pendingVerificationCount,
      hint: 'Review or duplicate check required',
      icon: Clock3,
      accent: pendingVerificationCount > 0,
      action: () => onSelectFilter?.('pending'),
    },
    {
      id: 'volunteers',
      label: 'Available Volunteers',
      value:
        loading || !volunteersLoaded
          ? '—'
          : availableVolunteersCount,
      hint: volunteersLoaded ? `${knownVolunteers.length} volunteers in this organization` : 'Volunteer data unavailable',
      icon: Users,
      accent: false,
      action: onSelectVolunteers,
    },
    {
      id: 'resolved',
      label: 'Resolved Emergencies',
      value: loading ? '—' : resolvedCount,
      hint: 'Resolved or closed incidents',
      icon: CheckCircle2,
      accent: false,
      action: () => onSelectFilter?.('resolved'),
    },
  ];

  return (
    <section aria-label="Operations status ribbon" className="rd-status-ribbon">
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <button
            key={stat.id}
            type="button"
            onClick={stat.action}
            className={`rd-status-cell ${stat.accent ? 'is-accent' : ''}`}
          >
            <span className="rd-status-number">{stat.value}</span>
            <span className="rd-status-label"><Icon size={13} aria-hidden="true" />{stat.label}</span>
            <span className="rd-status-hint">{stat.hint}</span>
          </button>
        );
      })}
    </section>
  );
};

export default OverviewStats;
