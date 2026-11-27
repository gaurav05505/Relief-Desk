import React from 'react';
import { CheckCircle2, Edit3, Package, ShieldCheck, Wrench } from 'lucide-react';

const VolunteerGearSummary = ({
  volunteer,
  completedCount = 0,
  onEditCapabilities,
}) => {
  const skills = Array.isArray(volunteer?.skills) ? volunteer.skills : [];
  const equipment = Array.isArray(volunteer?.equipment)
    ? volunteer.equipment
    : [];
  const declaredCapacity = volunteer?.declaredCapacity || null;
  const verifiedCapacity = volunteer?.verifiedCapacity || null;

  return (
    <section
      aria-label="Your Available Help"
      className="bg-[#171717] rounded-[22px] p-4 text-white shadow-sm space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center shrink-0">
            <Wrench className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white truncate">
              Your Available Help
            </h2>
            <p className="text-[11px] text-[#8E8E8E] truncate">
              {completedCount} completed rescue{completedCount === 1 ? '' : 's'}
            </p>
          </div>
        </div>

        {onEditCapabilities && (
          <button
            type="button"
            onClick={onEditCapabilities}
            className="h-9 px-3 rounded-full bg-[#202020] text-xs font-medium text-[#FF8589] hover:bg-[#2a2a2a] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit
          </button>
        )}
      </div>

      {/* Volunteer-Declared Skills & Equipment */}
      <div className="bg-[#202020] rounded-2xl p-3 space-y-2.5">
        <p className="text-[10.5px] uppercase tracking-wider text-[#8E8E8E]">
          Self-Declared Skills & Equipment
        </p>

        {skills.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {skills.map((skill) => (
              <span
                key={skill}
                className="rounded-full bg-[#171717] px-2.5 py-1 text-[11px] text-white"
              >
                {skill.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        )}

        {equipment.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {equipment.map((item) => (
              <span
                key={item}
                className="inline-flex items-center gap-1 rounded-full bg-[#171717] px-2.5 py-1 text-[11px] text-[#FF8589]"
              >
                <Package className="w-3 h-3" aria-hidden="true" />
                {item.replace(/_/g, ' ')}
              </span>
            ))}
          </div>
        ) : (
          skills.length === 0 && (
            <p className="text-xs text-[#8E8E8E]">
              No skills or equipment declared yet. Tap Edit to update.
            </p>
          )
        )}

        {declaredCapacity && (
          <div className="pt-1 flex flex-wrap gap-1.5">
            {Object.entries(declaredCapacity).map(([key, val]) => (
              <span
                key={key}
                className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[10.5px] text-[#C8C8C8]"
              >
                Declared {key.replace(/_/g, ' ')}: {val}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Coordinator-Verified Capacity (Read-only for volunteers) */}
      <div className="bg-[#202020] rounded-2xl p-3 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[10.5px] uppercase tracking-wider text-[#8E8E8E]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#FF8589]" aria-hidden="true" />
          <span>Coordinator-Verified Capacity</span>
        </div>

        {verifiedCapacity ? (
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(verifiedCapacity).map(([key, val]) => (
              <span
                key={key}
                className="inline-flex items-center gap-1 rounded-full bg-[#171717] px-2.5 py-1 text-[11px] text-white"
              >
                <CheckCircle2 className="w-3 h-3 text-[#FF8589]" aria-hidden="true" />
                {key.replace(/_/g, ' ')}: {val}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-[#777777]">
            Pending coordinator verification (read-only).
          </p>
        )}
      </div>
    </section>
  );
};

export default VolunteerGearSummary;
