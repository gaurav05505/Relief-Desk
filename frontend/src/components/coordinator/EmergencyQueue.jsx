import React from 'react';
import { RefreshCw, Search } from 'lucide-react';
import EmergencyCard from './EmergencyCard';

const QUEUE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'critical', label: 'Critical' },
  { id: 'approved', label: 'Approved' },
  { id: 'assigned', label: 'Assigned' },
  { id: 'resolved', label: 'Resolved' },
];

const EmergencyQueue = ({
  incidents = [],
  activeFilter = 'all',
  onFilterChange,
  searchQuery = '',
  onSearchChange,
  selectedIncidentId = null,
  onSelectIncident,
  onRefresh,
  loading = false,
  error = '',
}) => {
  return (
    <section aria-label="Incoming emergency requests" className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base sm:text-[17px] font-semibold text-[#202020] tracking-tight">
            Incoming Emergency Requests
          </h2>
          <p className="text-xs text-[#666666] mt-0.5">
            {incidents.length} incident{incidents.length === 1 ? '' : 's'} shown
          </p>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="shrink-0 inline-flex items-center gap-1.5 h-9 rounded-full bg-[#171717] px-4 text-xs font-medium text-white hover:bg-[#202020] disabled:opacity-60 transition cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Search + Filter bar */}
      <div className="bg-[#171717] rounded-[22px] p-3.5 sm:p-4 flex flex-col gap-3 shadow-sm">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange?.(event.target.value)}
            placeholder="Search summary, location, or description..."
            aria-label="Search emergency requests"
            className="w-full rounded-full bg-[#202020] pl-9 pr-4 py-2 text-xs sm:text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {QUEUE_FILTERS.map((filter) => {
            const active = activeFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => onFilterChange?.(filter.id)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
                  active
                    ? 'bg-[#FF8589] text-[#171717]'
                    : 'bg-[#202020] text-[#C8C8C8] hover:bg-[#2A2A2A] hover:text-white'
                }`}
              >
                {filter.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* States */}
      {error && (
        <div
          role="alert"
          className="rounded-[20px] bg-[#171717] border border-[#FF8589]/40 p-4 text-xs text-[#FF8589] flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="rounded-full bg-[#202020] px-3 py-1 text-white hover:bg-[#2a2a2a] shrink-0 cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      {loading && incidents.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((item) => (
            <div
              key={item}
              className="h-32 rounded-[22px] bg-[#171717]/80 animate-pulse"
            />
          ))}
        </div>
      ) : incidents.length === 0 ? (
        <div className="rounded-[22px] bg-[#171717] p-6 text-center text-xs sm:text-sm text-[#8E8E8E]">
          No emergencies match the current filter or search.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {incidents.map((incident) => (
            <EmergencyCard
              key={incident._id}
              incident={incident}
              selected={incident._id === selectedIncidentId}
              onSelect={onSelectIncident}
            />
          ))}
        </div>
      )}
    </section>
  );
};

export default EmergencyQueue;
