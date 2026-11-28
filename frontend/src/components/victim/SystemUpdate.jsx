import React from 'react';

const STATUS_BADGE_MAP = {
  received: null,
  processing: 'Update',
  volunteer_assigned: 'Help Assigned',
  volunteer_location: 'On the Way',
  eta: 'Arrival Update',
  assistant: 'AI Support',
  coordinator_message: null,
  resolved: 'Completed',
};

const SystemUpdate = ({ group }) => {
  const { senderLabel = 'RD', timestamp, entries = [] } = group;

  return (
    <article className="flex flex-col items-end self-end max-w-[85%] sm:max-w-[78%] text-right">
      <div className="flex items-center justify-end gap-8 mb-1 text-[10.5px] text-[#555555]">
        <span>{senderLabel}</span>
        <span>{timestamp}</span>
      </div>

      <div className="space-y-1.5 flex flex-col items-end">
        {entries.map((entry) => {
          const badge = STATUS_BADGE_MAP[entry.updateType || 'received'] ?? null;
          return (
            <div key={entry.id} className="flex flex-col items-end">
              {badge && (
                <span className="mb-1 inline-flex items-center rounded-full bg-[#181818] px-2.5 py-0.5 text-[10px] font-medium text-[#FF8589]">
                  {badge}
                </span>
              )}
              <p className="text-[12.5px] sm:text-[13px] leading-[1.4] text-[#222222] whitespace-pre-wrap break-words">
                {entry.text}
              </p>
            </div>
          );
        })}
      </div>
    </article>
  );
};

export default SystemUpdate;
