import React, { useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Phone,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatDateTime,
  formatShortId,
  getIncidentCoordinates,
  getInitials,
  haversineDistanceMeters,
  INCIDENT_TYPE_LABELS,
} from './coordinatorUtils';
import VolunteerLocationMap from './VolunteerLocationMap';
import AssignmentHistory from './AssignmentHistory';

const VolunteerDetails = ({
  volunteer,
  assignmentHistory = null,
  selectedIncident = null,
  assigning = false,
  verifyingCapacity = false,
  cancellingAssignmentId = null,
  actionError = '',
  actionSuccess = '',
  onAssign,
  onVerifyCapacity,
  onCancelAssignment,
  onClose,
}) => {
  const [capKey, setCapKey] = useState('rescue');
  const [capValue, setCapValue] = useState('');

  if (!volunteer) {
    return (
      <aside
        aria-label="Volunteer details placeholder"
        className="hidden lg:flex min-h-[380px] bg-[#171717] rounded-[24px] p-6 shadow-md flex-col items-center justify-center text-center"
      >
        <span className="w-11 h-11 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center mb-3">
          <UserCheck className="w-5 h-5" aria-hidden="true" />
        </span>
        <h3 className="text-sm font-medium text-white">No Volunteer Selected</h3>
        <p className="mt-1.5 max-w-xs text-xs text-[#8E8E8E] leading-relaxed">
          Tap any volunteer card to inspect skills, equipment, location, and assignment
          history.
        </p>
      </aside>
    );
  }

  const volCoords = volunteer.location?.coordinates || null;
  const incCoords = getIncidentCoordinates(selectedIncident);
  const distanceMeters = haversineDistanceMeters(volCoords, incCoords);

  const canAssign =
    Boolean(selectedIncident?._id) &&
    !['resolved', 'closed', 'rejected'].includes(selectedIncident?.status) &&
    volunteer.availability === 'available' &&
    !volunteer.activeAssignment;

  const statusLabel = volunteer.activeAssignment
    ? 'Assigned'
    : volunteer.availability || 'Offline';

  return (
    <aside
      aria-label="Volunteer profile and assignment details"
      className="bg-[#171717] text-white rounded-t-[28px] lg:rounded-[24px] p-4 sm:p-5 shadow-xl flex flex-col gap-4 max-h-[92dvh] lg:max-h-none overflow-y-auto"
    >
      {/* Profile Header */}
      <div className="flex items-start justify-between gap-3 pb-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-12 h-12 rounded-full bg-[#202020] text-[#FF8589] text-base font-semibold flex items-center justify-center shrink-0">
            {getInitials(volunteer.name)}
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-white truncate">
              {volunteer.name}
            </h3>
            <div className="flex flex-wrap items-center gap-2 mt-0.5">
              <span className="text-xs text-[#8E8E8E]">
                ID {formatShortId(volunteer.id)}
              </span>
              <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[10.5px] font-medium text-[#FF8589] capitalize">
                {statusLabel}
              </span>
            </div>
          </div>
        </div>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close volunteer details"
            className="w-11 h-11 rounded-full bg-[#202020] text-white flex items-center justify-center hover:bg-[#2a2a2a] shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3.5 py-2.5 text-xs text-[#FF8589]"
        >
          {actionError}
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="rounded-2xl bg-[#202020] border border-white/10 px-3.5 py-2.5 text-xs text-white"
        >
          {actionSuccess}
        </div>
      )}

      {/* Contact Info */}
      <div className="bg-[#202020] rounded-[20px] p-3.5 flex items-center justify-between gap-3 text-xs">
        <span className="inline-flex items-center gap-2 text-[#C8C8C8]">
          <Phone className="w-4 h-4 text-[#FF8589]" aria-hidden="true" />
          {volunteer.phone || 'Phone unavailable'}
        </span>
        <span className="text-[11px] text-[#777777] font-mono truncate max-w-[140px]">
          {volunteer.id}
        </span>
      </div>

      {/* Location Map */}
      <VolunteerLocationMap
        volunteerCoords={volCoords}
        incidentCoords={incCoords}
        incidentLabel={selectedIncident?.summary}
        distanceMeters={distanceMeters}
      />

      {/* Skills & Resources */}
      <section className="bg-[#202020] rounded-[20px] p-3.5 space-y-3 text-xs">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-[#8E8E8E] mb-1.5">
            Skills
          </p>
          {volunteer.skills?.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {volunteer.skills.map((skill) => (
                <span
                  key={skill}
                  className="rounded-full bg-[#171717] px-2.5 py-1 text-[11px] text-white"
                >
                  {skill.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[#777777]">No skills recorded</p>
          )}
        </div>

        <div>
          <p className="text-[11px] uppercase tracking-wider text-[#8E8E8E] mb-1.5 flex items-center gap-1.5">
            <Wrench className="w-3.5 h-3.5" aria-hidden="true" />
            Available Equipment & Resources
          </p>
          {volunteer.equipment?.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {volunteer.equipment.map((eq) => (
                <span
                  key={eq}
                  className="rounded-full bg-[#171717] px-2.5 py-1 text-[11px] text-[#E0E0E0]"
                >
                  {eq.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[#777777]">No equipment recorded</p>
          )}
        </div>
      </section>

      {/* Active Assignment */}
      {volunteer.activeAssignment && (
        <section className="bg-[#202020] rounded-[20px] p-3.5 space-y-1.5 text-xs">
          <div className="flex items-center gap-2 text-[#FF8589] font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Active Assignment</span>
          </div>
          <p className="text-white font-medium">
            {volunteer.activeAssignment.incidentSummary}
          </p>
          <p className="text-[#8E8E8E] capitalize">
            {INCIDENT_TYPE_LABELS[volunteer.activeAssignment.incidentType] ||
              volunteer.activeAssignment.incidentType}{' '}
            • Status: {volunteer.activeAssignment.status.replace('_', ' ')} •{' '}
            {formatDateTime(volunteer.activeAssignment.assignedAt)}
          </p>
        </section>
      )}

      {/* Coordinator Verified Capacity & Volunteer Declared Capacity */}
      <section className="bg-[#202020] rounded-[20px] p-3.5 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] uppercase tracking-wider text-[#8E8E8E] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-[#FF8589]" />
            Operational Capacity
          </span>
        </div>

        {volunteer.declaredCapacity && (
          <p className="text-[11px] text-[#C8C8C8]">
            <span className="text-[#8E8E8E]">Volunteer-declared: </span>
            {Object.entries(volunteer.declaredCapacity)
              .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
              .join(' • ')}
          </p>
        )}

        <p className="text-[11px] text-white">
          <span className="text-[#8E8E8E]">Coordinator-verified: </span>
          {volunteer.verifiedCapacity
            ? Object.entries(volunteer.verifiedCapacity)
                .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
                .join(' • ')
            : 'Unverified'}
        </p>

        {onVerifyCapacity && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const num = Number(capValue);
              if (!Number.isFinite(num) || num < 0 || capValue === '') return;
              onVerifyCapacity(volunteer.id, {
                ...(volunteer.verifiedCapacity || {}),
                [capKey]: num,
              });
              setCapValue('');
            }}
            className="flex gap-2 pt-1"
          >
            <select
              value={capKey}
              onChange={(e) => setCapKey(e.target.value)}
              aria-label="Capacity resource"
              className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
            >
              <option value="rescue">rescue</option>
              <option value="boat">boat</option>
              <option value="vehicle">vehicle</option>
              <option value="medical">medical</option>
              <option value="food">food</option>
              <option value="water">water</option>
            </select>
            <input
              type="number"
              min="0"
              value={capValue}
              onChange={(e) => setCapValue(e.target.value)}
              placeholder="Verified qty"
              aria-label="Verified capacity quantity"
              className="flex-1 min-w-0 rounded-xl bg-[#171717] px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={verifyingCapacity}
              className="rounded-full bg-[#FF8589] px-3 py-1.5 text-xs font-semibold text-[#171717] cursor-pointer"
            >
              {verifyingCapacity ? '...' : 'Verify'}
            </button>
          </form>
        )}
      </section>

      {/* Assignment History */}
      <AssignmentHistory
        assignments={assignmentHistory ?? volunteer.assignmentHistory ?? []}
        cancellingId={cancellingAssignmentId}
        onCancelAssignment={onCancelAssignment}
      />

      {/* One-handed Bottom Dispatch CTA */}
      {selectedIncident && (
        <div className="pt-2 border-t border-white/10">
          {canAssign ? (
            <button
              type="button"
              disabled={assigning}
              onClick={() => onAssign?.(volunteer)}
              className="w-full h-12 rounded-full bg-[#FF8589] text-sm font-semibold text-[#171717] hover:bg-[#ff7277] active:scale-[0.99] disabled:opacity-55 inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {assigning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              Assign to {formatShortId(selectedIncident._id)}
            </button>
          ) : (
            <p className="text-center text-[11px] text-[#8E8E8E]">
              {volunteer.activeAssignment || volunteer.availability !== 'available'
                ? 'Volunteer must be available and unassigned to dispatch.'
                : 'Select an open or approved emergency to assign.'}
            </p>
          )}
        </div>
      )}
    </aside>
  );
};

export default VolunteerDetails;
