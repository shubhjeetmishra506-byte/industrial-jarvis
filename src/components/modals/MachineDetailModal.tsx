import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Cpu, Wrench, X } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useFactory } from '../../context/FactoryContext';
import { evaluateSensorAnomalies } from '../../utils/factoryMetrics';
import { StatusIndicator } from '../ui/StatusIndicator';

export function MachineDetailModal() {
  const {
    machines,
    predictions,
    alerts,
    settings,
    selectedMachineId,
    closeMachineDetail,
    openWorkOrderModal,
  } = useFactory();
  const navigate = useNavigate();

  const machine = machines.find((m) => m.id === selectedMachineId);
  const prediction = predictions.find((p) => p.machineId === selectedMachineId);
  const machineAlerts = alerts.filter(
    (a) => a.machineId === selectedMachineId && a.status !== 'Resolved'
  );

  useEffect(() => {
    if (!selectedMachineId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMachineDetail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedMachineId, closeMachineDetail]);

  if (!machine) return null;

  const breaches = evaluateSensorAnomalies(machine, settings.thresholds);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="machine-detail-title"
    >
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-[#0A0F18] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-6 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-mono text-xs font-semibold text-cyan-400">
                {machine.id}
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-xs text-slate-400">{machine.zone}</span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className="text-xs text-slate-400">{machine.line}</span>
            </div>
            <h2
              id="machine-detail-title"
              className="mt-1 text-xl font-semibold text-slate-100"
            >
              {machine.name}
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <StatusIndicator status={machine.status} />
            <button
              type="button"
              onClick={closeMachineDetail}
              aria-label="Close machine telemetry drawer"
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          {/* Core metrics strip */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3.5">
              <div className="text-xs text-slate-400">Health Score</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                {machine.healthScore}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3.5">
              <div className="text-xs text-slate-400">Failure Risk</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-amber-400 tabular-nums">
                {machine.failureRiskPct}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3.5">
              <div className="text-xs text-slate-400">Est. RUL</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-cyan-400 tabular-nums">
                {machine.rulHours}h
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3.5">
              <div className="text-xs text-slate-400">Uptime (30d)</div>
              <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                {machine.uptimePct}%
              </div>
            </div>
          </div>

          {/* Live Sensor Grid */}
          <div>
            <h3 className="text-sm font-semibold text-slate-200">
              Live Sensor Readings
            </h3>
            <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3">
                <div className="text-xs text-slate-400">Temp</div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                  {machine.sensors.temperatureC} °C
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3">
                <div className="text-xs text-slate-400">Vibration</div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                  {machine.sensors.vibrationMmS} mm/s
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3">
                <div className="text-xs text-slate-400">Pressure</div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                  {machine.sensors.pressureBar} bar
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3">
                <div className="text-xs text-slate-400">Speed</div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                  {machine.sensors.rpm} RPM
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#0E141F] p-3">
                <div className="text-xs text-slate-400">Current</div>
                <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                  {machine.sensors.currentAmps} A
                </div>
              </div>
            </div>
          </div>

          {/* 24h Trend Chart */}
          <div className="rounded-xl border border-slate-800 bg-[#0E141F] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-200">
                24-Hour Temperature & Failure Risk Trajectory
              </h3>
              <span className="font-mono text-xs text-slate-400">
                °C / % Risk
              </span>
            </div>
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={machine.history}>
                  <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
                  <XAxis dataKey="timestamp" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0E141F',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="temperatureC"
                    name="Temperature (°C)"
                    stroke="#06B6D4"
                    fill="#06B6D4"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                  <Area
                    type="monotone"
                    dataKey="failureRiskPct"
                    name="Failure Risk (%)"
                    stroke="#F59E0B"
                    fill="#F59E0B"
                    fillOpacity={0.12}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Threshold Breaches & AI Diagnosis */}
          <div className="rounded-xl border border-slate-800 bg-[#0E141F] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-slate-200">
              AI Diagnostic Summary
            </h3>
            {prediction && (
              <div className="space-y-1.5 text-sm text-slate-300">
                <p>
                  <span className="text-slate-400">Primary Failure Mode: </span>
                  <span className="font-medium text-slate-100">
                    {prediction.primaryFailureMode}
                  </span>
                </p>
                <p>
                  <span className="text-slate-400">Recommended Action: </span>
                  <span>{prediction.recommendedAction}</span>
                </p>
              </div>
            )}
            {breaches.length > 0 ? (
              <div className="space-y-1 border-t border-slate-800 pt-3">
                <div className="text-xs font-medium text-amber-400">
                  Active Threshold Breaches ({breaches.length})
                </div>
                <ul className="space-y-1 font-mono text-xs text-slate-300">
                  {breaches.map((b) => (
                    <li key={b}>• {b}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="border-t border-slate-800 pt-3 text-xs text-emerald-400">
                All sensor channels are within calibrated operating thresholds.
              </p>
            )}
          </div>

          {/* Open alerts on machine */}
          {machineAlerts.length > 0 && (
            <div className="rounded-xl border border-slate-800 bg-[#0E141F] p-4">
              <h3 className="text-sm font-semibold text-slate-200">
                Open Alerts ({machineAlerts.length})
              </h3>
              <ul className="mt-2.5 divide-y divide-slate-800">
                {machineAlerts.map((alert) => (
                  <li key={alert.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-slate-200">
                        {alert.id} · {alert.metric} ({alert.measuredValue})
                      </span>
                      <StatusIndicator status={alert.severity} />
                    </div>
                    <p className="mt-1 text-slate-400">{alert.message}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                closeMachineDetail();
                navigate(`/analytics?machine=${machine.id}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Activity className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span>Sensor Analytics</span>
            </button>
            <button
              type="button"
              onClick={() => {
                closeMachineDetail();
                navigate(`/jarvis?machine=${machine.id}`);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Cpu className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
              <span>Ask JARVIS</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              closeMachineDetail();
              openWorkOrderModal({
                machineId: machine.id,
                title: `Inspect ${machine.name} (${machine.id})`,
                relatedSensor: machine.sensors.vibrationMmS > 5 ? 'Vibration' : 'Temperature',
                problemDescription:
                  breaches.length > 0
                    ? `Active threshold breaches on ${machine.id}: ${breaches.join('; ')}.`
                    : `Preventive diagnostic inspection for ${machine.id} (${machine.healthScore}% health).`,
                recommendedInspection: prediction?.recommendedAction ?? '',
                priority:
                  machine.status === 'High Risk'
                    ? 'Critical'
                    : machine.status === 'Attention'
                      ? 'High'
                      : 'Medium',
                notes: prediction?.recommendedAction ?? '',
              });
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0"
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Create Work Order</span>
          </button>
        </div>
      </div>
    </div>
  );
}
