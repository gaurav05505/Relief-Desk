import React, { useEffect, useState } from 'react';
import {
  Check,
  Info,
  Loader2,
  Package,
  Plus,
  XCircle,
} from 'lucide-react';
import {
  cancelResourceFulfillment,
  createResourceFulfillment,
  listResourceFulfillments,
  rejectResourceFulfillment,
  verifyResourceFulfillment,
} from '../../services/coordinatorApi';
import { formatDateTime, formatShortId } from './coordinatorUtils';

const RESOURCE_CATEGORIES = [
  'boat',
  'vehicle',
  'medical',
  'medicine',
  'food',
  'water',
  'rescue',
  'rescue_boat',
  'shelter',
  'clothing',
  'fire_suppression',
];

const ResourceManagement = ({ incidents = [], selectedIncidentId, onIncidentUpdated }) => {
  const [targetIncidentId, setTargetIncidentId] = useState(
    selectedIncidentId || incidents[0]?._id || '',
  );
  const [fulfillments, setFulfillments] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const [resourceType, setResourceType] = useState('medical');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('kits');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const effectiveIncidentId =
    targetIncidentId || selectedIncidentId || incidents[0]?._id || '';

  const loadFulfillments = async (incId) => {
    if (!incId) {
      setFulfillments([]);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await listResourceFulfillments(incId, { limit: 50 });
      setFulfillments(res?.data || []);
    } catch (err) {
      setError(err?.message || 'Failed to load resource fulfillments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const syncFulfillments = async () => {
      await Promise.resolve();
      if (!cancelled) {
        await loadFulfillments(effectiveIncidentId);
      }
    };
    syncFulfillments();
    return () => {
      cancelled = true;
    };
  }, [effectiveIncidentId]);

  const handleCreate = async (event) => {
    event.preventDefault();
    if (!effectiveIncidentId) return;
    setError('');
    setSubmitting(true);

    try {
      await createResourceFulfillment(effectiveIncidentId, {
        resourceType,
        quantity: Number(quantity),
        unit: unit.trim() || 'units',
        sourceType: 'coordinator',
        notes: notes.trim() || undefined,
      });
      setNotes('');
      await loadFulfillments(effectiveIncidentId);
      await onIncidentUpdated?.();
    } catch (err) {
      setError(err?.message || 'Failed to report resource fulfillment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (fulfillmentId) => {
    setBusyId(fulfillmentId);
    setError('');
    try {
      await verifyResourceFulfillment(effectiveIncidentId, fulfillmentId);
      await loadFulfillments(effectiveIncidentId);
      await onIncidentUpdated?.();
    } catch (err) {
      setError(err?.message || 'Failed to verify fulfillment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (fulfillmentId) => {
    const reason = window.prompt('Enter rejection reason for this resource fulfillment:');
    if (!reason || !reason.trim()) return;
    setBusyId(fulfillmentId);
    setError('');
    try {
      await rejectResourceFulfillment(effectiveIncidentId, fulfillmentId, {
        rejectionReason: reason.trim(),
      });
      await loadFulfillments(effectiveIncidentId);
      await onIncidentUpdated?.();
    } catch (err) {
      setError(err?.message || 'Failed to reject fulfillment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (fulfillmentId) => {
    setBusyId(fulfillmentId);
    setError('');
    try {
      await cancelResourceFulfillment(effectiveIncidentId, fulfillmentId, {
        cancellationReason: 'Cancelled by coordinator',
      });
      await loadFulfillments(effectiveIncidentId);
      await onIncidentUpdated?.();
    } catch (err) {
      setError(err?.message || 'Failed to cancel fulfillment.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-[22px] bg-[#171717] p-4 text-xs text-[#C8C8C8] flex items-start gap-2.5 shadow-sm">
        <Info className="w-4 h-4 text-[#FF8589] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          Resource fulfillments are scoped per incident via{' '}
          <code>/api/incidents/:incidentId/fulfillments</code>. Organization-wide warehouse
          stock counts require a standalone <code>GET /api/resources</code> endpoint on the
          backend.
        </p>
      </div>

      {/* Incident Selector */}
      <div className="bg-[#171717] rounded-[24px] p-4 sm:p-5 text-white shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm sm:text-base font-semibold flex items-center gap-2">
            <Package className="w-4 h-4 text-[#FF8589]" />
            Incident Resource Fulfillments
          </h2>

          {incidents.length > 0 && (
            <select
              aria-label="Select incident for resource tracking"
              value={effectiveIncidentId}
              onChange={(e) => setTargetIncidentId(e.target.value)}
              className="rounded-full bg-[#202020] px-3.5 py-2 text-xs text-white max-w-full sm:max-w-xs focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            >
              {incidents.map((inc) => (
                <option key={inc._id} value={inc._id}>
                  {formatShortId(inc._id)} — {inc.summary}
                </option>
              ))}
            </select>
          )}
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3 py-2 text-xs text-[#FF8589]"
          >
            {error}
          </div>
        )}

        {/* Log Resource Fulfillment Form */}
        {effectiveIncidentId && (
          <form
            onSubmit={handleCreate}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-2 border-t border-white/10"
          >
            <select
              value={resourceType}
              onChange={(e) => setResourceType(e.target.value)}
              aria-label="Resource type"
              className="rounded-full bg-[#202020] px-3.5 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            >
              {RESOURCE_CATEGORIES.map((type) => (
                <option key={type} value={type}>
                  {type.replace(/_/g, ' ')}
                </option>
              ))}
            </select>

            <input
              type="number"
              min="0.1"
              step="any"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="Quantity"
              aria-label="Quantity"
              className="rounded-full bg-[#202020] px-3.5 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            />

            <input
              type="text"
              required
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder="Unit (kits, boats)"
              aria-label="Unit"
              className="rounded-full bg-[#202020] px-3.5 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            />

            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional notes"
              aria-label="Notes"
              className="rounded-full bg-[#202020] px-3.5 py-2 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            />

            <button
              type="submit"
              disabled={submitting}
              className="rounded-full bg-[#FF8589] px-4 py-2 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Plus className="w-3.5 h-3.5" />
              )}
              Log Dispatch
            </button>
          </form>
        )}
      </div>

      {/* Fulfillments List */}
      {loading ? (
        <div className="bg-[#171717] rounded-[24px] p-6 flex items-center justify-center gap-2 text-xs text-[#8E8E8E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#FF8589]" />
          Loading fulfillments...
        </div>
      ) : fulfillments.length === 0 ? (
        <div className="bg-[#171717] rounded-[24px] p-6 text-center text-xs sm:text-sm text-[#8E8E8E]">
          No resource fulfillments recorded for this incident yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {fulfillments.map((item) => (
            <div
              key={item._id}
              className="bg-[#171717] rounded-[22px] p-4 text-white shadow-sm flex flex-col justify-between gap-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold capitalize">
                    {item.resourceType.replace(/_/g, ' ')} — {item.quantity} {item.unit}
                  </h3>
                  <p className="text-[11px] text-[#8E8E8E] mt-0.5 capitalize">
                    Source: {item.sourceType.replace(/_/g, ' ')} • {formatDateTime(item.createdAt)}
                  </p>
                  {item.notes && (
                    <p className="text-xs text-[#C8C8C8] mt-2">{item.notes}</p>
                  )}
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold capitalize ${
                    item.status === 'verified'
                      ? 'bg-[#FF8589] text-[#171717]'
                      : 'bg-[#202020] text-[#C8C8C8]'
                  }`}
                >
                  {item.status}
                </span>
              </div>

              {item.status === 'pending' && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    disabled={busyId === item._id}
                    onClick={() => handleVerify(item._id)}
                    className="inline-flex items-center gap-1 rounded-full bg-[#FF8589] px-3 py-1.5 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Verify
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item._id}
                    onClick={() => handleReject(item._id)}
                    className="inline-flex items-center gap-1 rounded-full bg-[#202020] px-3 py-1.5 text-xs text-[#FF8589] hover:bg-[#2a2a2a] cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={busyId === item._id}
                    onClick={() => handleCancel(item._id)}
                    className="rounded-full bg-[#202020] px-3 py-1.5 text-xs text-[#8E8E8E] hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ResourceManagement;
