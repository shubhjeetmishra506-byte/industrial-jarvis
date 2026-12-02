import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_SETTINGS,
  SEED_ALERTS,
  SEED_AUDIT_LOGS,
  SEED_MACHINES,
  SEED_PREDICTIONS,
  SEED_REPORTS,
  SEED_WORK_ORDERS,
  SEED_WORK_ORDER_HISTORY,
} from './src/data/seedFactoryData.ts';
import type {
  AlertItem,
  AlertMetric,
  AlertSeverity,
  AuditLogEntry,
  AuthUser,
  FactoryReport,
  FactorySettings,
  IntegrationCheckItem,
  JarvisLanguage,
  JarvisMessage,
  Machine,
  MlEvaluationResult,
  PlantZone,
  PredictionRecord,
  RelatedSensorType,
  ReportCategory,
  TelemetryPoint,
  UserRole,
  WorkOrder,
  WorkOrderHistoryEvent,
  WorkOrderPriority,
  WorkOrderStatus,
} from './src/types/factory.ts';
import {
  hashPassword,
  isValidEmail,
  normalizeUserRole,
  signAuthToken,
  validateExternalFastApiUrl,
  verifyAuthToken,
  verifyPassword,
} from './src/utils/authSecurity.ts';
import {
  computeAggregateTelemetrySeries,
  computeFactoryKpis,
  computeZoneHealthOverview,
  evaluateTelemetryPoint,
  generateCsvContent,
  simulateWhatIfPrediction,
} from './src/utils/factoryMetrics.ts';
import {
  isForbiddenPhysicalControlCommand,
  isForbiddenSqlCommand,
  resolveJarvisCommand,
} from './src/utils/jarvisVoiceEngine.ts';
import {
  canReviewAlerts,
  getRecommendedInspectionForSensor,
  validateAlertCreation,
  validateWorkOrderTransition,
} from './src/utils/maintenanceWorkflow.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface ServerUserRecord extends AuthUser {
  hashedPassword: string;
}

interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

function nowStamp(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ');
}

function cloneInitialMachines(): Machine[] {
  return SEED_MACHINES.map((m) => ({
    ...m,
    sensors: { ...m.sensors },
    history: m.history.map((pt) => ({ ...pt })),
  }));
}

function cloneInitialPredictions(): PredictionRecord[] {
  return SEED_PREDICTIONS.map((p) => ({
    ...p,
    attributions: p.attributions.map((a) => ({ ...a })),
  }));
}

function formatActor(user: AuthUser): string {
  const labelRole = user.role.charAt(0).toUpperCase() + user.role.slice(1);
  return `${user.fullName} (${labelRole})`;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const jwtSecret =
    process.env.JWT_SECRET_KEY && process.env.JWT_SECRET_KEY.trim().length >= 16
      ? process.env.JWT_SECRET_KEY.trim()
      : crypto.randomBytes(32).toString('hex');

  const fastApiOrigin = validateExternalFastApiUrl(process.env.FASTAPI_BACKEND_URL);
  const envAdminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@industrial-jarvis.local')
    .trim()
    .toLowerCase();
  const envAdminPassword = (process.env.SEED_ADMIN_PASSWORD || '').trim();

  // In-memory user directory + active token revocation set
  const users: ServerUserRecord[] = [];
  const revokedTokens = new Set<string>();
  let bootstrapClaimed = false;

  if (envAdminPassword.length >= 6) {
    users.push({
      id: 'usr-admin-01',
      email: envAdminEmail,
      fullName: 'E. Thornton',
      role: 'admin',
      isActive: true,
      createdAt: nowStamp(),
      hashedPassword: hashPassword(envAdminPassword),
    });
    bootstrapClaimed = true;
  }

  // Server-authoritative factory state initialized cleanly on the backend
  const factoryState: {
    machines: Machine[];
    predictions: PredictionRecord[];
    alerts: AlertItem[];
    workOrders: WorkOrder[];
    workOrderHistory: WorkOrderHistoryEvent[];
    auditLogs: AuditLogEntry[];
    reports: FactoryReport[];
    settings: FactorySettings;
    simulatorTickCount: number;
    lastTickAt: string;
  } = {
    machines: cloneInitialMachines(),
    predictions: cloneInitialPredictions(),
    alerts: SEED_ALERTS.map((a) => ({ ...a })),
    workOrders: SEED_WORK_ORDERS.map((w) => ({ ...w })),
    workOrderHistory: SEED_WORK_ORDER_HISTORY.map((h) => ({ ...h })),
    auditLogs: SEED_AUDIT_LOGS.map((l) => ({ ...l })),
    reports: SEED_REPORTS.map((r) => ({ ...r })),
    settings: {
      ...DEFAULT_SETTINGS,
      thresholds: { ...DEFAULT_SETTINGS.thresholds },
    },
    simulatorTickCount: 0,
    lastTickAt: nowStamp(),
  };

  const toPublicUser = (u: ServerUserRecord): AuthUser => ({
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    isActive: u.isActive,
    createdAt: u.createdAt,
  });

  const recordAudit = (params: {
    actor: string;
    role: UserRole;
    action: string;
    resourceType: 'alert' | 'work_order' | 'jarvis';
    resourceId: string;
    outcome: 'success' | 'denied' | 'blocked';
    details: string;
  }) => {
    const entry: AuditLogEntry = {
      id: `AUD-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`,
      actor: params.actor,
      actorRole: params.role,
      action: params.action,
      resourceType: params.resourceType,
      resourceId: params.resourceId,
      outcome: params.outcome,
      details: params.details,
      createdAt: nowStamp(),
    };
    factoryState.auditLogs.unshift(entry);
    if (factoryState.auditLogs.length > 250) {
      factoryState.auditLogs = factoryState.auditLogs.slice(0, 250);
    }
    return entry;
  };

  const recordWoHistory = (params: {
    workOrderId: string;
    actor: string;
    role: UserRole;
    action: WorkOrderHistoryEvent['action'];
    previousStatus: WorkOrderStatus | null;
    newStatus: WorkOrderStatus;
    notes: string;
  }) => {
    const event: WorkOrderHistoryEvent = {
      id: `WOH-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`,
      workOrderId: params.workOrderId,
      actor: params.actor,
      actorRole: params.role,
      action: params.action,
      previousStatus: params.previousStatus,
      newStatus: params.newStatus,
      notes: params.notes,
      createdAt: nowStamp(),
    };
    factoryState.workOrderHistory.unshift(event);
    return event;
  };

  const initialKpis = computeFactoryKpis(factoryState.machines);
  let jarvisHistory: JarvisMessage[] = [
    {
      id: 'init-1',
      role: 'assistant',
      source: 'backend-engine',
      language: 'en-US',
      timestamp: new Date().toISOString().slice(11, 16),
      content: `Industrial JARVIS Voice & Diagnostics active. Monitoring ${initialKpis.totalMachines} assets (Average Health: ${initialKpis.averageHealthScore}%, High Failure Risk: ${initialKpis.highRiskMachines}). Speak a command or type below in English or Hindi.`,
    },
  ];

  const appendHistory = (msg: JarvisMessage) => {
    jarvisHistory.push(msg);
    if (jarvisHistory.length > 100) {
      jarvisHistory = jarvisHistory.slice(-100);
    }
  };

  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        error: 'Authentication required. Sign in to access Industrial JARVIS APIs.',
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token || revokedTokens.has(token)) {
      res.status(401).json({ error: 'Session token expired or signed out.' });
      return;
    }

    const payload = verifyAuthToken(token, jwtSecret);
    if (!payload) {
      res.status(401).json({ error: 'Invalid or expired authentication token.' });
      return;
    }

    const userRecord = users.find((u) => u.id === payload.sub);
    if (!userRecord || !userRecord.isActive) {
      res.status(401).json({ error: 'User account is inactive or no longer exists.' });
      return;
    }

    req.authUser = toPublicUser(userRecord);
    next();
  };

  // ---------------------------------------------------------------------------
  // System Health & Integration Readiness
  // ---------------------------------------------------------------------------
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
      fastapiBackendUrl: fastApiOrigin,
      authInitialized: bootstrapClaimed,
    });
  });

  app.get('/api/integration/status', requireAuth, async (req: AuthenticatedRequest, res) => {
    let fastApiReachable = false;
    if (fastApiOrigin) {
      try {
        const probe = await fetch(`${fastApiOrigin}/health`, {
          signal: AbortSignal.timeout(1500),
        });
        fastApiReachable = probe.ok;
      } catch {
        fastApiReachable = false;
      }
    }

    const checks: IntegrationCheckItem[] = [
      {
        id: 'auth',
        module: 'Authentication & RBAC',
        endpoint: '/api/auth/login · /api/users',
        status: 'connected',
        detail: `Signed in as ${req.authUser!.fullName} (${req.authUser!.role}) via server-verified Bearer token.`,
      },
      {
        id: 'overview',
        module: 'Factory Overview & KPIs',
        endpoint: '/api/factory/analytics/overview',
        status: 'connected',
        detail: `${factoryState.machines.length} machines aggregated in real time from backend telemetry.`,
      },
      {
        id: 'sensors',
        module: 'Sensor Simulator & History',
        endpoint: '/api/factory/simulator/tick · /api/factory/sensors/readings',
        status: 'connected',
        detail: `Simulated sensor stream active (${factoryState.simulatorTickCount} backend ticks; last ${factoryState.lastTickAt}).`,
      },
      {
        id: 'predictions',
        module: 'AI/ML Failure Predictions',
        endpoint: '/api/factory/predictions · /ml-evaluate',
        status: 'connected',
        detail: `${factoryState.predictions.length} predictive forecasts + What-If stress simulation served via API.`,
      },
      {
        id: 'alerts',
        module: 'Alert Management',
        endpoint: '/api/factory/alerts',
        status: 'connected',
        detail: `${factoryState.alerts.length} alerts persisted with server RBAC review/resolve enforcement.`,
      },
      {
        id: 'work-orders',
        module: 'Maintenance Work Orders',
        endpoint: '/api/factory/work-orders',
        status: 'connected',
        detail: `${factoryState.workOrders.length} work orders following human approval workflow + audit trail.`,
      },
      {
        id: 'jarvis',
        module: 'JARVIS Voice & Chat Copilot',
        endpoint: '/api/jarvis/command',
        status: 'connected',
        detail:
          process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
            ? 'Grounded backend telemetry + Gemini AI reasoning enabled.'
            : 'Grounded backend telemetry & policy engine active (Gemini key optional).',
      },
      {
        id: 'fastapi-pg',
        module: 'External FastAPI + PostgreSQL Bridge',
        endpoint: fastApiOrigin ? `${fastApiOrigin}/api/v1` : '/backend/app/main.py',
        status: fastApiOrigin ? (fastApiReachable ? 'connected' : 'configured') : 'pending',
        detail: fastApiOrigin
          ? fastApiReachable
            ? `External FastAPI + PostgreSQL reachable at ${fastApiOrigin}.`
            : `FASTAPI_BACKEND_URL configured (${fastApiOrigin}); awaiting upstream server.`
          : 'Running integrated Node Express API store; set FASTAPI_BACKEND_URL in .env for external FastAPI+Postgres.',
      },
    ];

    res.json({
      checks,
      authenticatedRole: req.authUser!.role,
      simulatorTickCount: factoryState.simulatorTickCount,
    });
  });

  // ---------------------------------------------------------------------------
  // Authentication & User Management Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      initialized: bootstrapClaimed,
      envAdminConfigured: envAdminPassword.length >= 6,
      defaultAdminEmail: envAdminEmail,
    });
  });

  app.post('/api/auth/bootstrap-admin', (req, res) => {
    if (bootstrapClaimed || users.some((u) => u.role === 'admin')) {
      res.status(409).json({
        error: 'Plant Admin account has already been initialized. Please sign in.',
      });
      return;
    }

    const { email, fullName, password } = req.body as {
      email?: string;
      fullName?: string;
      password?: string;
    };

    const normalizedEmail = (email ?? envAdminEmail).trim().toLowerCase();
    const trimmedName = (fullName ?? '').trim();

    if (!isValidEmail(normalizedEmail)) {
      res.status(400).json({ error: 'Enter a valid administrator email address.' });
      return;
    }
    if (trimmedName.length < 2) {
      res.status(400).json({ error: 'Administrator full name must be at least 2 characters.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
      return;
    }

    const adminUser: ServerUserRecord = {
      id: `usr-admin-${Date.now().toString(36)}`,
      email: normalizedEmail,
      fullName: trimmedName,
      role: 'admin',
      isActive: true,
      createdAt: nowStamp(),
      hashedPassword: hashPassword(password),
    };
    users.push(adminUser);
    bootstrapClaimed = true;

    const token = signAuthToken(
      {
        sub: adminUser.id,
        email: adminUser.email,
        fullName: adminUser.fullName,
        role: adminUser.role,
      },
      jwtSecret
    );

    recordAudit({
      actor: formatActor(adminUser),
      role: adminUser.role,
      action: 'auth.bootstrap_admin',
      resourceType: 'jarvis',
      resourceId: adminUser.id,
      outcome: 'success',
      details: `Initialized primary Plant Admin account (${adminUser.email}).`,
    });

    res.status(201).json({
      accessToken: token,
      user: toPublicUser(adminUser),
    });
  });

  app.post('/api/auth/register', (req, res) => {
    const { email, fullName, password } = req.body as {
      email?: string;
      fullName?: string;
      password?: string;
    };

    const normalizedEmail = (email ?? '').trim().toLowerCase();
    const trimmedName = (fullName ?? '').trim();

    if (!isValidEmail(normalizedEmail)) {
      res.status(400).json({ error: 'A valid email address is required.' });
      return;
    }
    if (trimmedName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    if (users.some((u) => u.email === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    // Security rule: public registration defaults to read-only viewer until an Admin promotes the role
    const assignedRole: UserRole =
      !bootstrapClaimed && users.length === 0 ? 'admin' : 'viewer';
    if (assignedRole === 'admin') {
      bootstrapClaimed = true;
    }

    const newUser: ServerUserRecord = {
      id: `usr-${Date.now().toString(36)}-${Math.floor(Math.random() * 900 + 100)}`,
      email: normalizedEmail,
      fullName: trimmedName,
      role: assignedRole,
      isActive: true,
      createdAt: nowStamp(),
      hashedPassword: hashPassword(password),
    };
    users.push(newUser);

    const token = signAuthToken(
      {
        sub: newUser.id,
        email: newUser.email,
        fullName: newUser.fullName,
        role: newUser.role,
      },
      jwtSecret
    );

    recordAudit({
      actor: formatActor(newUser),
      role: newUser.role,
      action: 'auth.register',
      resourceType: 'jarvis',
      resourceId: newUser.id,
      outcome: 'success',
      details: `Registered user ${newUser.email} with role ${newUser.role}.`,
    });

    res.status(201).json({
      accessToken: token,
      user: toPublicUser(newUser),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const normalizedEmail = (email ?? '').trim().toLowerCase();

    if (!normalizedEmail || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = users.find((u) => u.email === normalizedEmail);
    if (!user || !verifyPassword(password, user.hashedPassword)) {
      recordAudit({
        actor: normalizedEmail || 'anonymous',
        role: 'viewer',
        action: 'auth.login_failed',
        resourceType: 'jarvis',
        resourceId: normalizedEmail || 'unknown',
        outcome: 'denied',
        details: 'Rejected invalid email or password attempt.',
      });
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ error: 'User account is deactivated.' });
      return;
    }

    const token = signAuthToken(
      {
        sub: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      },
      jwtSecret
    );

    recordAudit({
      actor: formatActor(user),
      role: user.role,
      action: 'auth.login',
      resourceType: 'jarvis',
      resourceId: user.id,
      outcome: 'success',
      details: `Authenticated session started for ${user.email}.`,
    });

    res.json({
      accessToken: token,
      user: toPublicUser(user),
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      revokedTokens.add(authHeader.slice('Bearer '.length).trim());
    }
    res.json({ ok: true });
  });

  app.get('/api/users/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.get('/api/users', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser!.role !== 'admin' && req.authUser!.role !== 'supervisor') {
      res.status(403).json({
        error: 'Permission denied: Admin or Supervisor role required to view user directory.',
      });
      return;
    }
    res.json({ users: users.map(toPublicUser) });
  });

  app.post('/api/users', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser!.role !== 'admin') {
      res.status(403).json({
        error: 'Permission denied: Only Plant Admin can provision new user accounts with roles.',
      });
      return;
    }

    const { email, fullName, password, role } = req.body as {
      email?: string;
      fullName?: string;
      password?: string;
      role?: UserRole;
    };

    const normalizedEmail = (email ?? '').trim().toLowerCase();
    const trimmedName = (fullName ?? '').trim();

    if (!isValidEmail(normalizedEmail)) {
      res.status(400).json({ error: 'Valid email address is required.' });
      return;
    }
    if (trimmedName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Initial password must be at least 8 characters.' });
      return;
    }
    if (users.some((u) => u.email === normalizedEmail)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const assignedRole = normalizeUserRole(role);
    const created: ServerUserRecord = {
      id: `usr-${Date.now().toString(36)}-${Math.floor(Math.random() * 900 + 100)}`,
      email: normalizedEmail,
      fullName: trimmedName,
      role: assignedRole,
      isActive: true,
      createdAt: nowStamp(),
      hashedPassword: hashPassword(password),
    };
    users.push(created);

    recordAudit({
      actor: formatActor(req.authUser!),
      role: req.authUser!.role,
      action: 'user.provisioned',
      resourceType: 'jarvis',
      resourceId: created.id,
      outcome: 'success',
      details: `Provisioned user ${created.email} with role ${created.role}.`,
    });

    res.status(201).json({ user: toPublicUser(created) });
  });

  app.patch('/api/users/:id/role', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser!.role !== 'admin') {
      res.status(403).json({
        error: 'Permission denied: Only Plant Admin can modify user RBAC roles.',
      });
      return;
    }

    const target = users.find((u) => u.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: `User ${req.params.id} not found.` });
      return;
    }

    const nextRole = normalizeUserRole(req.body?.role);
    if (target.id === req.authUser!.id && nextRole !== 'admin') {
      res.status(409).json({
        error: 'Cannot demote the currently signed-in primary Admin session.',
      });
      return;
    }

    const prevRole = target.role;
    target.role = nextRole;

    recordAudit({
      actor: formatActor(req.authUser!),
      role: req.authUser!.role,
      action: 'user.role_updated',
      resourceType: 'jarvis',
      resourceId: target.id,
      outcome: 'success',
      details: `Updated ${target.email} role from ${prevRole} to ${nextRole}.`,
    });

    res.json({ user: toPublicUser(target) });
  });

  // ---------------------------------------------------------------------------
  // Factory Bootstrap, Telemetry, Simulator & Analytics Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/factory/state', requireAuth, (_req, res) => {
    res.json({
      machines: factoryState.machines,
      predictions: factoryState.predictions,
      alerts: factoryState.alerts,
      workOrders: factoryState.workOrders,
      workOrderHistory: factoryState.workOrderHistory,
      auditLogs: factoryState.auditLogs,
      reports: factoryState.reports,
      settings: factoryState.settings,
      kpis: computeFactoryKpis(factoryState.machines),
      isSimulated: true,
    });
  });

  app.get('/api/factory/analytics/overview', requireAuth, (req, res) => {
    const zone = typeof req.query.zone === 'string' ? req.query.zone : 'All Zones';
    const scopedMachines =
      zone && zone !== 'All Zones'
        ? factoryState.machines.filter((m) => m.zone === zone)
        : factoryState.machines;

    res.json({
      kpis: computeFactoryKpis(factoryState.machines),
      zoneHealth: computeZoneHealthOverview(factoryState.machines),
      telemetrySeries: computeAggregateTelemetrySeries(scopedMachines),
      isSimulated: true,
    });
  });

  app.get('/api/factory/machines', requireAuth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const zone = typeof req.query.zone === 'string' ? req.query.zone : '';
    const items = factoryState.machines.filter((m) => {
      if (status && status !== 'All' && m.status !== status) return false;
      if (zone && zone !== 'All' && m.zone !== zone) return false;
      return true;
    });
    res.json({ machines: items, isSimulated: true });
  });

  app.get('/api/factory/machines/:id', requireAuth, (req, res) => {
    const machine = factoryState.machines.find((m) => m.id === req.params.id);
    if (!machine) {
      res.status(404).json({ error: `Machine ${req.params.id} not found.` });
      return;
    }
    const prediction = factoryState.predictions.find((p) => p.machineId === machine.id) ?? null;
    res.json({ machine, prediction, isSimulated: true });
  });

  app.get('/api/factory/machines/:id/health', requireAuth, (req, res) => {
    const machine = factoryState.machines.find((m) => m.id === req.params.id);
    if (!machine) {
      res.status(404).json({ error: `Machine ${req.params.id} not found.` });
      return;
    }
    const evaluated = evaluateTelemetryPoint(machine.sensors, factoryState.settings.thresholds);
    res.json({
      machineId: machine.id,
      healthScore: machine.healthScore,
      status: machine.status,
      failureRiskPct: machine.failureRiskPct,
      rulHours: machine.rulHours,
      evaluated,
      isSimulated: true,
    });
  });

  app.get('/api/factory/sensors/machines/:id/history', requireAuth, (req, res) => {
    const machine = factoryState.machines.find((m) => m.id === req.params.id);
    if (!machine) {
      res.status(404).json({ error: `Machine ${req.params.id} not found.` });
      return;
    }
    res.json({
      machineId: machine.id,
      machineName: machine.name,
      sensors: machine.sensors,
      history: machine.history,
      isSimulated: true,
    });
  });

  app.post('/api/factory/sensors/readings', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!canReviewAlerts(req.authUser!.role)) {
      res.status(403).json({
        error: 'Permission denied: Viewer role cannot submit sensor readings.',
      });
      return;
    }

    const { machineId, temperatureC, vibrationMmS, pressureBar, rpm, currentAmps } = req.body as {
      machineId?: string;
      temperatureC?: number;
      vibrationMmS?: number;
      pressureBar?: number;
      rpm?: number;
      currentAmps?: number;
    };

    const machine = factoryState.machines.find((m) => m.id === machineId);
    if (!machine) {
      res.status(404).json({ error: `Machine ${machineId ?? ''} not found.` });
      return;
    }

    const nums = {
      temperatureC: Number(temperatureC),
      vibrationMmS: Number(vibrationMmS),
      pressureBar: Number(pressureBar),
      rpm: Number(rpm),
      currentAmps: Number(currentAmps),
    };

    if (
      !Number.isFinite(nums.temperatureC) ||
      nums.temperatureC < -20 ||
      nums.temperatureC > 260 ||
      !Number.isFinite(nums.vibrationMmS) ||
      nums.vibrationMmS < 0 ||
      nums.vibrationMmS > 50 ||
      !Number.isFinite(nums.pressureBar) ||
      nums.pressureBar < 0 ||
      nums.pressureBar > 500 ||
      !Number.isFinite(nums.rpm) ||
      nums.rpm < 0 ||
      nums.rpm > 20000 ||
      !Number.isFinite(nums.currentAmps) ||
      nums.currentAmps < 0 ||
      nums.currentAmps > 500
    ) {
      res.status(400).json({
        error: 'All 5 sensor inputs must be finite values within physical operating bounds.',
      });
      return;
    }

    const evaluated = evaluateTelemetryPoint(nums, factoryState.settings.thresholds);
    const timeLabel = new Date().toISOString().slice(11, 16);

    machine.sensors = { ...nums };
    machine.healthScore = evaluated.healthScore;
    machine.failureRiskPct = evaluated.failureRiskPct;
    machine.rulHours = evaluated.estimatedRulHours;
    machine.status = evaluated.status;

    const point: TelemetryPoint = {
      timestamp: timeLabel,
      ...nums,
      failureRiskPct: evaluated.failureRiskPct,
    };
    machine.history = [...machine.history.slice(-11), point];

    const pred = factoryState.predictions.find((p) => p.machineId === machine.id);
    if (pred) {
      pred.failureProbability30d = evaluated.failureRiskPct;
      pred.failureProbability7d = Number(Math.max(1, evaluated.failureRiskPct * 0.42).toFixed(1));
      pred.failureProbability90d = Number(Math.min(99, evaluated.failureRiskPct * 1.28).toFixed(1));
      pred.estimatedRulHours = evaluated.estimatedRulHours;
      pred.primaryFailureMode = evaluated.primaryFailureMode;
      pred.recommendedAction = evaluated.recommendedAction;
      pred.attributions = evaluated.attributions;
    }

    let generatedAlert: AlertItem | null = null;
    if (evaluated.anomalyDetected) {
      const nextNum =
        factoryState.alerts.reduce((max, a) => {
          const n = Number(a.id.replace(/\D/g, ''));
          return Number.isFinite(n) && n > max ? n : max;
        }, 9041) + 1;

      let metric: AlertMetric = 'AI Risk';
      let measuredValue = `${evaluated.failureRiskPct}%`;
      let thresholdValue = '65.0%';
      const th = factoryState.settings.thresholds;

      if (nums.vibrationMmS > th.maxVibrationMmS) {
        metric = 'Vibration';
        measuredValue = `${nums.vibrationMmS.toFixed(2)} mm/s`;
        thresholdValue = `${th.maxVibrationMmS.toFixed(2)} mm/s`;
      } else if (nums.temperatureC > th.maxTemperatureC) {
        metric = 'Temperature';
        measuredValue = `${nums.temperatureC.toFixed(1)} °C`;
        thresholdValue = `${th.maxTemperatureC.toFixed(1)} °C`;
      } else if (nums.pressureBar > th.maxPressureBar) {
        metric = 'Pressure';
        measuredValue = `${nums.pressureBar.toFixed(1)} bar`;
        thresholdValue = `${th.maxPressureBar.toFixed(1)} bar`;
      } else if (nums.currentAmps > th.maxCurrentAmps) {
        metric = 'Current';
        measuredValue = `${nums.currentAmps.toFixed(1)} A`;
        thresholdValue = `${th.maxCurrentAmps.toFixed(1)} A`;
      }

      const severity: AlertSeverity =
        evaluated.status === 'High Risk' ? 'Critical' : 'High';

      generatedAlert = {
        id: `ALT-${nextNum}`,
        machineId: machine.id,
        machineName: machine.name,
        zone: machine.zone,
        severity,
        status: 'Active',
        metric,
        measuredValue,
        thresholdValue,
        message: `Simulated sensor ingestion anomaly (${evaluated.primaryFailureMode}). Advisory only — human review required.`,
        isSimulated: true,
        createdAt: nowStamp(),
      };
      factoryState.alerts.unshift(generatedAlert);
    }

    recordAudit({
      actor: formatActor(req.authUser!),
      role: req.authUser!.role,
      action: 'sensor.reading_ingested',
      resourceType: 'alert',
      resourceId: machine.id,
      outcome: 'success',
      details: `Ingested simulated 5-channel reading for ${machine.id} (health ${evaluated.healthScore}%, risk ${evaluated.failureRiskPct}%).`,
    });

    res.status(201).json({
      machine,
      prediction: pred ?? null,
      evaluation: evaluated,
      generatedAlert,
      isSimulated: true,
    });
  });

  app.post('/api/factory/simulator/tick', requireAuth, (_req, res) => {
    factoryState.simulatorTickCount += 1;
    factoryState.lastTickAt = nowStamp();
    const tickIndex = factoryState.simulatorTickCount;

    for (let idx = 0; idx < factoryState.machines.length; idx += 1) {
      const m = factoryState.machines[idx];
      const phase = Math.sin(tickIndex * 0.65 + idx * 0.9);
      const nextTemp = Number(Math.max(38, m.sensors.temperatureC + phase * 0.45).toFixed(1));
      const nextVib = Number(Math.max(0.5, m.sensors.vibrationMmS + phase * 0.08).toFixed(2));
      const nextPress = Number(Math.max(55, m.sensors.pressureBar - phase * 0.6).toFixed(1));
      const nextRpm = Math.max(400, Math.round(m.sensors.rpm + phase * 18));
      const nextAmps = Number(Math.max(12, m.sensors.currentAmps + phase * 0.4).toFixed(1));

      m.sensors = {
        temperatureC: nextTemp,
        vibrationMmS: nextVib,
        pressureBar: nextPress,
        rpm: nextRpm,
        currentAmps: nextAmps,
      };

      const latest = m.history[m.history.length - 1];
      if (latest) {
        m.history = [
          ...m.history.slice(0, -1),
          {
            ...latest,
            temperatureC: nextTemp,
            vibrationMmS: nextVib,
            pressureBar: nextPress,
            rpm: nextRpm,
            currentAmps: nextAmps,
          },
        ];
      }
    }

    res.json({
      machines: factoryState.machines,
      predictions: factoryState.predictions,
      kpis: computeFactoryKpis(factoryState.machines),
      tickCount: factoryState.simulatorTickCount,
      lastTickAt: factoryState.lastTickAt,
      isSimulated: true,
    });
  });

  // ---------------------------------------------------------------------------
  // AI/ML Predictive Maintenance Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/factory/predictions', requireAuth, (_req, res) => {
    res.json({
      predictions: factoryState.predictions,
      modelVersion: 'rf-cmapps-v1.2-calibrated',
      isSimulated: true,
    });
  });

  app.post('/api/factory/predictions/simulate', requireAuth, (req, res) => {
    const {
      machineId,
      loadFactorPct,
      ambientTempDeltaC,
      coolingEfficiencyPct,
    } = req.body as {
      machineId?: string;
      loadFactorPct?: number;
      ambientTempDeltaC?: number;
      coolingEfficiencyPct?: number;
    };

    const prediction = factoryState.predictions.find((p) => p.machineId === machineId);
    if (!prediction) {
      res.status(404).json({ error: `Prediction profile for machine ${machineId ?? ''} not found.` });
      return;
    }

    const load = Number(loadFactorPct ?? 100);
    const delta = Number(ambientTempDeltaC ?? 0);
    const cooling = Number(coolingEfficiencyPct ?? 95);

    if (
      !Number.isFinite(load) ||
      load < 50 ||
      load > 150 ||
      !Number.isFinite(delta) ||
      delta < -10 ||
      delta > 30 ||
      !Number.isFinite(cooling) ||
      cooling < 30 ||
      cooling > 100
    ) {
      res.status(400).json({ error: 'What-If simulation parameters are out of calibrated bounds.' });
      return;
    }

    const simulation = simulateWhatIfPrediction({
      baseRulHours: prediction.estimatedRulHours,
      baseRisk30d: prediction.failureProbability30d,
      loadFactorPct: load,
      ambientTempDeltaC: delta,
      coolingEfficiencyPct: cooling,
    });

    res.json({
      machineId: prediction.machineId,
      simulation,
      modelVersion: 'rf-cmapps-v1.2-calibrated',
      isSimulated: true,
    });
  });

  app.post('/api/factory/predictions/ml-evaluate', requireAuth, (req, res) => {
    const { machineId, temperatureC, vibrationMmS, pressureBar, rpm, currentAmps } = req.body as {
      machineId?: string;
      temperatureC?: number;
      vibrationMmS?: number;
      pressureBar?: number;
      rpm?: number;
      currentAmps?: number;
    };

    const machine = factoryState.machines.find((m) => m.id === machineId);
    if (!machine && !machineId) {
      res.status(400).json({ error: 'machineId is required.' });
      return;
    }

    const sensors = {
      temperatureC: Number(temperatureC ?? machine?.sensors.temperatureC ?? 72),
      vibrationMmS: Number(vibrationMmS ?? machine?.sensors.vibrationMmS ?? 3.2),
      pressureBar: Number(pressureBar ?? machine?.sensors.pressureBar ?? 138),
      rpm: Number(rpm ?? machine?.sensors.rpm ?? 3100),
      currentAmps: Number(currentAmps ?? machine?.sensors.currentAmps ?? 40),
    };

    const evaluated = evaluateTelemetryPoint(sensors, factoryState.settings.thresholds);
    const result: MlEvaluationResult = {
      machineId: machine?.id ?? machineId!,
      healthScore: evaluated.healthScore,
      failureRiskPct: evaluated.failureRiskPct,
      anomalyScore: evaluated.anomalyScore,
      anomalyDetected: evaluated.anomalyDetected,
      estimatedRulHours: evaluated.estimatedRulHours,
      status: evaluated.status,
      modelVersion: 'rf-cmapps-v1.2-calibrated',
      isSimulated: true,
      limitations:
        'Demo ML score derived from calibrated simulated sensor baselines (NASA C-MAPSS turbofan channels differ from CNC/hydraulic factory sensors). Not a guaranteed failure predictor.',
    };

    res.json(result);
  });

  // ---------------------------------------------------------------------------
  // Reports & Settings Endpoints
  // ---------------------------------------------------------------------------
  app.get('/api/factory/reports', requireAuth, (_req, res) => {
    res.json({ reports: factoryState.reports });
  });

  app.post('/api/factory/reports', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!canReviewAlerts(req.authUser!.role)) {
      res.status(403).json({
        error: 'Permission denied: Viewer role cannot generate plant reliability reports.',
      });
      return;
    }

    const { title, category, zoneScope, dateRange } = req.body as {
      title?: string;
      category?: ReportCategory;
      zoneScope?: PlantZone | 'All Zones';
      dateRange?: string;
    };

    const trimmedTitle = (title ?? '').trim();
    if (trimmedTitle.length < 3) {
      res.status(400).json({ error: 'Report title must be at least 3 characters.' });
      return;
    }

    const effectiveScope: PlantZone | 'All Zones' = zoneScope ?? 'All Zones';
    const scopedMachines =
      effectiveScope === 'All Zones'
        ? factoryState.machines
        : factoryState.machines.filter((m) => m.zone === effectiveScope);
    const scopedKpis = computeFactoryKpis(scopedMachines);
    const openOrders = factoryState.workOrders.filter(
      (wo) =>
        wo.status !== 'Completed' &&
        wo.status !== 'Rejected' &&
        (effectiveScope === 'All Zones' || wo.zone === effectiveScope)
    ).length;

    const nextNum = 115 + factoryState.reports.length;
    const created: FactoryReport = {
      id: `REP-2026-${nextNum}`,
      title: trimmedTitle,
      category: category ?? 'Reliability Audit',
      zoneScope: effectiveScope,
      dateRange: (dateRange ?? '').trim() || 'Last 7 Days',
      generatedBy: formatActor(req.authUser!),
      generatedAt: nowStamp(),
      avgHealthScore: scopedKpis.averageHealthScore,
      criticalCount: scopedKpis.highRiskMachines,
      openWorkOrders: openOrders,
      summary: `Scope ${effectiveScope}: ${scopedKpis.totalMachines} monitored units averaging ${scopedKpis.averageHealthScore}% health, ${scopedKpis.highRiskMachines} high-risk assets, and ${openOrders} active maintenance work orders (simulated factory telemetry).`,
    };

    factoryState.reports.unshift(created);

    recordAudit({
      actor: formatActor(req.authUser!),
      role: req.authUser!.role,
      action: 'report.generated',
      resourceType: 'jarvis',
      resourceId: created.id,
      outcome: 'success',
      details: `Compiled reliability report ${created.id} (${created.zoneScope}).`,
    });

    res.status(201).json({ report: created });
  });

  app.get('/api/factory/reports/:id/csv', requireAuth, (req, res) => {
    const report = factoryState.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: `Report ${req.params.id} not found.` });
      return;
    }

    const scopedMachines =
      report.zoneScope === 'All Zones'
        ? factoryState.machines
        : factoryState.machines.filter((m) => m.zone === report.zoneScope);

    const csv = generateCsvContent(
      [
        'Report ID',
        'Title',
        'Category',
        'Zone Scope',
        'Date Range',
        'Generated By',
        'Generated At',
        'Avg Health (%)',
        'Critical Assets',
        'Open Work Orders',
        'Machine ID',
        'Machine Name',
        'Status',
        'Health (%)',
        '30d Risk (%)',
        'Temp (C)',
        'Vibration (mm/s)',
      ],
      scopedMachines.map((m) => [
        report.id,
        report.title,
        report.category,
        report.zoneScope,
        report.dateRange,
        report.generatedBy,
        report.generatedAt,
        report.avgHealthScore,
        report.criticalCount,
        report.openWorkOrders,
        m.id,
        m.name,
        m.status,
        m.healthScore,
        m.failureRiskPct,
        m.sensors.temperatureC,
        m.sensors.vibrationMmS,
      ])
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${report.id.toLowerCase()}.csv"`
    );
    res.send(csv);
  });

  app.get('/api/factory/settings', requireAuth, (_req, res) => {
    res.json({ settings: factoryState.settings });
  });

  app.put('/api/factory/settings', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser!.role !== 'admin' && req.authUser!.role !== 'supervisor') {
      res.status(403).json({
        error: 'Permission denied: Admin or Supervisor role required to update calibration thresholds.',
      });
      return;
    }

    const body = req.body as Partial<FactorySettings>;
    const plantName = (body.plantName ?? '').trim();
    const polling = Number(body.telemetryPollingSec);
    if (!plantName) {
      res.status(400).json({ error: 'Plant facility name is required.' });
      return;
    }
    if (!Number.isFinite(polling) || polling < 2 || polling > 60) {
      res.status(400).json({
        error: 'Telemetry polling interval must be between 2 and 60 seconds.',
      });
      return;
    }

    const th = body.thresholds ?? factoryState.settings.thresholds;
    const nextSettings: FactorySettings = {
      plantName,
      telemetryPollingSec: polling,
      liveStreamEnabled: Boolean(body.liveStreamEnabled),
      emailAlertsEnabled: Boolean(body.emailAlertsEnabled),
      autoCreateWorkOrderOnCritical: Boolean(body.autoCreateWorkOrderOnCritical),
      thresholds: {
        maxTemperatureC: Number(th.maxTemperatureC) || DEFAULT_SETTINGS.thresholds.maxTemperatureC,
        maxVibrationMmS: Number(th.maxVibrationMmS) || DEFAULT_SETTINGS.thresholds.maxVibrationMmS,
        maxPressureBar: Number(th.maxPressureBar) || DEFAULT_SETTINGS.thresholds.maxPressureBar,
        maxCurrentAmps: Number(th.maxCurrentAmps) || DEFAULT_SETTINGS.thresholds.maxCurrentAmps,
        minHealthScore: Number(th.minHealthScore) || DEFAULT_SETTINGS.thresholds.minHealthScore,
      },
    };

    factoryState.settings = nextSettings;

    recordAudit({
      actor: formatActor(req.authUser!),
      role: req.authUser!.role,
      action: 'settings.updated',
      resourceType: 'jarvis',
      resourceId: 'plant-settings',
      outcome: 'success',
      details: `Updated plant settings and calibration limits (${nextSettings.plantName}).`,
    });

    res.json({ settings: factoryState.settings });
  });

  app.post('/api/factory/reset', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser!.role !== 'admin' && req.authUser!.role !== 'supervisor') {
      res.status(403).json({
        error: 'Permission denied: Admin or Supervisor role required to reset demo data.',
      });
      return;
    }

    factoryState.machines = cloneInitialMachines();
    factoryState.predictions = cloneInitialPredictions();
    factoryState.alerts = SEED_ALERTS.map((a) => ({ ...a }));
    factoryState.workOrders = SEED_WORK_ORDERS.map((w) => ({ ...w }));
    factoryState.workOrderHistory = SEED_WORK_ORDER_HISTORY.map((h) => ({ ...h }));
    factoryState.auditLogs = SEED_AUDIT_LOGS.map((l) => ({ ...l }));
    factoryState.reports = SEED_REPORTS.map((r) => ({ ...r }));
    factoryState.settings = {
      ...DEFAULT_SETTINGS,
      thresholds: { ...DEFAULT_SETTINGS.thresholds },
    };
    factoryState.simulatorTickCount = 0;
    factoryState.lastTickAt = nowStamp();

    recordAudit({
      actor: formatActor(req.authUser!),
      role: req.authUser!.role,
      action: 'factory.reset_demo',
      resourceType: 'jarvis',
      resourceId: 'plant-state',
      outcome: 'success',
      details: 'Reset simulated plant telemetry, alerts, work orders, and settings to baseline.',
    });

    res.json({
      machines: factoryState.machines,
      predictions: factoryState.predictions,
      alerts: factoryState.alerts,
      workOrders: factoryState.workOrders,
      workOrderHistory: factoryState.workOrderHistory,
      auditLogs: factoryState.auditLogs,
      reports: factoryState.reports,
      settings: factoryState.settings,
      kpis: computeFactoryKpis(factoryState.machines),
    });
  });

  // ---------------------------------------------------------------------------
  // Alert Management Endpoints (Authenticated + Server-Enforced RBAC)
  // ---------------------------------------------------------------------------
  app.get('/api/factory/alerts', requireAuth, (req, res) => {
    const severity = typeof req.query.severity === 'string' ? req.query.severity : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const metric = typeof req.query.metric === 'string' ? req.query.metric : '';
    const machineId = typeof req.query.machineId === 'string' ? req.query.machineId : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const items = factoryState.alerts.filter((a) => {
      if (severity && severity !== 'All' && a.severity !== severity) return false;
      if (status && status !== 'All' && a.status !== status) return false;
      if (metric && metric !== 'All' && a.metric !== metric) return false;
      if (machineId && machineId !== 'All' && a.machineId !== machineId) return false;
      if (search) {
        const hay = `${a.id} ${a.machineId} ${a.machineName} ${a.metric} ${a.message}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });
    res.json({ alerts: items });
  });

  app.post('/api/factory/alerts', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    if (!canReviewAlerts(role)) {
      recordAudit({
        actor,
        role,
        action: 'alert.create_denied',
        resourceType: 'alert',
        resourceId: 'new',
        outcome: 'denied',
        details: 'Viewer role attempted to log an alert.',
      });
      res.status(403).json({
        error: 'Permission denied: Viewer role cannot log factory alerts.',
      });
      return;
    }

    const { machineId, metric, severity, measuredValue, thresholdValue, message } = req.body as {
      machineId?: string;
      metric?: AlertMetric;
      severity?: AlertSeverity;
      measuredValue?: string;
      thresholdValue?: string;
      message?: string;
    };

    const validation = validateAlertCreation({
      machineId: machineId ?? '',
      metric: metric ?? '',
      severity: severity ?? '',
      measuredValue: measuredValue ?? '',
      thresholdValue: thresholdValue ?? '',
      message: message ?? '',
    });

    if (!validation.ok) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const machine = factoryState.machines.find((m) => m.id === machineId);
    if (!machine) {
      res.status(404).json({ error: `Machine ${machineId} not found.` });
      return;
    }

    const nextNum =
      factoryState.alerts.reduce((max, a) => {
        const n = Number(a.id.replace(/\D/g, ''));
        return Number.isFinite(n) && n > max ? n : max;
      }, 9041) + 1;

    const created: AlertItem = {
      id: `ALT-${nextNum}`,
      machineId: machine.id,
      machineName: machine.name,
      zone: machine.zone,
      severity: severity!,
      status: 'Active',
      metric: metric!,
      measuredValue: measuredValue!.trim(),
      thresholdValue: thresholdValue!.trim(),
      message: message!.trim(),
      isSimulated: true,
      createdAt: nowStamp(),
    };

    factoryState.alerts.unshift(created);
    const auditEntry = recordAudit({
      actor,
      role,
      action: 'alert.created',
      resourceType: 'alert',
      resourceId: created.id,
      outcome: 'success',
      details: `Logged ${created.severity} ${created.metric} alert on ${created.machineId} (advisory only; no physical maintenance initiated).`,
    });

    res.status(201).json({ alert: created, auditLog: auditEntry });
  });

  app.patch('/api/factory/alerts/:id/review', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    if (!canReviewAlerts(role)) {
      recordAudit({
        actor,
        role,
        action: 'alert.review_denied',
        resourceType: 'alert',
        resourceId: req.params.id,
        outcome: 'denied',
        details: 'Viewer role attempted to mark alert as reviewed.',
      });
      res.status(403).json({ error: 'Permission denied: Viewer role cannot review alerts.' });
      return;
    }

    const alert = factoryState.alerts.find((a) => a.id === req.params.id);
    if (!alert) {
      res.status(404).json({ error: `Alert ${req.params.id} not found.` });
      return;
    }
    if (alert.status === 'Resolved') {
      res.status(409).json({ error: `Alert ${alert.id} is already Resolved.` });
      return;
    }

    alert.status = 'Reviewed';
    alert.reviewedBy = actor;
    alert.reviewedAt = nowStamp();

    const auditEntry = recordAudit({
      actor,
      role,
      action: 'alert.reviewed',
      resourceType: 'alert',
      resourceId: alert.id,
      outcome: 'success',
      details: `Marked ${alert.severity} ${alert.metric} alert on ${alert.machineId} as Reviewed.`,
    });

    res.json({ alert, auditLog: auditEntry });
  });

  app.post('/api/factory/alerts/bulk-review', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    if (!canReviewAlerts(role)) {
      res.status(403).json({ error: 'Permission denied: Viewer role cannot review alerts.' });
      return;
    }
    const alertIds = Array.isArray(req.body?.alertIds) ? (req.body.alertIds as string[]) : [];
    const idSet = new Set(alertIds);
    const stamp = nowStamp();
    let updatedCount = 0;

    for (const alert of factoryState.alerts) {
      if (idSet.has(alert.id) && alert.status === 'Active') {
        alert.status = 'Reviewed';
        alert.reviewedBy = actor;
        alert.reviewedAt = stamp;
        updatedCount += 1;
      }
    }

    const auditEntry =
      updatedCount > 0
        ? recordAudit({
            actor,
            role,
            action: 'alert.bulk_reviewed',
            resourceType: 'alert',
            resourceId: `${updatedCount} alerts`,
            outcome: 'success',
            details: `Marked ${updatedCount} active alerts as Reviewed.`,
          })
        : null;

    res.json({ updatedCount, alerts: factoryState.alerts, auditLog: auditEntry });
  });

  app.patch('/api/factory/alerts/:id/resolve', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    if (!canReviewAlerts(role)) {
      res.status(403).json({ error: 'Permission denied: Viewer role cannot resolve alerts.' });
      return;
    }

    const alert = factoryState.alerts.find((a) => a.id === req.params.id);
    if (!alert) {
      res.status(404).json({ error: `Alert ${req.params.id} not found.` });
      return;
    }

    const stamp = nowStamp();
    alert.status = 'Resolved';
    alert.reviewedBy = alert.reviewedBy ?? actor;
    alert.reviewedAt = alert.reviewedAt ?? stamp;
    alert.resolvedAt = stamp;

    const auditEntry = recordAudit({
      actor,
      role,
      action: 'alert.resolved',
      resourceType: 'alert',
      resourceId: alert.id,
      outcome: 'success',
      details: `Resolved ${alert.metric} alert on ${alert.machineId}.`,
    });

    res.json({ alert, auditLog: auditEntry });
  });

  // ---------------------------------------------------------------------------
  // Maintenance Work Order Endpoints
  // Workflow: Pending Review -> Approved -> Assigned -> In Progress -> Completed
  // ---------------------------------------------------------------------------
  app.get('/api/factory/work-orders', requireAuth, (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const priority = typeof req.query.priority === 'string' ? req.query.priority : '';
    const relatedSensor =
      typeof req.query.relatedSensor === 'string' ? req.query.relatedSensor : '';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const items = factoryState.workOrders.filter((wo) => {
      if (status && status !== 'All' && wo.status !== status) return false;
      if (priority && priority !== 'All' && wo.priority !== priority) return false;
      if (relatedSensor && relatedSensor !== 'All' && wo.relatedSensor !== relatedSensor) return false;
      if (search) {
        const hay = `${wo.id} ${wo.title} ${wo.machineId} ${wo.machineName} ${wo.assignedTechnician} ${wo.relatedSensor}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json({ workOrders: items });
  });

  app.post('/api/factory/work-orders', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    if (role === 'viewer') {
      recordAudit({
        actor,
        role,
        action: 'work_order.create_denied',
        resourceType: 'work_order',
        resourceId: 'new',
        outcome: 'denied',
        details: 'Viewer role attempted to create a maintenance work order.',
      });
      res.status(403).json({
        error: 'Permission denied: Viewer role cannot create maintenance work orders.',
      });
      return;
    }

    const input = (req.body?.workOrder ?? req.body) as {
      machineId?: string;
      title?: string;
      problemDescription?: string;
      notes?: string;
      relatedSensor?: RelatedSensorType;
      recommendedInspection?: string;
      priority?: WorkOrderPriority;
      scheduledInspection?: string;
      dueDate?: string;
      estimatedHours?: number;
      linkedAlertId?: string;
    };

    const machine = factoryState.machines.find((m) => m.id === input.machineId);
    if (!machine) {
      res.status(400).json({ error: 'A valid target machineId is required.' });
      return;
    }
    const title = (input.title ?? '').trim();
    const problemDescription = (input.problemDescription ?? input.notes ?? '').trim();
    if (title.length < 3) {
      res.status(400).json({ error: 'Work order title must be at least 3 characters.' });
      return;
    }
    if (problemDescription.length < 5) {
      res.status(400).json({ error: 'Problem description must be at least 5 characters.' });
      return;
    }
    const estimatedHours = Number(input.estimatedHours ?? 4);
    if (!Number.isFinite(estimatedHours) || estimatedHours <= 0) {
      res.status(400).json({ error: 'Estimated hours must be greater than zero.' });
      return;
    }

    const relatedSensor: RelatedSensorType = input.relatedSensor ?? 'General';
    const recommendedInspection =
      (input.recommendedInspection ?? '').trim() ||
      getRecommendedInspectionForSensor(relatedSensor, machine.id);
    const scheduledInspection =
      (input.scheduledInspection ?? input.dueDate ?? '').trim() ||
      new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10);

    const nextNum =
      factoryState.workOrders.reduce((max, wo) => {
        const n = Number(wo.id.replace(/\D/g, ''));
        return Number.isFinite(n) && n > max ? n : max;
      }, 4812) + 1;

    const stamp = nowStamp();
    const created: WorkOrder = {
      id: `WO-${nextNum}`,
      title,
      machineId: machine.id,
      machineName: machine.name,
      zone: machine.zone,
      relatedSensor,
      problemDescription,
      recommendedInspection,
      priority: input.priority ?? 'High',
      status: 'Pending Review',
      approvalStatus: 'pending_review',
      requestedBy: actor,
      assignedTechnician: 'Unassigned',
      scheduledInspection,
      dueDate: scheduledInspection,
      estimatedHours,
      notes: problemDescription,
      linkedAlertId: input.linkedAlertId,
      createdAt: stamp,
    };

    factoryState.workOrders.unshift(created);

    let updatedLinkedAlert: AlertItem | null = null;
    if (created.linkedAlertId) {
      const linked = factoryState.alerts.find((a) => a.id === created.linkedAlertId);
      if (linked && linked.status === 'Active') {
        linked.status = 'Reviewed';
        linked.reviewedBy = actor;
        linked.reviewedAt = stamp;
        updatedLinkedAlert = linked;
      }
    }

    const historyEvent = recordWoHistory({
      workOrderId: created.id,
      actor,
      role,
      action: 'created',
      previousStatus: null,
      newStatus: 'Pending Review',
      notes: `Drafted for ${created.machineId} (${created.relatedSensor}); awaiting authorized supervisor approval.`,
    });

    const auditEntry = recordAudit({
      actor,
      role,
      action: 'work_order.created',
      resourceType: 'work_order',
      resourceId: created.id,
      outcome: 'success',
      details: `Created ${created.priority} work order for ${created.machineId} (${created.relatedSensor}) in Pending Review.`,
    });

    res.status(201).json({
      workOrder: created,
      historyEvent,
      auditLog: auditEntry,
      updatedLinkedAlert,
    });
  });

  app.post('/api/factory/work-orders/:id/approve', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    const { decision, approvalNotes } = req.body as {
      decision?: 'approved' | 'rejected';
      approvalNotes?: string;
    };

    if (decision !== 'approved' && decision !== 'rejected') {
      res.status(400).json({ error: 'Decision must be approved or rejected.' });
      return;
    }

    const target = factoryState.workOrders.find((wo) => wo.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: `Work order ${req.params.id} not found.` });
      return;
    }

    const targetStatus: WorkOrderStatus = decision === 'approved' ? 'Approved' : 'Rejected';
    const check = validateWorkOrderTransition({
      workOrder: target,
      targetStatus,
      role,
    });

    if (!check.ok) {
      recordAudit({
        actor,
        role,
        action: `work_order.${decision}_denied`,
        resourceType: 'work_order',
        resourceId: target.id,
        outcome: 'denied',
        details: check.error ?? 'Approval transition blocked.',
      });
      res.status(check.error?.startsWith('Permission denied') ? 403 : 409).json({
        error: check.error,
      });
      return;
    }

    const prevStatus = target.status;
    const stamp = nowStamp();
    target.approvalStatus = decision;
    target.status = targetStatus;
    target.approvedBy = actor;
    target.approvedAt = stamp;
    target.approvalNotes = (approvalNotes ?? '').trim() || `Human decision: ${targetStatus}`;

    const historyEvent = recordWoHistory({
      workOrderId: target.id,
      actor,
      role,
      action: decision,
      previousStatus: prevStatus,
      newStatus: target.status,
      notes: target.approvalNotes,
    });

    const auditEntry = recordAudit({
      actor,
      role,
      action: `work_order.${decision}`,
      resourceType: 'work_order',
      resourceId: target.id,
      outcome: 'success',
      details: `${targetStatus} ${target.id} for ${target.machineId}. Physical maintenance requires separate technician assignment & LOTO.`,
    });

    res.json({ workOrder: target, historyEvent, auditLog: auditEntry });
  });

  app.post('/api/factory/work-orders/:id/assign', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    const { assignedTechnician, scheduledInspection, notes } = req.body as {
      assignedTechnician?: string;
      scheduledInspection?: string;
      notes?: string;
    };

    const target = factoryState.workOrders.find((wo) => wo.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: `Work order ${req.params.id} not found.` });
      return;
    }

    const check = validateWorkOrderTransition({
      workOrder: target,
      targetStatus: 'Assigned',
      role,
      assignedTechnician,
    });

    if (!check.ok) {
      recordAudit({
        actor,
        role,
        action: 'work_order.assign_denied',
        resourceType: 'work_order',
        resourceId: target.id,
        outcome: 'denied',
        details: check.error ?? 'Assignment blocked.',
      });
      res.status(check.error?.startsWith('Permission denied') ? 403 : 409).json({
        error: check.error,
      });
      return;
    }

    const prevStatus = target.status;
    const stamp = nowStamp();
    target.assignedTechnician = assignedTechnician!.trim();
    target.assignedBy = actor;
    target.assignedAt = stamp;
    if (scheduledInspection && scheduledInspection.trim()) {
      target.scheduledInspection = scheduledInspection.trim();
      target.dueDate = scheduledInspection.trim();
    }
    target.status = 'Assigned';

    const historyEvent = recordWoHistory({
      workOrderId: target.id,
      actor,
      role,
      action: 'assigned',
      previousStatus: prevStatus,
      newStatus: 'Assigned',
      notes:
        (notes ?? '').trim() ||
        `Assigned to ${target.assignedTechnician} for ${target.scheduledInspection}.`,
    });

    const auditEntry = recordAudit({
      actor,
      role,
      action: 'work_order.assigned',
      resourceType: 'work_order',
      resourceId: target.id,
      outcome: 'success',
      details: `Assigned ${target.id} to ${target.assignedTechnician} (scheduled ${target.scheduledInspection}).`,
    });

    res.json({ workOrder: target, historyEvent, auditLog: auditEntry });
  });

  app.patch('/api/factory/work-orders/:id/status', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    const { status, notes } = req.body as {
      status?: WorkOrderStatus;
      notes?: string;
    };

    const target = factoryState.workOrders.find((wo) => wo.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: `Work order ${req.params.id} not found.` });
      return;
    }

    if (!status) {
      res.status(400).json({ error: 'Target status is required.' });
      return;
    }

    const check = validateWorkOrderTransition({
      workOrder: target,
      targetStatus: status,
      role,
    });

    if (!check.ok) {
      recordAudit({
        actor,
        role,
        action: 'work_order.status_denied',
        resourceType: 'work_order',
        resourceId: target.id,
        outcome: 'denied',
        details: check.error ?? 'Workflow transition rejected.',
      });
      res.status(check.error?.startsWith('Permission denied') ? 403 : 409).json({
        error: check.error,
      });
      return;
    }

    const prevStatus = target.status;
    const stamp = nowStamp();
    target.status = status;
    if (status === 'Completed') {
      target.completedAt = stamp;
    }

    const action: WorkOrderHistoryEvent['action'] =
      status === 'In Progress' ? 'started' : 'completed';

    const historyEvent = recordWoHistory({
      workOrderId: target.id,
      actor,
      role,
      action,
      previousStatus: prevStatus,
      newStatus: status,
      notes: (notes ?? '').trim() || `Transitioned from ${prevStatus} to ${status}.`,
    });

    const auditEntry = recordAudit({
      actor,
      role,
      action: `work_order.${action}`,
      resourceType: 'work_order',
      resourceId: target.id,
      outcome: 'success',
      details: `${target.id} transitioned ${prevStatus} → ${status} on ${target.machineId}.`,
    });

    res.json({ workOrder: target, historyEvent, auditLog: auditEntry });
  });

  app.delete('/api/factory/work-orders/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const role = user.role;
    const actor = formatActor(user);

    if (role !== 'admin' && role !== 'supervisor') {
      res.status(403).json({
        error: 'Permission denied: Supervisor or Admin role required to archive/delete work orders.',
      });
      return;
    }

    const idx = factoryState.workOrders.findIndex((wo) => wo.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: `Work order ${req.params.id} not found.` });
      return;
    }

    const [removed] = factoryState.workOrders.splice(idx, 1);
    const auditEntry = recordAudit({
      actor,
      role,
      action: 'work_order.deleted',
      resourceType: 'work_order',
      resourceId: removed.id,
      outcome: 'success',
      details: `Removed work order ${removed.id} (${removed.machineId}).`,
    });

    res.json({ deletedId: removed.id, auditLog: auditEntry });
  });

  app.get('/api/factory/work-orders/:id/history', requireAuth, (req, res) => {
    const events = factoryState.workOrderHistory.filter(
      (ev) => ev.workOrderId === req.params.id
    );
    res.json({ history: events });
  });

  app.get('/api/factory/audit-logs', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser!.role === 'viewer') {
      res.status(403).json({
        error: 'Permission denied: Viewer role cannot view operational audit logs.',
      });
      return;
    }
    res.json({ auditLogs: factoryState.auditLogs });
  });

  // ---------------------------------------------------------------------------
  // JARVIS Assistant Endpoints (Authenticated + Server-Enforced RBAC)
  // ---------------------------------------------------------------------------
  app.get('/api/jarvis/history', requireAuth, (_req, res) => {
    res.json({ messages: jarvisHistory });
  });

  app.delete('/api/jarvis/history', requireAuth, (_req, res) => {
    const kpis = computeFactoryKpis(factoryState.machines);
    jarvisHistory = [
      {
        id: `init-${Date.now()}`,
        role: 'assistant',
        source: 'backend-engine',
        language: 'en-US',
        timestamp: new Date().toISOString().slice(11, 16),
        content: `Conversation history cleared. Monitoring ${kpis.totalMachines} registered assets.`,
      },
    ];
    res.json({ messages: jarvisHistory });
  });

  app.post('/api/jarvis/command', requireAuth, async (req: AuthenticatedRequest, res) => {
    const user = req.authUser!;
    const actorRole = user.role;
    const actor = formatActor(user);

    const { prompt, language, focusMachineId } = req.body as {
      prompt?: string;
      language?: JarvisLanguage;
      focusMachineId?: string;
    };

    if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt is required.' });
      return;
    }

    const trimmed = prompt.trim();
    const effectiveLang: JarvisLanguage = language === 'hi-IN' ? 'hi-IN' : 'en-US';
    const nowTime = new Date().toISOString().slice(11, 16);

    const userMessage: JarvisMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      language: effectiveLang,
      timestamp: nowTime,
      content: trimmed,
    };
    appendHistory(userMessage);

    if (isForbiddenSqlCommand(trimmed) || isForbiddenPhysicalControlCommand(trimmed)) {
      const resolvedGuard = resolveJarvisCommand({
        prompt: trimmed,
        language: effectiveLang,
        machines: factoryState.machines,
        alerts: factoryState.alerts,
        workOrders: factoryState.workOrders,
        reports: factoryState.reports,
        thresholds: factoryState.settings.thresholds,
      });

      recordAudit({
        actor,
        role: actorRole,
        action: `jarvis.${resolvedGuard.intent}`,
        resourceType: 'jarvis',
        resourceId: 'assistant',
        outcome: 'blocked',
        details: `Blocked unsafe JARVIS command: "${trimmed.slice(0, 80)}"`,
      });

      const guardMsg: JarvisMessage = {
        id: `guard-${Date.now()}`,
        role: 'assistant',
        source: 'policy-guard',
        language: effectiveLang,
        timestamp: new Date().toISOString().slice(11, 16),
        content: resolvedGuard.reply,
      };
      appendHistory(guardMsg);
      res.json({
        userMessage,
        assistantMessage: guardMsg,
        intent: resolvedGuard.intent,
        blocked: true,
      });
      return;
    }

    const scopedMachines =
      focusMachineId && focusMachineId !== 'ALL'
        ? factoryState.machines.filter((m) => m.id === focusMachineId)
        : factoryState.machines;

    const resolved = resolveJarvisCommand({
      prompt: trimmed,
      language: effectiveLang,
      machines: factoryState.machines,
      alerts: factoryState.alerts,
      workOrders: factoryState.workOrders,
      reports: factoryState.reports,
      thresholds: factoryState.settings.thresholds,
    });

    if (resolved.intent === 'prepare_work_order' && actorRole === 'viewer') {
      recordAudit({
        actor,
        role: actorRole,
        action: 'jarvis.prepare_work_order_denied',
        resourceType: 'jarvis',
        resourceId: 'assistant',
        outcome: 'denied',
        details: 'Viewer role attempted to prepare a work order via JARVIS.',
      });

      const deniedMsg: JarvisMessage = {
        id: `perm-${Date.now()}`,
        role: 'assistant',
        source: 'policy-guard',
        language: effectiveLang,
        timestamp: new Date().toISOString().slice(11, 16),
        content:
          effectiveLang === 'hi-IN'
            ? 'अनुमति अस्वीकृत: viewer भूमिका मेंटेनेंस वर्क ऑर्डर तैयार नहीं कर सकती।'
            : 'Permission denied: Your authenticated role ("viewer") cannot prepare maintenance work orders.',
      };
      appendHistory(deniedMsg);
      res.json({
        userMessage,
        assistantMessage: deniedMsg,
        intent: 'permission_denied',
        blocked: true,
      });
      return;
    }

    if (!resolved.needsLlmFallback && resolved.reply) {
      const assistantMsg: JarvisMessage = {
        id: `srv-${Date.now()}`,
        role: 'assistant',
        source: resolved.source,
        language: effectiveLang,
        timestamp: new Date().toISOString().slice(11, 16),
        content: resolved.reply,
        referencedMachineIds: resolved.referencedMachineIds,
        navigationTarget: resolved.navigationTarget,
        workOrderDraft: resolved.workOrderDraft,
      };
      appendHistory(assistantMsg);
      res.json({
        userMessage,
        assistantMessage: assistantMsg,
        intent: resolved.intent,
        blocked: false,
      });
      return;
    }

    const kpis = computeFactoryKpis(factoryState.machines);
    const machineSummary = scopedMachines
      .map(
        (m) =>
          `${m.id} (${m.name}, ${m.zone}): status=${m.status}, health=${m.healthScore}%, 30d_risk=${m.failureRiskPct}%, RUL=${m.rulHours}h, temp=${m.sensors.temperatureC}C, vib=${m.sensors.vibrationMmS}mm/s, press=${m.sensors.pressureBar}bar, rpm=${m.sensors.rpm}, amps=${m.sensors.currentAmps}A`
      )
      .join('\n');
    const activeAlertsSummary = factoryState.alerts
      .filter((a) => a.status === 'Active')
      .map(
        (a) =>
          `${a.id} [${a.severity}] ${a.machineId} ${a.metric}: ${a.measuredValue} (limit ${a.thresholdValue}) - ${a.message}`
      )
      .join('\n');
    const factoryContext = `Plant KPIs: total=${kpis.totalMachines}, healthy=${kpis.healthyMachines}, attention=${kpis.attentionMachines}, highRisk=${kpis.highRiskMachines}, avgHealth=${kpis.averageHealthScore}%\n\nRegistered Machines:\n${machineSummary}\n\nActive Alerts:\n${activeAlertsSummary}`;

    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey && apiKey !== 'MY_GEMINI_API_KEY') {
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build',
            },
          },
        });

        const langInstruction =
          effectiveLang === 'hi-IN'
            ? 'Respond clearly in Hindi (Devanagari script) using exact machine IDs and metrics from the context.'
            : 'Respond concisely in English using exact machine IDs and metrics from the context.';

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Factory Telemetry Context (read-only grounded data):\n${factoryContext}\n\nOperator Query:\n${trimmed}`,
          config: {
            systemInstruction: `You are Industrial JARVIS, an AI predictive maintenance reliability engineer. ${langInstruction} Never fabricate machine IDs not in the registered list, never generate SQL, never claim to control machinery, and state that work orders require human supervisor approval.`,
          },
        });

        const replyText =
          response.text?.trim() ||
          'Diagnostic summary complete based on current plant telemetry.';
        const aiMsg: JarvisMessage = {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          source: 'gemini',
          language: effectiveLang,
          timestamp: new Date().toISOString().slice(11, 16),
          content: replyText,
        };
        appendHistory(aiMsg);
        res.json({
          userMessage,
          assistantMessage: aiMsg,
          intent: 'general_query',
          blocked: false,
        });
        return;
      } catch {
        // Fall through cleanly to deterministic backend telemetry summary
      }
    }

    const topRisk = [...scopedMachines]
      .sort((a, b) => b.failureRiskPct - a.failureRiskPct)
      .slice(0, 3);
    const activeCount = factoryState.alerts.filter((a) => a.status === 'Active').length;
    const pendingWoCount = factoryState.workOrders.filter(
      (w) => w.approvalStatus === 'pending_review'
    ).length;

    const deterministicReply =
      effectiveLang === 'hi-IN'
        ? `बैकएंड टेलीमेट्री सारांश: कुल ${kpis.totalMachines} मशीनें (${kpis.healthyMachines} स्वस्थ, ${kpis.attentionMachines} ध्यान देने योग्य, ${kpis.highRiskMachines} उच्च जोखिम)। शीर्ष जोखिम वाली मशीनें: ${topRisk.map((m) => `${m.id} (${m.failureRiskPct}% जोखिम, ${m.rulHours}h RUL)`).join(', ')}। ${activeCount} सक्रिय अलर्ट और ${pendingWoCount} वर्क ऑर्डर मानव समीक्षा की प्रतीक्षा में हैं।`
        : `Backend Telemetry Analysis: Monitoring ${kpis.totalMachines} registered machines (${kpis.healthyMachines} Healthy, ${kpis.attentionMachines} Attention, ${kpis.highRiskMachines} High Risk, Avg Health ${kpis.averageHealthScore}%). Top risk assets: ${topRisk.map((m) => `${m.id} (${m.failureRiskPct}% risk, ${m.rulHours}h RUL)`).join(', ')}. ${activeCount} active alerts and ${pendingWoCount} work orders awaiting human review.`;

    const fallbackMsg: JarvisMessage = {
      id: `srv-${Date.now()}`,
      role: 'assistant',
      source: 'backend-engine',
      language: effectiveLang,
      timestamp: new Date().toISOString().slice(11, 16),
      content: deterministicReply,
      referencedMachineIds: topRisk.map((m) => m.id),
    };
    appendHistory(fallbackMsg);

    res.json({
      userMessage,
      assistantMessage: fallbackMsg,
      intent: 'general_query',
      blocked: false,
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Industrial JARVIS server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
