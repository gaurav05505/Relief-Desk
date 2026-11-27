import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Loader2, ShieldAlert, Trash2, X } from 'lucide-react';
import {
  cancelAssignment,
  createAssignment,
  createVolunteerInvitation,
  getOrgVolunteerById,
  listOrgVolunteers,
  listVolunteerInvitations,
  revokeVolunteerInvitation,
  verifyOrgVolunteerCapacity,
} from '../../services/coordinatorApi';
import {
  formatDateTime,
  formatShortId,
  getIncidentCoordinates,
  haversineDistanceMeters,
} from '../../components/coordinator/coordinatorUtils';
import VolunteersHeader from '../../components/coordinator/VolunteersHeader';
import VolunteerStats from '../../components/coordinator/VolunteerStats';
import VolunteerSearch from '../../components/coordinator/VolunteerSearch';
import VolunteerFilters from '../../components/coordinator/VolunteerFilters';
import VolunteerList from '../../components/coordinator/VolunteerList';
import VolunteerDetails from '../../components/coordinator/VolunteerDetails';

const VolunteersPage = ({
  incidents = [],
  selectedIncidentId = null,
  activeOrgId,
  onAssignmentChanged,
}) => {
  const [volunteers, setVolunteers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [skillFilter, setSkillFilter] = useState('');
  const [resourceFilter, setResourceFilter] = useState('');
  const [distanceFilter, setDistanceFilter] = useState('');
  const [assignmentFilter, setAssignmentFilter] = useState('all');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [targetIncidentId, setTargetIncidentId] = useState(selectedIncidentId || '');
  const [selectedVolunteerId, setSelectedVolunteerId] = useState(null);
  const [selectedVolunteerHistory, setSelectedVolunteerHistory] = useState(null);
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);

  const [assigningVolunteerId, setAssigningVolunteerId] = useState(null);
  const [verifyingCapacity, setVerifyingCapacity] = useState(false);
  const [cancellingAssignmentId, setCancellingAssignmentId] = useState(null);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitations, setInvitations] = useState([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [maxUses, setMaxUses] = useState(1);
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState('');
  const [createdInvite, setCreatedInvite] = useState(null);

  const activeIncident = useMemo(() => {
    const id = targetIncidentId || selectedIncidentId || '';
    return incidents.find((inc) => inc._id === id) || null;
  }, [incidents, targetIncidentId, selectedIncidentId]);

  const activeIncidentId = activeIncident?._id || '';

  const fetchOrgVolunteers = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [volRes, invRes] = await Promise.all([
        listOrgVolunteers(
          activeIncidentId ? { incidentId: activeIncidentId } : {},
        ),
        listVolunteerInvitations().catch(() => ({ data: [] })),
      ]);
      setVolunteers(volRes?.data || []);
      setInvitations(invRes?.data || []);
    } catch (err) {
      setLoadError(err?.message || 'Failed to load organization volunteers.');
    } finally {
      setLoading(false);
    }
  }, [activeIncidentId]);

  useEffect(() => {
    let cancelled = false;
    const sync = async () => {
      await Promise.resolve();
      if (!cancelled) {
        await fetchOrgVolunteers();
      }
    };
    sync();
    return () => {
      cancelled = true;
    };
  }, [fetchOrgVolunteers]);

  const fetchVolunteerHistory = async (volunteerId) => {
    try {
      const res = await getOrgVolunteerById(volunteerId);
      const rawAssignments = res?.data?.assignments || [];
      setSelectedVolunteerHistory(
        rawAssignments.map((asg) => ({
          assignmentId: asg._id,
          incidentId: asg.incidentId?._id || asg.incidentId,
          incidentSummary: asg.incidentId?.summary || 'Incident Assignment',
          incidentType: asg.incidentId?.type || '',
          status: asg.status,
          assignedAt: asg.assignedAt,
          startedAt: asg.startedAt || null,
          completedAt: asg.completedAt || null,
        })),
      );
    } catch {
      setSelectedVolunteerHistory(null);
    }
  };

  const assignableIncidents = useMemo(
    () =>
      incidents.filter(
        (inc) => !['resolved', 'closed', 'rejected'].includes(inc.status),
      ),
    [incidents],
  );

  const { availableSkills, availableResources } = useMemo(() => {
    const skillSet = new Set();
    const resSet = new Set();
    for (const vol of volunteers) {
      for (const sk of vol.skills || []) skillSet.add(sk);
      for (const eq of vol.equipment || []) resSet.add(eq);
    }
    return {
      availableSkills: Array.from(skillSet).sort(),
      availableResources: Array.from(resSet).sort(),
    };
  }, [volunteers]);

  const filteredVolunteers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const incCoords = getIncidentCoordinates(activeIncident);
    const maxDist = distanceFilter ? Number(distanceFilter) : null;

    return volunteers.filter((vol) => {
      const isAssigned = Boolean(vol.activeAssignment);

      if (statusFilter === 'available') {
        if (vol.availability !== 'available' || isAssigned) return false;
      } else if (statusFilter === 'assigned') {
        if (!isAssigned) return false;
      } else if (statusFilter === 'busy') {
        if (vol.availability !== 'busy' && !isAssigned) return false;
      } else if (statusFilter === 'offline') {
        if (vol.availability !== 'offline' || isAssigned) return false;
      }

      if (assignmentFilter === 'assigned' && !isAssigned) return false;
      if (assignmentFilter === 'unassigned' && isAssigned) return false;

      if (skillFilter && !(vol.skills || []).includes(skillFilter)) return false;
      if (resourceFilter && !(vol.equipment || []).includes(resourceFilter)) return false;

      if (maxDist && incCoords) {
        const dist =
          typeof vol.distanceMeters === 'number'
            ? vol.distanceMeters
            : haversineDistanceMeters(vol.location?.coordinates || null, incCoords);
        if (dist === null || dist > maxDist) return false;
      }

      if (!q) return true;
      const coordsStr =
        vol.location?.coordinates?.length === 2
          ? `${vol.location.coordinates[1].toFixed(4)} ${vol.location.coordinates[0].toFixed(4)}`
          : '';
      const haystack = [
        vol.id,
        vol.name,
        vol.phone,
        vol.locationText,
        ...(vol.skills || []),
        ...(vol.equipment || []),
        coordsStr,
        vol.activeAssignment?.incidentSummary,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [
    volunteers,
    searchQuery,
    statusFilter,
    skillFilter,
    resourceFilter,
    distanceFilter,
    assignmentFilter,
    activeIncident,
  ]);

  const selectedVolunteer = useMemo(
    () => volunteers.find((v) => v.id === selectedVolunteerId) || null,
    [volunteers, selectedVolunteerId],
  );

  const activeExtraFiltersCount = [
    skillFilter,
    resourceFilter,
    distanceFilter,
    assignmentFilter !== 'all' ? assignmentFilter : '',
  ].filter(Boolean).length;

  const handleResetFilters = () => {
    setStatusFilter('all');
    setSkillFilter('');
    setResourceFilter('');
    setDistanceFilter('');
    setAssignmentFilter('all');
    setSearchQuery('');
  };

  const handleInspectVolunteer = (vol) => {
    setSelectedVolunteerId(vol.id);
    setActionError('');
    setActionSuccess('');
    setMobileDetailsOpen(true);
    fetchVolunteerHistory(vol.id);
  };

  const handleAssignVolunteer = async (vol) => {
    if (!activeIncident?._id || !vol?.id) return;
    setActionError('');
    setActionSuccess('');
    setAssigningVolunteerId(vol.id);

    try {
      await createAssignment({
        incidentId: activeIncident._id,
        volunteerId: vol.id,
      });
      setActionSuccess(
        `${vol.name} assigned to ${formatShortId(activeIncident._id)}.`,
      );
      await fetchOrgVolunteers();
      if (selectedVolunteerId) await fetchVolunteerHistory(selectedVolunteerId);
      await onAssignmentChanged?.();
    } catch (err) {
      setActionError(err?.message || 'Unable to assign volunteer.');
    } finally {
      setAssigningVolunteerId(null);
    }
  };

  const handleVerifyCapacity = async (volunteerId, verifiedCapacity) => {
    setVerifyingCapacity(true);
    setActionError('');
    setActionSuccess('');
    try {
      await verifyOrgVolunteerCapacity(volunteerId, verifiedCapacity);
      setActionSuccess('Verified operational capacity updated.');
      await fetchOrgVolunteers();
    } catch (err) {
      setActionError(err?.message || 'Unable to verify capacity.');
    } finally {
      setVerifyingCapacity(false);
    }
  };

  const handleCancelAssignment = async (assignmentId) => {
    setActionError('');
    setActionSuccess('');
    setCancellingAssignmentId(assignmentId);
    try {
      await cancelAssignment(assignmentId, {
        cancellationReason: 'Cancelled by coordinator from Volunteers view',
      });
      setActionSuccess('Assignment cancelled.');
      await fetchOrgVolunteers();
      if (selectedVolunteerId) await fetchVolunteerHistory(selectedVolunteerId);
      await onAssignmentChanged?.();
    } catch (err) {
      setActionError(err?.message || 'Unable to cancel assignment.');
    } finally {
      setCancellingAssignmentId(null);
    }
  };

  const handleCreateInvite = async (event) => {
    event.preventDefault();
    setInviteError('');
    setCreatedInvite(null);
    if (!activeOrgId) {
      setInviteError('Active organization ID is required.');
      return;
    }
    setInviting(true);
    try {
      const res = await createVolunteerInvitation({
        orgId: activeOrgId,
        email: inviteEmail.trim() || undefined,
        maxUses: Number(maxUses) || 1,
        expiresInHours: 48,
      });
      setCreatedInvite(res?.data || null);
      setInviteEmail('');
      await fetchOrgVolunteers();
    } catch (err) {
      setInviteError(err?.message || 'Failed to generate invitation.');
    } finally {
      setInviting(false);
    }
  };

  const handleRevokeInvite = async (invitationId) => {
    try {
      await revokeVolunteerInvitation(invitationId);
      await fetchOrgVolunteers();
    } catch (err) {
      setInviteError(err?.message || 'Failed to revoke invitation.');
    }
  };

  return (
    <div className="space-y-5">
      <VolunteersHeader
        activeOrgId={activeOrgId}
        loading={loading}
        onRefresh={fetchOrgVolunteers}
        onOpenInvite={() => setInviteOpen(true)}
      />

      <VolunteerStats volunteers={volunteers} loading={loading} />

      <section
        aria-label="Target emergency for volunteer dispatch"
        className="bg-[#171717] rounded-[22px] p-3.5 sm:p-4 text-white shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-4 h-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-white">
              Dispatch Target Emergency
            </p>
            <p className="text-[11px] text-[#8E8E8E] truncate">
              Compare distance, skills & verified capacity before assigning
            </p>
          </div>
        </div>

        <select
          aria-label="Select emergency to assign volunteers"
          value={activeIncident?._id || ''}
          onChange={(e) => setTargetIncidentId(e.target.value)}
          className="h-11 rounded-full bg-[#202020] px-4 text-xs text-white w-full sm:w-72 focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        >
          <option value="">No target emergency selected</option>
          {assignableIncidents.map((inc) => (
            <option key={inc._id} value={inc._id}>
              {formatShortId(inc._id)} ({inc.urgency}) — {inc.summary}
            </option>
          ))}
        </select>
      </section>

      <div className="space-y-3">
        <VolunteerSearch
          value={searchQuery}
          onChange={setSearchQuery}
          activeExtraFiltersCount={activeExtraFiltersCount}
          onOpenFilters={() => setFiltersOpen((prev) => !prev)}
        />

        <VolunteerFilters
          statusFilter={statusFilter}
          onStatusChange={setStatusFilter}
          skillFilter={skillFilter}
          onSkillChange={setSkillFilter}
          resourceFilter={resourceFilter}
          onResourceChange={setResourceFilter}
          distanceFilter={distanceFilter}
          onDistanceChange={setDistanceFilter}
          assignmentFilter={assignmentFilter}
          onAssignmentFilterChange={setAssignmentFilter}
          availableSkills={availableSkills}
          availableResources={availableResources}
          hasIncidentContext={Boolean(getIncidentCoordinates(activeIncident))}
          drawerOpen={filtersOpen}
          onCloseDrawer={() => setFiltersOpen(false)}
          onResetAll={handleResetFilters}
        />
      </div>

      {loadError && (
        <div
          role="alert"
          className="rounded-[20px] bg-[#171717] border border-[#FF8589]/40 p-4 text-xs text-[#FF8589]"
        >
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-5 lg:gap-6 items-start">
        <VolunteerList
          volunteers={filteredVolunteers}
          selectedVolunteerId={selectedVolunteerId}
          selectedIncident={activeIncident}
          assigningVolunteerId={assigningVolunteerId}
          loading={loading}
          onInspect={handleInspectVolunteer}
          onQuickAssign={handleAssignVolunteer}
        />

        <div className="hidden lg:block lg:sticky lg:top-4">
          <VolunteerDetails
            volunteer={selectedVolunteer}
            assignmentHistory={selectedVolunteerHistory}
            selectedIncident={activeIncident}
            assigning={assigningVolunteerId === selectedVolunteer?.id}
            verifyingCapacity={verifyingCapacity}
            cancellingAssignmentId={cancellingAssignmentId}
            actionError={actionError}
            actionSuccess={actionSuccess}
            onAssign={handleAssignVolunteer}
            onVerifyCapacity={handleVerifyCapacity}
            onCancelAssignment={handleCancelAssignment}
          />
        </div>
      </div>

      {mobileDetailsOpen && selectedVolunteer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Volunteer details"
          className="lg:hidden fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setMobileDetailsOpen(false)}
        >
          <div
            className="w-full sm:max-w-lg"
            onClick={(event) => event.stopPropagation()}
          >
            <VolunteerDetails
              volunteer={selectedVolunteer}
              assignmentHistory={selectedVolunteerHistory}
              selectedIncident={activeIncident}
              assigning={assigningVolunteerId === selectedVolunteer.id}
              verifyingCapacity={verifyingCapacity}
              cancellingAssignmentId={cancellingAssignmentId}
              actionError={actionError}
              actionSuccess={actionSuccess}
              onAssign={handleAssignVolunteer}
              onVerifyCapacity={handleVerifyCapacity}
              onCancelAssignment={handleCancelAssignment}
              onClose={() => setMobileDetailsOpen(false)}
            />
          </div>
        </div>
      )}

      {inviteOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Invite volunteer"
          className="fixed inset-0 z-50 bg-black/65 flex items-end sm:items-center justify-center sm:p-4"
          onClick={() => setInviteOpen(false)}
        >
          <div
            className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-[26px] bg-[#171717] p-5 text-white shadow-xl space-y-4 max-h-[86dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2.5 border-b border-white/10">
              <h3 className="text-base font-semibold">Volunteer Invitations</h3>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                aria-label="Close invite modal"
                className="w-10 h-10 rounded-full bg-[#202020] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inviteError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3 py-2 text-xs text-[#FF8589]"
              >
                {inviteError}
              </div>
            )}

            <form onSubmit={handleCreateInvite} className="space-y-3">
              <div>
                <label htmlFor="modal-invite-email" className="block text-xs text-[#C8C8C8] mb-1">
                  Email restriction (optional)
                </label>
                <input
                  id="modal-invite-email"
                  type="email"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="volunteer@example.com"
                  className="w-full h-11 rounded-full bg-[#202020] px-4 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                />
              </div>

              <div>
                <label htmlFor="modal-invite-uses" className="block text-xs text-[#C8C8C8] mb-1">
                  Max uses
                </label>
                <input
                  id="modal-invite-uses"
                  type="number"
                  min={1}
                  max={100}
                  value={maxUses}
                  onChange={(e) => setMaxUses(e.target.value)}
                  className="w-full h-11 rounded-full bg-[#202020] px-4 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                />
              </div>

              <button
                type="submit"
                disabled={inviting}
                className="w-full h-12 rounded-full bg-[#FF8589] text-sm font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-50 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {inviting && <Loader2 className="w-4 h-4 animate-spin" />}
                Generate Invite Token
              </button>
            </form>

            {createdInvite?.inviteToken && (
              <div className="rounded-2xl bg-[#202020] p-3.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="text-[11px] text-[#8E8E8E]">Token ready</p>
                  <p className="font-mono text-white break-all">{createdInvite.inviteToken}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(createdInvite.inviteToken)}
                  className="h-10 px-3 rounded-full bg-[#171717] text-[#FF8589] inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy
                </button>
              </div>
            )}

            {invitations.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-2">
                <p className="text-xs font-medium text-[#8E8E8E]">
                  Recent Organization Invitations
                </p>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="rounded-xl bg-[#202020] px-3 py-2 text-xs flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-white truncate">
                          {inv.email || 'Open org invite'} ({inv.usedCount}/{inv.maxUses})
                        </p>
                        <p className="text-[10.5px] text-[#8E8E8E] capitalize">
                          {inv.status} • Expires {formatDateTime(inv.expiresAt)}
                        </p>
                      </div>
                      {inv.status === 'active' && (
                        <button
                          type="button"
                          onClick={() => handleRevokeInvite(inv.id)}
                          aria-label="Revoke invitation"
                          className="p-1.5 rounded-full bg-[#171717] text-[#FF8589] hover:bg-[#2a2a2a] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default VolunteersPage;
