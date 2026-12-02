import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  ShieldCheck,
  UserCheck,
  Wrench,
} from 'lucide-react';

type StatusValue =
  | 'Healthy'
  | 'Attention'
  | 'High Risk'
  | 'Critical'
  | 'High'
  | 'Medium'
  | 'Low'
  | 'Active'
  | 'Reviewed'
  | 'Resolved'
  | 'Pending Review'
  | 'Approved'
  | 'Assigned'
  | 'In Progress'
  | 'Completed'
  | 'Rejected';

interface StatusIndicatorProps {
  status: StatusValue;
}

const STYLE_MAP: Record<
  StatusValue,
  {
    color: string;
    bg: string;
    icon: 'check' | 'warn' | 'critical' | 'info' | 'clock' | 'wrench' | 'shield' | 'user';
  }
> = {
  Healthy: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', icon: 'check' },
  Resolved: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', icon: 'check' },
  Completed: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', icon: 'check' },
  Approved: { color: 'text-emerald-300', bg: 'bg-emerald-500/15', icon: 'shield' },
  Low: { color: 'text-slate-300', bg: 'bg-slate-700/35', icon: 'info' },

  Attention: { color: 'text-amber-400', bg: 'bg-amber-500/10', icon: 'warn' },
  Medium: { color: 'text-amber-300', bg: 'bg-amber-500/15', icon: 'warn' },
  'Pending Review': { color: 'text-amber-300', bg: 'bg-amber-500/15', icon: 'clock' },
  Reviewed: { color: 'text-cyan-300', bg: 'bg-cyan-500/15', icon: 'check' },
  Assigned: { color: 'text-sky-300', bg: 'bg-sky-500/15', icon: 'user' },
  'In Progress': { color: 'text-cyan-300', bg: 'bg-cyan-500/15', icon: 'wrench' },

  'High Risk': { color: 'text-rose-400', bg: 'bg-rose-500/10', icon: 'critical' },
  Critical: { color: 'text-rose-400', bg: 'bg-rose-500/15', icon: 'critical' },
  Rejected: { color: 'text-rose-400', bg: 'bg-rose-500/10', icon: 'critical' },
  High: { color: 'text-orange-300', bg: 'bg-orange-500/15', icon: 'warn' },
  Active: { color: 'text-rose-400', bg: 'bg-rose-500/15', icon: 'critical' },
};

export function StatusIndicator({ status }: StatusIndicatorProps) {
  const cfg = STYLE_MAP[status] ?? STYLE_MAP.Low;

  const Icon =
    cfg.icon === 'check'
      ? CheckCircle2
      : cfg.icon === 'warn'
        ? AlertTriangle
        : cfg.icon === 'critical'
          ? AlertOctagon
          : cfg.icon === 'clock'
            ? Clock
            : cfg.icon === 'wrench'
              ? Wrench
              : cfg.icon === 'shield'
                ? ShieldCheck
                : cfg.icon === 'user'
                  ? UserCheck
                  : Info;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${cfg.bg} ${cfg.color}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
