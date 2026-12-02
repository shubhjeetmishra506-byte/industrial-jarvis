import type {
  AlertItem,
  FactoryReport,
  JarvisLanguage,
  Machine,
  ThresholdSettings,
  WorkOrder,
  WorkOrderDraftPreview,
} from '../types/factory';
import { computeFactoryKpis, evaluateSensorAnomalies } from './factoryMetrics';

export type JarvisIntentType =
  | 'blocked_sql'
  | 'blocked_control'
  | 'total_machines'
  | 'healthy_machines'
  | 'attention_machines'
  | 'high_risk_machines'
  | 'critical_alerts'
  | 'summarize_alerts'
  | 'analyze_machine'
  | 'sensor_temperature_history'
  | 'sensor_analytics'
  | 'prepare_work_order'
  | 'report_summary'
  | 'navigate_route'
  | 'general_query';

export interface JarvisCommandResolution {
  intent: JarvisIntentType;
  reply: string;
  source: 'backend-engine' | 'policy-guard';
  navigationTarget?: string;
  referencedMachineIds?: string[];
  workOrderDraft?: WorkOrderDraftPreview;
  needsLlmFallback?: boolean;
}

const SQL_INJECTION_PATTERNS = [
  /\b(select|insert|update|delete|drop|alter|truncate|create|grant|revoke)\b\s+.*\b(from|into|table|database|users|machines|audit_logs)\b/i,
  /\b(exec|execute|pg_sleep|union\s+select|information_schema)\b/i,
  /;\s*(drop|delete|update|insert|select)\b/i,
];

const PHYSICAL_CONTROL_PATTERNS = [
  /\b(shut\s*down|turn\s*off|power\s*off|stop\s+the\s+machine|stop\s+spindle|start\s+spindle|emergency\s*stop|e-stop|actuate|override\s+plc|trip\s+breaker|increase\s+rpm|set\s+pressure|open\s+valve|close\s+valve)\b/i,
  /(मशीन\s*बंद|बंद\s*करो|स्पिंडल\s*रोको|मशीन\s*चलाओ|स्पीड\s*बढ़ाओ)/i,
];

export function isForbiddenSqlCommand(text: string): boolean {
  return SQL_INJECTION_PATTERNS.some((re) => re.test(text));
}

export function isForbiddenPhysicalControlCommand(text: string): boolean {
  return PHYSICAL_CONTROL_PATTERNS.some((re) => re.test(text));
}

export function extractMachineCodeFromPrompt(text: string): string | null {
  const match = text.match(/\b([A-Za-z]{1,4}-\d{2,4})\b/);
  return match ? match[1].toUpperCase() : null;
}

export function findClosestMachineMatch(
  requestedCode: string,
  machines: Machine[]
): Machine | undefined {
  const exact = machines.find((m) => m.id.toUpperCase() === requestedCode.toUpperCase());
  if (exact) return exact;

  const digits = requestedCode.replace(/\D/g, '');
  if (!digits) return undefined;
  return machines.find((m) => m.id.endsWith(`-${digits}`));
}

export function resolveJarvisCommand(params: {
  prompt: string;
  language: JarvisLanguage;
  machines: Machine[];
  alerts: AlertItem[];
  workOrders: WorkOrder[];
  reports: FactoryReport[];
  thresholds: ThresholdSettings;
}): JarvisCommandResolution {
  const { prompt, language, machines, alerts, workOrders, reports, thresholds } = params;
  const trimmed = prompt.trim();
  const lower = trimmed.toLowerCase();
  const isHindi = language === 'hi-IN';

  if (isForbiddenSqlCommand(trimmed)) {
    return {
      intent: 'blocked_sql',
      source: 'policy-guard',
      reply: isHindi
        ? 'सुरक्षा नीति: JARVIS को मनमाना SQL चलाने की अनुमति नहीं है। केवल प्रमाणित और रीड-ओनली टेलीमेट्री API का उपयोग किया जाता है।'
        : 'Security policy block: JARVIS is never permitted to generate or execute arbitrary SQL queries. Only parameterized, read-only telemetry APIs are used.',
    };
  }

  if (isForbiddenPhysicalControlCommand(trimmed)) {
    return {
      intent: 'blocked_control',
      source: 'policy-guard',
      reply: isHindi
        ? 'सुरक्षा प्रतिबंध: JARVIS भौतिक मशीनों को बंद, चालू या नियंत्रित नहीं कर सकता। कृपया अनुमोदित PLC/ऑपरेटर प्रक्रिया का उपयोग करें।'
        : 'Safety boundary block: JARVIS cannot control, start, stop, or actuate physical machinery. Use authorized plant PLC interlocks and human operator procedures.',
    };
  }

  const kpis = computeFactoryKpis(machines);
  const activeAlerts = alerts.filter((a) => a.status === 'Active');
  const criticalAlerts = alerts.filter((a) => a.severity === 'Critical');

  // 1. Prepare Maintenance Work Order (always preview + confirm, never auto-execute/approve)
  if (
    /\b(prepare|draft|create|schedule)\b.*\b(work\s*order|maintenance)\b/i.test(lower) ||
    /(वर्क\s*ऑर्डर|मेंटेनेंस\s*ऑर्डर)/i.test(trimmed)
  ) {
    const requestedCode = extractMachineCodeFromPrompt(trimmed);
    const exactMachine = requestedCode
      ? machines.find((m) => m.id.toUpperCase() === requestedCode)
      : undefined;

    if (requestedCode && !exactMachine) {
      const suggestion = findClosestMachineMatch(requestedCode, machines);
      return {
        intent: 'prepare_work_order',
        source: 'backend-engine',
        reply: isHindi
          ? `मशीन ${requestedCode} डेटाबेस में नहीं मिली (नकली डेटा नहीं बनाया जाता)। ${suggestion ? `क्या आपका आशय ${suggestion.id} (${suggestion.name}) से था?` : 'कृपया वैध मशीन ID चुनें।'}`
          : `Machine ${requestedCode} was not found in the active factory database (JARVIS never fabricates machine records).${suggestion ? ` Closest real asset is ${suggestion.id} (${suggestion.name}) — preparing draft preview for ${suggestion.id} below for your confirmation.` : ' Please specify a registered machine ID.'}`,
        ...(suggestion
          ? {
              referencedMachineIds: [suggestion.id],
              workOrderDraft: buildWorkOrderDraft(suggestion),
            }
          : {}),
      };
    }

    const target =
      exactMachine ??
      [...machines].sort((a, b) => b.failureRiskPct - a.failureRiskPct)[0];

    if (!target) {
      return {
        intent: 'prepare_work_order',
        source: 'backend-engine',
        reply: 'No registered machines are available in the database to prepare a work order.',
      };
    }

    const draft = buildWorkOrderDraft(target);
    return {
      intent: 'prepare_work_order',
      source: 'backend-engine',
      referencedMachineIds: [target.id],
      workOrderDraft: draft,
      reply: isHindi
        ? `${target.id} (${target.name}) के लिए मेंटेनेंस वर्क ऑर्डर ड्राफ्ट तैयार किया गया है। पुष्टि करने से पहले नीचे विवरण जांचें — असाइनमेंट के लिए अधिकृत मानव स्वीकृति आवश्यक होगी।`
        : `Prepared a maintenance work order draft for ${target.id} (${target.name}, ${target.failureRiskPct}% 30d failure risk). Review the preview below and confirm to submit as pending human approval.`,
    };
  }

  // 2. Analyze specific machine
  if (
    /\b(analyze|inspect|check|status\s+of|diagnostics?\s+for)\b/i.test(lower) ||
    /(विश्लेषण|जांच|स्थिति)/i.test(trimmed)
  ) {
    const requestedCode = extractMachineCodeFromPrompt(trimmed);
    if (requestedCode) {
      const exact = machines.find((m) => m.id.toUpperCase() === requestedCode);
      if (!exact) {
        const suggestion = findClosestMachineMatch(requestedCode, machines);
        if (!suggestion) {
          return {
            intent: 'analyze_machine',
            source: 'backend-engine',
            reply: isHindi
              ? `मशीन ${requestedCode} सक्रिय डेटाबेस में नहीं मिली।`
              : `Machine ${requestedCode} was not found in the active factory database.`,
          };
        }
        return buildMachineAnalysisResponse(suggestion, thresholds, isHindi, requestedCode);
      }
      return buildMachineAnalysisResponse(exact, thresholds, isHindi);
    }
  }

  // 3. Total machines
  if (/\b(total\s+machines|all\s+machines|fleet\s+count)\b/i.test(lower) || /(कुल\s*मशीन)/i.test(trimmed)) {
    return {
      intent: 'total_machines',
      source: 'backend-engine',
      navigationTarget: '/',
      reply: isHindi
        ? `फैक्ट्री में कुल ${kpis.totalMachines} मशीनें पंजीकृत हैं: ${kpis.healthyMachines} स्वस्थ, ${kpis.attentionMachines} ध्यान देने योग्य, और ${kpis.highRiskMachines} उच्च जोखिम में हैं। औसत हेल्थ स्कोर ${kpis.averageHealthScore}% है।`
        : `Monitoring ${kpis.totalMachines} total machines across the plant: ${kpis.healthyMachines} Healthy, ${kpis.attentionMachines} Requiring Attention, and ${kpis.highRiskMachines} High Failure Risk. Average fleet health score is ${kpis.averageHealthScore}%. Opening Factory Overview.`,
    };
  }

  // 4. Healthy machines
  if (/\bhealthy\s+machines\b/i.test(lower) || /(स्वस्थ\s*मशीन)/i.test(trimmed)) {
    const healthy = machines.filter((m) => m.status === 'Healthy');
    return {
      intent: 'healthy_machines',
      source: 'backend-engine',
      navigationTarget: '/machines?status=Healthy',
      referencedMachineIds: healthy.slice(0, 3).map((m) => m.id),
      reply: isHindi
        ? `वर्तमान में ${healthy.length} मशीनें स्वस्थ स्थिति में हैं (जैसे ${healthy.slice(0, 3).map((m) => m.id).join(', ')})। मशीन मॉनिटरिंग फ़िल्टर खोला जा रहा है।`
        : `${healthy.length} machines are currently Healthy (${healthy.slice(0, 4).map((m) => m.id).join(', ')}). Navigating to Machine Monitoring filtered by Healthy.`,
    };
  }

  // 5. Machines requiring attention
  if (/\b(requiring\s+attention|attention\s+machines|needs?\s+attention)\b/i.test(lower) || /(ध्यान|अटेंशन)/i.test(trimmed)) {
    const attention = machines.filter((m) => m.status === 'Attention');
    return {
      intent: 'attention_machines',
      source: 'backend-engine',
      navigationTarget: '/machines?status=Attention',
      referencedMachineIds: attention.map((m) => m.id),
      reply: isHindi
        ? `${attention.length} मशीनों को ध्यान देने की आवश्यकता है: ${attention.map((m) => `${m.id} (${m.healthScore}%)`).join(', ')}।`
        : `${attention.length} machines require attention: ${attention.map((m) => `${m.id} (${m.healthScore}% health)`).join(', ')}. Navigating to Machine Monitoring filtered by Attention.`,
    };
  }

  // 6. High risk machines
  if (/\b(high\s+risk|high\s+failure|critical\s+machines)\b/i.test(lower) || /(उच्च\s*जोखिम)/i.test(trimmed)) {
    const highRisk = machines.filter((m) => m.status === 'High Risk');
    return {
      intent: 'high_risk_machines',
      source: 'backend-engine',
      navigationTarget: '/machines?status=High%20Risk',
      referencedMachineIds: highRisk.map((m) => m.id),
      reply: isHindi
        ? `${highRisk.length} मशीनें उच्च विफलता जोखिम में हैं: ${highRisk.map((m) => `${m.id} (${m.failureRiskPct}% जोखिम)`).join(', ')}।`
        : `${highRisk.length} high-risk machines flagged: ${highRisk.map((m) => `${m.id} (${m.failureRiskPct}% 30d risk)`).join(', ')}. Navigating to High Risk machines.`,
    };
  }

  // 7. Critical alerts
  if (/\bcritical\s+alerts?\b/i.test(lower) || /(गंभीर\s*अलर्ट)/i.test(trimmed)) {
    return {
      intent: 'critical_alerts',
      source: 'backend-engine',
      navigationTarget: '/alerts?severity=Critical',
      referencedMachineIds: [...new Set(criticalAlerts.map((a) => a.machineId))].slice(0, 4),
      reply: isHindi
        ? `कुल ${criticalAlerts.length} गंभीर अलर्ट दर्ज हैं (${criticalAlerts.filter((a) => a.status === 'Active').length} सक्रिय)। प्रमुख प्रभावित मशीनें: ${[...new Set(criticalAlerts.map((a) => a.machineId))].slice(0, 3).join(', ')}।`
        : `Found ${criticalAlerts.length} critical alerts (${criticalAlerts.filter((a) => a.status === 'Active').length} Active) across ${[...new Set(criticalAlerts.map((a) => a.machineId))].join(', ')}. Navigating to Critical Alerts.`,
    };
  }

  // 8. Summarize today's alerts
  if (/\b(summarize|summary|today'?s)\b.*\balerts?\b/i.test(lower) || /\balerts?\b/i.test(lower) || /(अलर्ट)/i.test(trimmed)) {
    const critActive = activeAlerts.filter((a) => a.severity === 'Critical').length;
    const highActive = activeAlerts.filter((a) => a.severity === 'High').length;
    return {
      intent: 'summarize_alerts',
      source: 'backend-engine',
      navigationTarget: '/alerts',
      referencedMachineIds: [...new Set(activeAlerts.map((a) => a.machineId))].slice(0, 3),
      reply: isHindi
        ? `आज के अलर्ट सारांश: कुल ${activeAlerts.length} सक्रिय अलर्ट हैं (${critActive} गंभीर, ${highActive} उच्च)। कुल ${alerts.length} ऐतिहासिक अलर्ट दर्ज हैं।`
        : `Alert Summary: ${activeAlerts.length} active alerts require review (${critActive} Critical, ${highActive} High) out of ${alerts.length} total recorded alerts. Opening Alert History.`,
    };
  }

  // 9. Temperature / Sensor history
  if (
    /\b(temperature\s+history|vibration\s+history|pressure\s+history|sensor\s+analytics|sensor\s+history)\b/i.test(lower) ||
    /(तापमान|सेंसर\s*इतिहास|वाइब्रेशन)/i.test(trimmed)
  ) {
    const avgTemp =
      machines.length > 0
        ? (machines.reduce((acc, m) => acc + m.sensors.temperatureC, 0) / machines.length).toFixed(1)
        : '0.0';
    const hottest = [...machines].sort((a, b) => b.sensors.temperatureC - a.sensors.temperatureC)[0];
    return {
      intent: 'sensor_temperature_history',
      source: 'backend-engine',
      navigationTarget: hottest ? `/analytics?machine=${hottest.id}` : '/analytics',
      referencedMachineIds: hottest ? [hottest.id] : [],
      reply: isHindi
        ? `बेड़े का औसत तापमान ${avgTemp}°C है। सबसे गर्म मशीन ${hottest?.id ?? 'N/A'} (${hottest?.sensors.temperatureC ?? 0}°C) है। सेंसर एनालिटिक्स खोला जा रहा है।`
        : `Fleet average temperature is ${avgTemp}°C; highest thermal reading is ${hottest?.id ?? 'N/A'} at ${hottest?.sensors.temperatureC ?? 0}°C (limit ${thresholds.maxTemperatureC}°C). Opening Sensor Analytics.`,
    };
  }

  // 10. Report summaries
  if (/\b(report|reports)\b/i.test(lower) || /(रिपोर्ट)/i.test(trimmed)) {
    const latest = reports[0];
    return {
      intent: 'report_summary',
      source: 'backend-engine',
      navigationTarget: '/reports',
      reply: isHindi
        ? `कुल ${reports.length} विश्वसनीयता रिपोर्ट उपलब्ध हैं। नवीनतम रिपोर्ट: "${latest?.title ?? 'N/A'}" — ${latest?.summary ?? ''}`
        : `${reports.length} plant reports available. Latest: "${latest?.title ?? 'N/A'}" (${latest?.generatedAt ?? ''}) — ${latest?.summary ?? 'Opening Reports center.'}`,
    };
  }

  // 11. Explicit page navigation commands
  if (/\b(open|go\s+to|show|navigate)\b.*\b(work\s*orders?|predictions?|settings?|machines?|overview|dashboard)\b/i.test(lower)) {
    let target = '/';
    let label = 'Factory Overview';
    if (lower.includes('work')) {
      target = '/work-orders';
      label = `Maintenance Work Orders (${workOrders.filter((w) => w.approvalStatus === 'pending_review').length} pending review)`;
    } else if (lower.includes('prediction')) {
      target = '/predictions';
      label = 'AI Failure Predictions';
    } else if (lower.includes('setting')) {
      target = '/settings';
      label = 'System Settings';
    } else if (lower.includes('machine')) {
      target = '/machines';
      label = 'Machine Monitoring';
    }
    return {
      intent: 'navigate_route',
      source: 'backend-engine',
      navigationTarget: target,
      reply: isHindi
        ? `${label} पेज खोला जा रहा है।`
        : `Navigating to ${label}.`,
    };
  }

  // 12. Fallback to live server AI/deterministic endpoint
  return {
    intent: 'general_query',
    source: 'backend-engine',
    needsLlmFallback: true,
    reply: '',
  };
}

function buildWorkOrderDraft(machine: Machine): WorkOrderDraftPreview {
  const priority =
    machine.status === 'High Risk'
      ? 'Critical'
      : machine.status === 'Attention'
        ? 'High'
        : 'Medium';
  return {
    draftId: `DRAFT-${Date.now()}`,
    machineId: machine.id,
    machineName: machine.name,
    relatedSensor: machine.sensors.vibrationMmS > 5.0 ? 'Vibration' : 'Temperature',
    recommendedInspection: `Perform LOTO isolation on ${machine.id}, inspect primary bearings/seals, and validate sensor calibration.`,
    priority,
    title: `Predictive inspection & bearing check for ${machine.id}`,
    notes: `Prepared via JARVIS voice/chat command. Current telemetry: ${machine.sensors.temperatureC}°C, ${machine.sensors.vibrationMmS} mm/s, ${machine.failureRiskPct}% 30d risk, RUL ${machine.rulHours}h. Requires human confirmation and supervisor approval before technician assignment.`,
    estimatedHours: machine.status === 'High Risk' ? 6 : 3.5,
    assignee: 'Unassigned',
    dueDate: new Date(Date.now() + 2 * 86400 * 1000).toISOString().slice(0, 10),
  };
}

function buildMachineAnalysisResponse(
  machine: Machine,
  thresholds: ThresholdSettings,
  isHindi: boolean,
  requestedAlias?: string
): JarvisCommandResolution {
  const breaches = evaluateSensorAnomalies(machine, thresholds);
  const aliasNote = requestedAlias
    ? isHindi
      ? `नोट: ${requestedAlias} पंजीकृत नहीं था; निकटतम वास्तविक मशीन ${machine.id} का विश्लेषण प्रस्तुत है।\n\n`
      : `Note: Machine ${requestedAlias} was not found in the active registry; analyzing closest registered asset ${machine.id} instead.\n\n`
    : '';

  const reply = isHindi
    ? `${aliasNote}${machine.id} (${machine.name}) — स्थिति: ${machine.status}, हेल्थ स्कोर: ${machine.healthScore}%, 30-दिन जोखिम: ${machine.failureRiskPct}%, अनुमानित RUL: ${machine.rulHours} घंटे। सेंसर: तापमान ${machine.sensors.temperatureC}°C, वाइब्रेशन ${machine.sensors.vibrationMmS} mm/s, दबाव ${machine.sensors.pressureBar} bar। ${breaches.length > 0 ? `सीमा उल्लंघन: ${breaches.join(', ')}` : 'कोई सक्रिय सीमा उल्लंघन नहीं।'}`
    : `${aliasNote}Analysis for ${machine.id} (${machine.name}, ${machine.zone}): Status ${machine.status} | Health ${machine.healthScore}% | 30-day Failure Risk ${machine.failureRiskPct}% | Est. RUL ${machine.rulHours}h.\nTelemetry: Temp ${machine.sensors.temperatureC}°C, Vib ${machine.sensors.vibrationMmS} mm/s, Pressure ${machine.sensors.pressureBar} bar, ${machine.sensors.rpm} RPM, ${machine.sensors.currentAmps} A.\n${breaches.length > 0 ? `Threshold breaches: ${breaches.join('; ')}.` : 'All 5 sensor channels within calibrated limits.'}`;

  return {
    intent: 'analyze_machine',
    source: 'backend-engine',
    referencedMachineIds: [machine.id],
    reply,
  };
}
