import React from 'react';
import { Bell, ChevronDown, LogOut, Menu, Radio, Settings, ShieldAlert } from 'lucide-react';

const DashboardHeader = ({
  user,
  activeOrgId,
  onSelectOrg,
  unreadCount = 0,
  socketStatus = 'disconnected',
  onOpenNotifications,
  onOpenSettings,
  onOpenDemo,
  onOpenMobileMenu,
  onLogout,
  onSwitchToVictim,
}) => {
  const orgIds = Array.isArray(user?.orgIds) ? user.orgIds : [];
  const orgLabel = activeOrgId ? `ORG-${String(activeOrgId).slice(-6).toUpperCase()}` : 'ORG NOT SET';
  const connectionLabel = socketStatus === 'connected'
    ? 'LIVE'
    : socketStatus === 'error'
      ? 'RECONNECTING…'
      : 'OFFLINE';

  return (
    <header className="rd-command-header">
      <div className="rd-command-header-inner">
        <div className="rd-command-brand">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="rd-icon-button lg:hidden"
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={1.9} />
          </button>

          <span className="rd-shield-mark"><ShieldAlert aria-hidden="true" /></span>
          <div className="rd-brand-copy">
            <strong>RELIEF DESK</strong>
            <span>OPERATIONS COMMAND</span>
          </div>
        </div>

        <div className="rd-org-chip">
          <span className="rd-mono">{orgLabel}</span>
          {orgIds.length > 1 ? (
            <select
              aria-label="Select active organization"
              value={activeOrgId || ''}
              onChange={(event) => onSelectOrg?.(event.target.value)}
              className="rd-org-select"
            >
              {orgIds.map((orgId) => (
                <option key={orgId} value={orgId}>
                  {String(orgId).slice(-6).toUpperCase()}
                </option>
              ))}
            </select>
          ) : (
            <span className="sr-only">Organization {orgLabel}</span>
          )}
        </div>

        <div className="rd-command-tools">
          <span className={`rd-live-state ${socketStatus === 'connected' ? 'is-live' : ''}`} title={`Realtime connection: ${socketStatus}`}>
            <Radio size={13} aria-hidden="true" /> {connectionLabel}
          </span>
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label={`Notifications (${unreadCount} unread)`}
            className="rd-icon-button relative"
          >
            <Bell className="w-[17px] h-[17px]" strokeWidth={1.9} />
            {unreadCount > 0 && (
              <span className="rd-unread-badge">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          <details className="rd-profile-menu">
            <summary className="rd-profile-trigger" aria-label="Open profile menu">
              <span className="rd-profile-initial">{(user?.name || 'C').slice(0, 1).toUpperCase()}</span>
              <span className="rd-profile-name">{user?.name || 'Coordinator'}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </summary>
            <div className="rd-profile-popover">
              <p>{user?.name || 'Coordinator'}</p>
              <span>{user?.role || 'coordinator'}</span>
              <button type="button" onClick={onOpenSettings}><Settings size={15} /> Settings</button>
              {onOpenDemo && <button type="button" onClick={onOpenDemo}>Demo controls</button>}
              {onSwitchToVictim && <button type="button" onClick={onSwitchToVictim}>Victim View</button>}
              <button type="button" onClick={onLogout}><LogOut size={15} /> Sign out</button>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
};

export default DashboardHeader;
