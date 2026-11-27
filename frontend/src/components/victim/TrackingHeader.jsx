import React from 'react';
import { ArrowLeft, Settings } from 'lucide-react';

const TrackingHeader = ({
  title = 'Organization',
  onBack,
  onSettingsClick,
  requestId,
}) => {
  return (
    <header className="w-full bg-[#111111] text-white shrink-0">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3 sm:px-5">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back to emergency home"
          className="w-9 h-9 rounded-full bg-[#1C1C1C] text-white/90 flex items-center justify-center hover:bg-[#262626] active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] cursor-pointer"
        >
          <ArrowLeft className="w-[18px] h-[18px]" strokeWidth={1.9} />
        </button>

        <div className="text-center min-w-0">
          <h1 className="text-[15px] sm:text-base font-medium text-white tracking-tight truncate">
            {title}
          </h1>
          {requestId && (
            <p className="text-[10px] text-[#8E8E8E] tracking-wide truncate">{requestId}</p>
          )}
        </div>

        {onSettingsClick ? (
          <button
            type="button"
            onClick={onSettingsClick}
            aria-label="Open settings"
            className="w-9 h-9 rounded-full bg-[#1C1C1C] text-white/90 flex items-center justify-center hover:bg-[#262626] active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] cursor-pointer"
          >
            <Settings className="w-[17px] h-[17px]" strokeWidth={1.8} />
          </button>
        ) : (
          <div className="w-9 h-9" aria-hidden="true" />
        )}
      </div>
    </header>
  );
};

export default TrackingHeader;

