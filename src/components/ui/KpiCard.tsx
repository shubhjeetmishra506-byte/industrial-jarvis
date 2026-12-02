import React from 'react';
import { ArrowUpRight } from 'lucide-react';

interface KpiCardProps {
  label: string;
  value: string | number;
  unit?: string;
  deltaText: string;
  tone?: 'neutral' | 'healthy' | 'warning' | 'critical' | 'accent';
  onClick?: () => void;
  actionLabel?: string;
}

const TONE_VALUE_CLASSES: Record<NonNullable<KpiCardProps['tone']>, string> = {
  neutral: 'text-slate-100',
  healthy: 'text-emerald-400',
  warning: 'text-amber-400',
  critical: 'text-rose-400',
  accent: 'text-cyan-400',
};

export function KpiCard({
  label,
  value,
  unit,
  deltaText,
  tone = 'neutral',
  onClick,
  actionLabel,
}: KpiCardProps) {
  const content = (
    <div className="flex h-full flex-col justify-between gap-3 p-5 text-left">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium tracking-wide text-slate-400">
          {label}
        </span>
        {onClick && (
          <ArrowUpRight
            className="h-4 w-4 shrink-0 text-slate-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-cyan-400"
            aria-hidden="true"
          />
        )}
      </div>
      <div className="flex items-baseline gap-1.5">
        <span
          className={`font-mono text-3xl font-semibold tracking-tight tabular-nums ${TONE_VALUE_CLASSES[tone]}`}
        >
          {value}
        </span>
        {unit && (
          <span className="font-mono text-xs font-medium text-slate-400">
            {unit}
          </span>
        )}
      </div>
      <div className="text-xs text-slate-400 tabular-nums">{deltaText}</div>
    </div>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={actionLabel ?? `Inspect ${label}`}
        className="group w-full rounded-xl border border-slate-800 bg-[#0E141F] transition-colors duration-150 hover:border-cyan-500/40 hover:bg-[#131C2B] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-400"
      >
        {content}
      </button>
    );
  }

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0E141F]">
      {content}
    </div>
  );
}
