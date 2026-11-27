import React from 'react';
import { Bell, CheckCheck, Loader2 } from 'lucide-react';
import { formatRelativeTime } from './coordinatorUtils';

const NotificationPanel = ({
  notifications = [],
  unreadCount = 0,
  loading = false,
  unreadOnly = false,
  onToggleUnreadOnly,
  onMarkRead,
  onMarkAllRead,
  onSelectEntity,
}) => {
  const visible = unreadOnly
    ? notifications.filter((n) => !n.isRead)
    : notifications;

  return (
    <section
      aria-label="Notifications"
      className="bg-[#171717] rounded-[24px] p-4 sm:p-5 text-white shadow-sm space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-[#FF8589]" />
          <h2 className="text-sm sm:text-base font-semibold">Notifications</h2>
          {unreadCount > 0 && (
            <span className="rounded-full bg-[#FF8589] px-2 py-0.5 text-[10.5px] font-semibold text-[#171717]">
              {unreadCount} unread
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleUnreadOnly}
            className={`rounded-full px-3 py-1 text-xs font-medium transition cursor-pointer ${
              unreadOnly
                ? 'bg-[#FF8589] text-[#171717]'
                : 'bg-[#202020] text-[#C8C8C8] hover:text-white'
            }`}
          >
            Unread only
          </button>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 rounded-full bg-[#202020] px-3 py-1 text-xs font-medium text-white hover:bg-[#2a2a2a] cursor-pointer"
            >
              <CheckCheck className="w-3.5 h-3.5 text-[#FF8589]" />
              Mark all read
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#8E8E8E]">
          <Loader2 className="w-4 h-4 animate-spin text-[#FF8589]" />
          Loading notifications...
        </div>
      ) : visible.length === 0 ? (
        <p className="py-4 text-center text-xs text-[#8E8E8E]">
          No notifications to display.
        </p>
      ) : (
        <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
          {visible.map((notif) => (
            <div
              key={notif._id}
              className={`rounded-2xl p-3.5 transition ${
                notif.isRead
                  ? 'bg-[#202020]/70 text-[#A8A8A8]'
                  : 'bg-[#202020] text-white border-l-2 border-[#FF8589]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{notif.title}</p>
                  <p className="text-xs text-[#C8C8C8] mt-1 leading-snug">
                    {notif.message}
                  </p>
                </div>
                <span className="text-[10.5px] text-[#777777] shrink-0">
                  {formatRelativeTime(notif.createdAt)}
                </span>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                <span className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[#8E8E8E] capitalize">
                  {notif.priority}
                </span>
                <div className="flex items-center gap-2">
                  {notif.entityType === 'Incident' && notif.entityId && onSelectEntity && (
                    <button
                      type="button"
                      onClick={() => onSelectEntity(notif.entityId)}
                      className="text-[#FF8589] hover:underline cursor-pointer"
                    >
                      Open Incident
                    </button>
                  )}
                  {!notif.isRead && (
                    <button
                      type="button"
                      onClick={() => onMarkRead?.(notif._id)}
                      className="text-[#C8C8C8] hover:text-white cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default NotificationPanel;
