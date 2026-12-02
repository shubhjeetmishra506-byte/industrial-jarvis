import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Eye, Wrench } from 'lucide-react';
import { ChartCard } from '../components/ui/ChartCard';
import { KpiCard } from '../components/ui/KpiCard';
import { SkeletonLoader } from '../components/ui/SkeletonLoader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { useFactory } from '../context/FactoryContext';
import type { PlantZone } from '../types/factory';
import {
  computeAggregateTelemetrySeries,
  computeZoneHealthOverview,
} from '../utils/factoryMetrics';

const TOOLTIP_STYLE = {
  backgroundColor: '#0A0F18',
  borderColor: '#334155',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#E2E8F0',
};

export function OverviewPage() {
  const {
    machines,
    kpis,
    settings,
    isLoading,
    openMachineDetail,
    openWorkOrderModal,
  } = useFactory();
  const navigate = useNavigate();
  const [zoneScope, setZoneScope] = useState<PlantZone | 'All Zones'>('All Zones');

  const scopedMachines = useMemo(
    () =>
      zoneScope === 'All Zones'
        ? machines
        : machines.filter((m) => m.zone === zoneScope),
    [machines, zoneScope]
  );

  const zoneHealthData = useMemo(
    () => computeZoneHealthOverview(machines),
    [machines]
  );

  const telemetrySeries = useMemo(
    () => computeAggregateTelemetrySeries(scopedMachines),
    [scopedMachines]
  );

  const priorityWatchlist = useMemo(
    () =>
      [...scopedMachines]
        .sort((a, b) => b.failureRiskPct - a.failureRiskPct)
        .slice(0, 5),
    [scopedMachines]
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        <SkeletonLoader variant="cards" />
        <SkeletonLoader variant="charts" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header action strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-slate-400">
            Real-time health scoring and predictive failure telemetry across{' '}
            <span className="font-mono text-slate-200 tabular-nums">
              {kpis.totalMachines}
            </span>{' '}
            connected factory assets.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="overview-zone-select" className="text-xs text-slate-400">
            Telemetry Scope
          </label>
          <select
            id="overview-zone-select"
            value={zoneScope}
            onChange={(e) => setZoneScope(e.target.value as PlantZone | 'All Zones')}
            className="rounded-lg border border-slate-700 bg-[#0E141F] px-3 py-1.5 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All Zones">All Zones</option>
            <option value="CNC Machining">CNC Machining</option>
            <option value="Stamping & Press">Stamping & Press</option>
            <option value="Thermal & Turbines">Thermal & Turbines</option>
            <option value="Robotics & Assembly">Robotics & Assembly</option>
          </select>
        </div>
      </div>

      {/* 5 Required Dashboard KPI Cards */}
      <section aria-label="Plant Health Key Performance Indicators">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <KpiCard
            label="Total Machines"
            value={kpis.totalMachines}
            deltaText="4 plant zones · Online"
            tone="neutral"
            onClick={() => navigate('/machines')}
            actionLabel="View all machines"
          />
          <KpiCard
            label="Healthy Machines"
            value={kpis.healthyMachines}
            deltaText={`${Math.round((kpis.healthyMachines / Math.max(1, kpis.totalMachines)) * 100)}% of fleet nominal`}
            tone="healthy"
            onClick={() => navigate('/machines?status=Healthy')}
            actionLabel="Filter healthy machines"
          />
          <KpiCard
            label="Machines Requiring Attention"
            value={kpis.attentionMachines}
            deltaText="Scheduled inspection < 7d"
            tone="warning"
            onClick={() => navigate('/machines?status=Attention')}
            actionLabel="Filter machines requiring attention"
          />
          <KpiCard
            label="High Failure Risk"
            value={kpis.highRiskMachines}
            deltaText="Immediate intervention queued"
            tone="critical"
            onClick={() => navigate('/machines?status=High%20Risk')}
            actionLabel="Filter high failure risk machines"
          />
          <KpiCard
            label="Average Machine Health Score"
            value={kpis.averageHealthScore}
            unit="%"
            deltaText="Target floor ≥ 75.0%"
            tone="accent"
            onClick={() => navigate('/predictions')}
            actionLabel="Inspect AI failure predictions"
          />
        </div>
      </section>

      {/* Primary Charts Row: Machine Health Overview + Failure-Risk Trends */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard
          title="Machine Health Overview"
          subtitle="Average health score by production zone"
          rightSlot={
            <button
              type="button"
              onClick={() => navigate('/machines')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
            >
              <span>Fleet view</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={zoneHealthData} barSize={32}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="zone"
                stroke="#64748B"
                fontSize={11}
                tickFormatter={(value: string) => value.split(' ')[0]}
              />
              <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine
                y={settings.thresholds.minHealthScore}
                stroke="#F59E0B"
                strokeDasharray="4 4"
              />
              <Bar
                dataKey="avgHealth"
                name="Avg Health (%)"
                fill="#06B6D4"
                radius={[4, 4, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Failure-Risk Trends"
          subtitle="24-hour fleet failure probability trajectory (%)"
          rightSlot={
            <button
              type="button"
              onClick={() => navigate('/predictions')}
              className="inline-flex items-center gap-1 text-xs font-medium text-cyan-400 hover:text-cyan-300 whitespace-nowrap"
            >
              <span>Forecasts</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          }
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={telemetrySeries}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine y={30} stroke="#F59E0B" strokeDasharray="4 4" />
              <Area
                type="monotone"
                dataKey="failureRiskPct"
                name="Failure Risk (%)"
                stroke="#EF4444"
                fill="#EF4444"
                fillOpacity={0.14}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Sensor Telemetry Charts Grid (Temperature, Vibration, Pressure, RPM, Current) */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        <ChartCard
          title="Temperature Monitoring"
          subtitle={`Mean thermal profile (°C) · Ceiling ${settings.thresholds.maxTemperatureC}°C`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={telemetrySeries}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine
                y={settings.thresholds.maxTemperatureC}
                stroke="#EF4444"
                strokeDasharray="4 4"
              />
              <Line
                type="monotone"
                dataKey="temperatureC"
                name="Temperature (°C)"
                stroke="#F59E0B"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Vibration Monitoring"
          subtitle={`RMS velocity (mm/s) · Limit ${settings.thresholds.maxVibrationMmS} mm/s`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={telemetrySeries}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine
                y={settings.thresholds.maxVibrationMmS}
                stroke="#EF4444"
                strokeDasharray="4 4"
              />
              <Area
                type="monotone"
                dataKey="vibrationMmS"
                name="Vibration (mm/s)"
                stroke="#06B6D4"
                fill="#06B6D4"
                fillOpacity={0.14}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Pressure Monitoring"
          subtitle={`Line manifold pressure (bar) · Limit ${settings.thresholds.maxPressureBar} bar`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={telemetrySeries}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine
                y={settings.thresholds.maxPressureBar}
                stroke="#F59E0B"
                strokeDasharray="4 4"
              />
              <Line
                type="monotone"
                dataKey="pressureBar"
                name="Pressure (bar)"
                stroke="#38BDF8"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="RPM Monitoring"
          subtitle="Mean spindle & rotor rotational velocity (RPM)"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={telemetrySeries}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Line
                type="monotone"
                dataKey="rpm"
                name="Rotational Speed (RPM)"
                stroke="#10B981"
                strokeWidth={2}
                dot={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Current Monitoring"
          subtitle={`3-phase load draw (A) · Limit ${settings.thresholds.maxCurrentAmps} A`}
          className="md:col-span-2 xl:col-span-2"
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={telemetrySeries}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine
                y={settings.thresholds.maxCurrentAmps}
                stroke="#EF4444"
                strokeDasharray="4 4"
              />
              <Area
                type="monotone"
                dataKey="currentAmps"
                name="Current Draw (A)"
                stroke="#A78BFA"
                fill="#A78BFA"
                fillOpacity={0.14}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Priority Watchlist Table */}
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Priority Asset Watchlist
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Top 5 machines ranked by predicted 30-day failure probability
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/machines')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <span>View All Machines</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-xs text-slate-400">
                <th className="px-5 py-3 font-medium">Machine</th>
                <th className="px-4 py-3 font-medium">Zone</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Health</th>
                <th className="px-4 py-3 text-right font-medium">Failure Risk</th>
                <th className="px-4 py-3 text-right font-medium">Temp</th>
                <th className="px-4 py-3 text-right font-medium">Vibration</th>
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {priorityWatchlist.map((m) => (
                <tr key={m.id} className="transition-colors hover:bg-[#131C2B]/70">
                  <td className="px-5 py-3">
                    <div className="font-medium text-slate-100">{m.name}</div>
                    <div className="font-mono text-xs text-slate-400">
                      {m.id} · {m.line}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-300">{m.zone}</td>
                  <td className="px-4 py-3">
                    <StatusIndicator status={m.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-sm text-slate-100 tabular-nums">
                    {m.healthScore}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-sm text-amber-400 tabular-nums">
                    {m.failureRiskPct}%
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                    {m.sensors.temperatureC} °C
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                    {m.sensors.vibrationMmS} mm/s
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openMachineDetail(m.id)}
                        aria-label={`Inspect ${m.name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#131C2B] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/40 hover:text-cyan-300 whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Inspect</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openWorkOrderModal({
                            machineId: m.id,
                            title: `Diagnostic check for ${m.name}`,
                            relatedSensor: m.sensors.vibrationMmS > 5 ? 'Vibration' : 'Temperature',
                            problemDescription: `Triggered from Factory Overview (${m.status}, ${m.healthScore}% health, ${m.failureRiskPct}% 30d failure risk).`,
                            priority: m.status === 'High Risk' ? 'Critical' : 'High',
                          })
                        }
                        aria-label={`Create work order for ${m.name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#131C2B] px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 whitespace-nowrap"
                      >
                        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Dispatch</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
