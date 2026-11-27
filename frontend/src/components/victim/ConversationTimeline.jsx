import React, { useEffect, useRef } from 'react';
import EmergencyMessage from './EmergencyMessage';
import SystemUpdate from './SystemUpdate';

const groupTimelineItems = (items) => {
  const groups = [];

  for (const item of items) {
    const lastGroup = groups[groups.length - 1];
    const canMerge =
      lastGroup &&
      lastGroup.sender === item.sender &&
      !lastGroup.isInitial &&
      !item.isInitial;

    if (canMerge) {
      lastGroup.entries.push(item);
    } else {
      groups.push({
        id: item.id,
        sender: item.sender,
        isInitial: Boolean(item.isInitial),
        senderLabel: item.senderLabel || (item.sender === 'victim' ? 'You' : 'RD'),
        timestamp: item.timestamp,
        entries: [item],
      });
    }
  }

  return groups;
};

const ConversationTimeline = ({ items = [] }) => {
  const bottomRef = useRef(null);
  const groups = groupTimelineItems(items);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [items.length]);

  return (
    <section
      aria-label="Emergency conversation and status updates"
      aria-live="polite"
      className="flex-1 overflow-y-auto px-3.5 sm:px-4 pt-3.5 pb-3 flex flex-col gap-3.5"
    >
      {groups.map((group) =>
        group.sender === 'victim' ? (
          <EmergencyMessage key={group.id} group={group} />
        ) : (
          <SystemUpdate key={group.id} group={group} />
        ),
      )}
      <div ref={bottomRef} aria-hidden="true" />
    </section>
  );
};

export default ConversationTimeline;
