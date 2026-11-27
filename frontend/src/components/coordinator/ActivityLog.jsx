import React, { useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { formatDateTime } from './coordinatorUtils';

const ActivityLog = ({
  logs = [],
  loading = false,
  entityFilter = '',
  onEntityFilterChange,
}) => {
  const [expandedId, setExpandedId] = useState(null);

  return (
    <section
      aria-label="Audit activity log"
      className="bg-[#171717] rounded-[24px] p-4 sm:p-5 text-white shadow-sm space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#FF8589]" />
          <h2 className="text-sm sm:text-base font-semibold">Activity Log</h2>
        </div>

        <select
          aria-label="Filter audit logs by entity type"
          value={entityFilter}
          onChange={(e) => onEntityFilterChange?.(e.target.value)}
          className="rounded-full bg-[#202020] px-3.5 py-1.5 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        >
          <option value="">All Entities</option>
          <option value="incident">Incidents</option>
          <option value="assignment">Assignments</option>
          <option value="resource_fulfillment">Resources</option>
          <option value="volunteer">Volunteers</option>
          <option value="message">Messages</option>
          <option value="authentication">Authentication</option>
        </select>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#8E8E8E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#FF8589]" />
          Loading audit history...
        </div>
      ) : logs.length === 0 ? (
        <p className="py-4 text-center text-xs text-[#8E8E8E]">
          No audit events recorded for this filter.
        </p>
      ) : (
        <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
          {logs.map((log) => {
            const expanded = expandedId === log._id;
            const hasChanges = Boolean(log.changes?.before || log.changes?.after);

            return (
              <div key={log._id} className="rounded-2xl bg-[#202020] p-3.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#171717] px-2 py-0.5 text-[10px] font-medium text-[#FF8589]">
                        {log.action}
                      </span>
                      <span className="text-[10.5px] text-[#8E8E8E] capitalize">
                        {log.actorRole} • {log.source}
                      </span>
                    </div>
                    <p className="text-[#E5E5E5] mt-1.5 leading-snug">
                      {log.description}
                    </p>
                  </div>

                  <span className="text-[10.5px] text-[#777777] shrink-0">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>

                {hasChanges && (
                  <div className="mt-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : log._id)}
                      className="inline-flex items-center gap-1 text-[11px] text-[#8E8E8E] hover:text-white cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                      {expanded ? 'Hide changes' : 'View changes'}
                    </button>

                    {expanded && (
                      <pre className="mt-2 rounded-xl bg-[#171717] p-2.5 text-[10.5px] text-[#C8C8C8] overflow-x-auto">
                        {JSON.stringify(log.changes, null, 2)}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default ActivityLog;
