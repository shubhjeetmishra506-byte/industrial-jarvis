import type {
  AlertItem,
  AlertMetric,
  AlertSeverity,
  RelatedSensorType,
  UserRole,
  WorkOrder,
  WorkOrderPriority,
  WorkOrderStatus,
} from '../types/factory';

export const ALERT_METRICS: ReadonlyArray<AlertMetric> = [
  'Temperature',
  'Vibration',
  'Pressure',
  'RPM',
  'Current',
  'AI Risk',
];

export const ALERT_SEVERITIES: ReadonlyArray<AlertSeverity> = [
  'Critical',
  'High',
  'Medium',
  'Low',
];

export const WORK_ORDER_STAGES: ReadonlyArray<WorkOrderStatus> = [
  'Pending Review',
  'Approved',
  'Assigned',
  'In Progress',
  'Completed',
];

export const QUALIFIED_TECHNICIANS: ReadonlyArray<string> = [
  'M. Vance (Hydraulics Lead)',
  'R. Chen (Turbine & Thermal)',
  'S. Patel (Robotics & Servo)',
  'K. Novak (CNC Spindle)',
  'D. Morales (Electrical / VFD)',
];

const ALLOWED_TRANSITIONS: Record<WorkOrderStatus, ReadonlyArray<WorkOrderStatus>> = {
  'Pending Review': ['Approved', 'Rejected'],
  Approved: ['Assigned'],
  Assigned: ['In Progress'],
  'In Progress': ['Completed'],
  Completed: [],
  Rejected: [],
};

export function canReviewAlerts(role: UserRole): boolean {
  return role !== 'viewer';
}

export function canCreateWorkOrders(role: UserRole): boolean {
  return role !== 'viewer';
}

export function canApproveWorkOrders(role: UserRole): boolean {
  return role === 'admin' || role === 'supervisor';
}

export function canAssignWorkOrders(role: UserRole): boolean {
  return role === 'admin' || role === 'supervisor';
}

export function canExecuteWorkOrders(role: UserRole): boolean {
  return role !== 'viewer';
}

export function getRoleActorLabel(role: UserRole): string {
  switch (role) {
    case 'admin':
      return 'E. Thornton (Admin)';
    case 'supervisor':
      return 'M. Vance (Supervisor)';
    case 'engineer':
      return 'R. Chen (Engineer)';
    case 'operator':
      return 'K. Patel (Operator)';
    case 'viewer':
    default:
      return 'Guest Observer (Viewer)';
  }
}

export function getRecommendedInspectionForSensor(
  sensor: RelatedSensorType,
  machineId: string
): string {
  switch (sensor) {
    case 'Temperature':
      return `Apply LOTO, perform infrared thermal scan on ${machineId} bearings and oil sump, and inspect coolant/lubrication flow.`;
    case 'Vibration':
      return `Isolate ${machineId}, measure tri-axial bearing spectrum, verify shaft alignment, and inspect mounts/retainers.`;
    case 'Pressure':
      return `Depressurize ${machineId} circuit per safety interlock, test relief/bypass valve calibration, and check seal integrity.`;
    case 'RPM':
      return `Verify ${machineId} encoder feedback signal, inspect VFD speed loop, and check belt/coupling slip under no-load test.`;
    case 'Current':
      return `Inspect ${machineId} 3-phase motor winding insulation resistance, thermal overload relay, and mechanical bind load.`;
    case 'AI Risk':
      return `Run multi-sensor diagnostic checklist on ${machineId} targeting top AI attribution subsystem and validate RUL assumptions.`;
    default:
      return `Perform standard LOTO safety isolation and full mechanical/electrical baseline inspection on ${machineId}.`;
  }
}

export function buildWorkOrderPrefillFromAlert(alert: AlertItem): {
  machineId: string;
  title: string;
  problemDescription: string;
  relatedSensor: RelatedSensorType;
  recommendedInspection: string;
  priority: WorkOrderPriority;
  linkedAlertId: string;
  notes: string;
} {
  const priority: WorkOrderPriority = alert.severity;
  const problemDescription = `[${alert.severity} ${alert.metric} Alert ${alert.id}] ${alert.message} Measured ${alert.measuredValue} against calibrated limit ${alert.thresholdValue}.`;
  return {
    machineId: alert.machineId,
    title: `Inspect ${alert.metric} anomaly on ${alert.machineId} (${alert.id})`,
    problemDescription,
    relatedSensor: alert.metric,
    recommendedInspection: getRecommendedInspectionForSensor(alert.metric, alert.machineId),
    priority,
    linkedAlertId: alert.id,
    notes: problemDescription,
  };
}

export function validateAlertCreation(input: {
  machineId: string;
  metric: string;
  severity: string;
  measuredValue: string;
  thresholdValue: string;
  message: string;
}): { ok: boolean; error?: string } {
  if (!input.machineId.trim()) {
    return { ok: false, error: 'Target machine is required.' };
  }
  if (!ALERT_METRICS.includes(input.metric as AlertMetric)) {
    return { ok: false, error: 'Unsupported alert sensor/category type.' };
  }
  if (!ALERT_SEVERITIES.includes(input.severity as AlertSeverity)) {
    return { ok: false, error: 'Alert severity must be Low, Medium, High, or Critical.' };
  }
  if (!input.measuredValue.trim() || !input.thresholdValue.trim()) {
    return { ok: false, error: 'Measured value and threshold limit are required.' };
  }
  if (input.message.trim().length < 6) {
    return { ok: false, error: 'Alert message must be at least 6 characters.' };
  }
  return { ok: true };
}

export function validateWorkOrderTransition(params: {
  workOrder: Pick<WorkOrder, 'id' | 'status' | 'approvalStatus' | 'assignedTechnician'>;
  targetStatus: WorkOrderStatus;
  role: UserRole;
  assignedTechnician?: string;
}): { ok: boolean; error?: string } {
  const { workOrder, targetStatus, role, assignedTechnician } = params;
  const allowedNext = ALLOWED_TRANSITIONS[workOrder.status] ?? [];

  if (!allowedNext.includes(targetStatus)) {
    return {
      ok: false,
      error: `Invalid workflow transition: ${workOrder.id} cannot move from "${workOrder.status}" to "${targetStatus}". Follow Pending Review → Approved → Assigned → In Progress → Completed.`,
    };
  }

  if (targetStatus === 'Approved' || targetStatus === 'Rejected') {
    if (!canApproveWorkOrders(role)) {
      return {
        ok: false,
        error: `Permission denied for role "${role}": Only an authorized Supervisor or Admin can approve or reject work order ${workOrder.id}.`,
      };
    }
  }

  if (targetStatus === 'Assigned') {
    if (!canAssignWorkOrders(role)) {
      return {
        ok: false,
        error: `Permission denied for role "${role}": Only an authorized Supervisor or Admin can assign technicians.`,
      };
    }
    if (workOrder.approvalStatus !== 'approved') {
      return {
        ok: false,
        error: `Human approval gate: Work order ${workOrder.id} must be Approved before assigning a technician.`,
      };
    }
    const tech = (assignedTechnician ?? workOrder.assignedTechnician ?? '').trim();
    if (!tech || tech.toLowerCase() === 'unassigned') {
      return {
        ok: false,
        error: `Select a qualified technician before moving ${workOrder.id} to Assigned.`,
      };
    }
  }

  if (targetStatus === 'In Progress' || targetStatus === 'Completed') {
    if (!canExecuteWorkOrders(role)) {
      return {
        ok: false,
        error: `Permission denied for role "${role}": Read-only viewer cannot update work execution status.`,
      };
    }
    if (workOrder.approvalStatus !== 'approved') {
      return {
        ok: false,
        error: `Human approval gate: Work order ${workOrder.id} has not been approved by an authorized human.`,
      };
    }
    if (!workOrder.assignedTechnician || workOrder.assignedTechnician === 'Unassigned') {
      return {
        ok: false,
        error: `Assignment gate: Work order ${workOrder.id} must have an assigned technician before execution.`,
      };
    }
  }

  return { ok: true };
}
