import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  SEED_ALERTS,
  SEED_AUDIT_LOGS,
  SEED_MACHINES,
  SEED_PREDICTIONS,
  SEED_REPORTS,
  SEED_WORK_ORDERS,
  SEED_WORK_ORDER_HISTORY,
} from '../data/seedFactoryData';
import type {
  AlertItem,
  AlertMetric,
  AlertSeverity,
  AuditLogEntry,
  FactoryReport,
  FactorySettings,
  JarvisLanguage,
  JarvisMessage,
  Machine,
  PlantZone,
  PredictionRecord,
  RelatedSensorType,
  ReportCategory,
  UserRole,
  WorkOrder,
  WorkOrderDraftPreview,
  WorkOrderHistoryEvent,
  WorkOrderPriority,
  WorkOrderStatus,
} from '../types/factory';
import { computeFactoryKpis, type FactoryKpiSummary } from '../utils/factoryMetrics';
import { resolveJarvisCommand } from '../utils/jarvisVoiceEngine';
import {
  canReviewAlerts,
  getRecommendedInspectionForSensor,
  getRoleActorLabel,
  validateAlertCreation,
  validateWorkOrderTransition,
} from '../utils/maintenanceWorkflow';

const STORAGE_KEYS = {
  alerts: 'jarvis_alerts_v2',
  workOrders: 'jarvis_work_orders_v2',
  workOrderHistory: 'jarvis_wo_history_v2',
  auditLogs: 'jarvis_audit_logs_v2',
  reports: 'jarvis_reports_v1',
  settings: 'jarvis_settings_v1',
  role: 'jarvis_role_v1',
  jarvisLang: 'jarvis_lang_v1',
};

function loadFromStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

let auditIdSeq = 0;
function nextAuditId(): string {
  auditIdSeq += 1;
  return `AUD-${Date.now().toString(36)}-${auditIdSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

let historyIdSeq = 0;
function nextHistoryId(): string {
  historyIdSeq += 1;
  return `WOH-${Date.now().toString(36)}-${historyIdSeq}-${Math.random().toString(36).slice(2, 6)}`;
}

export interface NewAlertInput {
  machineId: string;
  metric: AlertMetric;
  severity: AlertSeverity;
  measuredValue: string;
  thresholdValue: string;
  message: string;
}

export interface NewWorkOrderInput {
  title: string;
  machineId: string;
  relatedSensor?: RelatedSensorType;
  problemDescription?: string;
  recommendedInspection?: string;
  priority: WorkOrderPriority;
  assignee?: string;
  scheduledInspection?: string;
  dueDate: string;
  estimatedHours: number;
  notes: string;
  linkedAlertId?: string;
}

export interface NewReportInput {
  title: string;
  category: ReportCategory;
  zoneScope: PlantZone | 'All Zones';
  dateRange: string;
}

export interface JarvisSendResult {
  replyText: string;
  language: JarvisLanguage;
  navigationTarget?: string;
  blocked?: boolean;
}

export interface ActionResult<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

interface FactoryContextValue {
  machines: Machine[];
  predictions: PredictionRecord[];
  alerts: AlertItem[];
  workOrders: WorkOrder[];
  workOrderHistory: WorkOrderHistoryEvent[];
  auditLogs: AuditLogEntry[];
  reports: FactoryReport[];
  settings: FactorySettings;
  kpis: FactoryKpiSummary;
  activeRole: UserRole;
  isLoading: boolean;
  errorMessage: string | null;
  selectedMachineId: string | null;
  isWorkOrderModalOpen: boolean;
  workOrderPrefill: Partial<NewWorkOrderInput> | null;
  jarvisMessages: JarvisMessage[];
  jarvisLanguage: JarvisLanguage;
  voiceOutputEnabled: boolean;
  isJarvisSending: boolean;
  setActiveRole: (role: UserRole) => void;
  setJarvisLanguage: (lang: JarvisLanguage) => void;
  setVoiceOutputEnabled: (enabled: boolean) => void;
  openMachineDetail: (machineId: string) => void;
  closeMachineDetail: () => void;
  openWorkOrderModal: (prefill?: Partial<NewWorkOrderInput>) => void;
  closeWorkOrderModal: () => void;
  createAlert: (input: NewAlertInput) => Promise<ActionResult<AlertItem>>;
  markAlertReviewed: (alertId: string) => Promise<ActionResult>;
  markAllAlertsReviewed: (alertIds: string[]) => Promise<ActionResult>;
  resolveAlert: (alertId: string) => Promise<ActionResult>;
  createWorkOrder: (input: NewWorkOrderInput) => WorkOrder;
  approveWorkOrder: (
    workOrderId: string,
    decision: 'approved' | 'rejected',
    approvalNotes?: string
  ) => ActionResult;
  assignWorkOrder: (
    workOrderId: string,
    assignedTechnician: string,
    scheduledInspection?: string,
    notes?: string
  ) => ActionResult;
  updateWorkOrderStatus: (
    workOrderId: string,
    status: WorkOrderStatus,
    notes?: string
  ) => ActionResult;
  deleteWorkOrder: (workOrderId: string) => ActionResult;
  generateReport: (input: NewReportInput) => FactoryReport;
  updateSettings: (nextSettings: FactorySettings) => void;
  toggleLiveStream: () => void;
  refreshTelemetry: () => void;
  clearError: () => void;
  resetDemoData: () => void;
  sendJarvisCommand: (
    promptText: string,
    languageOverride?: JarvisLanguage,
    focusMachineId?: string
  ) => Promise<JarvisSendResult | null>;
  confirmJarvisWorkOrderDraft: (
    messageId: string,
    draft: WorkOrderDraftPreview
  ) => { ok: boolean; workOrder?: WorkOrder; error?: string };
  discardJarvisWorkOrderDraft: (messageId: string) => void;
  clearJarvisHistory: () => Promise<void>;
}

const FactoryContext = createContext<FactoryContextValue | undefined>(undefined);

function nowStamp(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

export function FactoryProvider({ children }: { children: React.ReactNode }) {
  const [machines, setMachines] = useState<Machine[]>(SEED_MACHINES);
  const [predictions] = useState<PredictionRecord[]>(SEED_PREDICTIONS);
  const [alerts, setAlerts] = useState<AlertItem[]>(() =>
    loadFromStorage(STORAGE_KEYS.alerts, SEED_ALERTS)
  );
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>(() =>
    loadFromStorage(STORAGE_KEYS.workOrders, SEED_WORK_ORDERS)
  );
  const [workOrderHistory, setWorkOrderHistory] = useState<WorkOrderHistoryEvent[]>(() =>
    loadFromStorage(STORAGE_KEYS.workOrderHistory, SEED_WORK_ORDER_HISTORY)
  );
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() =>
    loadFromStorage(STORAGE_KEYS.auditLogs, SEED_AUDIT_LOGS)
  );
  const [reports, setReports] = useState<FactoryReport[]>(() =>
    loadFromStorage(STORAGE_KEYS.reports, SEED_REPORTS)
  );
  const [settings, setSettings] = useState<FactorySettings>(() =>
    loadFromStorage(STORAGE_KEYS.settings, DEFAULT_SETTINGS)
  );
  const [activeRole, setActiveRoleState] = useState<UserRole>(() =>
    loadFromStorage<UserRole>(STORAGE_KEYS.role, 'supervisor')
  );
  const [jarvisLanguage, setJarvisLanguageState] = useState<JarvisLanguage>(() =>
    loadFromStorage<JarvisLanguage>(STORAGE_KEYS.jarvisLang, 'en-US')
  );
  const [voiceOutputEnabled, setVoiceOutputEnabled] = useState<boolean>(true);
  const [isJarvisSending, setIsJarvisSending] = useState<boolean>(false);

  const initialKpis = useMemo(() => computeFactoryKpis(SEED_MACHINES), []);
  const [jarvisMessages, setJarvisMessages] = useState<JarvisMessage[]>([
    {
      id: 'init-1',
      role: 'assistant',
      source: 'backend-engine',
      language: 'en-US',
      timestamp: new Date().toISOString().slice(11, 16),
      content: `Industrial JARVIS Voice & Diagnostics active. Monitoring ${initialKpis.totalMachines} assets (Average Health: ${initialKpis.averageHealthScore}%, High Failure Risk: ${initialKpis.highRiskMachines}). Ask in English or Hindi, or click a quick command.`,
    },
  ]);

  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedMachineId, setSelectedMachineId] = useState<string | null>(null);
  const [isWorkOrderModalOpen, setIsWorkOrderModalOpen] = useState(false);
  const [workOrderPrefill, setWorkOrderPrefill] =
    useState<Partial<NewWorkOrderInput> | null>(null);

  const appendAudit = (entry: AuditLogEntry) => {
    setAuditLogs((prev) => [entry, ...prev].slice(0, 250));
  };

  const appendWoHistory = (event: WorkOrderHistoryEvent) => {
    setWorkOrderHistory((prev) => [event, ...prev]);
  };

  const setActiveRole = (role: UserRole) => {
    setActiveRoleState(role);
    setErrorMessage(null);
    try {
      localStorage.setItem(STORAGE_KEYS.role, JSON.stringify(role));
    } catch {
      // Ignore storage quota issues
    }
  };

  const setJarvisLanguage = (lang: JarvisLanguage) => {
    setJarvisLanguageState(lang);
    try {
      localStorage.setItem(STORAGE_KEYS.jarvisLang, JSON.stringify(lang));
    } catch {
      // Ignore storage quota issues
    }
  };

  // Hydrate live server alerts/work orders/audit logs when local storage has not been customized yet
  useEffect(() => {
    let active = true;
    fetch('/api/factory/state')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            alerts?: AlertItem[];
            workOrders?: WorkOrder[];
            workOrderHistory?: WorkOrderHistoryEvent[];
            auditLogs?: AuditLogEntry[];
          } | null
        ) => {
          if (!active || !data) return;
          if (!localStorage.getItem(STORAGE_KEYS.alerts) && data.alerts) {
            setAlerts(data.alerts);
          }
          if (!localStorage.getItem(STORAGE_KEYS.workOrders) && data.workOrders) {
            setWorkOrders(data.workOrders);
          }
          if (!localStorage.getItem(STORAGE_KEYS.workOrderHistory) && data.workOrderHistory) {
            setWorkOrderHistory(data.workOrderHistory);
          }
          if (!localStorage.getItem(STORAGE_KEYS.auditLogs) && data.auditLogs) {
            setAuditLogs(data.auditLogs);
          }
        }
      )
      .catch(() => {
        // Fallback smoothly to deterministic seed state
      });

    fetch('/api/jarvis/history')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { messages?: JarvisMessage[] } | null) => {
        if (active && data?.messages && data.messages.length > 0) {
          setJarvisMessages(data.messages);
        }
      })
      .catch(() => {
        // Keep initial welcome state
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.alerts, JSON.stringify(alerts));
    } catch {
      // Ignore storage quota issues
    }
  }, [alerts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.workOrders, JSON.stringify(workOrders));
    } catch {
      // Ignore storage quota issues
    }
  }, [workOrders]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.workOrderHistory,
        JSON.stringify(workOrderHistory)
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [workOrderHistory]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.auditLogs, JSON.stringify(auditLogs));
    } catch {
      // Ignore storage quota issues
    }
  }, [auditLogs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.reports, JSON.stringify(reports));
    } catch {
      // Ignore storage quota issues
    }
  }, [reports]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.settings, JSON.stringify(settings));
    } catch {
      // Ignore storage quota issues
    }
  }, [settings]);

  // Controlled telemetry micro-jitter when live stream is active
  useEffect(() => {
    if (!settings.liveStreamEnabled) {
      return;
    }

    const intervalMs = Math.max(2000, settings.telemetryPollingSec * 1000);
    const timer = window.setInterval(() => {
      setMachines((prev) =>
        prev.map((m, idx) => {
          const phase = ((Date.now() / 1000 + idx) % 6) - 3;
          const tempDelta = Number((phase * 0.15).toFixed(1));
          const vibDelta = Number((phase * 0.03).toFixed(2));
          const ampDelta = Number((phase * 0.12).toFixed(1));

          const nextTemp = Number(Math.max(35, m.sensors.temperatureC + tempDelta).toFixed(1));
          const nextVib = Number(Math.max(0.5, m.sensors.vibrationMmS + vibDelta).toFixed(2));
          const nextAmps = Number(Math.max(12, m.sensors.currentAmps + ampDelta).toFixed(1));

          const latestPoint = m.history[m.history.length - 1];
          const updatedHistory = [
            ...m.history.slice(0, -1),
            {
              ...latestPoint,
              temperatureC: nextTemp,
              vibrationMmS: nextVib,
              currentAmps: nextAmps,
            },
          ];

          return {
            ...m,
            sensors: {
              ...m.sensors,
              temperatureC: nextTemp,
              vibrationMmS: nextVib,
              currentAmps: nextAmps,
            },
            history: updatedHistory,
          };
        })
      );
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [settings.liveStreamEnabled, settings.telemetryPollingSec]);

  const kpis = useMemo(() => computeFactoryKpis(machines), [machines]);

  const openMachineDetail = (machineId: string) => {
    setSelectedMachineId(machineId);
  };

  const closeMachineDetail = () => {
    setSelectedMachineId(null);
  };

  const openWorkOrderModal = (prefill?: Partial<NewWorkOrderInput>) => {
    setWorkOrderPrefill(prefill ?? null);
    setIsWorkOrderModalOpen(true);
  };

  const closeWorkOrderModal = () => {
    setIsWorkOrderModalOpen(false);
    setWorkOrderPrefill(null);
  };

  const createAlert = async (input: NewAlertInput): Promise<ActionResult<AlertItem>> => {
    if (!canReviewAlerts(activeRole)) {
      const msg = `Permission denied for role "${activeRole}": Switch to Operator, Engineer, Supervisor, or Admin to log alerts.`;
      appendAudit({
        id: nextAuditId(),
        actor: getRoleActorLabel(activeRole),
        actorRole: activeRole,
        action: 'alert.create_denied',
        resourceType: 'alert',
        resourceId: 'new',
        outcome: 'denied',
        details: msg,
        createdAt: nowStamp(),
      });
      return { ok: false, error: msg };
    }

    const validation = validateAlertCreation(input);
    if (!validation.ok) {
      return { ok: false, error: validation.error };
    }

    const machine = machines.find((m) => m.id === input.machineId) ?? machines[0];
    const nextNum =
      alerts.reduce((max, a) => {
        const n = Number(a.id.replace(/\D/g, ''));
        return Number.isFinite(n) && n > max ? n : max;
      }, 9041) + 1;

    const localAlert: AlertItem = {
      id: `ALT-${nextNum}`,
      machineId: machine.id,
      machineName: machine.name,
      zone: machine.zone,
      severity: input.severity,
      status: 'Active',
      metric: input.metric,
      measuredValue: input.measuredValue.trim(),
      thresholdValue: input.thresholdValue.trim(),
      message: input.message.trim(),
      isSimulated: true,
      createdAt: nowStamp(),
    };

    try {
      const res = await fetch('/api/factory/alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, role: activeRole }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        return { ok: false, error: err.error ?? 'Failed to log alert on server.' };
      }
      const data = (await res.json()) as { alert: AlertItem; auditLog?: AuditLogEntry };
      setAlerts((prev) => [data.alert, ...prev]);
      if (data.auditLog) appendAudit(data.auditLog);
      return { ok: true, data: data.alert };
    } catch {
      setAlerts((prev) => [localAlert, ...prev]);
      appendAudit({
        id: nextAuditId(),
        actor: getRoleActorLabel(activeRole),
        actorRole: activeRole,
        action: 'alert.created',
        resourceType: 'alert',
        resourceId: localAlert.id,
        outcome: 'success',
        details: `Logged ${localAlert.severity} ${localAlert.metric} alert on ${localAlert.machineId}.`,
        createdAt: nowStamp(),
      });
      return { ok: true, data: localAlert };
    }
  };

  const markAlertReviewed = async (alertId: string): Promise<ActionResult> => {
    if (!canReviewAlerts(activeRole)) {
      const msg = `Permission denied for role "${activeRole}": Viewer role cannot mark alerts as reviewed.`;
      return { ok: false, error: msg };
    }

    const stamp = nowStamp();
    const reviewer = getRoleActorLabel(activeRole);
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId && a.status !== 'Resolved'
          ? { ...a, status: 'Reviewed', reviewedBy: reviewer, reviewedAt: stamp }
          : a
      )
    );
    appendAudit({
      id: nextAuditId(),
      actor: reviewer,
      actorRole: activeRole,
      action: 'alert.reviewed',
      resourceType: 'alert',
      resourceId: alertId,
      outcome: 'success',
      details: `Marked alert ${alertId} as Reviewed.`,
      createdAt: stamp,
    });

    fetch(`/api/factory/alerts/${encodeURIComponent(alertId)}/review`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: activeRole }),
    }).catch(() => {
      // Non-blocking sync
    });

    return { ok: true };
  };

  const markAllAlertsReviewed = async (alertIds: string[]): Promise<ActionResult> => {
    if (!canReviewAlerts(activeRole)) {
      return {
        ok: false,
        error: `Permission denied for role "${activeRole}": Viewer role cannot review alerts.`,
      };
    }

    const idSet = new Set(alertIds);
    const stamp = nowStamp();
    const reviewer = getRoleActorLabel(activeRole);
    let count = 0;

    setAlerts((prev) =>
      prev.map((a) => {
        if (idSet.has(a.id) && a.status === 'Active') {
          count += 1;
          return { ...a, status: 'Reviewed', reviewedBy: reviewer, reviewedAt: stamp };
        }
        return a;
      })
    );

    if (alertIds.length > 0) {
      appendAudit({
        id: nextAuditId(),
        actor: reviewer,
        actorRole: activeRole,
        action: 'alert.bulk_reviewed',
        resourceType: 'alert',
        resourceId: `${alertIds.length} alerts`,
        outcome: 'success',
        details: `Marked ${count || alertIds.length} active alert(s) as Reviewed.`,
        createdAt: stamp,
      });

      fetch('/api/factory/alerts/bulk-review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ alertIds, role: activeRole }),
      }).catch(() => {
        // Non-blocking sync
      });
    }

    return { ok: true };
  };

  const resolveAlert = async (alertId: string): Promise<ActionResult> => {
    if (!canReviewAlerts(activeRole)) {
      return {
        ok: false,
        error: `Permission denied for role "${activeRole}": Viewer role cannot resolve alerts.`,
      };
    }

    const stamp = nowStamp();
    const reviewer = getRoleActorLabel(activeRole);
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === alertId
          ? {
              ...a,
              status: 'Resolved',
              reviewedBy: a.reviewedBy ?? reviewer,
              reviewedAt: a.reviewedAt ?? stamp,
              resolvedAt: stamp,
            }
          : a
      )
    );
    appendAudit({
      id: nextAuditId(),
      actor: reviewer,
      actorRole: activeRole,
      action: 'alert.resolved',
      resourceType: 'alert',
      resourceId: alertId,
      outcome: 'success',
      details: `Marked alert ${alertId} as Resolved.`,
      createdAt: stamp,
    });

    fetch(`/api/factory/alerts/${encodeURIComponent(alertId)}/resolve`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: activeRole }),
    }).catch(() => {
      // Non-blocking sync
    });

    return { ok: true };
  };

  const createWorkOrder = (input: NewWorkOrderInput): WorkOrder => {
    const machine = machines.find((m) => m.id === input.machineId) ?? machines[0];
    const existingMax = workOrders.reduce((max, wo) => {
      const n = Number(wo.id.replace(/\D/g, ''));
      return Number.isFinite(n) && n > max ? n : max;
    }, 4812);
    const nextNum = existingMax + 1;
    const stamp = nowStamp();
    const relatedSensor: RelatedSensorType = input.relatedSensor ?? 'General';
    const problemDescription = (input.problemDescription ?? input.notes ?? '').trim();
    const recommendedInspection =
      (input.recommendedInspection ?? '').trim() ||
      getRecommendedInspectionForSensor(relatedSensor, machine.id);
    const scheduledInspection =
      (input.scheduledInspection ?? input.dueDate ?? '').trim() ||
      new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);

    const created: WorkOrder = {
      id: `WO-${nextNum}`,
      title: input.title.trim(),
      machineId: machine.id,
      machineName: machine.name,
      zone: machine.zone,
      relatedSensor,
      problemDescription,
      recommendedInspection,
      priority: input.priority,
      status: 'Pending Review',
      approvalStatus: 'pending_review',
      requestedBy: getRoleActorLabel(activeRole),
      assignedTechnician: 'Unassigned',
      scheduledInspection,
      dueDate: scheduledInspection,
      estimatedHours: input.estimatedHours,
      notes: problemDescription,
      linkedAlertId: input.linkedAlertId,
      createdAt: stamp,
    };

    setWorkOrders((prev) => [created, ...prev]);

    appendWoHistory({
      id: nextHistoryId(),
      workOrderId: created.id,
      actor: getRoleActorLabel(activeRole),
      actorRole: activeRole,
      action: 'created',
      previousStatus: null,
      newStatus: 'Pending Review',
      notes: `Drafted for ${created.machineId} (${created.relatedSensor}); awaiting human supervisor approval.`,
      createdAt: stamp,
    });

    appendAudit({
      id: nextAuditId(),
      actor: getRoleActorLabel(activeRole),
      actorRole: activeRole,
      action: 'work_order.created',
      resourceType: 'work_order',
      resourceId: created.id,
      outcome: 'success',
      details: `Created ${created.priority} work order for ${created.machineId} (${created.relatedSensor}) in Pending Review.`,
      createdAt: stamp,
    });

    if (input.linkedAlertId) {
      markAlertReviewed(input.linkedAlertId).catch(() => {});
    }

    fetch('/api/factory/work-orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workOrder: created, role: activeRole }),
    }).catch(() => {
      // Local state still retains Pending Review work order
    });

    return created;
  };

  const approveWorkOrder = (
    workOrderId: string,
    decision: 'approved' | 'rejected',
    approvalNotes?: string
  ): ActionResult => {
    const target = workOrders.find((wo) => wo.id === workOrderId);
    if (!target) {
      return { ok: false, error: `Work order ${workOrderId} not found.` };
    }

    const targetStatus: WorkOrderStatus = decision === 'approved' ? 'Approved' : 'Rejected';
    const check = validateWorkOrderTransition({
      workOrder: target,
      targetStatus,
      role: activeRole,
    });

    if (!check.ok) {
      appendAudit({
        id: nextAuditId(),
        actor: getRoleActorLabel(activeRole),
        actorRole: activeRole,
        action: `work_order.${decision}_denied`,
        resourceType: 'work_order',
        resourceId: workOrderId,
        outcome: 'denied',
        details: check.error ?? 'Approval transition blocked.',
        createdAt: nowStamp(),
      });
      return { ok: false, error: check.error };
    }

    const stamp = nowStamp();
    const approverLabel = getRoleActorLabel(activeRole);
    const notesText = (approvalNotes ?? '').trim() || `Human decision: ${targetStatus}`;

    setWorkOrders((prev) =>
      prev.map((wo) =>
        wo.id === workOrderId
          ? {
              ...wo,
              approvalStatus: decision,
              status: targetStatus,
              approvedBy: approverLabel,
              approvedAt: stamp,
              approvalNotes: notesText,
            }
          : wo
      )
    );

    appendWoHistory({
      id: nextHistoryId(),
      workOrderId,
      actor: approverLabel,
      actorRole: activeRole,
      action: decision,
      previousStatus: target.status,
      newStatus: targetStatus,
      notes: notesText,
      createdAt: stamp,
    });

    appendAudit({
      id: nextAuditId(),
      actor: approverLabel,
      actorRole: activeRole,
      action: `work_order.${decision}`,
      resourceType: 'work_order',
      resourceId: workOrderId,
      outcome: 'success',
      details: `${targetStatus} ${workOrderId} (${target.machineId}).`,
      createdAt: stamp,
    });

    fetch(`/api/factory/work-orders/${encodeURIComponent(workOrderId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision,
        approvalNotes: notesText,
        role: activeRole,
      }),
    }).catch(() => {
      // Non-blocking UI sync
    });

    return { ok: true };
  };

  const assignWorkOrder = (
    workOrderId: string,
    assignedTechnician: string,
    scheduledInspection?: string,
    notes?: string
  ): ActionResult => {
    const target = workOrders.find((wo) => wo.id === workOrderId);
    if (!target) {
      return { ok: false, error: `Work order ${workOrderId} not found.` };
    }

    const check = validateWorkOrderTransition({
      workOrder: target,
      targetStatus: 'Assigned',
      role: activeRole,
      assignedTechnician,
    });

    if (!check.ok) {
      appendAudit({
        id: nextAuditId(),
        actor: getRoleActorLabel(activeRole),
        actorRole: activeRole,
        action: 'work_order.assign_denied',
        resourceType: 'work_order',
        resourceId: workOrderId,
        outcome: 'denied',
        details: check.error ?? 'Assignment blocked.',
        createdAt: nowStamp(),
      });
      return { ok: false, error: check.error };
    }

    const stamp = nowStamp();
    const assignerLabel = getRoleActorLabel(activeRole);
    const nextSchedule =
      (scheduledInspection ?? '').trim() || target.scheduledInspection || target.dueDate;
    const trimmedTech = assignedTechnician.trim();
    const historyNote =
      (notes ?? '').trim() ||
      `Assigned to ${trimmedTech} for scheduled inspection ${nextSchedule}.`;

    setWorkOrders((prev) =>
      prev.map((wo) =>
        wo.id === workOrderId
          ? {
              ...wo,
              status: 'Assigned',
              assignedTechnician: trimmedTech,
              assignedBy: assignerLabel,
              assignedAt: stamp,
              scheduledInspection: nextSchedule,
              dueDate: nextSchedule,
            }
          : wo
      )
    );

    appendWoHistory({
      id: nextHistoryId(),
      workOrderId,
      actor: assignerLabel,
      actorRole: activeRole,
      action: 'assigned',
      previousStatus: target.status,
      newStatus: 'Assigned',
      notes: historyNote,
      createdAt: stamp,
    });

    appendAudit({
      id: nextAuditId(),
      actor: assignerLabel,
      actorRole: activeRole,
      action: 'work_order.assigned',
      resourceType: 'work_order',
      resourceId: workOrderId,
      outcome: 'success',
      details: `Assigned ${workOrderId} to ${trimmedTech} (${nextSchedule}).`,
      createdAt: stamp,
    });

    fetch(`/api/factory/work-orders/${encodeURIComponent(workOrderId)}/assign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        assignedTechnician: trimmedTech,
        scheduledInspection: nextSchedule,
        notes: historyNote,
        role: activeRole,
      }),
    }).catch(() => {
      // Non-blocking UI sync
    });

    return { ok: true };
  };

  const updateWorkOrderStatus = (
    workOrderId: string,
    status: WorkOrderStatus,
    notes?: string
  ): ActionResult => {
    const target = workOrders.find((wo) => wo.id === workOrderId);
    if (!target) {
      return { ok: false, error: `Work order ${workOrderId} not found.` };
    }

    const check = validateWorkOrderTransition({
      workOrder: target,
      targetStatus: status,
      role: activeRole,
    });

    if (!check.ok) {
      appendAudit({
        id: nextAuditId(),
        actor: getRoleActorLabel(activeRole),
        actorRole: activeRole,
        action: 'work_order.status_denied',
        resourceType: 'work_order',
        resourceId: workOrderId,
        outcome: 'denied',
        details: check.error ?? 'Transition blocked.',
        createdAt: nowStamp(),
      });
      return { ok: false, error: check.error };
    }

    const stamp = nowStamp();
    const actorLabel = getRoleActorLabel(activeRole);
    const action: WorkOrderHistoryEvent['action'] =
      status === 'In Progress' ? 'started' : 'completed';
    const historyNote =
      (notes ?? '').trim() || `Transitioned from ${target.status} to ${status}.`;

    setWorkOrders((prev) =>
      prev.map((wo) =>
        wo.id === workOrderId
          ? {
              ...wo,
              status,
              completedAt: status === 'Completed' ? stamp : wo.completedAt,
            }
          : wo
      )
    );

    appendWoHistory({
      id: nextHistoryId(),
      workOrderId,
      actor: actorLabel,
      actorRole: activeRole,
      action,
      previousStatus: target.status,
      newStatus: status,
      notes: historyNote,
      createdAt: stamp,
    });

    appendAudit({
      id: nextAuditId(),
      actor: actorLabel,
      actorRole: activeRole,
      action: `work_order.${action}`,
      resourceType: 'work_order',
      resourceId: workOrderId,
      outcome: 'success',
      details: `${workOrderId} transitioned ${target.status} → ${status}.`,
      createdAt: stamp,
    });

    fetch(`/api/factory/work-orders/${encodeURIComponent(workOrderId)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, notes: historyNote, role: activeRole }),
    }).catch(() => {
      // Non-blocking UI sync
    });

    return { ok: true };
  };

  const deleteWorkOrder = (workOrderId: string): ActionResult => {
    if (activeRole !== 'admin' && activeRole !== 'supervisor') {
      const msg = `Permission denied for role "${activeRole}": Supervisor or Admin role required to remove work orders.`;
      return { ok: false, error: msg };
    }

    setWorkOrders((prev) => prev.filter((wo) => wo.id !== workOrderId));
    appendAudit({
      id: nextAuditId(),
      actor: getRoleActorLabel(activeRole),
      actorRole: activeRole,
      action: 'work_order.deleted',
      resourceType: 'work_order',
      resourceId: workOrderId,
      outcome: 'success',
      details: `Removed work order ${workOrderId}.`,
      createdAt: nowStamp(),
    });

    fetch(`/api/factory/work-orders/${encodeURIComponent(workOrderId)}?role=${activeRole}`, {
      method: 'DELETE',
    }).catch(() => {
      // Non-blocking sync
    });

    return { ok: true };
  };

  const generateReport = (input: NewReportInput): FactoryReport => {
    const scopedMachines =
      input.zoneScope === 'All Zones'
        ? machines
        : machines.filter((m) => m.zone === input.zoneScope);
    const scopedKpis = computeFactoryKpis(scopedMachines);
    const openOrders = workOrders.filter(
      (wo) =>
        wo.status !== 'Completed' &&
        wo.status !== 'Rejected' &&
        (input.zoneScope === 'All Zones' || wo.zone === input.zoneScope)
    ).length;

    const nextNum = 115 + reports.length;
    const stamp = nowStamp();
    const created: FactoryReport = {
      id: `REP-2026-${nextNum}`,
      title: input.title.trim(),
      category: input.category,
      zoneScope: input.zoneScope,
      dateRange: input.dateRange,
      generatedBy: 'E. Thornton',
      generatedAt: stamp,
      avgHealthScore: scopedKpis.averageHealthScore,
      criticalCount: scopedKpis.highRiskMachines,
      openWorkOrders: openOrders,
      summary: `Scope ${input.zoneScope}: ${scopedKpis.totalMachines} monitored units averaging ${scopedKpis.averageHealthScore}% health, ${scopedKpis.highRiskMachines} high-risk assets, and ${openOrders} active maintenance work orders.`,
    };
    setReports((prev) => [created, ...prev]);
    return created;
  };

  const updateSettings = (nextSettings: FactorySettings) => {
    setSettings(nextSettings);
  };

  const toggleLiveStream = () => {
    setSettings((prev) => ({
      ...prev,
      liveStreamEnabled: !prev.liveStreamEnabled,
    }));
  };

  const refreshTelemetry = () => {
    setIsLoading(true);
    setErrorMessage(null);
    window.setTimeout(() => {
      setIsLoading(false);
    }, 450);
  };

  const clearError = () => setErrorMessage(null);

  const resetDemoData = () => {
    setMachines(SEED_MACHINES);
    setAlerts(SEED_ALERTS);
    setWorkOrders(SEED_WORK_ORDERS);
    setWorkOrderHistory(SEED_WORK_ORDER_HISTORY);
    setAuditLogs(SEED_AUDIT_LOGS);
    setReports(SEED_REPORTS);
    setSettings(DEFAULT_SETTINGS);
    try {
      localStorage.removeItem(STORAGE_KEYS.alerts);
      localStorage.removeItem(STORAGE_KEYS.workOrders);
      localStorage.removeItem(STORAGE_KEYS.workOrderHistory);
      localStorage.removeItem(STORAGE_KEYS.auditLogs);
      localStorage.removeItem(STORAGE_KEYS.reports);
      localStorage.removeItem(STORAGE_KEYS.settings);
    } catch {
      // Ignore storage error
    }
    fetch('/api/factory/reset', { method: 'POST' }).catch(() => {});
  };

  const sendJarvisCommand = async (
    promptText: string,
    languageOverride?: JarvisLanguage,
    focusMachineId = 'ALL'
  ): Promise<JarvisSendResult | null> => {
    const trimmed = promptText.trim();
    if (!trimmed || isJarvisSending) return null;

    const effectiveLang = languageOverride ?? jarvisLanguage;
    const nowTime = new Date().toISOString().slice(11, 16);
    const userMsg: JarvisMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      language: effectiveLang,
      timestamp: nowTime,
      content: trimmed,
    };

    setJarvisMessages((prev) => [...prev, userMsg]);
    setIsJarvisSending(true);

    try {
      const response = await fetch('/api/jarvis/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: trimmed,
          language: effectiveLang,
          focusMachineId,
          role: activeRole,
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          assistantMessage?: JarvisMessage;
          blocked?: boolean;
        };
        if (data.assistantMessage) {
          setJarvisMessages((prev) => [...prev, data.assistantMessage!]);
          return {
            replyText: data.assistantMessage.content,
            language: effectiveLang,
            navigationTarget: data.assistantMessage.navigationTarget,
            blocked: data.blocked,
          };
        }
      }

      const resolved = resolveJarvisCommand({
        prompt: trimmed,
        language: effectiveLang,
        machines,
        alerts,
        workOrders,
        reports,
        thresholds: settings.thresholds,
      });

      const fallbackReply =
        resolved.reply ||
        (effectiveLang === 'hi-IN'
          ? `वर्तमान में ${kpis.totalMachines} मशीनें मॉनिटर की जा रही हैं (${kpis.highRiskMachines} उच्च जोखिम में, ${alerts.filter((a) => a.status === 'Active').length} सक्रिय अलर्ट)।`
          : `Currently monitoring ${kpis.totalMachines} machines (${kpis.highRiskMachines} High Risk, ${alerts.filter((a) => a.status === 'Active').length} Active alerts). Try asking about machine status, alerts, sensor history, or preparing a work order.`);

      const assistantMsg: JarvisMessage = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        source: resolved.source,
        language: effectiveLang,
        timestamp: new Date().toISOString().slice(11, 16),
        content: fallbackReply,
        referencedMachineIds: resolved.referencedMachineIds,
        navigationTarget: resolved.navigationTarget,
        workOrderDraft: resolved.workOrderDraft,
      };
      setJarvisMessages((prev) => [...prev, assistantMsg]);

      return {
        replyText: fallbackReply,
        language: effectiveLang,
        navigationTarget: resolved.navigationTarget,
        blocked: resolved.source === 'policy-guard',
      };
    } catch {
      const errMsg: JarvisMessage = {
        id: `err-${Date.now()}`,
        role: 'assistant',
        source: 'error',
        language: effectiveLang,
        timestamp: new Date().toISOString().slice(11, 16),
        content:
          effectiveLang === 'hi-IN'
            ? 'JARVIS बैकएंड से कनेक्ट करने में त्रुटि हुई। कृपया सर्वर की जांच करें।'
            : 'Unable to reach /api/jarvis/command backend endpoint. Please verify the server is running.',
      };
      setJarvisMessages((prev) => [...prev, errMsg]);
      return {
        replyText: errMsg.content,
        language: effectiveLang,
      };
    } finally {
      setIsJarvisSending(false);
    }
  };

  const confirmJarvisWorkOrderDraft = (
    messageId: string,
    draft: WorkOrderDraftPreview
  ): { ok: boolean; workOrder?: WorkOrder; error?: string } => {
    if (activeRole === 'viewer') {
      const msg =
        'Permission denied: Viewer role cannot submit maintenance work order drafts. Switch to Operator, Engineer, Supervisor, or Admin.';
      setErrorMessage(msg);
      return { ok: false, error: msg };
    }

    const created = createWorkOrder({
      machineId: draft.machineId,
      title: draft.title,
      relatedSensor: draft.relatedSensor,
      problemDescription: draft.notes,
      recommendedInspection: draft.recommendedInspection,
      priority: draft.priority,
      scheduledInspection: draft.dueDate,
      dueDate: draft.dueDate,
      estimatedHours: draft.estimatedHours,
      notes: draft.notes,
    });

    setJarvisMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.workOrderDraft
          ? {
              ...m,
              workOrderDraft: {
                ...m.workOrderDraft,
                confirmed: true,
                createdWorkOrderId: created.id,
              },
            }
          : m
      )
    );

    return { ok: true, workOrder: created };
  };

  const discardJarvisWorkOrderDraft = (messageId: string) => {
    setJarvisMessages((prev) =>
      prev.map((m) =>
        m.id === messageId && m.workOrderDraft
          ? {
              ...m,
              workOrderDraft: {
                ...m.workOrderDraft,
                cancelled: true,
              },
            }
          : m
      )
    );
  };

  const clearJarvisHistory = async () => {
    const welcome: JarvisMessage = {
      id: `init-${Date.now()}`,
      role: 'assistant',
      source: 'backend-engine',
      language: jarvisLanguage,
      timestamp: new Date().toISOString().slice(11, 16),
      content:
        jarvisLanguage === 'hi-IN'
          ? `चैट इतिहास साफ़ किया गया। ${kpis.totalMachines} मशीनें निगरानी में हैं।`
          : `Conversation history cleared. Monitoring ${kpis.totalMachines} registered assets.`,
    };
    setJarvisMessages([welcome]);
    try {
      await fetch('/api/jarvis/history', { method: 'DELETE' });
    } catch {
      // Ignore network errors
    }
  };

  return (
    <FactoryContext.Provider
      value={{
        machines,
        predictions,
        alerts,
        workOrders,
        workOrderHistory,
        auditLogs,
        reports,
        settings,
        kpis,
        activeRole,
        isLoading,
        errorMessage,
        selectedMachineId,
        isWorkOrderModalOpen,
        workOrderPrefill,
        jarvisMessages,
        jarvisLanguage,
        voiceOutputEnabled,
        isJarvisSending,
        setActiveRole,
        setJarvisLanguage,
        setVoiceOutputEnabled,
        openMachineDetail,
        closeMachineDetail,
        openWorkOrderModal,
        closeWorkOrderModal,
        createAlert,
        markAlertReviewed,
        markAllAlertsReviewed,
        resolveAlert,
        createWorkOrder,
        approveWorkOrder,
        assignWorkOrder,
        updateWorkOrderStatus,
        deleteWorkOrder,
        generateReport,
        updateSettings,
        toggleLiveStream,
        refreshTelemetry,
        clearError,
        resetDemoData,
        sendJarvisCommand,
        confirmJarvisWorkOrderDraft,
        discardJarvisWorkOrderDraft,
        clearJarvisHistory,
      }}
    >
      {children}
    </FactoryContext.Provider>
  );
}

export function useFactory(): FactoryContextValue {
  const ctx = useContext(FactoryContext);
  if (!ctx) {
    throw new Error('useFactory must be used within a FactoryProvider');
  }
  return ctx;
}
