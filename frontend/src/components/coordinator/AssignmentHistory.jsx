import React from 'react';
import { Clock, Loader2, X } from 'lucide-react';
import { formatDateTime, INCIDENT_TYPE_LABELS } from './coordinatorUtils';

const AssignmentHistory = ({
  assignments = [],
  cancellingId = null,
  onCancelAssignment,
}) => {
  return (
    <section className="space-y-2.5">
      <h4 className="text-xs uppercase tracking-wider font-medium text-[#8E8E8E]">
        Assignment History
      </h4>

      {assignments.length === 0 ? (
        <p className="rounded-2xl bg-[#202020] p-3.5 text-xs text-[#8E8E8E]">
          No assignment records observed for this volunteer.
        </p>
      ) : (
        <div className="space-y-2">
          {assignments.map((asg) => {
            const isActive = ['pending', 'accepted', 'in_progress'].includes(
              asg.status,
            );
            return (
              <div
                key={asg.assignmentId}
                className="rounded-2xl bg-[#202020] p-3.5 text-xs space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-white truncate">
                      {asg.incidentSummary || 'Incident Assignment'}
                    </p>
                    <p className="text-[11px] text-[#8E8E8E] mt-0.5 capitalize">
                      {INCIDENT_TYPE_LABELS[asg.incidentType] ||
                        asg.incidentType ||
                        'Emergency'}{' '}
                      • {asg.status.replace('_', ' ')}
                    </p>
                  </div>

                  {isActive && onCancelAssignment && (
                    <button
                      type="button"
                      disabled={cancellingId === asg.assignmentId}
                      onClick={() => onCancelAssignment(asg.assignmentId)}
                      aria-label="Cancel active assignment"
                      className="w-8 h-8 rounded-full bg-[#171717] text-[#FF8589] flex items-center justify-center hover:bg-[#2a2a2a] shrink-0 cursor-pointer"
                    >
                      {cancellingId === asg.assignmentId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <X className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#777777]">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" aria-hidden="true" />
                    Assigned {formatDateTime(asg.assignedAt)}
                  </span>
                  {asg.startedAt && (
                    <span>Started {formatDateTime(asg.startedAt)}</span>
                  )}
                  {asg.completedAt && (
                    <span>Completed {formatDateTime(asg.completedAt)}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default AssignmentHistory;
