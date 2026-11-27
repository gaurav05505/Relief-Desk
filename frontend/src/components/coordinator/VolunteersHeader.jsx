import React from 'react';
import { RefreshCw, UserPlus } from 'lucide-react';

const VolunteersHeader = ({
  activeOrgId,
  loading = false,
  onRefresh,
  onOpenInvite,
}) => {
  return (
    <header className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h2 className="text-lg sm:text-xl font-semibold text-[#202020] tracking-tight truncate">
            Volunteers
          </h2>
          {activeOrgId && (
            <span className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[10.5px] font-medium text-[#C8C8C8] shrink-0">
              ORG-{String(activeOrgId).slice(-6).toUpperCase()}
            </span>
          )}
        </div>
        <p className="text-xs text-[#666666] mt-0.5 truncate">
          Mobile field roster, availability, and incident dispatch
        </p>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh volunteers"
          className="w-11 h-11 rounded-full bg-[#171717] text-white flex items-center justify-center hover:bg-[#202020] active:scale-95 disabled:opacity-60 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>

        <button
          type="button"
          onClick={onOpenInvite}
          className="h-11 rounded-full bg-[#FF8589] px-4 text-xs font-semibold text-[#171717] inline-flex items-center gap-1.5 hover:bg-[#ff7277] active:scale-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#171717]"
        >
          <UserPlus className="w-4 h-4" strokeWidth={2.2} />
          <span>Invite</span>
        </button>
      </div>
    </header>
  );
};

export default VolunteersHeader;
