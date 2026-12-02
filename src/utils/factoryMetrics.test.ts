import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFactoryKpis,
  evaluateMachineStatus,
  evaluateSensorAnomalies,
  evaluateTelemetryPoint,
  filterMachines,
  generateCsvContent,
  paginateItems,
  simulateWhatIfPrediction,
} from './factoryMetrics';
import { SEED_MACHINES, DEFAULT_SETTINGS } from '../data/seedFactoryData';

test('computeFactoryKpis calculates counts and average health score accurately', () => {
  const kpis = computeFactoryKpis(SEED_MACHINES);
  assert.equal(kpis.totalMachines, SEED_MACHINES.length);
  assert.equal(
    kpis.healthyMachines + kpis.attentionMachines + kpis.highRiskMachines,
    kpis.totalMachines
  );
  assert.ok(kpis.averageHealthScore > 0 && kpis.averageHealthScore <= 100);
});

test('computeFactoryKpis handles empty machine array', () => {
  const kpis = computeFactoryKpis([]);
  assert.deepEqual(kpis, {
    totalMachines: 0,
    healthyMachines: 0,
    attentionMachines: 0,
    highRiskMachines: 0,
    averageHealthScore: 0,
  });
});

test('evaluateMachineStatus classifies Healthy, Attention, and High Risk properly', () => {
  assert.equal(evaluateMachineStatus(92, 8, 75), 'Healthy');
  assert.equal(evaluateMachineStatus(70, 35, 75), 'Attention');
  assert.equal(evaluateMachineStatus(48, 78, 75), 'High Risk');
});

test('evaluateSensorAnomalies identifies breached thresholds', () => {
  const sample = {
    ...SEED_MACHINES[0],
    healthScore: 62,
    sensors: {
      temperatureC: 95,
      vibrationMmS: 7.4,
      pressureBar: 195,
      rpm: 3200,
      currentAmps: 68,
    },
  };
  const breaches = evaluateSensorAnomalies(sample, DEFAULT_SETTINGS.thresholds);
  assert.ok(breaches.length >= 4);
  assert.ok(breaches.some((b) => b.includes('Temperature')));
  assert.ok(breaches.some((b) => b.includes('Vibration')));
});

test('evaluateTelemetryPoint scores nominal vs stressed sensors accurately', () => {
  const nominal = evaluateTelemetryPoint(
    {
      temperatureC: 58,
      vibrationMmS: 1.5,
      pressureBar: 120,
      rpm: 3000,
      currentAmps: 30,
    },
    DEFAULT_SETTINGS.thresholds
  );
  assert.equal(nominal.status, 'Healthy');
  assert.equal(nominal.anomalyDetected, false);

  const stressed = evaluateTelemetryPoint(
    {
      temperatureC: 98,
      vibrationMmS: 8.6,
      pressureBar: 185,
      rpm: 4600,
      currentAmps: 66,
    },
    DEFAULT_SETTINGS.thresholds
  );
  assert.equal(stressed.status, 'High Risk');
  assert.equal(stressed.anomalyDetected, true);
  assert.ok(stressed.failureRiskPct > nominal.failureRiskPct);
  assert.ok(stressed.estimatedRulHours < nominal.estimatedRulHours);
});

test('simulateWhatIfPrediction reduces RUL and increases risk under overload stress', () => {
  const baseline = simulateWhatIfPrediction({
    baseRulHours: 800,
    baseRisk30d: 18,
    loadFactorPct: 100,
    ambientTempDeltaC: 0,
    coolingEfficiencyPct: 100,
  });
  const overloaded = simulateWhatIfPrediction({
    baseRulHours: 800,
    baseRisk30d: 18,
    loadFactorPct: 125,
    ambientTempDeltaC: 12,
    coolingEfficiencyPct: 70,
  });

  assert.ok(overloaded.projectedRulHours < baseline.projectedRulHours);
  assert.ok(overloaded.projectedRiskPct > baseline.projectedRiskPct);
});

test('filterMachines and paginateItems work deterministically', () => {
  const highRisk = filterMachines(SEED_MACHINES, { status: 'High Risk' });
  assert.ok(highRisk.length > 0);
  assert.ok(highRisk.every((m) => m.status === 'High Risk'));

  const page1 = paginateItems(SEED_MACHINES, 1, 5);
  assert.equal(page1.items.length, 5);
  assert.equal(page1.currentPage, 1);
  assert.equal(page1.totalPages, Math.ceil(SEED_MACHINES.length / 5));

  const outOfBounds = paginateItems(SEED_MACHINES, 999, 5);
  assert.equal(outOfBounds.currentPage, page1.totalPages);
});

test('generateCsvContent properly escapes commas, quotes, and leading formulas', () => {
  const csv = generateCsvContent(
    ['ID', 'Note', 'Formula'],
    [['M-01', 'Bearing "inner" race, high temp', '=SUM(A1:A5)']]
  );
  assert.equal(csv, 'ID,Note,Formula\nM-01,"Bearing ""inner"" race, high temp",\'=SUM(A1:A5)');
});

