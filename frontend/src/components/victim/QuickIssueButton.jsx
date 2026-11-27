import React from 'react';

const QuickIssueButton = ({ label, icon: Icon, selected = false, onSelect }) => {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className="flex flex-col items-center gap-1.5 group focus-visible:outline-none cursor-pointer min-w-0"
    >
      <span
        className={`w-[54px] h-[54px] min-[380px]:w-[58px] min-[380px]:h-[58px] sm:w-[62px] sm:h-[62px] rounded-full flex items-center justify-center transition-all duration-150 shadow-sm ${
          selected
            ? 'bg-[#171717] text-[#FF8589] ring-2 ring-[#FF8589] ring-offset-2 ring-offset-[#D3D3D3]'
            : 'bg-[#161616] text-white group-hover:bg-[#222222] group-active:scale-95'
        } group-focus-visible:ring-2 group-focus-visible:ring-[#FF8589] group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-[#D3D3D3]`}
      >
        <Icon className="w-[21px] h-[21px] sm:w-6 sm:h-6" strokeWidth={1.9} aria-hidden="true" />
      </span>

      <span
        className={`text-[11.5px] sm:text-xs text-center leading-[1.2] transition-colors ${
          selected ? 'font-medium text-[#171717]' : 'font-normal text-[#333333]'
        }`}
      >
        {label}
      </span>
    </button>
  );
};

export default QuickIssueButton;
