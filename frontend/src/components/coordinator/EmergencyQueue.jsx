import React, { useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import EmergencyCard from './EmergencyCard';

const QUEUE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Needs review' },
  { id: 'active', label: 'Active' },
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
  allIncidents = incidents,
  onInviteVolunteers,
  onOpenDemo,
  demoMode = false,
  hasMore = false,
  onLoadMore,
  loadingMore = false,
}) => {
  const [agePulse, setAgePulse] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setAgePulse((value) => value + 1), 30000);
    return () => window.clearInterval(timer);
  }, []);
  const counts = {
    all: allIncidents.length,
    pending: allIncidents.filter((inc) => ['pending_review', 'possible_duplicate'].includes(inc.reviewStatus) || inc.status === 'pending_review').length,
    active: allIncidents.filter((inc) => ['open', 'active', 'awaiting_volunteer', 'dispatched'].includes(inc.status)).length,
    resolved: allIncidents.filter((inc) => ['resolved', 'closed'].includes(inc.status)).length,
    critical: allIncidents.filter((inc) => inc.urgency === 'critical').length,
    approved: allIncidents.filter((inc) => inc.reviewStatus === 'approved').length,
    assigned: allIncidents.filter((inc) => ['dispatched', 'awaiting_volunteer'].includes(inc.status)).length,
  };
  return (
    <section aria-label="Incident queue" className="rd-queue-panel">
      <div className="rd-queue-heading">
        <div className="min-w-0">
          <span className="rd-micro-label">RESPONSE WORKLIST</span>
          <h2>Incident queue <span>{incidents.length}</span></h2>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="rd-quiet-button shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Search + Filter bar */}
      <div className="rd-queue-tools">
        <div className="relative">
          <Search
            className="w-4 h-4 text-[#a8a49b] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange?.(event.target.value)}
            placeholder="Search summary, location, or description..."
            aria-label="Search emergency requests"
            className="rd-queue-search"
          />
        </div>

        <div className="rd-queue-filters" role="group" aria-label="Filter incidents">
          {QUEUE_FILTERS.map((filter) => {
            const active = activeFilter === filter.id;
            return (
              <button
                key={filter.id}
                type="button"
                onClick={() => onFilterChange?.(filter.id)}
                className={`rd-filter-chip ${active ? 'is-active' : ''}`}
              >
                {filter.label} <span>{counts[filter.id]}</span>
              </button>
            );
          })}
          <select aria-label="More incident filters" className="rd-more-filters" value={['critical', 'approved', 'assigned'].includes(activeFilter) ? activeFilter : ''} onChange={(event) => event.target.value && onFilterChange?.(event.target.value)}>
            <option value="">More filters</option>
            <option value="critical">Critical ({counts.critical})</option>
            <option value="approved">Approved ({counts.approved})</option>
            <option value="assigned">Assigned ({counts.assigned})</option>
          </select>
        </div>
      </div>

      {/* States */}
      {error && (
        <div
          role="alert"
          className="rd-queue-error"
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
      ) : incidents.length === 0 && allIncidents.length === 0 ? (
        <div className="rd-quiet-state">
          <span className="rd-micro-label">{demoMode ? 'DEMO SCENARIO' : 'NO ACTIVE REPORTS'}</span>
          <h3>{demoMode ? 'Run the response scenario' : 'All quiet in your area'}</h3>
          <p>{demoMode ? 'Start the clearly simulated scenario to populate incidents, assignments, and the live activity stream.' : 'New reports will appear here as soon as they reach your organization.'}</p>
          <div className="rd-empty-actions">
            {demoMode ? (
              <button type="button" onClick={onOpenDemo}>Run demo scenario</button>
            ) : (
              <button type="button" onClick={onInviteVolunteers}>Invite volunteers</button>
            )}
            <span className="rd-mono">01 REPORT · 02 REVIEW · 03 RESPOND</span>
          </div>
        </div>
      ) : incidents.length === 0 ? (
        <div className="rd-filter-empty">No incidents match this filter or search.</div>
      ) : (
        <div className="rd-queue-list">
          {incidents.map((incident) => (
            <EmergencyCard
              key={incident._id}
              incident={incident}
              selected={incident._id === selectedIncidentId}
              onSelect={onSelectIncident}
              agePulse={agePulse}
            />
          ))}
          {hasMore && <button type="button" className="rd-load-more" onClick={onLoadMore} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load more incidents'}</button>}
        </div>
      )}
    </section>
  );
};

export default EmergencyQueue;
