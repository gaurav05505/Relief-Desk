import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Users,
} from 'lucide-react';

const OverviewStats = ({
  incidents = [],
  totalIncidentsCount = null,
  knownVolunteers = [],
  loading = false,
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

  const stats = [
    {
      id: 'active',
      label: 'Active Emergencies',
      value: loading ? '—' : activeCount,
      hint:
        typeof totalIncidentsCount === 'number'
          ? `${totalIncidentsCount} total loaded`
          : 'Loaded org incidents',
      icon: AlertTriangle,
      accent: true,
    },
    {
      id: 'pending',
      label: 'Pending Verification',
      value: loading ? '—' : pendingVerificationCount,
      hint: 'Awaiting review or duplicate check',
      icon: Clock,
      accent: pendingVerificationCount > 0,
    },
    {
      id: 'volunteers',
      label: 'Available Volunteers',
      value:
        loading || knownVolunteers.length === 0
          ? '—'
          : availableVolunteersCount,
      hint:
        knownVolunteers.length > 0
          ? `${knownVolunteers.length} observed in assignments`
          : 'Requires GET /api/volunteers',
      icon: Users,
      accent: false,
    },
    {
      id: 'resolved',
      label: 'Resolved Emergencies',
      value: loading ? '—' : resolvedCount,
      hint: 'Resolved or closed incidents',
      icon: CheckCircle2,
      accent: false,
    },
  ];

  return (
    <section
      aria-label="Operations overview statistics"
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
    >
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <div
            key={stat.id}
            className="h-full bg-[#171717] rounded-[22px] p-3.5 sm:p-4 shadow-sm flex flex-col justify-between gap-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="w-8 h-8 rounded-full bg-[#202020] text-white flex items-center justify-center shrink-0">
                <Icon
                  className={`w-4 h-4 ${stat.accent ? 'text-[#FF8589]' : 'text-white'}`}
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </span>
              <span
                className={`w-2 h-2 rounded-full ${
                  stat.accent ? 'bg-[#FF8589]' : 'bg-[#555555]'
                }`}
                aria-hidden="true"
              />
            </div>

            <div>
              <p className="text-xl sm:text-2xl font-semibold text-white tracking-tight leading-none">
                {stat.value}
              </p>
              <p className="mt-1.5 text-xs font-medium text-[#E0E0E0] leading-snug">
                {stat.label}
              </p>
              <p className="mt-0.5 text-[11px] text-[#777777] truncate">
                {stat.hint}
              </p>
            </div>
          </div>
        );
      })}
    </section>
  );
};

export default OverviewStats;
