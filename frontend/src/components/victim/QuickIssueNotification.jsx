import React from 'react';
import { Check, MapPin, X } from 'lucide-react';

const QuickIssueNotification = ({ issue, locationText, onAccept, onReject }) => {
  if (!issue) return null;

  const Icon = issue.icon;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="quick-issue-confirm-title"
      aria-describedby="quick-issue-confirm-desc"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onClick={onReject}
    >
      <div
        className="w-full max-w-sm rounded-[26px] bg-[#181818] p-5 text-white shadow-xl border border-white/10"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-full bg-[#242424] text-[#FF8589] flex items-center justify-center shrink-0">
              <Icon className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#8E8E8E] font-medium">
                Confirm Alert
              </p>
              <h2 id="quick-issue-confirm-title" className="text-base font-medium text-white">
                Sending help for {issue.label}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onReject}
            aria-label="Close notification"
            className="w-8 h-8 rounded-full bg-[#242424] text-[#C8C8C8] flex items-center justify-center hover:bg-[#2f2f2f] hover:text-white transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p
          id="quick-issue-confirm-desc"
          className="mt-3 text-xs sm:text-sm text-[#C8C8C8] leading-relaxed"
        >
          Do you want to send a <span className="text-white font-medium">{issue.label}</span> help
          request using your current location?
        </p>

        <div className="mt-3 rounded-2xl bg-[#222222] px-3.5 py-2.5 flex items-start gap-2.5">
          <MapPin
            className="w-4 h-4 text-[#FF8589] shrink-0 mt-0.5"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <span className="text-xs text-[#E2E2E2] leading-snug">{locationText}</span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onReject}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#242424] py-2.5 text-sm font-medium text-[#D4D4D4] hover:bg-[#2f2f2f] hover:text-white active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
            Reject
          </button>

          <button
            type="button"
            onClick={onAccept}
            className="inline-flex items-center justify-center gap-1.5 rounded-full bg-[#FF8589] py-2.5 text-sm font-medium text-white hover:bg-[#ff7277] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <Check className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
            Accept
          </button>
        </div>
      </div>
    </div>
  );
};

export default QuickIssueNotification;
