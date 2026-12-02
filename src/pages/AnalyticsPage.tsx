import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { ChartCard } from '../components/ui/ChartCard';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { useFactory } from '../context/FactoryContext';
import {
  computeAggregateTelemetrySeries,
  evaluateSensorAnomalies,
  generateCsvContent,
} from '../utils/factoryMetrics';

const TOOLTIP_STYLE = {
  backgroundColor: '#0A0F18',
  borderColor: '#334155',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#E2E8F0',
};

export function AnalyticsPage() {
  const { machines, settings } = useFactory();
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedMachineId, setSelectedMachineId] = useState<string>(
    searchParams.get('machine') ?? 'ALL'
  );
  const [windowPoints, setWindowPoints] = useState<4 | 8 | 12>(12);
  const [showThresholds, setShowThresholds] = useState(true);

  useEffect(() => {
    const paramMachine = searchParams.get('machine');
    if (paramMachine) {
      setSelectedMachineId(paramMachine);
    }
  }, [searchParams]);

  const activeMachine = machines.find((m) => m.id === selectedMachineId);

  const series = useMemo(() => {
    const full = activeMachine
      ? activeMachine.history
      : computeAggregateTelemetrySeries(machines);
    return full.slice(-windowPoints);
  }, [activeMachine, machines, windowPoints]);

  const anomalyRows = useMemo(() => {
    return machines
      .map((m) => ({
        machine: m,
        breaches: evaluateSensorAnomalies(m, settings.thresholds),
      }))
      .filter((item) => item.breaches.length > 0);
  }, [machines, settings.thresholds]);

  const handleExportCsv = () => {
    const headers = [
      'Timestamp',
      'Asset Scope',
      'Temperature (C)',
      'Vibration (mm/s)',
      'Pressure (bar)',
      'RPM',
      'Current (A)',
      'Failure Risk (%)',
    ];
    const rows = series.map((pt) => [
      pt.timestamp,
      activeMachine ? `${activeMachine.id} - ${activeMachine.name}` : 'Plant Fleet Average',
      pt.temperatureC,
      pt.vibrationMmS,
      pt.pressureBar,
      pt.rpm,
      pt.currentAmps,
      pt.failureRiskPct,
    ]);
    const csv = generateCsvContent(headers, rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `jarvis-sensor-telemetry-${selectedMachineId.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0E141F] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="analytics-machine" className="sr-only">
              Select machine
            </label>
            <select
              id="analytics-machine"
              value={selectedMachineId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedMachineId(val);
                if (val === 'ALL') {
                  searchParams.delete('machine');
                } else {
                  searchParams.set('machine', val);
                }
                setSearchParams(searchParams, { replace: true });
              }}
              className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="ALL">Plant Fleet Average (16 Assets)</option>
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.id} — {m.name}
                </option>
              ))}
            </select>
          </div>

          <div
            role="group"
            aria-label="Time window"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B12] p-1"
          >
            {[
              { label: 'Last 8h', count: 4 as const },
              { label: 'Last 16h', count: 8 as const },
              { label: '24 Hours', count: 12 as const },
            ].map((opt) => (
              <button
                key={opt.count}
                type="button"
                onClick={() => setWindowPoints(opt.count)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  windowPoints === opt.count
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={showThresholds}
              onChange={(e) => setShowThresholds(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 bg-[#070B12] accent-cyan-500"
            />
            <span>Show Calibration Limits</span>
          </label>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:border-cyan-500/40 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
          <span>Export Telemetry CSV</span>
        </button>
      </div>

      {/* 5 Sensor Channels */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard
          title="Temperature Channel"
          subtitle={`Thermal sensor readout (°C) · Limit ${settings.thresholds.maxTemperatureC}°C`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              {showThresholds && (
                <ReferenceLine
                  y={settings.thresholds.maxTemperatureC}
                  stroke="#EF4444"
                  strokeDasharray="4 4"
                />
              )}
              <Area
                type="monotone"
                dataKey="temperatureC"
                name="Temperature (°C)"
                stroke="#F59E0B"
                fill="#F59E0B"
                fillOpacity={0.14}
                strokeWidth={2}
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Vibration Channel"
          subtitle={`Tri-axial accelerometer RMS (mm/s) · Limit ${settings.thresholds.maxVibrationMmS} mm/s`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              {showThresholds && (
                <ReferenceLine
                  y={settings.thresholds.maxVibrationMmS}
                  stroke="#EF4444"
                  strokeDasharray="4 4"
                />
              )}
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
          title="Pressure Channel"
          subtitle={`Hydraulic / pneumatic manifold (bar) · Limit ${settings.thresholds.maxPressureBar} bar`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              {showThresholds && (
                <ReferenceLine
                  y={settings.thresholds.maxPressureBar}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                />
              )}
              <Line
                type="monotone"
                dataKey="pressureBar"
                name="Pressure (bar)"
                stroke="#38BDF8"
                strokeWidth={2}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="RPM & Current Load Correlation"
          subtitle="Spindle velocity (RPM) vs 3-phase motor draw (A)"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
              <YAxis yAxisId="left" stroke="#10B981" fontSize={11} />
              <YAxis yAxisId="right" orientation="right" stroke="#A78BFA" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="rpm"
                name="Speed (RPM)"
                stroke="#10B981"
                strokeWidth={2}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="currentAmps"
                name="Current (A)"
                stroke="#A78BFA"
                strokeWidth={2}
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Threshold Breach Audit Table */}
      <section className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
        <div className="border-b border-slate-800 px-5 py-4">
          <h2 className="text-base font-semibold text-slate-100">
            Active Sensor Threshold Breaches
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Assets currently exceeding calibrated sensor limits defined in Settings
          </p>
        </div>

        {anomalyRows.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-emerald-400">
            Zero threshold breaches detected under current calibration limits.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-5 py-3 font-medium">Asset</th>
                  <th className="px-4 py-3 font-medium">Zone</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Detected Breaches</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {anomalyRows.map(({ machine, breaches }) => (
                  <tr key={machine.id} className="hover:bg-[#131C2B]/60">
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-100">{machine.name}</div>
                      <div className="font-mono text-xs text-slate-400">{machine.id}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">{machine.zone}</td>
                    <td className="px-4 py-3">
                      <StatusIndicator status={machine.status} />
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-amber-300">
                      {breaches.join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
