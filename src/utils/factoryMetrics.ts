import type {
  Machine,
  MachineStatus,
  PlantZone,
  ThresholdSettings,
  TelemetryPoint,
} from '../types/factory';

export interface FactoryKpiSummary {
  totalMachines: number;
  healthyMachines: number;
  attentionMachines: number;
  highRiskMachines: number;
  averageHealthScore: number;
}

export interface WhatIfSimulationInput {
  baseRulHours: number;
  baseRisk30d: number;
  loadFactorPct: number; // 60 to 130
  ambientTempDeltaC: number; // -5 to +20
  coolingEfficiencyPct: number; // 50 to 100
}

export interface WhatIfSimulationResult {
  projectedRulHours: number;
  projectedRiskPct: number;
  rulDeltaHours: number;
  riskDeltaPct: number;
  statusImpact: MachineStatus;
}

export function computeFactoryKpis(machines: Machine[]): FactoryKpiSummary {
  if (machines.length === 0) {
    return {
      totalMachines: 0,
      healthyMachines: 0,
      attentionMachines: 0,
      highRiskMachines: 0,
      averageHealthScore: 0,
    };
  }

  let healthyMachines = 0;
  let attentionMachines = 0;
  let highRiskMachines = 0;
  let totalScore = 0;

  for (const machine of machines) {
    totalScore += machine.healthScore;
    if (machine.status === 'Healthy') {
      healthyMachines += 1;
    } else if (machine.status === 'Attention') {
      attentionMachines += 1;
    } else if (machine.status === 'High Risk') {
      highRiskMachines += 1;
    }
  }

  return {
    totalMachines: machines.length,
    healthyMachines,
    attentionMachines,
    highRiskMachines,
    averageHealthScore: Number((totalScore / machines.length).toFixed(1)),
  };
}

export function evaluateMachineStatus(
  healthScore: number,
  failureRiskPct: number,
  minHealthThreshold = 75
): MachineStatus {
  if (healthScore < Math.max(50, minHealthThreshold - 15) || failureRiskPct >= 65) {
    return 'High Risk';
  }
  if (healthScore < minHealthThreshold || failureRiskPct >= 30) {
    return 'Attention';
  }
  return 'Healthy';
}

export function evaluateSensorAnomalies(
  machine: Machine,
  thresholds: ThresholdSettings
): string[] {
  const breaches: string[] = [];
  if (machine.sensors.temperatureC > thresholds.maxTemperatureC) {
    breaches.push(
      `Temperature ${machine.sensors.temperatureC.toFixed(1)}°C > ${thresholds.maxTemperatureC}°C`
    );
  }
  if (machine.sensors.vibrationMmS > thresholds.maxVibrationMmS) {
    breaches.push(
      `Vibration ${machine.sensors.vibrationMmS.toFixed(2)} mm/s > ${thresholds.maxVibrationMmS} mm/s`
    );
  }
  if (machine.sensors.pressureBar > thresholds.maxPressureBar) {
    breaches.push(
      `Pressure ${machine.sensors.pressureBar.toFixed(1)} bar > ${thresholds.maxPressureBar} bar`
    );
  }
  if (machine.sensors.currentAmps > thresholds.maxCurrentAmps) {
    breaches.push(
      `Current ${machine.sensors.currentAmps.toFixed(1)} A > ${thresholds.maxCurrentAmps} A`
    );
  }
  if (machine.healthScore < thresholds.minHealthScore) {
    breaches.push(
      `Health ${machine.healthScore}% < ${thresholds.minHealthScore}%`
    );
  }
  return breaches;
}

export function simulateWhatIfPrediction(
  input: WhatIfSimulationInput
): WhatIfSimulationResult {
  const loadRatio = Math.max(0.5, input.loadFactorPct / 100);
  const thermalPenalty = Math.max(0, input.ambientTempDeltaC) * 0.018;
  const thermalRelief = Math.min(0, input.ambientTempDeltaC) * 0.008;
  const coolingPenalty = Math.max(0, (100 - input.coolingEfficiencyPct) * 0.012);

  // Stress multiplier increases non-linearly above 100% load
  const loadExponent = loadRatio > 1 ? Math.pow(loadRatio, 1.8) : Math.pow(loadRatio, 0.9);
  const combinedStress = Math.max(0.6, loadExponent + thermalPenalty + thermalRelief + coolingPenalty);

  const projectedRulHours = Math.max(12, Math.round(input.baseRulHours / combinedStress));
  const rawRisk = input.baseRisk30d * combinedStress;
  const projectedRiskPct = Number(Math.min(99.5, Math.max(1.5, rawRisk)).toFixed(1));

  const rulDeltaHours = projectedRulHours - input.baseRulHours;
  const riskDeltaPct = Number((projectedRiskPct - input.baseRisk30d).toFixed(1));

  let statusImpact: MachineStatus = 'Healthy';
  if (projectedRiskPct >= 65 || projectedRulHours < 160) {
    statusImpact = 'High Risk';
  } else if (projectedRiskPct >= 30 || projectedRulHours < 450) {
    statusImpact = 'Attention';
  }

  return {
    projectedRulHours,
    projectedRiskPct,
    rulDeltaHours,
    riskDeltaPct,
    statusImpact,
  };
}

export function filterMachines(
  machines: Machine[],
  options: {
    search?: string;
    status?: MachineStatus | 'All';
    zone?: PlantZone | 'All';
  }
): Machine[] {
  const query = (options.search ?? '').trim().toLowerCase();
  const statusFilter = options.status ?? 'All';
  const zoneFilter = options.zone ?? 'All';

  return machines.filter((machine) => {
    if (statusFilter !== 'All' && machine.status !== statusFilter) {
      return false;
    }
    if (zoneFilter !== 'All' && machine.zone !== zoneFilter) {
      return false;
    }
    if (query.length > 0) {
      const hay = `${machine.id} ${machine.name} ${machine.type} ${machine.zone} ${machine.line}`.toLowerCase();
      if (!hay.includes(query)) {
        return false;
      }
    }
    return true;
  });
}

export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number
): {
  items: T[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
} {
  const safeSize = Math.max(1, pageSize);
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const start = (currentPage - 1) * safeSize;
  return {
    items: items.slice(start, start + safeSize),
    currentPage,
    totalPages,
    totalItems,
  };
}

export function computeZoneHealthOverview(machines: Machine[]): Array<{
  zone: string;
  avgHealth: number;
  healthyCount: number;
  attentionCount: number;
  highRiskCount: number;
}> {
  const zones: PlantZone[] = [
    'CNC Machining',
    'Stamping & Press',
    'Thermal & Turbines',
    'Robotics & Assembly',
  ];

  return zones.map((zone) => {
    const group = machines.filter((m) => m.zone === zone);
    if (group.length === 0) {
      return {
        zone,
        avgHealth: 0,
        healthyCount: 0,
        attentionCount: 0,
        highRiskCount: 0,
      };
    }
    const avgHealth = Number(
      (group.reduce((sum, m) => sum + m.healthScore, 0) / group.length).toFixed(1)
    );
    return {
      zone,
      avgHealth,
      healthyCount: group.filter((m) => m.status === 'Healthy').length,
      attentionCount: group.filter((m) => m.status === 'Attention').length,
      highRiskCount: group.filter((m) => m.status === 'High Risk').length,
    };
  });
}

export function computeAggregateTelemetrySeries(machines: Machine[]): TelemetryPoint[] {
  if (machines.length === 0 || machines[0].history.length === 0) {
    return [];
  }
  const len = machines[0].history.length;
  const series: TelemetryPoint[] = [];

  for (let i = 0; i < len; i += 1) {
    let tempSum = 0;
    let vibSum = 0;
    let pressSum = 0;
    let rpmSum = 0;
    let ampSum = 0;
    let riskSum = 0;
    let count = 0;

    for (const machine of machines) {
      const point = machine.history[i];
      if (point) {
        tempSum += point.temperatureC;
        vibSum += point.vibrationMmS;
        pressSum += point.pressureBar;
        rpmSum += point.rpm;
        ampSum += point.currentAmps;
        riskSum += point.failureRiskPct;
        count += 1;
      }
    }

    if (count > 0) {
      series.push({
        timestamp: machines[0].history[i].timestamp,
        temperatureC: Number((tempSum / count).toFixed(1)),
        vibrationMmS: Number((vibSum / count).toFixed(2)),
        pressureBar: Number((pressSum / count).toFixed(1)),
        rpm: Math.round(rpmSum / count),
        currentAmps: Number((ampSum / count).toFixed(1)),
        failureRiskPct: Number((riskSum / count).toFixed(1)),
      });
    }
  }

  return series;
}

export function evaluateTelemetryPoint(
  sensors: {
    temperatureC: number;
    vibrationMmS: number;
    pressureBar: number;
    rpm: number;
    currentAmps: number;
  },
  thresholds: ThresholdSettings
): {
  healthScore: number;
  failureRiskPct: number;
  anomalyScore: number;
  anomalyDetected: boolean;
  estimatedRulHours: number;
  status: MachineStatus;
  primaryFailureMode: string;
  recommendedAction: string;
  attributions: Array<{ factor: string; contributionPct: number; reading: string }>;
} {
  const tempRatio = Math.max(0, (sensors.temperatureC - 55) / Math.max(15, thresholds.maxTemperatureC - 55));
  const vibRatio = Math.max(0, (sensors.vibrationMmS - 1.2) / Math.max(2, thresholds.maxVibrationMmS - 1.2));
  const pressRatio = Math.max(0, (sensors.pressureBar - 110) / Math.max(30, thresholds.maxPressureBar - 110));
  const ampRatio = Math.max(0, (sensors.currentAmps - 28) / Math.max(15, thresholds.maxCurrentAmps - 28));
  const rpmRatio = Math.max(0, Math.abs(sensors.rpm - 3100) / 1600);

  const weights = {
    temp: tempRatio * 0.28,
    vib: vibRatio * 0.34,
    press: pressRatio * 0.14,
    amps: ampRatio * 0.16,
    rpm: rpmRatio * 0.08,
  };

  const compositeStress = weights.temp + weights.vib + weights.press + weights.amps + weights.rpm;
  const anomalyScore = Number(Math.min(1, Math.max(0.02, compositeStress * 0.72)).toFixed(3));
  const anomalyDetected =
    anomalyScore >= 0.62 ||
    sensors.temperatureC > thresholds.maxTemperatureC ||
    sensors.vibrationMmS > thresholds.maxVibrationMmS ||
    sensors.pressureBar > thresholds.maxPressureBar ||
    sensors.currentAmps > thresholds.maxCurrentAmps;

  const healthScore = Number(
    Math.min(99, Math.max(18, 100 - compositeStress * 52)).toFixed(1)
  );
  const failureRiskPct = Number(
    Math.min(97, Math.max(2.5, (100 - healthScore) * 1.18 + (anomalyDetected ? 8 : 0))).toFixed(1)
  );
  const status = evaluateMachineStatus(healthScore, failureRiskPct, thresholds.minHealthScore);
  const estimatedRulHours = Math.max(
    24,
    Math.round(1450 * Math.pow(Math.max(0.08, healthScore / 100), 1.65))
  );

  const totalWeight = Math.max(
    0.001,
    weights.temp + weights.vib + weights.press + weights.amps + weights.rpm
  );
  const attributions = [
    {
      factor: 'Radial Vibration RMS',
      contributionPct: Math.round((weights.vib / totalWeight) * 100),
      reading: `${sensors.vibrationMmS.toFixed(2)} mm/s`,
    },
    {
      factor: 'Thermal Envelope',
      contributionPct: Math.round((weights.temp / totalWeight) * 100),
      reading: `${sensors.temperatureC.toFixed(1)} °C`,
    },
    {
      factor: 'Motor Current Draw',
      contributionPct: Math.round((weights.amps / totalWeight) * 100),
      reading: `${sensors.currentAmps.toFixed(1)} A`,
    },
    {
      factor: 'Line Pressure',
      contributionPct: Math.round((weights.press / totalWeight) * 100),
      reading: `${sensors.pressureBar.toFixed(1)} bar`,
    },
  ].sort((a, b) => b.contributionPct - a.contributionPct);

  const top = attributions[0]?.factor ?? 'Thermal Envelope';
  const primaryFailureMode =
    status === 'Healthy'
      ? 'Nominal wear profile (no immediate fault signature)'
      : top.includes('Vibration')
        ? 'Bearing inner-race / rotor imbalance progression'
        : top.includes('Thermal')
          ? 'Lubrication breakdown & thermal runaway risk'
          : top.includes('Current')
            ? 'Motor winding overload / mechanical drag'
            : 'Hydraulic manifold seal / relief pressure instability';

  const recommendedAction =
    status === 'Healthy'
      ? 'Continue scheduled preventive monitoring; inspect during next planned outage.'
      : `Schedule LOTO diagnostic inspection focusing on ${top.toLowerCase()} within ${status === 'High Risk' ? '24 hours' : '5 days'}.`;

  return {
    healthScore,
    failureRiskPct,
    anomalyScore,
    anomalyDetected,
    estimatedRulHours,
    status,
    primaryFailureMode,
    recommendedAction,
    attributions,
  };
}

export function generateCsvContent(
  headers: string[],
  rows: Array<Array<string | number>>
): string {
  const escapeCell = (cell: string | number): string => {
    let str = String(cell);
    if (typeof cell === 'string' && /^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headerLine = headers.map(escapeCell).join(',');
  const dataLines = rows.map((row) => row.map(escapeCell).join(','));
  return [headerLine, ...dataLines].join('\n');
}

