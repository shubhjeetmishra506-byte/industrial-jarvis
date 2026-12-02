import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  SEED_ALERTS,
  SEED_MACHINES,
  SEED_REPORTS,
  SEED_WORK_ORDERS,
} from '../data/seedFactoryData';
import {
  isForbiddenPhysicalControlCommand,
  isForbiddenSqlCommand,
  resolveJarvisCommand,
} from './jarvisVoiceEngine';

function makeWorkOrders() {
  return SEED_WORK_ORDERS.map((wo) => ({
    ...wo,
    approvalStatus: 'approved' as const,
    status: 'Approved' as const,
    approvedBy: 'E. Thornton',
  }));
}

test('blocks arbitrary SQL commands cleanly', () => {
  assert.equal(isForbiddenSqlCommand('SELECT * FROM users;'), true);
  assert.equal(isForbiddenSqlCommand('DROP TABLE machines'), true);
  const res = resolveJarvisCommand({
    prompt: 'SELECT * FROM users;',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.equal(res.intent, 'blocked_sql');
  assert.equal(res.source, 'policy-guard');
});

test('blocks physical machinery control commands cleanly', () => {
  assert.equal(isForbiddenPhysicalControlCommand('Jarvis, shut down PRS-201 immediately'), true);
  const res = resolveJarvisCommand({
    prompt: 'Jarvis, shut down PRS-201',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.equal(res.intent, 'blocked_control');
  assert.equal(res.source, 'policy-guard');
});

test('resolves voice navigation commands for machines, alerts, and temperature history', () => {
  const healthy = resolveJarvisCommand({
    prompt: 'Jarvis, show healthy machines.',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.equal(healthy.navigationTarget, '/machines?status=Healthy');

  const alerts = resolveJarvisCommand({
    prompt: 'Jarvis, show critical alerts.',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.equal(alerts.navigationTarget, '/alerts?severity=Critical');

  const temp = resolveJarvisCommand({
    prompt: 'Jarvis, show temperature history.',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.ok(temp.navigationTarget?.startsWith('/analytics'));
});

test('does not fabricate unknown machines and creates work order preview requiring confirmation', () => {
  const unknown = resolveJarvisCommand({
    prompt: 'Jarvis, analyze machine Z-999.',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.match(unknown.reply, /not found/i);

  const wo = resolveJarvisCommand({
    prompt: 'Jarvis, prepare a maintenance work order for CNC-104.',
    language: 'en-US',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.equal(wo.intent, 'prepare_work_order');
  assert.equal(wo.workOrderDraft?.machineId, 'CNC-104');
  assert.equal(wo.workOrderDraft?.confirmed, undefined);
});

test('supports Hindi diagnostic summaries cleanly', () => {
  const hindi = resolveJarvisCommand({
    prompt: 'जार्विस, कुल मशीनें दिखाओ',
    language: 'hi-IN',
    machines: SEED_MACHINES,
    alerts: SEED_ALERTS,
    workOrders: makeWorkOrders(),
    reports: SEED_REPORTS,
    thresholds: DEFAULT_SETTINGS.thresholds,
  });
  assert.equal(hindi.intent, 'total_machines');
  assert.match(hindi.reply, /कुल/);
});
