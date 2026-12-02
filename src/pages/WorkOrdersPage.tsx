import { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  History,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { PaginationBar } from '../components/ui/PaginationBar';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { useFactory } from '../context/FactoryContext';
import type {
  RelatedSensorType,
  UserRole,
  WorkOrder,
  WorkOrderPriority,
  WorkOrderStatus,
} from '../types/factory';
import { paginateItems } from '../utils/factoryMetrics';
import {
  canApproveWorkOrders,
  canAssignWorkOrders,
  canExecuteWorkOrders,
  QUALIFIED_TECHNICIANS,
  WORK_ORDER_STAGES,
} from '../utils/maintenanceWorkflow';

const FILTER_STATUSES: ReadonlyArray<WorkOrderStatus | 'All'> = [
  'All',
  'Pending Review',
  'Approved',
  'Assigned',
  'In Progress',
  'Completed',
  'Rejected',
];

const SENSOR_FILTERS: ReadonlyArray<RelatedSensorType | 'All'> = [
  'All',
  'Temperature',
  'Vibration',
  'Pressure',
  'RPM',
  'Current',
  'AI Risk',
  'General',
];

export function WorkOrdersPage() {
  const {
    workOrders,
    workOrderHistory,
    auditLogs,
    activeRole,
    setActiveRole,
    openWorkOrderModal,
    approveWorkOrder,
    assignWorkOrder,
    updateWorkOrderStatus,
    deleteWorkOrder,
  } = useFactory();

  const [activeTab, setActiveTab] = useState<'queue' | 'audit'>('queue');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<WorkOrderStatus | 'All'>('All');
  const [priorityFilter, setPriorityFilter] = useState<WorkOrderPriority | 'All'>('All');
  const [sensorFilter, setSensorFilter] = useState<RelatedSensorType | 'All'>('All');
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [page, setPage] = useState(1);

  // Per-row technician selection for Approved -> Assigned step
  const [techSelections, setTechSelections] = useState<Record<string, string>>({});
  // History Drawer state
  const [historyWorkOrder, setHistoryWorkOrder] = useState<WorkOrder | null>(null);

  const canApprove = canApproveWorkOrders(activeRole);
  const canAssign = canAssignWorkOrders(activeRole);
  const canExecute = canExecuteWorkOrders(activeRole);

  const stageCounts = useMemo(() => {
    const map: Record<WorkOrderStatus, number> = {
      'Pending Review': 0,
      Approved: 0,
      Assigned: 0,
      'In Progress': 0,
      Completed: 0,
      Rejected: 0,
    };
    for (const wo of workOrders) {
      map[wo.status] = (map[wo.status] ?? 0) + 1;
    }
    return map;
  }, [workOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workOrders.filter((wo) => {
      if (statusFilter !== 'All' && wo.status !== statusFilter) return false;
      if (priorityFilter !== 'All' && wo.priority !== priorityFilter) return false;
      if (sensorFilter !== 'All' && wo.relatedSensor !== sensorFilter) return false;
      if (q) {
        const hay = `${wo.id} ${wo.title} ${wo.machineId} ${wo.machineName} ${wo.assignedTechnician} ${wo.relatedSensor} ${wo.problemDescription}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [workOrders, search, statusFilter, priorityFilter, sensorFilter]);

  const pageSize = 6;
  const paginated = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page]
  );

  const selectedHistoryEvents = useMemo(() => {
    if (!historyWorkOrder) return [];
    return workOrderHistory.filter((ev) => ev.workOrderId === historyWorkOrder.id);
  }, [historyWorkOrder, workOrderHistory]);

  const handleApproval = (
    workOrderId: string,
    decision: 'approved' | 'rejected'
  ) => {
    const res = approveWorkOrder(workOrderId, decision);
    if (!res.ok && res.error) {
      setActionFeedback({ type: 'err', text: res.error });
    } else {
      setActionFeedback({
        type: 'ok',
        text:
          decision === 'approved'
            ? `Work order ${workOrderId} Approved. Next step: assign a qualified technician.`
            : `Work order ${workOrderId} Rejected and logged to audit trail.`,
      });
    }
  };

  const handleAssign = (wo: WorkOrder) => {
    const chosenTech = techSelections[wo.id] || QUALIFIED_TECHNICIANS[0];
    const res = assignWorkOrder(wo.id, chosenTech, wo.scheduledInspection);
    if (!res.ok && res.error) {
      setActionFeedback({ type: 'err', text: res.error });
    } else {
      setActionFeedback({
        type: 'ok',
        text: `Work order ${wo.id} assigned to ${chosenTech} for ${wo.scheduledInspection}.`,
      });
    }
  };

  const handleStatusAdvance = (wo: WorkOrder, nextStatus: 'In Progress' | 'Completed') => {
    const res = updateWorkOrderStatus(wo.id, nextStatus);
    if (!res.ok && res.error) {
      setActionFeedback({ type: 'err', text: res.error });
    } else {
      setActionFeedback({
        type: 'ok',
        text: `Work order ${wo.id} moved from ${wo.status} to ${nextStatus}.`,
      });
    }
  };

  const handleDelete = (workOrderId: string) => {
    const res = deleteWorkOrder(workOrderId);
    if (!res.ok && res.error) {
      setActionFeedback({ type: 'err', text: res.error });
    } else {
      setActionFeedback({
        type: 'ok',
        text: `Work order ${workOrderId} archived from active queue.`,
      });
    }
  };

  return (
    <div className="space-y-5">
      {/* Human Governance & Role Switcher Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0E141F] px-4 py-3">
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-cyan-400" aria-hidden="true" />
          <span>
            Human Governance Gate:{' '}
            <strong className="text-slate-100">{stageCounts['Pending Review']}</strong> pending
            review, <strong className="text-slate-100">{stageCounts.Approved}</strong> ready for
            technician assignment. Physical maintenance is never initiated automatically.
          </span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <label htmlFor="wo-active-role" className="text-slate-400">
            Active Role:
          </label>
          <select
            id="wo-active-role"
            value={activeRole}
            onChange={(e) => {
              setActiveRole(e.target.value as UserRole);
              setActionFeedback(null);
            }}
            className="rounded-lg border border-slate-700 bg-[#070B12] px-2.5 py-1.5 text-xs font-medium text-slate-100 focus:border-cyan-500 focus:outline-none"
          >
            <option value="supervisor">supervisor (Approve &amp; Assign)</option>
            <option value="admin">admin (Approve &amp; Assign)</option>
            <option value="engineer">engineer (Draft &amp; Execute)</option>
            <option value="operator">operator (Draft &amp; Execute)</option>
            <option value="viewer">viewer (Read Only)</option>
          </select>
        </div>
      </div>

      {/* Visual Staged Workflow Pipeline */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
        {WORK_ORDER_STAGES.map((stage, idx) => {
          const active = statusFilter === stage && activeTab === 'queue';
          return (
            <button
              key={stage}
              type="button"
              onClick={() => {
                setActiveTab('queue');
                setStatusFilter(active ? 'All' : stage);
                setPage(1);
              }}
              className={`flex items-center justify-between rounded-xl border p-3 text-left transition-colors ${
                active
                  ? 'border-cyan-500/60 bg-[#131C2B]'
                  : 'border-slate-800 bg-[#0E141F] hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
                  <span className="font-mono text-cyan-400">0{idx + 1}</span>
                  <span className="truncate">{stage}</span>
                </div>
                <div className="mt-1 font-mono text-xl font-semibold text-slate-100 tabular-nums">
                  {stageCounts[stage]}
                </div>
              </div>
              {idx < WORK_ORDER_STAGES.length - 1 ? (
                <ArrowRight className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      {actionFeedback && (
        <div
          role="status"
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
            actionFeedback.type === 'err'
              ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
              : 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
          }`}
        >
          <span>{actionFeedback.text}</span>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="text-slate-400 hover:text-slate-100"
            aria-label="Dismiss status message"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Toolbar & Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#0E141F] p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="Work orders and audit views"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B12] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              onClick={() => setActiveTab('queue')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'queue'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Work Orders ({workOrders.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'audit'}
              onClick={() => setActiveTab('audit')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === 'audit'
                  ? 'bg-cyan-500 text-slate-950'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              <History className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Audit Trail ({auditLogs.length})</span>
            </button>
          </div>

          {activeTab === 'queue' && (
            <>
              <div className="relative min-w-52">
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
                  placeholder="Search ID, machine, technician..."
                  aria-label="Search work orders"
                  className="w-full rounded-lg border border-slate-700 bg-[#070B12] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
                />
              </div>

              <select
                value={priorityFilter}
                onChange={(e) => {
                  setPriorityFilter(e.target.value as WorkOrderPriority | 'All');
                  setPage(1);
                }}
                aria-label="Filter work orders by priority"
                className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                <option value="All">All Priorities</option>
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>

              <select
                value={sensorFilter}
                onChange={(e) => {
                  setSensorFilter(e.target.value as RelatedSensorType | 'All');
                  setPage(1);
                }}
                aria-label="Filter work orders by related sensor"
                className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                {SENSOR_FILTERS.map((s) => (
                  <option key={s} value={s}>
                    {s === 'All' ? 'All Sensors' : s}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as WorkOrderStatus | 'All');
                  setPage(1);
                }}
                aria-label="Filter work orders by workflow status"
                className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
              >
                {FILTER_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st === 'All' ? 'All Workflow Stages' : st}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => openWorkOrderModal()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Create Work Order</span>
        </button>
      </div>

      {/* Main Content Area */}
      {activeTab === 'audit' ? (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
          <div className="border-b border-slate-800 px-5 py-3">
            <h2 className="text-sm font-semibold text-slate-100">
              Immutable Governance &amp; Workflow Audit Trail
            </h2>
            <p className="text-xs text-slate-400">
              Every alert review, work order submission, supervisor approval, technician assignment,
              execution transition, and RBAC denial is recorded with actor role &amp; timestamp.
            </p>
          </div>
          {activeRole === 'viewer' ? (
            <div className="p-6 text-xs text-rose-300">
              Permission denied: Switch from read-only Viewer role to Operator, Engineer, Supervisor,
              or Admin to inspect operational audit logs.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="px-4 py-3 font-medium">Timestamp</th>
                    <th className="px-3 py-3 font-medium">Actor / Role</th>
                    <th className="px-3 py-3 font-medium">Action</th>
                    <th className="px-3 py-3 font-medium">Target</th>
                    <th className="px-3 py-3 font-medium">Outcome</th>
                    <th className="px-4 py-3 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#131C2B]/70">
                      <td className="px-4 py-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {log.createdAt}
                      </td>
                      <td className="px-3 py-3 text-slate-200 whitespace-nowrap">
                        {log.actor}
                      </td>
                      <td className="px-3 py-3 font-mono text-cyan-300 whitespace-nowrap">
                        {log.action}
                      </td>
                      <td className="px-3 py-3 font-mono text-slate-300 whitespace-nowrap">
                        {log.resourceId}
                      </td>
                      <td className="px-3 py-3 whitespace-nowrap">
                        <span
                          className={`rounded px-2 py-0.5 font-mono text-[11px] ${
                            log.outcome === 'success'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {log.outcome}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-300">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="No work orders found"
          description="No maintenance work orders match the active filters. Reset filters or submit a new work order."
          actionLabel="Reset Filters"
          onAction={() => {
            setSearch('');
            setStatusFilter('All');
            setPriorityFilter('All');
            setSensorFilter('All');
            setPage(1);
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-4 py-3 font-medium">Work Order / Inspection Plan</th>
                  <th className="px-3 py-3 font-medium">Sensor</th>
                  <th className="px-3 py-3 font-medium">Priority / Status</th>
                  <th className="px-3 py-3 font-medium">Technician</th>
                  <th className="px-3 py-3 font-medium">Scheduled / Created</th>
                  <th className="px-4 py-3 text-right font-medium">Workflow Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginated.items.map((wo) => (
                  <tr key={wo.id} className="transition-colors hover:bg-[#131C2B]/70">
                    <td className="min-w-[220px] max-w-sm px-4 py-3.5 lg:min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                        <span className="font-mono font-semibold text-cyan-400 whitespace-nowrap">
                          {wo.id}
                        </span>
                        <span className="rounded bg-slate-800/80 px-1.5 py-0.5 font-mono text-[11px] text-slate-200 whitespace-nowrap">
                          {wo.machineId}
                        </span>
                        <span className="text-slate-300">{wo.machineName}</span>
                        {wo.linkedAlertId && (
                          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[11px] text-amber-300 whitespace-nowrap">
                            {wo.linkedAlertId}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 font-medium text-slate-100">{wo.title}</div>
                      <p className="mt-0.5 text-xs text-slate-400 line-clamp-2">
                        {wo.problemDescription}
                      </p>
                      <p className="mt-0.5 text-[11px] text-cyan-300/80 line-clamp-2">
                        Inspection: {wo.recommendedInspection}
                      </p>
                      {wo.approvedBy && (
                        <div className="mt-1 text-[11px] text-emerald-400/90">
                          Approved by {wo.approvedBy} ({wo.approvedAt})
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3.5">
                      <span className="inline-flex rounded-md border border-slate-700 bg-[#070B12] px-2 py-1 font-mono text-xs text-slate-200 whitespace-nowrap">
                        {wo.relatedSensor}
                      </span>
                    </td>
                    <td className="px-3 py-3.5">
                      <div className="flex flex-col items-start gap-1.5">
                        <StatusIndicator status={wo.priority} />
                        <StatusIndicator status={wo.status} />
                      </div>
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-200">
                      {wo.status === 'Approved' ? (
                        <select
                          aria-label={`Select technician for ${wo.id}`}
                          value={techSelections[wo.id] ?? QUALIFIED_TECHNICIANS[0]}
                          onChange={(e) =>
                            setTechSelections((prev) => ({
                              ...prev,
                              [wo.id]: e.target.value,
                            }))
                          }
                          className="max-w-44 rounded-lg border border-slate-700 bg-[#070B12] px-2 py-1 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
                        >
                          {QUALIFIED_TECHNICIANS.map((tech) => (
                            <option key={tech} value={tech}>
                              {tech}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="whitespace-nowrap">{wo.assignedTechnician}</span>
                      )}
                    </td>
                    <td className="px-3 py-3.5 font-mono text-xs text-slate-300 tabular-nums whitespace-nowrap">
                      <div>Insp: {wo.scheduledInspection}</div>
                      <div className="text-[11px] text-slate-500">
                        {wo.estimatedHours}h · Cr {wo.createdAt}
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {wo.status === 'Pending Review' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleApproval(wo.id, 'approved')}
                              title={
                                canApprove
                                  ? 'Approve work order (Pending Review -> Approved)'
                                  : 'Supervisor or Admin role required'
                              }
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                                canApprove
                                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                  : 'border-slate-800 bg-[#0A0F18] text-slate-500 hover:border-rose-500/40'
                              }`}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Approve</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApproval(wo.id, 'rejected')}
                              aria-label={`Reject work order ${wo.id}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#131C2B] px-2 py-1.5 text-xs font-medium text-rose-300 hover:border-rose-500/40 whitespace-nowrap"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Reject</span>
                            </button>
                          </>
                        )}

                        {wo.status === 'Approved' && (
                          <button
                            type="button"
                            onClick={() => handleAssign(wo)}
                            title={
                              canAssign
                                ? 'Assign selected technician (Approved -> Assigned)'
                                : 'Supervisor or Admin role required'
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                              canAssign
                                ? 'border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
                                : 'border-slate-800 bg-[#0A0F18] text-slate-500 hover:border-rose-500/40'
                            }`}
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Assign</span>
                          </button>
                        )}

                        {wo.status === 'Assigned' && (
                          <button
                            type="button"
                            onClick={() => handleStatusAdvance(wo, 'In Progress')}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                              canExecute
                                ? 'border-cyan-500/40 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25'
                                : 'border-slate-800 bg-[#0A0F18] text-slate-500'
                            }`}
                          >
                            Start Work
                          </button>
                        )}

                        {wo.status === 'In Progress' && (
                          <button
                            type="button"
                            onClick={() => handleStatusAdvance(wo, 'Completed')}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                              canExecute
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                : 'border-slate-800 bg-[#0A0F18] text-slate-500'
                            }`}
                          >
                            Complete
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => setHistoryWorkOrder(wo)}
                          aria-label={`View history for ${wo.id}`}
                          title="View transition history"
                          className="rounded-lg border border-slate-700 bg-[#131C2B] p-1.5 text-slate-300 transition-colors hover:border-cyan-500/40 hover:text-cyan-300"
                        >
                          <History className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDelete(wo.id)}
                          aria-label={`Delete work order ${wo.id}`}
                          className="rounded-lg border border-slate-800 p-1.5 text-slate-400 transition-colors hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

      {/* Per-Work-Order Transition History Modal */}
      {historyWorkOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="wo-history-heading"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-[#0E141F] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
              <div>
                <h2 id="wo-history-heading" className="text-base font-semibold text-slate-100">
                  Workflow History · {historyWorkOrder.id}
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  {historyWorkOrder.machineId} · {historyWorkOrder.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryWorkOrder(null)}
                aria-label="Close history dialog"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-96 space-y-3 overflow-y-auto p-5">
              {selectedHistoryEvents.length === 0 ? (
                <p className="text-xs text-slate-400">No recorded state transitions yet.</p>
              ) : (
                selectedHistoryEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg border border-slate-800 bg-[#070B12] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-cyan-300 uppercase">
                        {ev.action}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {ev.createdAt}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-200">
                      {ev.previousStatus ? `${ev.previousStatus} → ${ev.newStatus}` : ev.newStatus}
                    </div>
                    <div className="mt-1 text-slate-400">Actor: {ev.actor}</div>
                    {ev.notes && <p className="mt-1 text-slate-300">{ev.notes}</p>}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
