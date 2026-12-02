import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, Mic, Pause, Play, Plus, RefreshCw } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';

interface TopBarProps {
  onOpenMobileMenu: () => void;
  isVoiceDockOpen: boolean;
  onToggleVoiceDock: () => void;
}

const ROUTE_META: Record<string, { title: string; breadcrumb: string }> = {
  '/': { title: 'Factory Overview', breadcrumb: 'Plant 04 / Operations Overview' },
  '/machines': { title: 'Machine Monitoring', breadcrumb: 'Plant 04 / Asset Fleet' },
  '/predictions': { title: 'AI Prediction', breadcrumb: 'Plant 04 / Failure Forecasting' },
  '/analytics': { title: 'Sensor Analytics', breadcrumb: 'Plant 04 / Multi-Channel Telemetry' },
  '/alerts': { title: 'Alert History', breadcrumb: 'Plant 04 / Anomaly Ledger' },
  '/work-orders': { title: 'Maintenance Work Orders', breadcrumb: 'Plant 04 / Dispatch Queue' },
  '/jarvis': { title: 'JARVIS AI Assistant', breadcrumb: 'Plant 04 / Voice & Reliability Copilot' },
  '/reports': { title: 'Reliability Reports', breadcrumb: 'Plant 04 / Audit Exports' },
  '/settings': { title: 'System Settings', breadcrumb: 'Plant 04 / Thresholds & Stream' },
};

export function TopBar({
  onOpenMobileMenu,
  isVoiceDockOpen,
  onToggleVoiceDock,
}: TopBarProps) {
  const location = useLocation();
  const { settings, toggleLiveStream, refreshTelemetry, openWorkOrderModal, isLoading } =
    useFactory();
  const [avatarError, setAvatarError] = useState(false);

  const meta = ROUTE_META[location.pathname] ?? ROUTE_META['/'];

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800 bg-[#0A0F18]/95 px-4 py-3 backdrop-blur-sm sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#0E141F] text-slate-200 hover:bg-slate-800 lg:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="min-w-0">
          <div className="truncate text-xs text-slate-400">{meta.breadcrumb}</div>
          <h1 className="truncate font-display text-lg font-semibold text-slate-100">
            {meta.title}
          </h1>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onToggleVoiceDock}
          aria-pressed={isVoiceDockOpen}
          aria-label="Toggle JARVIS Quick Voice Dock"
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            isVoiceDockOpen
              ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
              : 'border-slate-700 bg-[#0E141F] text-slate-200 hover:border-cyan-500/40 hover:bg-[#131C2B]'
          }`}
        >
          <Mic className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
          <span className="hidden sm:inline">JARVIS Voice</span>
        </button>

        <button
          type="button"
          onClick={toggleLiveStream}
          aria-pressed={settings.liveStreamEnabled}
          className="hidden items-center gap-2 rounded-lg border border-slate-700 bg-[#0E141F] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 hover:bg-[#131C2B] sm:inline-flex whitespace-nowrap shrink-0"
        >
          {settings.liveStreamEnabled ? (
            <>
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              <Pause className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Live Stream</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              <span>Stream Paused</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={refreshTelemetry}
          disabled={isLoading}
          aria-label="Refresh factory telemetry"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-[#0E141F] text-slate-300 transition-colors hover:border-slate-600 hover:bg-[#131C2B] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </button>

        <button
          type="button"
          onClick={() => openWorkOrderModal()}
          aria-label="New Work Order"
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0 sm:px-3.5"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="sm:hidden">New WO</span>
          <span className="hidden sm:inline">New Work Order</span>
        </button>

        <div className="hidden items-center gap-2 border-l border-slate-800 pl-3 md:flex">
          {!avatarError ? (
            <img
              src="/src/assets/images/avatar_plant_director_1796215540139.jpg"
              alt="E. Thornton — Chief Reliability Engineer"
              referrerPolicy="no-referrer"
              onError={() => setAvatarError(true)}
              className="h-8 w-8 rounded-full border border-slate-700 object-cover"
            />
          ) : (
            <div className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-700 bg-slate-800 text-xs font-semibold text-slate-200">
              ET
            </div>
          )}
          <div className="hidden xl:block">
            <div className="text-xs font-medium text-slate-200 whitespace-nowrap">
              E. Thornton
            </div>
            <div className="text-[11px] text-slate-400 whitespace-nowrap">
              Lead Engineer
            </div>
          </div>
        </div>
      </div>
    </header>
  );
}
