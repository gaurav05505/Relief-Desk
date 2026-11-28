import React from 'react';
import { Bell, X } from 'lucide-react';
import { COORDINATOR_NAV_ITEMS } from './coordinatorUtils';

const DashboardNavigation = ({
  activeTab,
  onSelectTab,
  unreadCount = 0,
  mobileOpen = false,
  onCloseMobile,
  onSwitchToVictim,
  user,
}) => {
  return (
    <>
      {/* Desktop & Tablet horizontal dark sub-navigation aligned with main container */}
      <nav
        aria-label="Coordinator sections"
        className="rd-command-nav hidden sm:block"
      >
        <div className="rd-command-nav-inner" role="tablist" aria-label="Coordinator workspace tabs" onKeyDown={(event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const tabs = [...event.currentTarget.querySelectorAll('[role="tab"]')];
          const index = tabs.indexOf(document.activeElement);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
          tabs[next]?.focus();
        }}>
          {COORDINATOR_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                role="tab"
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                className={`rd-command-tab ${active ? 'is-active' : ''}`}
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={2.1} aria-hidden="true" />
                <span>{item.label}</span>
                {item.id === 'activity' && unreadCount > 0 && (
                  <span
                    className="rd-tab-count"
                  >
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile accessible navigation drawer */}
      {mobileOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Navigation drawer"
          className="fixed inset-0 z-50 lg:hidden flex bg-black/60"
          onClick={onCloseMobile}
        >
          <div
            className="w-72 max-w-[82vw] h-full bg-[#171717] text-white p-5 flex flex-col justify-between shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-white/10">
                <div>
                  <p className="text-sm font-semibold">Relief Desk</p>
                  <p className="text-[11px] text-[#8E8E8E]">
                    {user?.name || 'Coordinator'} ({user?.role || 'coordinator'})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onCloseMobile}
                  aria-label="Close navigation menu"
                  className="w-8 h-8 rounded-full bg-[#202020] text-white flex items-center justify-center hover:bg-[#2a2a2a] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                {COORDINATOR_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.id);
                        onCloseMobile?.();
                      }}
                      className={`w-full flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-sm font-medium transition cursor-pointer ${
                        active
                          ? 'bg-[#FF8589] text-[#171717]'
                          : 'bg-[#202020] text-[#E0E0E0] hover:bg-[#282828]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                        {item.label}
                      </span>
                      {item.id === 'activity' && unreadCount > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                          <Bell className="w-3 h-3" />
                          {unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {onSwitchToVictim && (
              <button
                type="button"
                onClick={() => {
                  onCloseMobile?.();
                  onSwitchToVictim();
                }}
                className="w-full rounded-full bg-[#202020] py-2.5 text-xs font-medium text-[#C8C8C8] hover:bg-[#2a2a2a] hover:text-white transition cursor-pointer"
              >
                Switch to Victim Interface
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export default DashboardNavigation;
