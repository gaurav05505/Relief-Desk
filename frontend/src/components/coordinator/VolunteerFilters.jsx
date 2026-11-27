import React from 'react';
import { X } from 'lucide-react';

const STATUS_CHIPS = [
  { id: 'all', label: 'All' },
  { id: 'available', label: 'Available' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'busy', label: 'Busy' },
  { id: 'offline', label: 'Offline' },
];

const VolunteerFilters = ({
  statusFilter = 'all',
  onStatusChange,
  skillFilter = '',
  onSkillChange,
  resourceFilter = '',
  onResourceChange,
  distanceFilter = '',
  onDistanceChange,
  assignmentFilter = 'all',
  onAssignmentFilterChange,
  availableSkills = [],
  availableResources = [],
  hasIncidentContext = false,
  drawerOpen = false,
  onCloseDrawer,
  onResetAll,
}) => {
  const filterControls = (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
      <div>
        <label htmlFor="vol-filter-skill" className="block text-[11px] text-[#8E8E8E] mb-1">
          Skill
        </label>
        <select
          id="vol-filter-skill"
          value={skillFilter}
          onChange={(e) => onSkillChange?.(e.target.value)}
          className="w-full h-11 rounded-2xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        >
          <option value="">All skills</option>
          {availableSkills.map((skill) => (
            <option key={skill} value={skill}>
              {skill.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="vol-filter-resource" className="block text-[11px] text-[#8E8E8E] mb-1">
          Equipment / Resource
        </label>
        <select
          id="vol-filter-resource"
          value={resourceFilter}
          onChange={(e) => onResourceChange?.(e.target.value)}
          className="w-full h-11 rounded-2xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        >
          <option value="">All resources</option>
          {availableResources.map((res) => (
            <option key={res} value={res}>
              {res.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="vol-filter-distance" className="block text-[11px] text-[#8E8E8E] mb-1">
          Distance to Incident
        </label>
        <select
          id="vol-filter-distance"
          value={distanceFilter}
          onChange={(e) => onDistanceChange?.(e.target.value)}
          disabled={!hasIncidentContext}
          className="w-full h-11 rounded-2xl bg-[#202020] px-3 text-xs text-white disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        >
          <option value="">
            {hasIncidentContext ? 'Any distance' : 'Select incident first'}
          </option>
          <option value="5000">Within 5 km</option>
          <option value="15000">Within 15 km</option>
          <option value="25000">Within 25 km</option>
        </select>
      </div>

      <div>
        <label htmlFor="vol-filter-assignment" className="block text-[11px] text-[#8E8E8E] mb-1">
          Current Assignment
        </label>
        <select
          id="vol-filter-assignment"
          value={assignmentFilter}
          onChange={(e) => onAssignmentFilterChange?.(e.target.value)}
          className="w-full h-11 rounded-2xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        >
          <option value="all">All volunteers</option>
          <option value="assigned">Currently assigned</option>
          <option value="unassigned">Unassigned only</option>
        </select>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Horizontally scrollable status filter chips */}
      <div
        role="tablist"
        aria-label="Filter volunteers by availability"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {STATUS_CHIPS.map((chip) => {
          const active = statusFilter === chip.id;
          return (
            <button
              key={chip.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onStatusChange?.(chip.id)}
              className={`shrink-0 h-11 rounded-full px-4 text-xs font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] ${
                active
                  ? 'bg-[#FF8589] text-[#171717]'
                  : 'bg-[#171717] text-[#C8C8C8] hover:bg-[#202020] hover:text-white'
              }`}
            >
              {chip.label}
            </button>
          );
        })}
      </div>

      {/* Filter drawer (works seamlessly on mobile bottom sheet & desktop expandable bar) */}
      {drawerOpen && (
        <div className="bg-[#171717] rounded-[24px] p-4 text-white shadow-md space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#C8C8C8]">
              Additional Filters
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onResetAll}
                className="text-xs text-[#FF8589] hover:underline px-2 py-1 cursor-pointer"
              >
                Reset all
              </button>
              <button
                type="button"
                onClick={onCloseDrawer}
                aria-label="Close filters"
                className="w-8 h-8 rounded-full bg-[#202020] flex items-center justify-center hover:bg-[#2a2a2a] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {filterControls}
        </div>
      )}
    </div>
  );
};

export default VolunteerFilters;
