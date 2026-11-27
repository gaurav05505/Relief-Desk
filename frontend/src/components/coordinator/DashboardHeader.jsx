import React from 'react';
import {
  Bell,
  LogOut,
  Menu,
  Radio,
  Settings,
  ShieldAlert,
} from 'lucide-react';

const DashboardHeader = ({
  user,
  activeOrgId,
  onSelectOrg,
  unreadCount = 0,
  socketStatus = 'disconnected',
  onOpenNotifications,
  onOpenSettings,
  onOpenMobileMenu,
  onLogout,
  onSwitchToVictim,
}) => {
  const orgIds = Array.isArray(user?.orgIds) ? user.orgIds : [];

  return (
    <header className="w-full bg-[#111111] text-white shrink-0">
      <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between md:grid md:grid-cols-[1fr_auto_1fr] gap-4">
        {/* Left: Mobile drawer button + Relief Desk brand */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden w-9 h-9 rounded-full bg-[#1C1C1C] text-white flex items-center justify-center hover:bg-[#262626] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <Menu className="w-[18px] h-[18px]" strokeWidth={1.9} />
          </button>

          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-full bg-[#1C1C1C] text-[#FF8589] flex items-center justify-center shrink-0">
              <ShieldAlert className="w-[18px] h-[18px]" strokeWidth={2} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm sm:text-[15px] font-medium tracking-tight text-white truncate">
                  Relief Desk
                </span>
                <span
                  title={`Realtime socket: ${socketStatus}`}
                  className={`hidden sm:inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    socketStatus === 'connected'
                      ? 'bg-[#202020] text-[#FF8589]'
                      : 'bg-[#1C1C1C] text-[#777777]'
                  }`}
                >
                  <Radio className="w-2.5 h-2.5" aria-hidden="true" />
                  {socketStatus === 'connected' ? 'Live' : 'Offline'}
                </span>
              </div>
              <p className="text-[11px] text-[#8E8E8E] truncate">
                Coordinator Operations
              </p>
            </div>
          </div>
        </div>

        {/* Center: Organization selector / badge */}
        <div className="hidden md:flex items-center justify-self-center gap-2 h-8 bg-[#1A1A1A] rounded-full px-3.5 border border-white/[0.06]">
          <span className="text-[11px] text-[#777777]">Org</span>
          {orgIds.length > 1 ? (
            <select
              aria-label="Select active organization"
              value={activeOrgId || ''}
              onChange={(event) => onSelectOrg?.(event.target.value)}
              className="bg-transparent text-xs font-medium text-white focus:outline-none cursor-pointer"
            >
              {orgIds.map((orgId) => (
                <option key={orgId} value={orgId} className="bg-[#171717] text-white">
                  {String(orgId).slice(-6).toUpperCase()}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-medium text-white">
              {activeOrgId ? `ORG-${String(activeOrgId).slice(-6).toUpperCase()}` : 'Organization'}
            </span>
          )}
        </div>

        {/* Right: Coordinator profile, notifications, settings, logout */}
        <div className="flex items-center justify-end gap-2.5">
          {onSwitchToVictim && (
            <button
              type="button"
              onClick={onSwitchToVictim}
              className="hidden sm:inline-flex items-center h-9 rounded-full bg-[#1C1C1C] px-3.5 text-xs font-medium text-[#C8C8C8] hover:bg-[#262626] hover:text-white transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
            >
              Victim View
            </button>
          )}

          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label={`Notifications (${unreadCount} unread)`}
            className="relative w-9 h-9 rounded-full bg-[#1C1C1C] text-white flex items-center justify-center hover:bg-[#262626] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <Bell className="w-[17px] h-[17px]" strokeWidth={1.9} />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[#FF8589] text-[#171717] text-[10px] font-semibold flex items-center justify-center">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open coordinator settings"
            className="w-9 h-9 rounded-full bg-[#1C1C1C] text-white flex items-center justify-center hover:bg-[#262626] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <Settings className="w-[17px] h-[17px]" strokeWidth={1.9} />
          </button>

          <div
            aria-hidden="true"
            className="hidden sm:block h-5 w-px bg-white/10 mx-0.5"
          />

          <div className="hidden sm:flex items-center gap-3">
            <div className="text-right leading-tight">
              <p className="text-xs font-medium text-white max-w-[130px] truncate">
                {user?.name || 'Coordinator'}
              </p>
              <p className="text-[10px] text-[#8E8E8E] capitalize mt-0.5">
                {user?.role || 'coordinator'}
              </p>
            </div>

            <button
              type="button"
              onClick={onLogout}
              aria-label="Sign out"
              title="Sign out"
              className="w-9 h-9 rounded-full bg-[#1C1C1C] text-[#FF8589] flex items-center justify-center hover:bg-[#262626] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
            >
              <LogOut className="w-[17px] h-[17px]" strokeWidth={1.9} />
            </button>
          </div>

          <button
            type="button"
            onClick={onLogout}
            aria-label="Sign out"
            title="Sign out"
            className="sm:hidden w-9 h-9 rounded-full bg-[#1C1C1C] text-[#FF8589] flex items-center justify-center hover:bg-[#262626] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <LogOut className="w-[17px] h-[17px]" strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </header>
  );
};

export default DashboardHeader;
