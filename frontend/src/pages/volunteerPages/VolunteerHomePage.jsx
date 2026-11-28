import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ClipboardList,
  Home,
  Loader2,
  RefreshCw,
  Settings,
  User,
  X,
} from 'lucide-react';
import {
  completeVolunteerAssignment,
  connectVolunteerSocket,
  fetchVolunteerProfile,
  getMyVolunteerAssignments,
  getVolunteerToken,
  getVolunteerUnreadCount,
  listVolunteerNotifications,
  logoutVolunteer,
  markAllVolunteerNotificationsRead,
  markVolunteerNotificationRead,
  reportVolunteerResourceFulfillment,
  respondToVolunteerAssignment,
  startVolunteerAssignment,
  updateVolunteerAvailability,
} from '../../services/volunteerApi';
import VolunteerAuthView from '../../components/volunteer/VolunteerAuthView';
import VolunteerMapCard from '../../components/volunteer/VolunteerMapCard';
import VolunteerGearSummary from '../../components/volunteer/VolunteerGearSummary';
import VolunteerAssignmentCard from '../../components/volunteer/VolunteerAssignmentCard';
import VolunteerProfileEditor from '../../components/volunteer/VolunteerProfileEditor';
import { formatRelativeTime } from '../../components/coordinator/coordinatorUtils';
import { useLiveLocation } from '../../hooks/useLiveLocation';

const TAB_ROUTES = {
  dashboard: '/volunteer/dashboard',
  assignments: '/volunteer/assignments',
  notifications: '/volunteer/notifications',
  profile: '/volunteer/profile',
};

const ASSIGNMENT_FILTERS = [
  'all',
  'pending',
  'accepted',
  'in_progress',
  'completed',
  'rejected',
  'cancelled',
];

const resolveTabFromPath = (pathname = '') => {
  if (pathname.startsWith('/volunteer/assignments')) return 'assignments';
  if (pathname.startsWith('/volunteer/notifications')) return 'notifications';
  if (pathname.startsWith('/volunteer/profile')) return 'profile';
  return 'dashboard';
};

const VolunteerHomePage = ({
  pathname = '/volunteer/dashboard',
  onNavigate,
  onSwitchToVictim,
}) => {
  const [authChecking, setAuthChecking] = useState(true);
  const [volunteer, setVolunteer] = useState(null);

  const [assignments, setAssignments] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [loading, setLoading] = useState(false);
  const [availBusy, setAvailBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveSocket, setLiveSocket] = useState(null);
  const assignmentsRef = useRef(assignments);

  useEffect(() => {
    assignmentsRef.current = assignments;
  }, [assignments]);

  const activeTab = resolveTabFromPath(pathname);
  const authMode = pathname.startsWith('/volunteer/register') ? 'register' : 'login';

  const switchTab = (tab) => {
    const nextPath = TAB_ROUTES[tab] || '/volunteer/dashboard';
    onNavigate?.(nextPath);
  };

  useEffect(() => {
    let mounted = true;
    const checkAuth = async () => {
      const token = getVolunteerToken();
      if (!token) {
        if (mounted) setAuthChecking(false);
        return;
      }
      try {
        const res = await fetchVolunteerProfile();
        if (!mounted) return;
        if (res?.volunteer) {
          setVolunteer(res.volunteer);
        } else {
          logoutVolunteer();
        }
      } catch {
        if (mounted) logoutVolunteer();
      } finally {
        if (mounted) setAuthChecking(false);
      }
    };
    checkAuth();
    return () => {
      mounted = false;
    };
  }, []);

  const loadVolunteerData = useCallback(async () => {
    if (!getVolunteerToken()) return;
    setLoading(true);
    setError('');
    try {
      const [profileRes, assignRes, notifRes, unreadRes] = await Promise.all([
        fetchVolunteerProfile(),
        getMyVolunteerAssignments(),
        listVolunteerNotifications({ limit: 30 }),
        getVolunteerUnreadCount(),
      ]);
      if (profileRes?.volunteer) setVolunteer(profileRes.volunteer);
      setAssignments(assignRes?.data || []);
      setNotifications(notifRes?.data || []);
      if (typeof unreadRes?.data?.unreadCount === 'number') {
        setUnreadCount(unreadRes.data.unreadCount);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load volunteer data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!volunteer?.id) return undefined;
    let cancelled = false;
    const sync = async () => {
      await Promise.resolve();
      if (!cancelled) await loadVolunteerData();
    };
    sync();

    const socket = connectVolunteerSocket({
      onUnreadCount: setUnreadCount,
      onVolunteerLocationUpdated: (payload) => {
        if (!payload?.location || !payload?.volunteerId) return;
        setVolunteer((prev) => {
          if (!prev || String(prev.id || prev._id) !== String(payload.volunteerId)) {
            return prev;
          }
          return {
            ...prev,
            location: payload.location,
            locationUpdatedAt: payload.locationUpdatedAt || prev.locationUpdatedAt,
            availability: payload.availability || prev.availability,
            simulatedRouteLatLngs:
              payload.simulated && Array.isArray(payload.routeCoordinates)
                ? payload.routeCoordinates
                    .filter((coords) => Array.isArray(coords) && coords.length === 2)
                    .map(([lon, lat]) => [lat, lon])
                : null,
          };
        });
        if (payload.activeAssignmentId) {
          const knownAssignment = assignmentsRef.current.some(
            (item) => String(item._id) === String(payload.activeAssignmentId),
          );
          if (knownAssignment) {
            setAssignments((prev) =>
              prev.map((item) =>
                String(item._id) === String(payload.activeAssignmentId)
                  ? { ...item, status: 'in_progress' }
                  : item,
              ),
            );
          } else {
            loadVolunteerData();
          }
        }
      },
      onNewNotification: (notif) => {
        setNotifications((prev) =>
          prev.some((n) => n._id === notif._id) ? prev : [notif, ...prev],
        );
        loadVolunteerData();
      },
    });

    Promise.resolve().then(() => {
      if (!cancelled) setLiveSocket(socket || null);
    });

    return () => {
      cancelled = true;
      setLiveSocket(null);
      socket?.disconnect();
    };
  }, [volunteer?.id, loadVolunteerData]);

  const handleLocationSynced = useCallback((updatedLocation, locationUpdatedAt) => {
    if (!updatedLocation) return;
    setVolunteer((prev) =>
      prev
        ? {
            ...prev,
            location: updatedLocation,
            locationUpdatedAt: locationUpdatedAt || prev.locationUpdatedAt,
          }
        : prev,
    );
  }, []);

  const { liveCoordinates } = useLiveLocation({
    socket: liveSocket,
    enabled: Boolean(
      volunteer?.id &&
      !volunteer?.isSimulated &&
      volunteer?.availability !== 'offline',
    ),
    onLocationSynced: handleLocationSynced,
  });

  const handleAvailabilityChange = async (nextAvailability) => {
    if (!volunteer || availBusy || volunteer.availability === nextAvailability) {
      return;
    }
    setAvailBusy(true);
    setError('');
    setFeedback('');
    try {
      const res = await updateVolunteerAvailability(nextAvailability);
      if (res?.volunteer) setVolunteer(res.volunteer);
      setFeedback(`Status updated to ${nextAvailability}.`);
    } catch (err) {
      setError(err?.message || 'Unable to update availability.');
    } finally {
      setAvailBusy(false);
    }
  };

  const handleRespond = async (assignmentId, action, rejectionReason) => {
    setBusyId(assignmentId);
    setError('');
    setFeedback('');
    try {
      await respondToVolunteerAssignment(assignmentId, {
        action,
        rejectionReason,
      });
      setFeedback(
        action === 'accept'
          ? 'Help request accepted! Assignment moved to Active Rescue.'
          : 'Help request rejected and coordinator notified.',
      );
      await loadVolunteerData();
    } catch (err) {
      setError(err?.message || 'Unable to respond to assignment.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStart = async (assignmentId) => {
    setBusyId(assignmentId);
    setError('');
    setFeedback('');
    try {
      await startVolunteerAssignment(assignmentId);
      setFeedback('Rescue marked On the Way / In Progress.');
      await loadVolunteerData();
    } catch (err) {
      setError(err?.message || 'Unable to start rescue.');
    } finally {
      setBusyId(null);
    }
  };

  const handleComplete = async (assignmentId, payload) => {
    setBusyId(assignmentId);
    setError('');
    setFeedback('');
    try {
      await completeVolunteerAssignment(assignmentId, payload);
      setFeedback('Rescue completed and recorded.');
      await loadVolunteerData();
    } catch (err) {
      setError(err?.message || 'Unable to complete rescue.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReportResource = async (incidentId, payload) => {
    setBusyId(payload.assignmentId || incidentId);
    setError('');
    setFeedback('');
    try {
      await reportVolunteerResourceFulfillment(incidentId, payload);
      setFeedback('Supplies reported (pending coordinator verification).');
      await loadVolunteerData();
      return true;
    } catch (err) {
      setError(err?.message || 'Unable to report supplies.');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const handleMarkNotifRead = async (id) => {
    try {
      const res = await markVolunteerNotificationRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)),
      );
      if (typeof res?.unreadCount === 'number') setUnreadCount(res.unreadCount);
    } catch {
      // Ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllVolunteerNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // Ignore
    }
  };

  const handleLogout = () => {
    logoutVolunteer();
    setVolunteer(null);
    setAssignments([]);
    onNavigate?.('/volunteer/login');
  };

  const { pendingAssignments, activeAssignments, filteredAssignments, completedCount } =
    useMemo(() => {
      const pending = [];
      const active = [];
      let completed = 0;

      for (const asg of assignments) {
        if (asg.status === 'pending') pending.push(asg);
        else if (['accepted', 'in_progress'].includes(asg.status)) active.push(asg);
        if (asg.status === 'completed') completed += 1;
      }

      const filtered =
        statusFilter === 'all'
          ? assignments
          : assignments.filter((a) => a.status === statusFilter);

      return {
        pendingAssignments: pending,
        activeAssignments: active,
        filteredAssignments: filtered,
        completedCount: completed,
      };
    }, [assignments, statusFilter]);

  const acceptedMapAssignment = activeAssignments[0] || null;

  if (authChecking) {
    return (
      <div className="min-h-dvh w-full bg-[#111111] text-white flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#FF8589]" />
        Loading Relief Desk Volunteer Portal...
      </div>
    );
  }

  if (!volunteer) {
    return (
      <VolunteerAuthView
        initialMode={authMode}
        onNavigateMode={(nextMode) =>
          onNavigate?.(
            nextMode === 'register' ? '/volunteer/register' : '/volunteer/login',
          )
        }
        onAuthenticated={(res) => {
          if (res?.volunteer) {
            setVolunteer(res.volunteer);
            onNavigate?.('/volunteer/dashboard');
          }
        }}
        onBackToVictim={onSwitchToVictim}
      />
    );
  }

  return (
    <div className="min-h-dvh w-full bg-[#111111] text-[#202020] overflow-x-hidden">
      <div className="mx-auto w-full sm:max-w-[460px] md:max-w-[540px] lg:max-w-[960px] min-h-dvh flex flex-col">
        {/* Compact Dark Header */}
        <header className="w-full bg-[#111111] text-white shrink-0">
          <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3.5 sm:px-5">
            <button
              type="button"
              onClick={() => switchTab('profile')}
              aria-label="Open volunteer profile"
              className="w-9 h-9 rounded-full bg-[#1C1C1C] text-white/90 flex items-center justify-center hover:bg-[#262626] transition cursor-pointer"
            >
              <Settings className="w-[18px] h-[18px]" strokeWidth={1.8} />
            </button>

            <h1 className="text-[15px] sm:text-base font-medium text-white text-center tracking-tight truncate">
              {volunteer.organization?.name || 'Organization'}
            </h1>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadVolunteerData}
                disabled={loading}
                aria-label="Refresh volunteer data"
                className="w-9 h-9 rounded-full bg-[#1C1C1C] text-white/90 flex items-center justify-center hover:bg-[#262626] cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => switchTab('notifications')}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="relative w-9 h-9 rounded-full bg-[#1C1C1C] text-white/90 flex items-center justify-center hover:bg-[#262626] cursor-pointer"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#FF8589] text-[#171717] text-[10px] font-semibold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* Desktop/Tablet inline tabs */}
          <nav
            aria-label="Volunteer portal sections"
            className="hidden sm:flex items-center justify-center gap-2 pb-3 px-4"
          >
            {[
              { id: 'dashboard', label: 'Dashboard' },
              { id: 'assignments', label: `Assignments (${assignments.length})` },
              { id: 'notifications', label: 'Notifications' },
              { id: 'profile', label: 'Profile & Capabilities' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => switchTab(tab.id)}
                className={`h-8 rounded-full px-3.5 text-xs font-medium transition cursor-pointer ${
                  activeTab === tab.id
                    ? 'bg-[#FF8589] text-[#171717]'
                    : 'bg-[#1C1C1C] text-[#C8C8C8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </header>

        {/* Main #D3D3D3 Sheet */}
        <main className="flex-1 bg-[#D3D3D3] rounded-t-[32px] px-3.5 sm:px-5 pt-3.5 pb-[max(5rem,env(safe-area-inset-bottom))] sm:pb-8 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-2xl bg-[#171717] border border-[#FF8589]/50 px-4 py-2.5 text-xs text-[#FF8589]"
            >
              {error}
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className="rounded-2xl bg-[#171717] px-4 py-2.5 text-xs text-white flex items-center justify-between gap-2"
            >
              <span>{feedback}</span>
              <button
                type="button"
                onClick={() => setFeedback('')}
                className="text-[#8E8E8E] hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {activeTab === 'dashboard' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
              <div className="lg:col-span-6 space-y-4">
                <VolunteerMapCard
                  volunteer={volunteer}
                  activeAssignment={acceptedMapAssignment}
                  liveCoordinates={liveCoordinates}
                />

                {/* Backend-persisted Availability Switcher */}
                <section
                  aria-label="Availability status"
                  className="bg-[#171717] rounded-[22px] p-3.5 text-white shadow-sm flex items-center justify-between gap-2"
                >
                  <span className="text-xs font-medium text-[#C8C8C8] pl-1">
                    Availability
                  </span>
                  <div className="flex items-center gap-1.5">
                    {['available', 'busy', 'offline'].map((status) => {
                      const active = volunteer.availability === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          disabled={availBusy}
                          onClick={() => handleAvailabilityChange(status)}
                          className={`h-8 rounded-full px-3 text-xs font-medium capitalize transition cursor-pointer ${
                            active
                              ? 'bg-[#FF8589] text-[#171717]'
                              : 'bg-[#202020] text-[#C8C8C8] hover:text-white'
                          }`}
                        >
                          {status}
                        </button>
                      );
                    })}
                  </div>
                </section>

                <VolunteerGearSummary
                  volunteer={volunteer}
                  completedCount={completedCount}
                  onEditCapabilities={() => switchTab('profile')}
                />
              </div>

              <div className="lg:col-span-6 space-y-4">
                {/* Pending Incoming Assignments */}
                <section aria-label="Incoming assignments" className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-sm font-semibold text-[#202020]">
                      Incoming Help Requests
                    </h2>
                    <span className="text-xs text-[#555555]">
                      {pendingAssignments.length} pending
                    </span>
                  </div>

                  {pendingAssignments.length === 0 ? (
                    <div className="rounded-[22px] bg-[#171717] p-5 text-center text-xs text-[#8E8E8E]">
                      No pending help requests. When your coordinator assigns an
                      emergency, it will appear here with Accept and Reject actions.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {pendingAssignments.map((asg) => (
                        <VolunteerAssignmentCard
                          key={asg._id}
                          assignment={asg}
                          volunteerCoords={volunteer?.location?.coordinates}
                          busy={busyId === asg._id}
                          onAccept={(id) => handleRespond(id, 'accept')}
                          onReject={(id, reason) => handleRespond(id, 'reject', reason)}
                        />
                      ))}
                    </div>
                  )}
                </section>

                {/* Active Rescue */}
                {activeAssignments.length > 0 && (
                  <section aria-label="Active rescue" className="space-y-2.5">
                    <h2 className="text-sm font-semibold text-[#202020] px-1">
                      Active Rescue
                    </h2>
                    <div className="space-y-3">
                      {activeAssignments.map((asg) => (
                        <VolunteerAssignmentCard
                          key={asg._id}
                          assignment={asg}
                          volunteerCoords={volunteer?.location?.coordinates}
                          busy={busyId === asg._id}
                          onStart={handleStart}
                          onComplete={handleComplete}
                          onReportResource={handleReportResource}
                        />
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </div>
          )}

          {activeTab === 'assignments' && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {ASSIGNMENT_FILTERS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setStatusFilter(f)}
                    className={`shrink-0 h-9 rounded-full px-3.5 text-xs font-medium capitalize transition cursor-pointer ${
                      statusFilter === f
                        ? 'bg-[#FF8589] text-[#171717]'
                        : 'bg-[#171717] text-[#C8C8C8] hover:text-white'
                    }`}
                  >
                    {f.replace('_', ' ')}
                  </button>
                ))}
              </div>

              {filteredAssignments.length === 0 ? (
                <div className="rounded-[22px] bg-[#171717] p-6 text-center text-xs text-[#8E8E8E]">
                  No assignments found for this filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {filteredAssignments.map((asg) => (
                    <VolunteerAssignmentCard
                      key={asg._id}
                      assignment={asg}
                      volunteerCoords={volunteer?.location?.coordinates}
                      busy={busyId === asg._id}
                      onAccept={(id) => handleRespond(id, 'accept')}
                      onReject={(id, reason) => handleRespond(id, 'reject', reason)}
                      onStart={handleStart}
                      onComplete={handleComplete}
                      onReportResource={handleReportResource}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'notifications' && (
            <section className="bg-[#171717] rounded-[24px] p-4 sm:p-5 text-white space-y-4 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold">Notifications</h2>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={handleMarkAllRead}
                    className="inline-flex items-center gap-1 rounded-full bg-[#202020] px-3 py-1.5 text-xs text-[#FF8589] cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark all read
                  </button>
                )}
              </div>

              {notifications.length === 0 ? (
                <p className="py-4 text-center text-xs text-[#8E8E8E]">
                  No notifications yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {notifications.map((notif) => (
                    <div
                      key={notif._id}
                      className={`rounded-2xl p-3.5 text-xs ${
                        notif.isRead
                          ? 'bg-[#202020]/70 text-[#A8A8A8]'
                          : 'bg-[#202020] text-white border-l-2 border-[#FF8589]'
                      }`}
                    >
                      <div className="flex justify-between gap-2">
                        <p className="font-semibold">{notif.title}</p>
                        <span className="text-[10.5px] text-[#777777]">
                          {formatRelativeTime(notif.createdAt)}
                        </span>
                      </div>
                      <p className="text-[#C8C8C8] mt-1">{notif.message}</p>
                      <div className="mt-2 flex items-center gap-3">
                        {notif.entityType === 'Assignment' && (
                          <button
                            type="button"
                            onClick={() => switchTab('assignments')}
                            className="text-[11px] text-[#FF8589] hover:underline cursor-pointer"
                          >
                            View Assignment
                          </button>
                        )}
                        {!notif.isRead && (
                          <button
                            type="button"
                            onClick={() => handleMarkNotifRead(notif._id)}
                            className="text-[11px] text-[#C8C8C8] hover:text-white cursor-pointer"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'profile' && (
            <VolunteerProfileEditor
              volunteer={volunteer}
              onSaved={(updated) => setVolunteer(updated)}
              onLogout={handleLogout}
              onSwitchToVictim={onSwitchToVictim}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Volunteer mobile navigation"
        className="sm:hidden fixed bottom-0 inset-x-0 z-40 bg-[#111111] border-t border-white/10 px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] grid grid-cols-4 gap-1"
      >
        {[
          { id: 'dashboard', label: 'Home', icon: Home },
          { id: 'assignments', label: 'Tasks', icon: ClipboardList },
          { id: 'notifications', label: 'Alerts', icon: Bell },
          { id: 'profile', label: 'Profile', icon: User },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl text-[10px] font-medium transition cursor-pointer ${
                active ? 'text-[#FF8589]' : 'text-[#8E8E8E]'
              }`}
            >
              <Icon className="w-4 h-4" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default VolunteerHomePage;
