import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  CopyCheck,
  Loader2,
  XCircle,
} from 'lucide-react';
import {
  resolveDuplicateIncident,
  reviewIncident,
  updateIncidentStatus,
} from '../../services/coordinatorApi';
import { INCIDENT_STATUS_LABELS } from './coordinatorUtils';

const ALLOWED_NEXT_STATUSES = {
  pending_review: ['open', 'active', 'awaiting_volunteer'],
  open: ['active', 'awaiting_volunteer', 'dispatched', 'resolved', 'closed'],
  active: ['open', 'awaiting_volunteer', 'dispatched', 'resolved', 'closed'],
  awaiting_volunteer: ['open', 'active', 'dispatched', 'resolved', 'closed'],
  dispatched: ['active', 'awaiting_volunteer', 'resolved', 'closed'],
  resolved: ['closed'],
  closed: [],
  rejected: [],
};

const IncidentVerification = ({ incident, allIncidents = [], onIncidentUpdated }) => {
  const [busyAction, setBusyAction] = useState(null);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [showRejectForm, setShowRejectForm] = useState(false);
  const [rejectReason, setRejectReason] = useState('');

  const [showDuplicateForm, setShowDuplicateForm] = useState(false);
  const [canonicalId, setCanonicalId] = useState(
    incident?.duplicateCandidateId || '',
  );
  const [duplicateReason, setDuplicateReason] = useState('');

  if (!incident) return null;

  const isTerminal = ['closed', 'rejected'].includes(incident.status);
  const nextStatuses = ALLOWED_NEXT_STATUSES[incident.status] || [];
  const otherIncidents = allIncidents.filter(
    (other) => other._id !== incident._id && other.status !== 'rejected',
  );

  const runAction = async (actionKey, fn, msg) => {
    setError('');
    setSuccessMsg('');
    setBusyAction(actionKey);
    try {
      const res = await fn();
      if (res?.data) {
        onIncidentUpdated?.(res.data);
      }
      setSuccessMsg(msg);
      return true;
    } catch (err) {
      setError(err?.message || 'Action failed.');
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleApprove = () =>
    runAction(
      'approve',
      () => reviewIncident(incident._id, { reviewStatus: 'approved' }),
      'Incident approved.',
    );

  const handleRejectSubmit = async (event) => {
    event.preventDefault();
    if (!rejectReason.trim()) {
      setError('A rejection reason is required.');
      return;
    }
    const ok = await runAction(
      'reject',
      () =>
        reviewIncident(incident._id, {
          reviewStatus: 'rejected',
          reason: rejectReason.trim(),
        }),
      'Incident rejected.',
    );
    if (ok) {
      setShowRejectForm(false);
      setRejectReason('');
    }
  };

  const handleMarkDuplicate = async (decision) => {
    if (decision === 'confirm_duplicate' && !canonicalId.trim()) {
      setError('Select or enter the canonical incident ID.');
      return;
    }
    const ok = await runAction(
      `dup-${decision}`,
      () =>
        resolveDuplicateIncident(incident._id, {
          decision,
          canonicalIncidentId:
            decision === 'confirm_duplicate' ? canonicalId.trim() : undefined,
          reason: duplicateReason.trim() || undefined,
        }),
      decision === 'confirm_duplicate'
        ? 'Confirmed as duplicate and closed.'
        : 'Marked as separate incident.',
    );
    if (ok) {
      setShowDuplicateForm(false);
      setDuplicateReason('');
    }
  };

  const handleStatusChange = (targetStatus) =>
    runAction(
      `status-${targetStatus}`,
      () => updateIncidentStatus(incident._id, { status: targetStatus }),
      `Status updated to ${INCIDENT_STATUS_LABELS[targetStatus] || targetStatus}.`,
    );

  return (
    <section className="bg-[#202020] rounded-[20px] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs uppercase tracking-wider font-medium text-[#8E8E8E]">
          Coordinator Actions
        </h3>
        {isTerminal && (
          <span className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[10.5px] text-[#8E8E8E]">
            Terminal status
          </span>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3 py-2 text-xs text-[#FF8589] flex items-start gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="rounded-2xl bg-[#171717] border border-white/10 px-3 py-2 text-xs text-[#E5E5E5]"
        >
          {successMsg}
        </div>
      )}

      {/* Primary Review Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          disabled={isTerminal || Boolean(busyAction)}
          onClick={handleApprove}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FF8589] py-2 px-3 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-45 transition cursor-pointer"
        >
          {busyAction === 'approve' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Check className="w-3.5 h-3.5" strokeWidth={2.4} />
          )}
          Approve
        </button>

        <button
          type="button"
          disabled={isTerminal || Boolean(busyAction)}
          onClick={() => {
            setShowRejectForm((prev) => !prev);
            setShowDuplicateForm(false);
            setError('');
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#171717] py-2 px-3 text-xs font-medium text-[#FF8589] border border-[#FF8589]/40 hover:bg-[#242424] disabled:opacity-45 transition cursor-pointer"
        >
          <XCircle className="w-3.5 h-3.5" />
          Reject
        </button>

        <button
          type="button"
          disabled={
            isTerminal ||
            Boolean(busyAction) ||
            incident.duplicateResolution?.status === 'confirmed_duplicate' ||
            incident.duplicateResolution?.status === 'marked_separate'
          }
          onClick={() => {
            setShowDuplicateForm((prev) => !prev);
            setShowRejectForm(false);
            setError('');
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#171717] py-2 px-3 text-xs font-medium text-white hover:bg-[#282828] disabled:opacity-45 transition cursor-pointer"
        >
          <CopyCheck className="w-3.5 h-3.5" />
          Duplicate
        </button>
      </div>

      {/* Required Reason Form for Rejection */}
      {showRejectForm && (
        <form onSubmit={handleRejectSubmit} className="bg-[#171717] rounded-2xl p-3 space-y-2.5">
          <label htmlFor="reject-reason" className="block text-xs text-[#C8C8C8]">
            Rejection reason (required)
          </label>
          <textarea
            id="reject-reason"
            rows={2}
            required
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Explain why this request is being rejected..."
            className="w-full rounded-xl bg-[#202020] p-2.5 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRejectForm(false)}
              className="rounded-full bg-[#202020] px-3 py-1.5 text-xs text-[#C8C8C8] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyAction === 'reject'}
              className="rounded-full bg-[#FF8589] px-3.5 py-1.5 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {busyAction === 'reject' && <Loader2 className="w-3 h-3 animate-spin" />}
              Confirm Reject
            </button>
          </div>
        </form>
      )}

      {/* Duplicate Resolution Form */}
      {showDuplicateForm && (
        <div className="bg-[#171717] rounded-2xl p-3 space-y-2.5">
          <label htmlFor="canonical-incident" className="block text-xs text-[#C8C8C8]">
            Canonical incident (required to confirm duplicate)
          </label>
          {otherIncidents.length > 0 ? (
            <select
              id="canonical-incident"
              value={canonicalId}
              onChange={(e) => setCanonicalId(e.target.value)}
              className="w-full rounded-xl bg-[#202020] px-3 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            >
              <option value="">Select canonical incident...</option>
              {otherIncidents.map((other) => (
                <option key={other._id} value={other._id}>
                  #{other._id.slice(-6).toUpperCase()} — {other.summary}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="canonical-incident"
              type="text"
              value={canonicalId}
              onChange={(e) => setCanonicalId(e.target.value)}
              placeholder="24-char Incident ObjectId"
              className="w-full rounded-xl bg-[#202020] px-3 py-2 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            />
          )}

          <input
            type="text"
            value={duplicateReason}
            onChange={(e) => setDuplicateReason(e.target.value)}
            placeholder="Optional resolution note..."
            className="w-full rounded-xl bg-[#202020] px-3 py-2 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
          />

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => handleMarkDuplicate('separate')}
              className="rounded-full bg-[#202020] px-3 py-1.5 text-xs text-white hover:bg-[#2a2a2a] cursor-pointer"
            >
              Mark Separate
            </button>
            <button
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => handleMarkDuplicate('confirm_duplicate')}
              className="rounded-full bg-[#FF8589] px-3.5 py-1.5 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] cursor-pointer"
            >
              Confirm Duplicate
            </button>
          </div>
        </div>
      )}

      {/* Lifecycle Status Transitions */}
      {nextStatuses.length > 0 && (
        <div className="pt-2 border-t border-white/[0.06]">
          <p className="text-[11px] text-[#8E8E8E] mb-2">Update Incident Status</p>
          <div className="flex flex-wrap gap-1.5">
            {nextStatuses.map((targetStatus) => (
              <button
                key={targetStatus}
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => handleStatusChange(targetStatus)}
                className="rounded-full bg-[#171717] px-3 py-1 text-[11px] font-medium text-[#E0E0E0] hover:bg-[#282828] hover:text-white disabled:opacity-50 transition cursor-pointer"
              >
                {busyAction === `status-${targetStatus}` ? 'Updating...' : INCIDENT_STATUS_LABELS[targetStatus] || targetStatus}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default IncidentVerification;
