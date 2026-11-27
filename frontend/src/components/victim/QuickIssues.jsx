import React from 'react';
import { User } from 'lucide-react';
import QuickIssueButton from './QuickIssueButton';
import { QUICK_ISSUES } from './quickIssuesData';

const QuickIssues = ({ selectedIssue, onSelectIssue }) => {
  return (
    <section aria-labelledby="quick-issues-heading" className="w-full px-0.5">
      <div className="flex items-center gap-2 mb-3">
        <User
          className="w-3.5 h-3.5 text-[#171717] fill-[#171717] shrink-0"
          strokeWidth={2}
          aria-hidden="true"
        />
        <h2
          id="quick-issues-heading"
          className="text-[14px] sm:text-[15px] font-medium text-[#222222] tracking-tight"
        >
          Quick issues
        </h2>
      </div>

      <div className="grid grid-cols-4 gap-2 sm:gap-4 items-start">
        {QUICK_ISSUES.map((issue) => (
          <QuickIssueButton
            key={issue.id}
            label={issue.label}
            icon={issue.icon}
            selected={selectedIssue === issue.id}
            onSelect={() => onSelectIssue(issue.id)}
          />
        ))}
      </div>
    </section>
  );
};

export default QuickIssues;
