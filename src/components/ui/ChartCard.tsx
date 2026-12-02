import React from 'react';

interface ChartCardProps {
  title: string;
  subtitle: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export function ChartCard({
  title,
  subtitle,
  rightSlot,
  children,
  className = '',
}: ChartCardProps) {
  return (
    <section
      className={`flex flex-col rounded-xl border border-slate-800 bg-[#0E141F] p-5 ${className}`}
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">{title}</h2>
          <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
        </div>
        {rightSlot && <div className="shrink-0">{rightSlot}</div>}
      </div>
      <div className="h-64 w-full min-w-0">{children}</div>
    </section>
  );
}
