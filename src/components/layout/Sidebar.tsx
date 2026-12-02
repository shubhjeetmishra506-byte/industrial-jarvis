import { NavLink } from 'react-router-dom';
import {
  Activity,
  Bell,
  Bot,
  BrainCircuit,
  Cpu,
  FileBarChart2,
  LayoutDashboard,
  Settings,
  Wrench,
  X,
} from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';

interface SidebarProps {
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS = [
  { to: '/', label: 'Factory Overview', icon: LayoutDashboard },
  { to: '/machines', label: 'Machine Monitoring', icon: Cpu },
  { to: '/predictions', label: 'AI Prediction', icon: BrainCircuit },
  { to: '/analytics', label: 'Sensor Analytics', icon: Activity },
  { to: '/alerts', label: 'Alert History', icon: Bell },
  { to: '/work-orders', label: 'Work Orders', icon: Wrench },
  { to: '/jarvis', label: 'JARVIS Assistant', icon: Bot },
  { to: '/reports', label: 'Reports', icon: FileBarChart2 },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ isMobileOpen, onCloseMobile }: SidebarProps) {
  const { alerts, workOrders, kpis } = useFactory();
  const activeAlertsCount = alerts.filter((a) => a.status === 'Active').length;
  const openOrdersCount = workOrders.filter(
    (w) => w.status !== 'Completed' && w.status !== 'Rejected'
  ).length;

  const navContent = (
    <div className="flex h-full flex-col justify-between bg-[#0A0F18] px-3 py-5">
      <div>
        <div className="flex items-center justify-between px-3 pb-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/15 text-cyan-400">
              <Cpu className="h-4 w-4" aria-hidden="true" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-slate-100 whitespace-nowrap">
              Industrial JARVIS
            </span>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Primary Sidebar Navigation" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const countBadge =
              item.to === '/alerts' && activeAlertsCount > 0
                ? activeAlertsCount
                : item.to === '/work-orders' && openOrdersCount > 0
                  ? openOrdersCount
                  : null;

            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={onCloseMobile}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-cyan-500/12 text-cyan-300'
                      : 'text-slate-400 hover:bg-[#131C2B] hover:text-slate-100'
                  }`
                }
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </span>
                {countBadge !== null && (
                  <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
                    {countBadge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="mt-6 rounded-xl border border-slate-800 bg-[#0E141F] p-3.5">
        <div className="text-xs font-medium text-slate-400">Plant Health Index</div>
        <div className="mt-1 flex items-baseline justify-between">
          <span className="font-mono text-xl font-semibold text-slate-100 tabular-nums">
            {kpis.averageHealthScore}%
          </span>
          <span className="font-mono text-xs text-rose-400 tabular-nums">
            {kpis.highRiskMachines} high risk
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-800 lg:block">
        <div className="sticky top-0 h-screen">{navContent}</div>
      </aside>

      {/* Mobile slide-over sidebar */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-68 max-w-[82vw] border-r border-slate-800">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
