import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BellOff,
  Check,
  CheckCheck,
  Plus,
  Search,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { PaginationBar } from '../components/ui/PaginationBar';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { useFactory } from '../context/FactoryContext';
import type { AlertMetric, AlertSeverity, AlertStatus } from '../types/factory';
import { paginateItems } from '../utils/factoryMetrics';
import {
  ALERT_METRICS,
  ALERT_SEVERITIES,
  buildWorkOrderPrefillFromAlert,
  canReviewAlerts,
} from '../utils/maintenanceWorkflow';

const VALID_SEVERITIES: ReadonlyArray<AlertSeverity | 'All'> = [
  'All',
  ...ALERT_SEVERITIES,
];
const VALID_STATUSES: ReadonlyArray<AlertStatus | 'All'> = [
  'All',
  'Active',
  'Reviewed',
  'Resolved',
];
const VALID_METRICS: ReadonlyArray<AlertMetric | 'All'> = [
  'All',
  ...ALERT_METRICS,
];

const METRIC_DEFAULTS: Record<
  AlertMetric,
  { measured: string; threshold: string; message: string }
> = {
  Temperature: {
    measured: '91.4 °C',
    threshold: '85.0 °C',
    message: 'High temperature excursion observed on main drive bearing housing.',
  },
  Vibration: {
    measured: '7.25 mm/s',
    threshold: '5.50 mm/s',
    message: 'Abnormal radial vibration spike detected across spindle axis.',
  },
  Pressure: {
    measured: '184.5 bar',
    threshold: '175.0 bar',
    message: 'Pressure anomaly detected on primary hydraulic supply manifold.',
  },
  RPM: {
    measured: '4720 RPM',
    threshold: '4500 RPM',
    message: 'Unusual RPM oscillation detected during loaded cycle transition.',
  },
  Current: {
    measured: '64.8 A',
    threshold: '58.0 A',
    message: 'High current draw sustained above calibrated motor FLA threshold.',
  },
  'AI Risk': {
    measured: '71.0 %',
    threshold: '65.0 %',
    message: 'AI-generated risk notification: 30-day failure probability crossed threshold.',
  },
};

export function AlertsPage() {
  const {
    machines,
    alerts,
    activeRole,
    createAlert,
    markAlertReviewed,
    markAllAlertsReviewed,
    resolveAlert,
    openWorkOrderModal,
  } = useFactory();
  const [searchParams] = useSearchParams();

  const initialSeverity = searchParams.get('severity') as AlertSeverity | null;
  const initialStatus = searchParams.get('status') as AlertStatus | null;
  const initialMetric = searchParams.get('metric') as AlertMetric | null;

  const [search, setSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity | 'All'>(
    initialSeverity && VALID_SEVERITIES.includes(initialSeverity) ? initialSeverity : 'All'
  );
  const [statusFilter, setStatusFilter] = useState<AlertStatus | 'All'>(
    initialStatus && VALID_STATUSES.includes(initialStatus) ? initialStatus : 'All'
  );
  const [metricFilter, setMetricFilter] = useState<AlertMetric | 'All'>(
    initialMetric && VALID_METRICS.includes(initialMetric) ? initialMetric : 'All'
  );
  const [page, setPage] = useState(1);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Create Alert Modal state
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [newMachineId, setNewMachineId] = useState(machines[0]?.id ?? 'PRS-201');
  const [newMetric, setNewMetric] = useState<AlertMetric>('Temperature');
  const [newSeverity, setNewSeverity] = useState<AlertSeverity>('High');
  const [newMeasured, setNewMeasured] = useState(METRIC_DEFAULTS.Temperature.measured);
  const [newThreshold, setNewThreshold] = useState(METRIC_DEFAULTS.Temperature.threshold);
  const [newMessage, setNewMessage] = useState(METRIC_DEFAULTS.Temperature.message);
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    const paramSev = searchParams.get('severity') as AlertSeverity | null;
    if (paramSev && VALID_SEVERITIES.includes(paramSev)) {
      setSeverityFilter(paramSev);
      setPage(1);
    }
    const paramStat = searchParams.get('status') as AlertStatus | null;
    if (paramStat && VALID_STATUSES.includes(paramStat)) {
      setStatusFilter(paramStat);
      setPage(1);
    }
    const paramMetric = searchParams.get('metric') as AlertMetric | null;
    if (paramMetric && VALID_METRICS.includes(paramMetric)) {
      setMetricFilter(paramMetric);
      setPage(1);
    }
  }, [searchParams]);

  const severityCounts = useMemo(() => {
    const counts: Record<AlertSeverity, number> = {
      Critical: 0,
      High: 0,
      Medium: 0,
      Low: 0,
    };
    for (const a of alerts) {
      if (a.status !== 'Resolved') {
        counts[a.severity] = (counts[a.severity] ?? 0) + 1;
      }
    }
    return counts;
  }, [alerts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return alerts.filter((a) => {
      if (severityFilter !== 'All' && a.severity !== severityFilter) return false;
      if (statusFilter !== 'All' && a.status !== statusFilter) return false;
      if (metricFilter !== 'All' && a.metric !== metricFilter) return false;
      if (q) {
        const hay = `${a.id} ${a.machineId} ${a.machineName} ${a.metric} ${a.severity} ${a.message}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [alerts, search, severityFilter, statusFilter, metricFilter]);

  const pageSize = 6;
  const paginated = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page]
  );

  const activeFilteredIds = filtered
    .filter((a) => a.status === 'Active')
    .map((a) => a.id);

  const canAct = canReviewAlerts(activeRole);

  const handleMarkReviewed = async (alertId: string) => {
    const res = await markAlertReviewed(alertId);
    if (!res.ok && res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: `Alert ${alertId} marked as Reviewed.` });
    }
  };

  const handleBulkReview = async () => {
    const res = await markAllAlertsReviewed(activeFilteredIds);
    if (!res.ok && res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({
        type: 'ok',
        text: `Marked ${activeFilteredIds.length} active alert(s) as Reviewed.`,
      });
    }
  };

  const handleResolve = async (alertId: string) => {
    const res = await resolveAlert(alertId);
    if (!res.ok && res.error) {
      setFeedback({ type: 'err', text: res.error });
    } else {
      setFeedback({ type: 'ok', text: `Alert ${alertId} marked as Resolved.` });
    }
  };

  const handleLogAlertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createAlert({
      machineId: newMachineId,
      metric: newMetric,
      severity: newSeverity,
      measuredValue: newMeasured,
      thresholdValue: newThreshold,
      message: newMessage,
    });
    if (!res.ok) {
      setModalError(res.error ?? 'Failed to log alert.');
      return;
    }
    setIsLogModalOpen(false);
    setModalError(null);
    setFeedback({
      type: 'ok',
      text: `Alert ${res.data?.id ?? ''} logged for ${newMachineId} (${newSeverity} ${newMetric}). No physical maintenance initiated.`,
    });
  };

  return (
    <div className="space-y-5">
      {/* Severity Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {ALERT_SEVERITIES.map((sev) => {
          const isSelected = severityFilter === sev;
          return (
            <button
              key={sev}
              type="button"
              onClick={() => {
                setSeverityFilter(isSelected ? 'All' : sev);
                setPage(1);
              }}
              className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-colors ${
                isSelected
                  ? 'border-cyan-500/60 bg-[#131C2B]'
                  : 'border-slate-800 bg-[#0E141F] hover:border-slate-700'
              }`}
            >
              <div>
                <div className="text-xs text-slate-400">Open {sev}</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-slate-100 tabular-nums">
                  {severityCounts[sev]}
                </div>
              </div>
              <StatusIndicator status={sev} />
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            feedback.type === 'err'
              ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
              : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-slate-400 hover:text-slate-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0E141F] p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-56">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search alert ID, machine, sensor..."
              aria-label="Search alerts"
              className="w-full rounded-lg border border-slate-700 bg-[#070B12] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <select
            value={metricFilter}
            onChange={(e) => {
              setMetricFilter(e.target.value as AlertMetric | 'All');
              setPage(1);
            }}
            aria-label="Filter alerts by sensor or type"
            className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Alert Types</option>
            {ALERT_METRICS.map((metric) => (
              <option key={metric} value={metric}>
                {metric}
              </option>
            ))}
          </select>

          <select
            value={severityFilter}
            onChange={(e) => {
              setSeverityFilter(e.target.value as AlertSeverity | 'All');
              setPage(1);
            }}
            aria-label="Filter alerts by severity"
            className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Severities</option>
            {ALERT_SEVERITIES.map((sev) => (
              <option key={sev} value={sev}>
                {sev}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Filter alerts by status"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B12] p-1"
          >
            {VALID_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setPage(1);
                }}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={activeFilteredIds.length === 0}
            onClick={handleBulkReview}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/40 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap"
          >
            <CheckCheck className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
            <span>Mark Active Reviewed ({activeFilteredIds.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setModalError(null);
              setIsLogModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Log Alert</span>
          </button>
        </div>
      </div>

      {/* Alerts List */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={BellOff}
          title="No alerts match your filters"
          description="Clear the search input or reset sensor type, severity, and review filters to inspect full alert history."
          actionLabel="Reset Alert Filters"
          onAction={() => {
            setSearch('');
            setSeverityFilter('All');
            setStatusFilter('All');
            setMetricFilter('All');
            setPage(1);
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-4 py-3 font-medium">Alert / Asset</th>
                  <th className="px-3 py-3 font-medium">Sensor / Type</th>
                  <th className="px-3 py-3 font-medium">Severity</th>
                  <th className="px-3 py-3 font-medium">Status</th>
                  <th className="px-3 py-3 font-medium">Reading / Limit</th>
                  <th className="px-3 py-3 font-medium">Timestamp</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginated.items.map((alert) => (
                  <tr key={alert.id} className="transition-colors hover:bg-[#131C2B]/70">
                    <td className="min-w-[210px] max-w-sm px-4 py-3.5 lg:min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        <span className="font-mono font-semibold text-cyan-400 whitespace-nowrap">
                          {alert.id}
                        </span>
                        <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-200 whitespace-nowrap">
                          {alert.machineId}
                        </span>
                        <span className="text-slate-300">{alert.machineName}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-200">{alert.message}</p>
                      {alert.reviewedBy && (
                        <div className="mt-1 text-[11px] text-cyan-300/80">
                          Reviewed by {alert.reviewedBy} ({alert.reviewedAt})
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3.5">
                      <span className="inline-flex rounded-md border border-slate-700 bg-[#070B12] px-2 py-1 font-mono text-xs text-slate-200 whitespace-nowrap">
                        {alert.metric}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <StatusIndicator status={alert.severity} />
                    </td>
                    <td className="px-3 py-3.5">
                      <StatusIndicator status={alert.status} />
                    </td>
                    <td className="px-3 py-3.5 font-mono text-xs tabular-nums whitespace-nowrap">
                      <div className="text-slate-100">{alert.measuredValue}</div>
                      <div className="text-slate-500">Limit {alert.thresholdValue}</div>
                    </td>
                    <td className="px-3 py-3.5 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {alert.createdAt}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {alert.status === 'Active' && (
                          <button
                            type="button"
                            onClick={() => handleMarkReviewed(alert.id)}
                            aria-label={`Mark alert ${alert.id} as reviewed`}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                              canAct
                                ? 'border-slate-700 bg-[#131C2B] text-slate-200 hover:border-cyan-500/40'
                                : 'border-slate-800 bg-[#0A0F18] text-slate-500'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 text-cyan-400" aria-hidden="true" />
                            <span>Mark as Reviewed</span>
                          </button>
                        )}
                        {alert.status !== 'Resolved' && (
                          <button
                            type="button"
                            onClick={() => handleResolve(alert.id)}
                            aria-label={`Resolve alert ${alert.id}`}
                            className="rounded-lg border border-slate-700 bg-[#131C2B] px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:border-emerald-500/40 whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            openWorkOrderModal(buildWorkOrderPrefillFromAlert(alert))
                          }
                          aria-label={`Generate work order from alert ${alert.id}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 whitespace-nowrap"
                        >
                          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Generate WO</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={paginated.currentPage}
            totalPages={paginated.totalPages}
            totalItems={paginated.totalItems}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      )}

      {/* Log New Alert Modal */}
      {isLogModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="log-alert-heading"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0E141F] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div>
                <h2 id="log-alert-heading" className="text-lg font-semibold text-slate-100">
                  Log Sensor / AI Risk Alert
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  Record a simulated anomaly or AI risk alert into the plant audit ledger.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsLogModalOpen(false)}
                aria-label="Close alert dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleLogAlertSubmit} className="space-y-4 p-5">
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <span>
                  Advisory only: Logging an alert does not automatically trigger machinery control
                  or dispatch physical maintenance.
                </span>
              </div>

              {modalError && (
                <div
                  role="alert"
                  className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
                >
                  {modalError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="alert-machine" className="block text-xs font-medium text-slate-300">
                    Machine
                  </label>
                  <select
                    id="alert-machine"
                    value={newMachineId}
                    onChange={(e) => setNewMachineId(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  >
                    {machines.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id} — {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="alert-metric" className="block text-xs font-medium text-slate-300">
                    Alert Category
                  </label>
                  <select
                    id="alert-metric"
                    value={newMetric}
                    onChange={(e) => {
                      const next = e.target.value as AlertMetric;
                      setNewMetric(next);
                      setNewMeasured(METRIC_DEFAULTS[next].measured);
                      setNewThreshold(METRIC_DEFAULTS[next].threshold);
                      setNewMessage(METRIC_DEFAULTS[next].message);
                    }}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  >
                    {ALERT_METRICS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="alert-severity" className="block text-xs font-medium text-slate-300">
                    Severity
                  </label>
                  <select
                    id="alert-severity"
                    value={newSeverity}
                    onChange={(e) => setNewSeverity(e.target.value as AlertSeverity)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  >
                    {ALERT_SEVERITIES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="alert-measured" className="block text-xs font-medium text-slate-300">
                    Measured Value
                  </label>
                  <input
                    id="alert-measured"
                    type="text"
                    value={newMeasured}
                    onChange={(e) => setNewMeasured(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="alert-threshold" className="block text-xs font-medium text-slate-300">
                    Threshold Limit
                  </label>
                  <input
                    id="alert-threshold"
                    type="text"
                    value={newThreshold}
                    onChange={(e) => setNewThreshold(e.target.value)}
                    className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="alert-message" className="block text-xs font-medium text-slate-300">
                  Alert Description
                </label>
                <textarea
                  id="alert-message"
                  rows={2}
                  value={newMessage}
                  onChange={(e) => setNewMessage(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
                <button
                  type="button"
                  onClick={() => setIsLogModalOpen(false)}
                  className="rounded-lg border border-slate-700 bg-[#131C2B] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
                >
                  Record Alert
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
