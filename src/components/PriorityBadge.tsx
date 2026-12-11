import React from 'react';
import { AlertTriangle, HeartHandshake, Accessibility, Users } from 'lucide-react';
import type { PriorityType } from '../types';
import { PRIORITY_SHORT_LABELS } from '../types';

interface PriorityBadgeProps {
  priority: PriorityType;
  size?: 'sm' | 'md';
  darkSurface?: boolean;
}

export const PriorityBadge: React.FC<PriorityBadgeProps> = ({
  priority,
  size = 'sm',
  darkSurface = false,
}) => {
  const configs: Record<
    PriorityType,
    {
      icon: React.ReactNode;
      lightClass: string;
      darkClass: string;
    }
  > = {
    urgent: {
      icon: <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      lightClass: 'bg-rose-50 text-[#E11D48] border-rose-200',
      darkClass: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    },
    pregnant: {
      icon: <HeartHandshake className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      lightClass: 'bg-amber-50 text-[#D97706] border-amber-200',
      darkClass: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
    },
    elderly: {
      icon: <Accessibility className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      lightClass: 'bg-indigo-50 text-[#4F46E5] border-indigo-200',
      darkClass: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/35',
    },
    standard: {
      icon: <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />,
      lightClass: 'bg-slate-100 text-[#334155] border-slate-200',
      darkClass: 'bg-slate-700/40 text-slate-300 border-slate-600/60',
    },
  };

  const cfg = configs[priority] || configs.standard;
  const paddingClass = size === 'md' ? 'px-2.5 py-1 text-xs' : 'px-2 py-0.5 text-[11px]';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border font-semibold whitespace-nowrap shrink-0 ${paddingClass} ${
        darkSurface ? cfg.darkClass : cfg.lightClass
      }`}
    >
      {priority === 'urgent' && (
        <span className="w-1.5 h-1.5 rounded-full bg-[#E11D48] animate-pulse shrink-0" aria-hidden="true" />
      )}
      {cfg.icon}
      <span>{PRIORITY_SHORT_LABELS[priority]}</span>
    </span>
  );
};
