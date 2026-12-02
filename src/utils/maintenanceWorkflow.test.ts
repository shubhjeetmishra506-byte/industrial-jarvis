import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALERT_METRICS,
  ALERT_SEVERITIES,
  buildWorkOrderPrefillFromAlert,
  validateAlertCreation,
  validateWorkOrderTransition,
} from './maintenanceWorkflow';
import type { AlertItem, WorkOrder } from '../types/factory';

function makeWorkOrder(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: 'WO-9001',
    title: 'Inspect bearing',
    machineId: 'PRS-201',
    machineName: 'Hydraulic Stamping Press H1',
    zone: 'Stamping & Press',
    relatedSensor: 'Vibration',
    problemDescription: 'Harmonic vibration spike above 5.50 mm/s limit.',
    recommendedInspection: 'Verify bearing clearance and alignment.',
    priority: 'Critical',
    status: 'Pending Review',
    approvalStatus: 'pending_review',
    assignedTechnician: 'Unassigned',
    scheduledInspection: '2026-12-04',
    dueDate: '2026-12-04',
    estimatedHours: 4,
    notes: 'Harmonic vibration spike above 5.50 mm/s limit.',
    createdAt: '2026-12-02 05:00',
    ...overrides,
  };
}

test('covers all 6 alert categories and 4 severities with validation', () => {
  assert.deepEqual(
    [...ALERT_METRICS],
    ['Temperature', 'Vibration', 'Pressure', 'RPM', 'Current', 'AI Risk']
  );
  assert.deepEqual([...ALERT_SEVERITIES], ['Critical', 'High', 'Medium', 'Low']);

  const valid = validateAlertCreation({
    machineId: 'PRS-201',
    metric: 'AI Risk',
    severity: 'High',
    measuredValue: '71.2 %',
    thresholdValue: '65.0 %',
    message: 'AI failure probability spike predicted within 30 days.',
  });
  assert.equal(valid.ok, true);

  const invalid = validateAlertCreation({
    machineId: 'PRS-201',
    metric: 'Unknown',
    severity: 'Critical',
    measuredValue: '10',
    thresholdValue: '5',
    message: 'Invalid sensor category',
  });
  assert.equal(invalid.ok, false);
});

test('generates prefilled work order payload from an alert', () => {
  const alert: AlertItem = {
    id: 'ALT-9041',
    machineId: 'PRS-201',
    machineName: 'Hydraulic Stamping Press H1',
    zone: 'Stamping & Press',
    severity: 'Critical',
    status: 'Active',
    metric: 'Pressure',
    measuredValue: '188.4 bar',
    thresholdValue: '175.0 bar',
    message: 'Hydraulic line pressure spike detected.',
    createdAt: '2026-12-02 04:30',
  };

  const prefill = buildWorkOrderPrefillFromAlert(alert);
  assert.equal(prefill.machineId, 'PRS-201');
  assert.equal(prefill.relatedSensor, 'Pressure');
  assert.equal(prefill.priority, 'Critical');
  assert.equal(prefill.linkedAlertId, 'ALT-9041');
  assert.match(prefill.recommendedInspection, /valve|pressure/i);
  assert.match(prefill.problemDescription, /188\.4 bar/);
});

test('enforces Pending Review -> Approved -> Assigned -> In Progress -> Completed workflow and RBAC', () => {
  const pendingWo = makeWorkOrder();

  // Cannot skip approval directly to Assigned or In Progress
  assert.equal(
    validateWorkOrderTransition({
      workOrder: pendingWo,
      targetStatus: 'Assigned',
      role: 'supervisor',
      assignedTechnician: 'M. Vance',
    }).ok,
    false
  );
  assert.equal(
    validateWorkOrderTransition({
      workOrder: pendingWo,
      targetStatus: 'In Progress',
      role: 'admin',
    }).ok,
    false
  );

  // Operator cannot approve
  const opApprove = validateWorkOrderTransition({
    workOrder: pendingWo,
    targetStatus: 'Approved',
    role: 'operator',
  });
  assert.equal(opApprove.ok, false);
  assert.match(opApprove.error ?? '', /Supervisor or Admin/);

  // Supervisor approves Pending Review -> Approved
  assert.equal(
    validateWorkOrderTransition({
      workOrder: pendingWo,
      targetStatus: 'Approved',
      role: 'supervisor',
    }).ok,
    true
  );

  const approvedWo = makeWorkOrder({
    status: 'Approved',
    approvalStatus: 'approved',
  });

  // Cannot assign without choosing a technician
  assert.equal(
    validateWorkOrderTransition({
      workOrder: approvedWo,
      targetStatus: 'Assigned',
      role: 'supervisor',
      assignedTechnician: 'Unassigned',
    }).ok,
    false
  );

  // Supervisor assigns technician: Approved -> Assigned
  assert.equal(
    validateWorkOrderTransition({
      workOrder: approvedWo,
      targetStatus: 'Assigned',
      role: 'supervisor',
      assignedTechnician: 'M. Vance (Hydraulics Lead)',
    }).ok,
    true
  );

  const assignedWo = makeWorkOrder({
    status: 'Assigned',
    approvalStatus: 'approved',
    assignedTechnician: 'M. Vance (Hydraulics Lead)',
  });

  // Viewer cannot execute work order
  assert.equal(
    validateWorkOrderTransition({
      workOrder: assignedWo,
      targetStatus: 'In Progress',
      role: 'viewer',
    }).ok,
    false
  );

  // Engineer moves Assigned -> In Progress -> Completed
  assert.equal(
    validateWorkOrderTransition({
      workOrder: assignedWo,
      targetStatus: 'In Progress',
      role: 'engineer',
    }).ok,
    true
  );

  const inProgressWo = makeWorkOrder({
    status: 'In Progress',
    approvalStatus: 'approved',
    assignedTechnician: 'M. Vance (Hydraulics Lead)',
  });

  assert.equal(
    validateWorkOrderTransition({
      workOrder: inProgressWo,
      targetStatus: 'Completed',
      role: 'engineer',
    }).ok,
    true
  );
});
