import React from 'react';
import { CheckCircle2, UserCheck, Users, WifiOff } from 'lucide-react';

const VolunteerStats = ({ volunteers = [], loading = false }) => {
  const totalCount = volunteers.length;
  const availableCount = volunteers.filter(
    (v) => v.availability === 'available' && !v.activeAssignment,
  ).length;
  const assignedCount = volunteers.filter(
    (v) => Boolean(v.activeAssignment) || v.availability === 'busy',
  ).length;
  const offlineCount = volunteers.filter(
    (v) => v.availability === 'offline' && !v.activeAssignment,
  ).length;

  const cards = [
    {
      id: 'total',
      label: 'Total Volunteers',
      value: loading ? '—' : totalCount,
      icon: Users,
      accent: false,
    },
    {
      id: 'available',
      label: 'Available',
      value: loading ? '—' : availableCount,
      icon: CheckCircle2,
      accent: availableCount > 0,
    },
    {
      id: 'assigned',
      label: 'Assigned',
      value: loading ? '—' : assignedCount,
      icon: UserCheck,
      accent: assignedCount > 0,
    },
    {
      id: 'offline',
      label: 'Offline',
      value: loading ? '—' : offlineCount,
      icon: WifiOff,
      accent: false,
    },
  ];

  return (
    <section
      aria-label="Volunteer overview statistics"
      className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
    >
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.id}
            className="h-full bg-[#171717] rounded-[22px] p-3.5 sm:p-4 shadow-sm flex flex-col justify-between gap-2.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="w-8 h-8 rounded-full bg-[#202020] flex items-center justify-center shrink-0">
                <Icon
                  className={`w-4 h-4 ${card.accent ? 'text-[#FF8589]' : 'text-white'}`}
                  strokeWidth={2}
                  aria-hidden="true"
                />
              </span>
              <span
                className={`w-2 h-2 rounded-full ${
                  card.accent ? 'bg-[#FF8589]' : 'bg-[#555555]'
                }`}
                aria-hidden="true"
              />
            </div>

            <div>
              <p className="text-xl sm:text-2xl font-semibold text-white tracking-tight leading-none">
                {card.value}
              </p>
              <p className="mt-1.5 text-xs font-medium text-[#E0E0E0] leading-snug">
                {card.label}
              </p>
            </div>
          </div>
        );
      })}
    </section>
  );
};

export default VolunteerStats;
