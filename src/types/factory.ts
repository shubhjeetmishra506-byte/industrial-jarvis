export type MachineStatus = 'Healthy' | 'Attention' | 'High Risk';

export type PlantZone =
  | 'CNC Machining'
  | 'Stamping & Press'
  | 'Thermal & Turbines'
  | 'Robotics & Assembly';

export type UserRole = 'admin' | 'supervisor' | 'engineer' | 'operator' | 'viewer';

export interface SensorSnapshot {
  temperatureC: number;
  vibrationMmS: number;
  pressureBar: number;
  rpm: number;
  currentAmps: number;
}

export interface TelemetryPoint {
  timestamp: string;
  temperatureC: number;
  vibrationMmS: number;
  pressureBar: number;
  rpm: number;
  currentAmps: number;
  failureRiskPct: number;
}

export interface Machine {
  id: string;
  name: string;
  type: string;
  zone: PlantZone;
  line: string;
  status: MachineStatus;
  healthScore: number;
  failureRiskPct: number;
  rulHours: number;
  uptimePct: number;
  lastMaintenanceDate: string;
  nextScheduledDate: string;
  sensors: SensorSnapshot;
  history: TelemetryPoint[];
}

export type AlertSeverity = 'Low' | 'Medium' | 'High' | 'Critical';
export type AlertStatus = 'Active' | 'Reviewed' | 'Resolved';
export type AlertMetric =
  | 'Temperature'
  | 'Vibration'
  | 'Pressure'
  | 'RPM'
  | 'Current'
  | 'AI Risk';

export interface AlertItem {
  id: string;
  machineId: string;
  machineName: string;
  zone: PlantZone;
  severity: AlertSeverity;
  status: AlertStatus;
  metric: AlertMetric;
  measuredValue: string;
  thresholdValue: string;
  message: string;
  isSimulated?: boolean;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  resolvedAt?: string;
}

export type WorkOrderPriority = 'Critical' | 'High' | 'Medium' | 'Low';
export type WorkOrderStatus =
  | 'Pending Review'
  | 'Approved'
  | 'Assigned'
  | 'In Progress'
  | 'Completed'
  | 'Rejected';
export type WorkOrderApprovalStatus = 'pending_review' | 'approved' | 'rejected';
export type RelatedSensorType = AlertMetric | 'General';

export interface WorkOrder {
  id: string;
  title: string;
  machineId: string;
  machineName: string;
  zone: PlantZone;
  relatedSensor: RelatedSensorType;
  problemDescription: string;
  recommendedInspection: string;
  priority: WorkOrderPriority;
  status: WorkOrderStatus;
  approvalStatus: WorkOrderApprovalStatus;
  requestedBy?: string;
  approvedBy?: string;
  approvedAt?: string;
  assignedBy?: string;
  assignedAt?: string;
  assignedTechnician: string;
  scheduledInspection: string;
  dueDate: string;
  estimatedHours: number;
  notes: string;
  approvalNotes?: string;
  linkedAlertId?: string;
  createdAt: string;
  completedAt?: string;
}

export interface WorkOrderHistoryEvent {
  id: string;
  workOrderId: string;
  actor: string;
  actorRole: UserRole;
  action: 'created' | 'approved' | 'rejected' | 'assigned' | 'started' | 'completed';
  previousStatus: WorkOrderStatus | null;
  newStatus: WorkOrderStatus;
  notes: string;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  actorRole: UserRole;
  action: string;
  resourceType: 'alert' | 'work_order' | 'jarvis';
  resourceId: string;
  outcome: 'success' | 'denied' | 'blocked';
  details: string;
  createdAt: string;
}

export interface FeatureAttribution {
  factor: string;
  contributionPct: number;
  reading: string;
}

export interface PredictionRecord {
  machineId: string;
  machineName: string;
  zone: PlantZone;
  failureProbability7d: number;
  failureProbability30d: number;
  failureProbability90d: number;
  estimatedRulHours: number;
  confidencePct: number;
  primaryFailureMode: string;
  recommendedAction: string;
  attributions: FeatureAttribution[];
}

export type ReportCategory = 'Reliability Audit' | 'Anomaly Summary' | 'Maintenance Compliance' | 'Energy & Load';

export interface FactoryReport {
  id: string;
  title: string;
  category: ReportCategory;
  zoneScope: PlantZone | 'All Zones';
  dateRange: string;
  generatedBy: string;
  generatedAt: string;
  avgHealthScore: number;
  criticalCount: number;
  openWorkOrders: number;
  summary: string;
}

export interface ThresholdSettings {
  maxTemperatureC: number;
  maxVibrationMmS: number;
  maxPressureBar: number;
  maxCurrentAmps: number;
  minHealthScore: number;
}

export interface FactorySettings {
  plantName: string;
  telemetryPollingSec: number;
  liveStreamEnabled: boolean;
  emailAlertsEnabled: boolean;
  autoCreateWorkOrderOnCritical: boolean;
  thresholds: ThresholdSettings;
}

export type JarvisLanguage = 'en-US' | 'hi-IN';

export type JarvisVoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface WorkOrderDraftPreview {
  draftId: string;
  machineId: string;
  machineName: string;
  relatedSensor: RelatedSensorType;
  recommendedInspection: string;
  priority: WorkOrderPriority;
  title: string;
  notes: string;
  estimatedHours: number;
  assignee: string;
  dueDate: string;
  confirmed?: boolean;
  cancelled?: boolean;
  createdWorkOrderId?: string;
}

export interface JarvisMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  language?: JarvisLanguage;
  source?: 'gemini' | 'backend-engine' | 'local-engine' | 'policy-guard' | 'error';
  referencedMachineIds?: string[];
  navigationTarget?: string;
  workOrderDraft?: WorkOrderDraftPreview;
}

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
}

export interface AuthStatusResponse {
  initialized: boolean;
  envAdminConfigured: boolean;
  defaultAdminEmail: string;
}

export interface MlEvaluationResult {
  machineId: string;
  healthScore: number;
  failureRiskPct: number;
  anomalyScore: number;
  anomalyDetected: boolean;
  estimatedRulHours: number;
  status: MachineStatus;
  modelVersion: string;
  isSimulated: boolean;
  limitations: string;
}

export interface IntegrationCheckItem {
  id: string;
  module: string;
  endpoint: string;
  status: 'connected' | 'configured' | 'pending';
  detail: string;
}

