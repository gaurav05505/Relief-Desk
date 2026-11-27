import React, { useState } from 'react';
import { Loader2, UserCheck, UserPlus, X } from 'lucide-react';
import { cancelAssignment, createAssignment } from '../../services/coordinatorApi';
import { formatDateTime } from './coordinatorUtils';

const VolunteerAssignment = ({
  incident,
  knownVolunteers = [],
  onAssignmentChanged,
}) => {
  const [selectedVolunteerId, setSelectedVolunteerId] = useState('');
  const [manualVolunteerId, setManualVolunteerId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  if (!incident) return null;

  const assignments = Array.isArray(incident.assignments)
    ? incident.assignments
    : [];
  const requirement = incident.volunteerRequirement || {};
  const canAssign = !['resolved', 'closed', 'rejected'].includes(incident.status);

  const handleAssign = async (event) => {
    event.preventDefault();
    setError('');
    setFeedback('');

    const targetVolunteerId = (manualVolunteerId || selectedVolunteerId).trim();
    if (!/^[0-9a-fA-F]{24}$/.test(targetVolunteerId)) {
      setError('Enter or select a valid 24-character Volunteer ID.');
      return;
    }

    setSubmitting(true);
    try {
      await createAssignment({
        incidentId: incident._id,
        volunteerId: targetVolunteerId,
      });
      setManualVolunteerId('');
      setSelectedVolunteerId('');
      setFeedback('Assignment created and volunteer notified.');
      await onAssignmentChanged?.();
    } catch (err) {
      setError(err?.message || 'Failed to assign volunteer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (assignmentId) => {
    setError('');
    setFeedback('');
    setCancellingId(assignmentId);
    try {
      await cancelAssignment(assignmentId, {
        cancellationReason: 'Cancelled by coordinator',
      });
      setFeedback('Assignment cancelled.');
      await onAssignmentChanged?.();
    } catch (err) {
      setError(err?.message || 'Failed to cancel assignment.');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <section className="bg-[#202020] rounded-[20px] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs uppercase tracking-wider font-medium text-[#8E8E8E]">
          Volunteer Assignment
        </h3>
        {typeof requirement.estimatedAdditionalVolunteers === 'number' && (
          <span className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[10.5px] text-[#FF8589]">
            Need {requirement.estimatedAdditionalVolunteers} more
          </span>
        )}
      </div>

      {/* Backend Estimation Requirements */}
      {(requirement.requiredSkills?.length > 0 ||
        requirement.requiredEquipment?.length > 0) && (
        <div className="bg-[#171717] rounded-2xl p-3 space-y-1.5 text-xs">
          {requirement.requiredSkills?.length > 0 && (
            <p className="text-[#C8C8C8]">
              <span className="text-[#8E8E8E]">Required skills: </span>
              {requirement.requiredSkills.join(', ')}
            </p>
          )}
          {requirement.requiredEquipment?.length > 0 && (
            <p className="text-[#C8C8C8]">
              <span className="text-[#8E8E8E]">Required equipment: </span>
              {requirement.requiredEquipment.join(', ')}
            </p>
          )}
          <p className="text-[11px] text-[#777777]">
            Estimation confidence: {requirement.confidence || 'unknown'}
          </p>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3 py-2 text-xs text-[#FF8589]"
        >
          {error}
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className="rounded-2xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#E5E5E5]"
        >
          {feedback}
        </div>
      )}

      {/* Existing Incident Assignments */}
      {assignments.length > 0 ? (
        <div className="space-y-2">
          {assignments.map((asg) => {
            const isActive = ['pending', 'accepted', 'in_progress'].includes(
              asg.status,
            );
            return (
              <div
                key={asg._id}
                className="bg-[#171717] rounded-2xl p-3 flex items-start justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-3.5 h-3.5 text-[#FF8589] shrink-0" />
                    <span className="text-xs font-medium text-white truncate">
                      {asg.volunteer?.name || `Volunteer ${asg.volunteerId}`}
                    </span>
                    <span className="rounded-full bg-[#202020] px-2 py-0.5 text-[10px] text-[#C8C8C8] capitalize">
                      {asg.status.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#777777] mt-1">
                    Assigned {formatDateTime(asg.assignedAt)}
                    {asg.volunteer?.phone ? ` • ${asg.volunteer.phone}` : ''}
                  </p>
                </div>

                {isActive && (
                  <button
                    type="button"
                    disabled={cancellingId === asg._id}
                    onClick={() => handleCancel(asg._id)}
                    aria-label="Cancel assignment"
                    className="shrink-0 rounded-full bg-[#202020] p-1.5 text-[#8E8E8E] hover:text-[#FF8589] transition cursor-pointer"
                  >
                    {cancellingId === asg._id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <X className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-xs text-[#8E8E8E]">No volunteers assigned to this incident yet.</p>
      )}

      {/* Assign Volunteer Form */}
      {canAssign && (
        <form onSubmit={handleAssign} className="pt-2 border-t border-white/[0.06] space-y-2.5">
          {knownVolunteers.length > 0 && (
            <div>
              <label htmlFor="assign-known-vol" className="block text-[11px] text-[#8E8E8E] mb-1">
                Select organization volunteer
              </label>
              <select
                id="assign-known-vol"
                value={selectedVolunteerId}
                onChange={(e) => {
                  setSelectedVolunteerId(e.target.value);
                  if (e.target.value) setManualVolunteerId('');
                }}
                className="w-full rounded-xl bg-[#171717] px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
              >
                <option value="">Choose volunteer...</option>
                {knownVolunteers.map((vol) => (
                  <option key={vol.id} value={vol.id}>
                    {vol.name} ({vol.availability})
                    {vol.equipment?.length ? ` • ${vol.equipment.join(', ')}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="assign-vol-id" className="block text-[11px] text-[#8E8E8E] mb-1">
              {knownVolunteers.length > 0 ? 'Or enter Volunteer ID' : 'Volunteer ID'}
            </label>
            <div className="flex gap-2">
              <input
                id="assign-vol-id"
                type="text"
                value={manualVolunteerId}
                onChange={(e) => {
                  setManualVolunteerId(e.target.value);
                  if (e.target.value) setSelectedVolunteerId('');
                }}
                placeholder="24-char Volunteer ObjectId"
                className="flex-1 min-w-0 rounded-xl bg-[#171717] px-3 py-2 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
              />
              <button
                type="submit"
                disabled={submitting}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[#FF8589] px-3.5 py-2 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-50 cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                Assign
              </button>
            </div>
          </div>
        </form>
      )}
    </section>
  );
};

export default VolunteerAssignment;
