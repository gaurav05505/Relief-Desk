import React from 'react';
import { Search, SlidersHorizontal } from 'lucide-react';

const VolunteerSearch = ({
  value = '',
  onChange,
  activeExtraFiltersCount = 0,
  onOpenFilters,
}) => {
  return (
    <div className="flex items-center gap-2.5 w-full">
      <div className="relative flex-1 min-w-0">
        <Search
          className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
          aria-hidden="true"
        />
        <input
          type="search"
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
          placeholder="Search volunteers by name, skill or location..."
          aria-label="Search volunteers by name, skill or location"
          className="w-full h-11 rounded-full bg-[#171717] pl-10 pr-4 text-xs sm:text-sm text-white placeholder:text-[#777777] shadow-sm focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
        />
      </div>

      <button
        type="button"
        onClick={onOpenFilters}
        aria-label="Open additional volunteer filters"
        className={`relative shrink-0 h-11 px-4 rounded-full inline-flex items-center gap-2 text-xs font-medium shadow-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589] ${
          activeExtraFiltersCount > 0
            ? 'bg-[#FF8589] text-[#171717]'
            : 'bg-[#171717] text-white hover:bg-[#202020]'
        }`}
      >
        <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
        <span className="hidden min-[380px]:inline">Filters</span>
        {activeExtraFiltersCount > 0 && (
          <span className="rounded-full bg-[#171717] text-white px-1.5 py-0.5 text-[10px] leading-none font-semibold">
            {activeExtraFiltersCount}
          </span>
        )}
      </button>
    </div>
  );
};

export default VolunteerSearch;
