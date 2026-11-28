import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import {
  getStoredOrgId,
  getStoredToken,
  setStoredOrgId,
} from '../../services/apiClient';
import { fetchCurrentUser, logoutCoordinator } from '../../services/authApi';
import {
  getIncidentById,
  getUnreadNotificationCount,
  listAuditLogs,
  listIncidents,
  listNotifications,
  listOrgVolunteers,
  markAllNotificationsRead,
  markNotificationRead,
} from '../../services/coordinatorApi';
import { connectCoordinatorSocket } from '../../services/socketClient';
import CoordinatorAuthView from '../../components/coordinator/CoordinatorAuthView';
import DashboardHeader from '../../components/coordinator/DashboardHeader';
import DashboardNavigation from '../../components/coordinator/DashboardNavigation';
import OverviewStats from '../../components/coordinator/OverviewStats';
import LiveEmergencyMap from '../../components/coordinator/LiveEmergencyMap';
import EmergencyQueue from '../../components/coordinator/EmergencyQueue';
import IncidentDetails from '../../components/coordinator/IncidentDetails';
import NotificationPanel from '../../components/coordinator/NotificationPanel';
import ActivityLog from '../../components/coordinator/ActivityLog';
import {
  collectKnownVolunteersFromIncidents,
  COORDINATOR_NAV_ITEMS,
  formatRelativeTime,
} from '../../components/coordinator/coordinatorUtils';
import VolunteersPage from './VolunteersPage';
import ResourcesPage from './ResourcesPage';
import DemoControlPanel from '../../components/coordinator/DemoControlPanel';
import '../../components/coordinator/coordinator.css';

const filterIncidentsLocally = (incidents, filterId, searchQuery) => {
  const q = searchQuery.trim().toLowerCase();

  return incidents.filter((inc) => {
    if (filterId === 'pending') {
      const isPending =
        inc.reviewStatus === 'pending_review' ||
        inc.reviewStatus === 'possible_duplicate' ||
        inc.status === 'pending_review';
      if (!isPending) return false;
    } else if (filterId === 'active') {
      if (!['open', 'active', 'awaiting_volunteer', 'dispatched'].includes(inc.status)) return false;
    } else if (filterId === 'critical') {
      if (inc.urgency !== 'critical') return false;
    } else if (filterId === 'approved') {
      if (inc.reviewStatus !== 'approved') return false;
    } else if (filterId === 'assigned') {
      if (inc.status !== 'dispatched' && inc.status !== 'awaiting_volunteer') {
        return false;
      }
    } else if (filterId === 'resolved') {
      if (inc.status !== 'resolved' && inc.status !== 'closed') return false;
    }

    if (!q) return true;
    const haystack = [
      inc._id,
      inc.summary,
      inc.description,
      inc.locationText,
      inc.type,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    return haystack.includes(q);
  }).sort((a, b) => {
    const priority = { critical: 0, high: 1, medium: 2, low: 3 };
    const urgency = (priority[a.urgency] ?? 4) - (priority[b.urgency] ?? 4);
    if (urgency) return urgency;
    const pendingA = ['pending_review', 'possible_duplicate'].includes(a.reviewStatus) ? 0 : 1;
    const pendingB = ['pending_review', 'possible_duplicate'].includes(b.reviewStatus) ? 0 : 1;
    if (pendingA !== pendingB) return pendingA - pendingB;
    return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
  });
};

const CoordinatorDashboard = ({ onSwitchToVictim }) => {
  const [authChecking, setAuthChecking] = useState(true);
  const [user, setUser] = useState(null);
  const [activeOrgId, setActiveOrgId] = useState(() => getStoredOrgId());

  const [activeTab, setActiveTab] = useState('overview');
  const [mobileOpsPanel, setMobileOpsPanel] = useState('map');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [demoPanelOpen, setDemoPanelOpen] = useState(false);
  const [demoEvents, setDemoEvents] = useState([]);

  const [incidents, setIncidents] = useState([]);
  const [totalIncidents, setTotalIncidents] = useState(null);
  const [incidentsLoading, setIncidentsLoading] = useState(false);
  const [incidentsLoadingMore, setIncidentsLoadingMore] = useState(false);
  const [incidentsError, setIncidentsError] = useState('');

  const [activeFilter, setActiveFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedIncidentId, setSelectedIncidentId] = useState(null);
  const [selectedIncidentDetails, setSelectedIncidentDetails] = useState(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [mobileDetailsOpen, setMobileDetailsOpen] = useState(false);

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [socketStatus, setSocketStatus] = useState('disconnected');

  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditEntityFilter, setAuditEntityFilter] = useState('');

  const [orgVolunteers, setOrgVolunteers] = useState([]);
  const [volunteerDataLoaded, setVolunteerDataLoaded] = useState(false);

  // Bootstrap authentication session
  useEffect(() => {
    let mounted = true;
    const checkSession = async () => {
      const token = getStoredToken();
      if (!token) {
        if (mounted) setAuthChecking(false);
        return;
      }

      try {
        const res = await fetchCurrentUser();
        const currentUser = res?.user || null;
        if (!mounted) return;
        if (currentUser && ['admin', 'coordinator'].includes(currentUser.role)) {
          setUser(currentUser);
          const resolvedOrg =
            getStoredOrgId() || currentUser.orgIds?.[0] || null;
          if (resolvedOrg) {
            setStoredOrgId(resolvedOrg);
            setActiveOrgId(resolvedOrg);
          }
        } else {
          logoutCoordinator();
        }
      } catch {
        logoutCoordinator();
      } finally {
        if (mounted) setAuthChecking(false);
      }
    };

    checkSession();
    return () => {
      mounted = false;
    };
  }, []);

  const loadIncidents = useCallback(async () => {
    if (!user) return;
    setIncidentsLoading(true);
    setIncidentsError('');
    try {
      const [incRes, volRes] = await Promise.all([
        listIncidents({ limit: 50, sortBy: 'createdAt', sortOrder: 'desc' }),
        listOrgVolunteers().catch(() => null),
      ]);
      const items = incRes?.data || [];
      setIncidents(items);
      setTotalIncidents(incRes?.pagination?.total ?? items.length);
      setOrgVolunteers(volRes?.data || []);
      setVolunteerDataLoaded(Boolean(volRes));
    } catch (err) {
      setIncidentsError(err?.message || 'Failed to load incidents.');
    } finally {
      setIncidentsLoading(false);
    }
  }, [user]);

  const loadMoreIncidents = useCallback(async () => {
    if (!user || incidentsLoadingMore || incidents.length >= (totalIncidents || 0)) return;
    setIncidentsLoadingMore(true);
    try {
      const page = Math.floor(incidents.length / 50) + 1;
      const result = await listIncidents({ page, limit: 50, sortBy: 'createdAt', sortOrder: 'desc' });
      const nextItems = result?.data || [];
      setIncidents((current) => {
        const known = new Set(current.map((item) => String(item._id)));
        return [...current, ...nextItems.filter((item) => !known.has(String(item._id)))];
      });
      setTotalIncidents(result?.pagination?.total ?? totalIncidents);
    } catch (err) {
      setIncidentsError(err?.message || 'Failed to load more incidents.');
    } finally {
      setIncidentsLoadingMore(false);
    }
  }, [user, incidents.length, incidentsLoadingMore, totalIncidents]);

  const loadIncidentDetails = useCallback(async (incidentId) => {
    if (!incidentId) return;
    setDetailsLoading(true);
    setDetailsError('');
    try {
      const res = await getIncidentById(incidentId);
      setSelectedIncidentDetails(res?.data || null);
    } catch (err) {
      setDetailsError(err?.message || 'Failed to load incident details.');
    } finally {
      setDetailsLoading(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    setNotificationsLoading(true);
    try {
      const [listRes, countRes] = await Promise.all([
        listNotifications({ limit: 30 }),
        getUnreadNotificationCount(),
      ]);
      setNotifications(listRes?.data || []);
      if (typeof countRes?.data?.unreadCount === 'number') {
        setUnreadCount(countRes.data.unreadCount);
      }
    } catch {
      // Errors surfaced gracefully via empty state / banner if needed
    } finally {
      setNotificationsLoading(false);
    }
  }, [user]);

  const loadAuditLogs = useCallback(async () => {
    if (!user) return;
    setAuditLoading(true);
    try {
      const res = await listAuditLogs({
        limit: 40,
        entityType: auditEntityFilter || undefined,
      });
      setAuditLogs(res?.data || []);
    } catch {
      setAuditLogs([]);
    } finally {
      setAuditLoading(false);
    }
  }, [user, auditEntityFilter]);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    const bootstrapData = async () => {
      await Promise.resolve();
      if (cancelled) return;
      loadIncidents();
      loadNotifications();
    };
    bootstrapData();
    return () => {
      cancelled = true;
    };
  }, [user, activeOrgId, loadIncidents, loadNotifications]);

  useEffect(() => {
    if (!user) return undefined;
    let cancelled = false;
    const syncAudit = async () => {
      await Promise.resolve();
      if (!cancelled) {
        loadAuditLogs();
      }
    };
    syncAudit();
    return () => {
      cancelled = true;
    };
  }, [user, activeOrgId, loadAuditLogs]);

  // Real-time Socket.IO connection
  useEffect(() => {
    if (!user) return undefined;

    const socket = connectCoordinatorSocket({
      onStatusChange: setSocketStatus,
      onUnreadCount: (count) => setUnreadCount(count),
      onNewNotification: (notif) => {
        setNotifications((prev) => {
          if (prev.some((item) => item._id === notif._id)) return prev;
          return [notif, ...prev];
        });
        loadIncidents();
        loadAuditLogs();
        if (
          selectedIncidentId &&
          notif?.entityType === 'Incident' &&
          notif?.entityId === selectedIncidentId
        ) {
          loadIncidentDetails(selectedIncidentId);
        }
      },
      onNotificationRead: (payload) => {
        setNotifications((prev) =>
          prev.map((n) =>
            payload?.all || n._id === payload?.notificationId
              ? { ...n, isRead: true }
              : n,
          ),
        );
      },
      onVolunteerLocationUpdated: (payload) => {
        if (!payload?.volunteerId || !payload?.location) return;
        setOrgVolunteers((prev) =>
          prev.map((v) =>
            String(v.id || v._id) === String(payload.volunteerId)
              ? {
                  ...v,
                  availability: payload.availability || v.availability,
                  location: payload.location,
                  locationUpdatedAt: payload.locationUpdatedAt || v.locationUpdatedAt,
                }
              : v,
          ),
        );
      },
      onVolunteerAvailabilityUpdated: (payload) => {
        if (!payload?.volunteerId || !payload?.availability) return;
        setOrgVolunteers((prev) =>
          prev.map((v) =>
            String(v.id || v._id) === String(payload.volunteerId)
              ? { ...v, availability: payload.availability }
              : v,
          ),
        );
      },
      onDemoSimulationEvent: (evt) => {
        if (!evt?.id) return;
        setDemoEvents((prev) => [evt, ...prev].slice(0, 40));
        loadIncidents();
        loadAuditLogs();
        if (selectedIncidentId && (!evt.incidentId || evt.incidentId === selectedIncidentId)) {
          loadIncidentDetails(selectedIncidentId);
        }
      },
    });

    return () => {
      socket?.disconnect();
    };
  }, [
    user,
    selectedIncidentId,
    loadIncidents,
    loadAuditLogs,
    loadIncidentDetails,
  ]);

  const handleSelectIncident = (incidentOrId) => {
    const id = typeof incidentOrId === 'string' ? incidentOrId : incidentOrId?._id;
    if (!id) return;
    setSelectedIncidentId(id);
    setMobileDetailsOpen(true);
    setActiveTab('overview');
    loadIncidentDetails(id);
  };

  const handleSwitchToVictim = () => {
    onSwitchToVictim?.(Boolean(user?.isSimulated || user?.email?.endsWith('@reliefdesk.demo')));
  };

  const handleIncidentUpdated = async (updatedDetails) => {
    if (updatedDetails && updatedDetails._id) {
      setSelectedIncidentDetails(updatedDetails);
    } else if (selectedIncidentId) {
      await loadIncidentDetails(selectedIncidentId);
    }
    await Promise.all([loadIncidents(), loadAuditLogs()]);
  };

  const handleSelectOrg = (nextOrgId) => {
    setStoredOrgId(nextOrgId);
    setActiveOrgId(nextOrgId);
    setSelectedIncidentId(null);
    setSelectedIncidentDetails(null);
  };

  const handleLogout = () => {
    logoutCoordinator();
    setUser(null);
    setIncidents([]);
    setSelectedIncidentId(null);
    setSelectedIncidentDetails(null);
    setOrgVolunteers([]);
    setVolunteerDataLoaded(false);
  };

  const handleMarkRead = async (notificationId) => {
    try {
      const res = await markNotificationRead(notificationId);
      setNotifications((prev) =>
        prev.map((n) => (n._id === notificationId ? { ...n, isRead: true } : n)),
      );
      if (typeof res?.unreadCount === 'number') {
        setUnreadCount(res.unreadCount);
      }
    } catch {
      // Ignore transient errors
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Ignore transient errors
    }
  };

  const filteredIncidents = useMemo(
    () => filterIncidentsLocally(incidents, activeFilter, searchQuery),
    [incidents, activeFilter, searchQuery],
  );

  const knownVolunteers = useMemo(() => {
    if (volunteerDataLoaded) return orgVolunteers;
    const list = [...incidents];
    if (selectedIncidentDetails) {
      list.push(selectedIncidentDetails);
    }
    return collectKnownVolunteersFromIncidents(list);
  }, [orgVolunteers, volunteerDataLoaded, incidents, selectedIncidentDetails]);

  const activityFeed = useMemo(() => {
    const items = notifications.map((item) => ({
      id: item._id,
      text: item.title || item.message || 'Operations update',
      time: item.createdAt,
      incidentId: item.entityType === 'Incident' ? item.entityId : null,
      demo: false,
    }));
    if (user?.isSimulated || user?.email?.endsWith('@reliefdesk.demo')) demoEvents.forEach((item) => items.push({
      id: item.id, text: item.message, time: item.timestamp, incidentId: item.incidentId, demo: true,
    }));
    return items.sort((a, b) => new Date(b.time || 0) - new Date(a.time || 0)).slice(0, 5);
  }, [notifications, demoEvents, user?.isSimulated, user?.email]);

  if (authChecking) {
    return (
      <div className="min-h-dvh w-full bg-[#111111] text-white flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#FF8589]" />
        Loading Relief Desk Coordinator Portal...
      </div>
    );
  }

  if (!user) {
    return (
      <CoordinatorAuthView
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
          const resolvedOrg =
            getStoredOrgId() || loggedInUser?.orgIds?.[0] || null;
          setActiveOrgId(resolvedOrg);
        }}
        onBackToVictim={handleSwitchToVictim}
      />
    );
  }

  return (
    <div className="rd-ops min-h-dvh w-full flex flex-col overflow-x-hidden">
      <DashboardHeader
        user={user}
        activeOrgId={activeOrgId}
        onSelectOrg={handleSelectOrg}
        unreadCount={unreadCount}
        socketStatus={socketStatus}
        onOpenNotifications={() => setActiveTab('activity')}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenDemo={() => setDemoPanelOpen(true)}
        onOpenMobileMenu={() => setMobileMenuOpen(true)}
        onLogout={handleLogout}
        onSwitchToVictim={handleSwitchToVictim}
      />

      <DashboardNavigation
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        unreadCount={unreadCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onSwitchToVictim={handleSwitchToVictim}
        user={user}
      />

      {(user?.isSimulated || user?.email?.endsWith('@reliefdesk.demo')) && <div className="rd-demo-ribbon"><strong>DEMO SIMULATION</strong><span>NO REAL DISPATCH</span><button type="button" onClick={() => setDemoPanelOpen(true)}>CONTROLS</button></div>}

      <main className="rd-ops-main flex-1">
        <div className="rd-ops-content">
          {activeTab === 'overview' && (
            <>
              <OverviewStats
                incidents={incidents}
                totalIncidentsCount={totalIncidents}
                knownVolunteers={knownVolunteers}
                volunteersLoaded={volunteerDataLoaded}
                loading={incidentsLoading}
                onSelectFilter={(filter) => { setActiveFilter(filter); setMobileOpsPanel('queue'); }}
                onSelectVolunteers={() => setActiveTab('volunteers')}
              />
              <div className="rd-ops-mobile-switch" role="tablist" aria-label="Operations views">
                {['map', 'queue', 'feed'].map((view) => <button key={view} type="button" role="tab" aria-selected={mobileOpsPanel === view} onClick={() => setMobileOpsPanel(view)}>{view === 'feed' ? 'Activity' : view}</button>)}
              </div>
              <div className="rd-ops-grid" data-mobile-panel={mobileOpsPanel}>
                <div className="rd-ops-map-side">
                  <LiveEmergencyMap
                    incidents={filteredIncidents}
                    knownVolunteers={knownVolunteers}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncident={handleSelectIncident}
                  />
                </div>
                <div className="rd-ops-queue-side">
                  {selectedIncidentId ? <>
                    <button type="button" className="rd-back-queue" onClick={() => { setSelectedIncidentId(null); setSelectedIncidentDetails(null); }}>← Back to queue</button>
                    <IncidentDetails
                      incident={selectedIncidentDetails}
                      loading={detailsLoading}
                      error={detailsError}
                      allIncidents={incidents}
                      knownVolunteers={knownVolunteers}
                      onIncidentUpdated={handleIncidentUpdated}
                      onOpenResources={() => setActiveTab('resources')}
                    />
                  </> :
                  <EmergencyQueue
                    incidents={filteredIncidents}
                    allIncidents={incidents}
                    activeFilter={activeFilter}
                    onFilterChange={setActiveFilter}
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    selectedIncidentId={selectedIncidentId}
                    onSelectIncident={handleSelectIncident}
                    onRefresh={loadIncidents}
                    onLoadMore={loadMoreIncidents}
                    hasMore={typeof totalIncidents === 'number' && incidents.length < totalIncidents}
                    loadingMore={incidentsLoadingMore}
                    loading={incidentsLoading}
                    error={incidentsError}
                    onInviteVolunteers={() => setActiveTab('volunteers')}
                    onOpenDemo={() => setDemoPanelOpen(true)}
                    demoMode={Boolean(user?.isSimulated || user?.email?.endsWith('@reliefdesk.demo'))}
                  />
                  }
                </div>
              </div>
              <section className="rd-activity-feed" aria-label="Live activity feed" aria-live="polite">
                <header><div><span className="rd-micro-label">FIELD UPDATES</span><h2>Live activity</h2></div><button type="button" onClick={() => setActiveTab('activity')}>All activity →</button></header>
                {activityFeed.length ? <div className="rd-feed-items">{activityFeed.map((entry) => <button key={entry.id} type="button" onClick={() => entry.incidentId && handleSelectIncident(entry.incidentId)} className="rd-feed-entry"><span className="rd-feed-mark" /><span>{entry.text}</span><time>{formatRelativeTime(entry.time)}</time>{entry.demo && <b>DEMO</b>}</button>)}</div> : <p className="rd-feed-empty">No recent updates yet. Notifications and audit events will appear here.</p>}
              </section>
            </>
          )}

          {activeTab === 'volunteers' && (
            <VolunteersPage
              incidents={incidents}
              selectedIncidentId={selectedIncidentId}
              activeOrgId={activeOrgId}
              onAssignmentChanged={handleIncidentUpdated}
            />
          )}

          {activeTab === 'resources' && (
            <ResourcesPage
              incidents={incidents}
              selectedIncidentId={selectedIncidentId}
              onIncidentUpdated={handleIncidentUpdated}
            />
          )}

          {activeTab === 'activity' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <NotificationPanel
                notifications={notifications}
                unreadCount={unreadCount}
                loading={notificationsLoading}
                unreadOnly={unreadOnly}
                onToggleUnreadOnly={() => setUnreadOnly((prev) => !prev)}
                onMarkRead={handleMarkRead}
                onMarkAllRead={handleMarkAllRead}
                onSelectEntity={handleSelectIncident}
              />

              <ActivityLog
                logs={auditLogs}
                loading={auditLoading}
                entityFilter={auditEntityFilter}
                onEntityFilterChange={setAuditEntityFilter}
              />
            </div>
          )}
        </div>
      </main>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile navigation"
        className={`sm:hidden fixed bottom-0 inset-x-0 z-40 bg-[#111111] border-t border-white/10 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-4 gap-1 ${activeTab === 'overview' ? 'hidden' : ''}`}
      >
        {COORDINATOR_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium transition cursor-pointer ${
                active ? 'text-[#FF8589]' : 'text-[#8E8E8E]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span className="truncate max-w-full px-1">
                {item.id === 'activity' ? 'Activity' : item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Mobile / Tablet Incident Details Drawer (< 1024px) */}
      {mobileDetailsOpen && (selectedIncidentId || detailsLoading) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Incident details drawer"
          className="lg:hidden fixed inset-0 z-50 bg-black/65 flex justify-end"
          onClick={() => setMobileDetailsOpen(false)}
        >
          <div
            className="w-full max-w-lg h-full bg-[#D3D3D3] overflow-y-auto p-3 sm:p-4"
            onClick={(event) => event.stopPropagation()}
          >
            <IncidentDetails
              incident={selectedIncidentDetails}
              loading={detailsLoading}
              error={detailsError}
              allIncidents={incidents}
              knownVolunteers={knownVolunteers}
              onIncidentUpdated={handleIncidentUpdated}
              onClose={() => {
                setMobileDetailsOpen(false);
                setSelectedIncidentId(null);
                setSelectedIncidentDetails(null);
              }}
              onOpenResources={() => {
                setMobileDetailsOpen(false);
                setActiveTab('resources');
              }}
            />
          </div>
        </div>
      )}

      <DemoControlPanel
        open={demoPanelOpen}
        activeOrgId={activeOrgId}
        liveEvents={demoEvents}
        onClose={() => setDemoPanelOpen(false)}
        onDemoSessionActivated={(demoUser, demoOrgId) => {
          setUser(demoUser);
          if (demoOrgId) setActiveOrgId(demoOrgId);
          setSelectedIncidentId(null);
          setSelectedIncidentDetails(null);
        }}
        onAfterReset={() => {
          setDemoEvents([]);
          setSelectedIncidentId(null);
          setSelectedIncidentDetails(null);
          loadIncidents();
        }}
      />

      {/* Coordinator Settings Dialog */}
      {settingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Coordinator settings"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-4"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-[26px] bg-[#171717] p-5 text-white shadow-xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <h2 className="text-base font-semibold">Coordinator Session</h2>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
                className="w-8 h-8 rounded-full bg-[#202020] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs space-y-2 text-[#C8C8C8]">
              <p>
                <span className="text-[#777777]">Signed in as: </span>
                <span className="text-white">{user.name}</span> ({user.email})
              </p>
              <p>
                <span className="text-[#777777]">Role: </span>
                <span className="capitalize text-white">{user.role}</span>
              </p>
              <p>
                <span className="text-[#777777]">Active Org ID: </span>
                <span className="font-mono text-white">{activeOrgId || 'None'}</span>
              </p>
              <p>
                <span className="text-[#777777]">Socket.IO: </span>
                <span className="capitalize text-white">{socketStatus}</span>
              </p>
            </div>
            <div className="pt-2 flex flex-wrap gap-2">
              {onSwitchToVictim && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    handleSwitchToVictim();
                  }}
                  className="flex-1 rounded-full bg-[#202020] py-2.5 text-xs font-medium text-white hover:bg-[#2a2a2a] cursor-pointer"
                >
                  Open Victim Interface
                </button>
              )}
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                className="flex-1 rounded-full bg-[#FF8589] py-2.5 text-xs font-semibold text-[#171717] hover:bg-[#ff7277] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CoordinatorDashboard;
