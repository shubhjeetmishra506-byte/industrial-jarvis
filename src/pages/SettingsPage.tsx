import React, { useState } from 'react';
import { CheckCircle2, RotateCcw, Save } from 'lucide-react';
import { useFactory } from '../context/FactoryContext';
import type { FactorySettings, UserRole } from '../types/factory';

export function SettingsPage() {
  const { settings, activeRole, setActiveRole, updateSettings, resetDemoData } =
    useFactory();
  const [draft, setDraft] = useState<FactorySettings>(settings);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.plantName.trim()) {
      setValidationError('Plant facility name is required.');
      return;
    }
    if (draft.telemetryPollingSec < 2 || draft.telemetryPollingSec > 60) {
      setValidationError('Telemetry polling interval must be between 2 and 60 seconds.');
      return;
    }
    setValidationError(null);
    updateSettings(draft);
    setSavedNotice('Calibration thresholds and stream preferences saved.');
    window.setTimeout(() => setSavedNotice(null), 4000);
  };

  const handleReset = () => {
    resetDemoData();
    setSavedNotice('Factory telemetry, alerts, work orders, and settings reset to factory defaults.');
    window.setTimeout(() => setSavedNotice(null), 4000);
  };

  return (
    <form onSubmit={handleSave} className="max-w-4xl space-y-6">
      {savedNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-950/30 px-4 py-3 text-sm text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{savedNotice}</span>
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-sm text-rose-200"
        >
          {validationError}
        </div>
      )}

      {/* Facility & Telemetry Stream */}
      <section className="rounded-xl border border-slate-800 bg-[#0E141F] p-5">
        <h2 className="text-base font-semibold text-slate-100">
          Facility &amp; Telemetry Stream
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Configure facility identifier, RBAC operator role, and client-side live telemetry polling cadence.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="set-plant-name" className="block text-xs font-medium text-slate-300">
              Facility Name
            </label>
            <input
              id="set-plant-name"
              type="text"
              value={draft.plantName}
              onChange={(e) => setDraft({ ...draft, plantName: e.target.value })}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="set-polling" className="block text-xs font-medium text-slate-300">
              Polling Interval (seconds)
            </label>
            <input
              id="set-polling"
              type="number"
              min={2}
              max={60}
              value={draft.telemetryPollingSec}
              onChange={(e) =>
                setDraft({ ...draft, telemetryPollingSec: Number(e.target.value) })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="set-role" className="block text-xs font-medium text-slate-300">
              Active Permission Role
            </label>
            <select
              id="set-role"
              value={activeRole}
              onChange={(e) => setActiveRole(e.target.value as UserRole)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="supervisor">supervisor (Approve WO)</option>
              <option value="admin">admin (Full Governance)</option>
              <option value="engineer">engineer (Draft Only)</option>
              <option value="operator">operator (Draft Only)</option>
              <option value="viewer">viewer (Read Only)</option>
            </select>
          </div>
        </div>

        <div className="mt-4 space-y-3 border-t border-slate-800 pt-4">
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm text-slate-200">
            <span>Enable real-time telemetry simulation stream</span>
            <input
              type="checkbox"
              checked={draft.liveStreamEnabled}
              onChange={(e) =>
                setDraft({ ...draft, liveStreamEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-cyan-500"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm text-slate-200">
            <span>Email dispatch notifications on Critical alerts (backend integration pending)</span>
            <input
              type="checkbox"
              checked={draft.emailAlertsEnabled}
              onChange={(e) =>
                setDraft({ ...draft, emailAlertsEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-cyan-500"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm text-slate-200">
            <span>Auto-draft work order when failure risk exceeds 80%</span>
            <input
              type="checkbox"
              checked={draft.autoCreateWorkOrderOnCritical}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  autoCreateWorkOrderOnCritical: e.target.checked,
                })
              }
              className="h-4 w-4 accent-cyan-500"
            />
          </label>
        </div>
      </section>

      {/* Sensor Calibration Thresholds */}
      <section className="rounded-xl border border-slate-800 bg-[#0E141F] p-5">
        <h2 className="text-base font-semibold text-slate-100">
          Sensor Alert Thresholds
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">
          These thresholds govern reference lines across Overview &amp; Sensor Analytics charts and anomaly detection.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="th-temp" className="block text-xs font-medium text-slate-300">
              Max Temperature (°C)
            </label>
            <input
              id="th-temp"
              type="number"
              value={draft.thresholds.maxTemperatureC}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  thresholds: {
                    ...draft.thresholds,
                    maxTemperatureC: Number(e.target.value),
                  },
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="th-vib" className="block text-xs font-medium text-slate-300">
              Max Vibration RMS (mm/s)
            </label>
            <input
              id="th-vib"
              type="number"
              step="0.1"
              value={draft.thresholds.maxVibrationMmS}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  thresholds: {
                    ...draft.thresholds,
                    maxVibrationMmS: Number(e.target.value),
                  },
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="th-press" className="block text-xs font-medium text-slate-300">
              Max Pressure (bar)
            </label>
            <input
              id="th-press"
              type="number"
              value={draft.thresholds.maxPressureBar}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  thresholds: {
                    ...draft.thresholds,
                    maxPressureBar: Number(e.target.value),
                  },
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="th-amps" className="block text-xs font-medium text-slate-300">
              Max Motor Current (A)
            </label>
            <input
              id="th-amps"
              type="number"
              value={draft.thresholds.maxCurrentAmps}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  thresholds: {
                    ...draft.thresholds,
                    maxCurrentAmps: Number(e.target.value),
                  },
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="th-health" className="block text-xs font-medium text-slate-300">
              Min Nominal Health Score (%)
            </label>
            <input
              id="th-health"
              type="number"
              min={10}
              max={95}
              value={draft.thresholds.minHealthScore}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  thresholds: {
                    ...draft.thresholds,
                    minHealthScore: Number(e.target.value),
                  },
                })
              }
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-rose-500/40 hover:text-rose-300 whitespace-nowrap"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Reset Demo Data</span>
        </button>

        <button
          type="submit"
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Save Settings</span>
        </button>
      </div>
    </form>
  );
}
