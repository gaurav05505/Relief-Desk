import React from 'react';
import { AudioLines, MapPin } from 'lucide-react';

const formatDuration = (seconds = 0) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
};

const EmergencyMessage = ({ group }) => {
  const { isInitial, senderLabel = 'You', timestamp, entries = [] } = group;

  if (isInitial) {
    const initial = entries[0];
    if (!initial) return null;

    return (
      <article className="flex flex-col items-start max-w-[84%] sm:max-w-[76%]">
        <div className="w-full flex items-center justify-between gap-4 px-1 mb-1 text-[10.5px] text-[#555555]">
          <span>{senderLabel}</span>
          <span>{timestamp}</span>
        </div>

        <div className="w-full rounded-[20px] p-3.5 bg-[#FFA3A6] text-[#222222] shadow-sm">
          {(initial.issueLabel || initial.sosTriggered) && (
            <div className="flex flex-wrap items-center gap-1.5 mb-2">
              {initial.sosTriggered && (
                <span className="inline-flex items-center rounded-full bg-[#181818] px-2.5 py-0.5 text-[10px] font-medium text-[#FF8589]">
                  SOS Alert
                </span>
              )}
              {initial.issueLabel && (
                <span className="inline-flex items-center rounded-full bg-[#181818] px-2.5 py-0.5 text-[10px] font-medium text-white">
                  {initial.issueLabel}
                </span>
              )}
            </div>
          )}

          {initial.text && (
            <p className="text-[13px] sm:text-[13.5px] leading-[1.35] font-normal text-[#222222] whitespace-pre-wrap break-words">
              {initial.text}
            </p>
          )}

          {initial.voiceMessage && (
            <div className="mt-2 bg-[#181818] rounded-[14px] px-3 py-2 flex items-center gap-2 text-[#E5E5E5]">
              <AudioLines className="w-4 h-4 text-[#FF8589] shrink-0" aria-hidden="true" />
              <span className="text-xs">
                Voice message ({formatDuration(initial.voiceMessage.durationSeconds)})
              </span>
            </div>
          )}

          {initial.locationText && (
            <div className="mt-2.5 bg-[#181818] rounded-[14px] px-3.5 py-2.5 flex items-center gap-2.5 text-[#E5E5E5]">
              <MapPin
                className="w-4 h-4 text-[#FF8589] shrink-0"
                strokeWidth={2.2}
                aria-hidden="true"
              />
              <span className="text-xs leading-snug break-words">{initial.locationText}</span>
            </div>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className="flex flex-col items-start max-w-[84%] sm:max-w-[76%]">
      <div className="flex items-center gap-6 mb-1 text-[10.5px] text-[#555555]">
        <span>{senderLabel}</span>
        <span>{timestamp}</span>
      </div>

      <div className="border-l-2 border-[#FF8589] pl-3 space-y-1.5">
        {entries.map((entry) => (
          <div key={entry.id} className="space-y-1.5">
            {entry.text && (
              <p className="text-[13px] sm:text-[13.5px] leading-[1.4] font-normal text-[#222222] whitespace-pre-wrap break-words">
                {entry.text}
              </p>
            )}

            {entry.voiceMessage && (
              <div className="inline-flex items-center gap-2 bg-[#181818] rounded-[12px] px-3 py-1.5 text-[#E5E5E5]">
                <AudioLines className="w-3.5 h-3.5 text-[#FF8589] shrink-0" aria-hidden="true" />
                <span className="text-xs">
                  Voice message ({formatDuration(entry.voiceMessage.durationSeconds)})
                </span>
              </div>
            )}

            {entry.locationText && (
              <div className="inline-flex items-center gap-2 bg-[#181818] rounded-[12px] px-3 py-1.5 text-[#E5E5E5]">
                <MapPin className="w-3.5 h-3.5 text-[#FF8589] shrink-0" aria-hidden="true" />
                <span className="text-xs leading-snug break-words">{entry.locationText}</span>
              </div>
            )}
          </div>
        ))}
      </div>
    </article>
  );
};

export default EmergencyMessage;
