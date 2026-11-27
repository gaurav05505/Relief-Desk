import React from 'react';
import { Settings } from 'lucide-react';

const VictimHeader = ({ title = 'Organization', onSettingsClick }) => {
  return (
    <header className="w-full bg-[#111111] text-white shrink-0">
      <div className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-3.5 sm:px-5 sm:py-4">
        <button
          type="button"
          onClick={onSettingsClick}
          aria-label="Open settings"
          className="w-9 h-9 rounded-full bg-[#1C1C1C] text-white/90 flex items-center justify-center hover:bg-[#262626] active:scale-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] cursor-pointer"
        >
          <Settings className="w-[18px] h-[18px]" strokeWidth={1.8} />
        </button>

        <h1 className="text-[15px] sm:text-base font-medium text-white text-center tracking-tight truncate">
          {title}
        </h1>

        <div className="w-9 h-9" aria-hidden="true" />
      </div>
    </header>
  );
};

export default VictimHeader;
