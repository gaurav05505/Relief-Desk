import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  ExternalLink,
  Loader2,
  MapPin,
  Navigation,
  PackagePlus,
  Play,
  Users,
  X,
} from 'lucide-react';
import {
  formatDistance,
  formatRelativeTime,
  formatShortId,
  getEffectiveMetricCount,
  haversineDistanceMeters,
  INCIDENT_TYPE_LABELS,
  URGENCY_STYLES,
} from '../coordinator/coordinatorUtils';
import {
  cancelVolunteerResourceFulfillment,
  listIncidentResourceFulfillments,
} from '../../services/volunteerApi';

const RESOURCE_TYPES = [
  'water',
  'food',
  'medical',
  'medicine',
  'rescue',
  'rescue_boat',
  'boat',
  'vehicle',
  'shelter',
  'clothing',
  'fire_suppression',
];

const STATUS_DISPLAY_LABELS = {
  pending: 'Pending Response',
  accepted: 'Accepted',
  in_progress: 'On the Way / In Progress',
  completed: 'Assistance Completed',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const VolunteerAssignmentCard = ({
  assignment,
  volunteerCoords = null,
  busy = false,
  onAccept,
  onReject,
  onStart,
  onComplete,
  onReportResource,
}) => {
  const [rejectMode, setRejectMode] = useState(false);
  const [rejectionReason, setRejectionReason] = useState('');

  const [showCompleteForm, setShowCompleteForm] = useState(false);
  const [rescuedCount, setRescuedCount] = useState('');
  const [resourceType, setResourceType] = useState('water');
  const [resourceQty, setResourceQty] = useState('');
  const [resourceUnit, setResourceUnit] = useState('units');

  const [showSupplyForm, setShowSupplyForm] = useState(false);
  const [supplyType, setSupplyType] = useState('water');
  const [supplyQty, setSupplyQty] = useState('1');
  const [supplyUnit, setSupplyUnit] = useState('units');
  const [supplyNotes, setSupplyNotes] = useState('');

  const [fulfillments, setFulfillments] = useState([]);
  const [cancellingFulfillmentId, setCancellingFulfillmentId] = useState(null);

  const incident = assignment?.incidentId || {};
  const incidentId = typeof incident === 'string' ? incident : incident?._id;
  const urgency = URGENCY_STYLES[incident.urgency] || URGENCY_STYLES.medium;
  const isPending = assignment.status === 'pending';
  const isAccepted = assignment.status === 'accepted';
  const isInProgress = assignment.status === 'in_progress';

  const incCoords = incident?.location?.coordinates || null;
  const distanceMeters = haversineDistanceMeters(volunteerCoords, incCoords);
  const distanceLabel = formatDistance(distanceMeters);
  const peopleRequiringHelp =
    getEffectiveMetricCount(incident.affectedCount) ??
    (typeof incident.peopleCount === 'number' ? incident.peopleCount : null);

  const navUrl =
    Array.isArray(incCoords) && incCoords.length === 2
      ? `https://www.google.com/maps/dir/?api=1&destination=${incCoords[1]},${incCoords[0]}`
      : null;

  useEffect(() => {
    if (!incidentId || (!isAccepted && !isInProgress)) return undefined;
    let cancelled = false;
    const loadFulfillments = async () => {
      try {
        const res = await listIncidentResourceFulfillments(incidentId, {
          limit: 10,
        });
        if (!cancelled) {
          setFulfillments(res?.data || []);
        }
      } catch {
        // Non-blocking
      }
    };
    loadFulfillments();
    return () => {
      cancelled = true;
    };
  }, [incidentId, isAccepted, isInProgress]);

  const handleConfirmReject = (event) => {
    event.preventDefault();
    onReject?.(assignment._id, rejectionReason.trim());
    setRejectMode(false);
    setRejectionReason('');
  };

  const handleConfirmComplete = (event) => {
    event.preventDefault();
    const payload = {};
    const parsedRescued = Number(rescuedCount);
    if (rescuedCount !== '' && Number.isFinite(parsedRescued) && parsedRescued >= 0) {
      payload.verifiedRescuedCount = Math.floor(parsedRescued);
    }
    const parsedQty = Number(resourceQty);
    if (resourceQty !== '' && Number.isFinite(parsedQty) && parsedQty > 0) {
      payload.verifiedFulfilledResources = [
        {
          resource: resourceType,
          quantity: parsedQty,
          unit: resourceUnit.trim() || 'units',
        },
      ];
    }
    onComplete?.(assignment._id, payload);
  };

  const handleSupplySubmit = async (event) => {
    event.preventDefault();
    const qtyNum = Number(supplyQty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0 || !incidentId) return;
    const ok = await onReportResource?.(incidentId, {
      resourceType: supplyType,
      quantity: qtyNum,
      unit: supplyUnit.trim() || 'units',
      assignmentId: assignment._id,
      notes: supplyNotes.trim() || undefined,
    });
    if (ok) {
      setShowSupplyForm(false);
      setSupplyNotes('');
      const refreshed = await listIncidentResourceFulfillments(incidentId, {
        limit: 10,
      }).catch(() => null);
      if (refreshed?.data) setFulfillments(refreshed.data);
    }
  };

  const handleCancelFulfillment = async (fulfillmentId) => {
    if (!incidentId) return;
    setCancellingFulfillmentId(fulfillmentId);
    try {
      await cancelVolunteerResourceFulfillment(incidentId, fulfillmentId, {
        cancellationReason: 'Cancelled by volunteer',
      });
      const refreshed = await listIncidentResourceFulfillments(incidentId, {
        limit: 10,
      }).catch(() => null);
      if (refreshed?.data) setFulfillments(refreshed.data);
    } finally {
      setCancellingFulfillmentId(null);
    }
  };

  return (
    <article
      className={`bg-[#171717] rounded-[22px] p-4 text-white shadow-sm space-y-3 ${
        isPending ? 'border-l-4 border-[#FF8589]' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-[#8E8E8E]">
              {formatShortId(incidentId)}
            </span>
            <span className="text-xs font-semibold text-white">
              {INCIDENT_TYPE_LABELS[incident.type] || incident.type || 'Emergency'}
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${urgency.badge}`}
            >
              {urgency.label}
            </span>
            <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[10px] text-[#C8C8C8]">
              {STATUS_DISPLAY_LABELS[assignment.status] || assignment.status}
            </span>
          </div>
          <p className="mt-1.5 text-[13px] text-[#E5E5E5] leading-snug">
            {incident.summary || 'Emergency help requested'}
          </p>
        </div>

        <span className="text-[11px] text-[#777777] shrink-0 inline-flex items-center gap-1">
          <Clock className="w-3 h-3" aria-hidden="true" />
          {formatRelativeTime(assignment.assignedAt)}
        </span>
      </div>

      {/* Location + Distance + People Count */}
      <div className="rounded-2xl bg-[#202020] px-3.5 py-2.5 space-y-1.5 text-xs text-[#C8C8C8]">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-[#FF8589] shrink-0 mt-0.5" aria-hidden="true" />
            <span>{incident.locationText || 'Location details pending'}</span>
          </div>
          {navUrl && (isAccepted || isInProgress) && (
            <a
              href={navUrl}
              target="_blank"
              rel="noreferrer"
              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#171717] px-2.5 py-1 text-[10.5px] font-medium text-[#FF8589] hover:bg-[#2a2a2a]"
            >
              <ExternalLink className="w-3 h-3" />
              Navigate
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8E8E8E]">
          {distanceLabel && (
            <span className="inline-flex items-center gap-1 text-[#FF8589]">
              <Navigation className="w-3 h-3" aria-hidden="true" />
              {distanceLabel} away
            </span>
          )}
          {typeof peopleRequiringHelp === 'number' && peopleRequiringHelp > 0 && (
            <span className="inline-flex items-center gap-1 text-[#E0E0E0]">
              <Users className="w-3 h-3 text-[#FF8589]" aria-hidden="true" />
              {peopleRequiringHelp} people needing help
            </span>
          )}
          {assignment.assignedBy?.name && (
            <span>Coordinator: {assignment.assignedBy.name}</span>
          )}
        </div>
      </div>

      {/* Required Skills / Equipment */}
      {(assignment.requiredSkills?.length > 0 ||
        assignment.requiredEquipment?.length > 0) && (
        <div className="flex flex-wrap gap-1.5 text-[10.5px]">
          {(assignment.requiredSkills || []).map((sk) => (
            <span key={sk} className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[#E0E0E0]">
              Skill: {sk.replace(/_/g, ' ')}
            </span>
          ))}
          {(assignment.requiredEquipment || []).map((eq) => (
            <span key={eq} className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[#FF8589]">
              Gear: {eq.replace(/_/g, ' ')}
            </span>
          ))}
        </div>
      )}

      {/* Pending Request: ACCEPT (Coral) & REJECT (Dark) */}
      {isPending && !rejectMode && (
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => setRejectMode(true)}
            className="h-11 rounded-full bg-[#202020] text-xs font-semibold text-white border border-white/10 hover:bg-[#2a2a2a] active:scale-[0.99] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            <X className="w-4 h-4 text-[#FF8589]" />
            REJECT
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => onAccept?.(assignment._id)}
            className="h-11 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] hover:bg-[#ff7277] active:scale-[0.99] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
          >
            {busy ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" strokeWidth={2.4} />
            )}
            ACCEPT
          </button>
        </div>
      )}

      {isPending && rejectMode && (
        <form onSubmit={handleConfirmReject} className="bg-[#202020] rounded-2xl p-3 space-y-2.5">
          <p className="text-xs font-medium text-white">
            Confirm rejecting this emergency request
          </p>
          <input
            type="text"
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
            placeholder="Reason for rejecting (optional)"
            aria-label="Rejection reason"
            className="w-full rounded-xl bg-[#171717] px-3 py-2 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRejectMode(false)}
              className="h-9 px-3 rounded-full bg-[#171717] text-xs text-[#C8C8C8] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] cursor-pointer"
            >
              Confirm Reject
            </button>
          </div>
        </form>
      )}

      {/* Accepted / In-Progress Rescue Workflow */}
      {(isAccepted || isInProgress) && (
        <div className="space-y-3 pt-1">
          <div className="flex flex-wrap gap-2">
            {isAccepted && (
              <button
                type="button"
                disabled={busy}
                onClick={() => onStart?.(assignment._id)}
                className="flex-1 h-11 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] hover:bg-[#ff7277] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
                On the Way / Start
              </button>
            )}

            {isInProgress && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setShowCompleteForm((prev) => !prev);
                  setShowSupplyForm(false);
                }}
                className="flex-1 h-11 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] hover:bg-[#ff7277] inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" strokeWidth={2.4} />
                Complete Rescue
              </button>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setShowSupplyForm((prev) => !prev);
                setShowCompleteForm(false);
              }}
              className="h-11 px-4 rounded-full bg-[#202020] text-xs font-medium text-white hover:bg-[#2a2a2a] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <PackagePlus className="w-4 h-4 text-[#FF8589]" />
              Report Supplies
            </button>
          </div>

          {fulfillments.length > 0 && (
            <div className="bg-[#202020] rounded-2xl p-3 space-y-1.5">
              <p className="text-[10.5px] uppercase tracking-wider text-[#8E8E8E]">
                Reported Resource Deliveries
              </p>
              {fulfillments.map((item) => (
                <div
                  key={item._id}
                  className="bg-[#171717] rounded-xl px-3 py-2 text-xs flex items-center justify-between gap-2"
                >
                  <span className="capitalize text-[#E0E0E0] truncate">
                    {item.resourceType.replace(/_/g, ' ')}: {item.quantity} {item.unit}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[10.5px] text-[#FF8589] capitalize">
                      {item.status}
                    </span>
                    {item.status === 'pending' && (
                      <button
                        type="button"
                        disabled={cancellingFulfillmentId === item._id}
                        onClick={() => handleCancelFulfillment(item._id)}
                        className="text-[10.5px] text-[#8E8E8E] hover:text-white cursor-pointer"
                      >
                        {cancellingFulfillmentId === item._id ? '...' : 'Cancel'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {showSupplyForm && (
            <form onSubmit={handleSupplySubmit} className="bg-[#202020] rounded-2xl p-3 space-y-2.5">
              <p className="text-xs font-medium text-white">
                Submit Delivered Resources (Pending Coordinator Verification)
              </p>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={supplyType}
                  onChange={(e) => setSupplyType(e.target.value)}
                  aria-label="Supply type"
                  className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
                >
                  {RESOURCE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  step="any"
                  required
                  value={supplyQty}
                  onChange={(e) => setSupplyQty(e.target.value)}
                  placeholder="Qty"
                  aria-label="Quantity"
                  className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  required
                  value={supplyUnit}
                  onChange={(e) => setSupplyUnit(e.target.value)}
                  placeholder="Unit"
                  aria-label="Unit"
                  className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <input
                type="text"
                value={supplyNotes}
                onChange={(e) => setSupplyNotes(e.target.value)}
                placeholder="Optional delivery note"
                className="w-full rounded-xl bg-[#171717] px-3 py-2 text-xs text-white placeholder:text-[#777777]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowSupplyForm(false)}
                  className="h-9 px-3 rounded-full bg-[#171717] text-xs text-[#C8C8C8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 px-4 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] cursor-pointer"
                >
                  Submit Supplies
                </button>
              </div>
            </form>
          )}

          {showCompleteForm && (
            <form onSubmit={handleConfirmComplete} className="bg-[#202020] rounded-2xl p-3 space-y-2.5">
              <p className="text-xs font-medium text-white">
                Complete Assignment & Log Assistance
              </p>
              <input
                type="number"
                min="0"
                value={rescuedCount}
                onChange={(e) => setRescuedCount(e.target.value)}
                placeholder="People rescued (verifiedRescuedCount)"
                aria-label="People rescued count"
                className="w-full rounded-xl bg-[#171717] px-3 py-2 text-xs text-white placeholder:text-[#777777]"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={resourceType}
                  onChange={(e) => setResourceType(e.target.value)}
                  aria-label="Delivered resource type"
                  className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
                >
                  {RESOURCE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={resourceQty}
                  onChange={(e) => setResourceQty(e.target.value)}
                  placeholder="Qty"
                  aria-label="Delivered quantity"
                  className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
                />
                <input
                  type="text"
                  value={resourceUnit}
                  onChange={(e) => setResourceUnit(e.target.value)}
                  placeholder="Unit"
                  aria-label="Delivered unit"
                  className="rounded-xl bg-[#171717] px-2.5 py-2 text-xs text-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCompleteForm(false)}
                  className="h-9 px-3 rounded-full bg-[#171717] text-xs text-[#C8C8C8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 px-4 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] cursor-pointer"
                >
                  Assistance Completed
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
};

export default VolunteerAssignmentCard;
