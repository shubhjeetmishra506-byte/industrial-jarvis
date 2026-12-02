interface SkeletonLoaderProps {
  rows?: number;
  variant?: 'cards' | 'table' | 'charts';
}

export function SkeletonLoader({ rows = 5, variant = 'table' }: SkeletonLoaderProps) {
  if (variant === 'cards') {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5" aria-busy="true" aria-label="Loading metrics">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="h-32 animate-pulse rounded-xl border border-slate-800 bg-[#0E141F] p-5"
          >
            <div className="h-3 w-24 rounded bg-slate-800" />
            <div className="mt-4 h-7 w-16 rounded bg-slate-800" />
            <div className="mt-3 h-3 w-32 rounded bg-slate-800/70" />
          </div>
        ))}
      </div>
    );
  }

  if (variant === 'charts') {
    return (
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2" aria-busy="true" aria-label="Loading charts">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="h-80 animate-pulse rounded-xl border border-slate-800 bg-[#0E141F] p-5"
          >
            <div className="h-4 w-44 rounded bg-slate-800" />
            <div className="mt-2 h-3 w-28 rounded bg-slate-800/70" />
            <div className="mt-6 h-52 rounded-lg bg-slate-800/40" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]" aria-busy="true" aria-label="Loading records">
      <div className="border-b border-slate-800 px-5 py-3.5">
        <div className="h-4 w-48 animate-pulse rounded bg-slate-800" />
      </div>
      <div className="divide-y divide-slate-800/70">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center justify-between gap-4 px-5 py-3.5">
            <div className="h-4 w-40 animate-pulse rounded bg-slate-800" />
            <div className="h-4 w-24 animate-pulse rounded bg-slate-800/80" />
            <div className="h-4 w-20 animate-pulse rounded bg-slate-800/70" />
          </div>
        ))}
      </div>
    </div>
  );
}
