import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Sliders, Wrench } from 'lucide-react';
import { ChartCard } from '../components/ui/ChartCard';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { useFactory } from '../context/FactoryContext';
import { simulateWhatIfPrediction } from '../utils/factoryMetrics';

const TOOLTIP_STYLE = {
  backgroundColor: '#0A0F18',
  borderColor: '#334155',
  borderRadius: '8px',
  fontSize: '12px',
  color: '#E2E8F0',
};

export function PredictionsPage() {
  const { predictions, openWorkOrderModal } = useFactory();
  const [horizon, setHorizon] = useState<'7d' | '30d' | '90d'>('30d');
  const [selectedId, setSelectedId] = useState(
    predictions.find((p) => p.failureProbability30d > 65)?.machineId ??
      predictions[0]?.machineId ??
      ''
  );

  // What-If Stress Simulator parameters
  const [loadFactorPct, setLoadFactorPct] = useState(100);
  const [ambientTempDeltaC, setAmbientTempDeltaC] = useState(0);
  const [coolingEfficiencyPct, setCoolingEfficiencyPct] = useState(95);

  const selectedPrediction =
    predictions.find((p) => p.machineId === selectedId) ?? predictions[0];

  const sortedRankings = useMemo(() => {
    const key =
      horizon === '7d'
        ? 'failureProbability7d'
        : horizon === '90d'
          ? 'failureProbability90d'
          : 'failureProbability30d';
    return [...predictions]
      .sort((a, b) => b[key] - a[key])
      .map((p) => ({
        ...p,
        activeRisk: p[key],
      }));
  }, [predictions, horizon]);

  const simulationResult = useMemo(() => {
    if (!selectedPrediction) return null;
    return simulateWhatIfPrediction({
      baseRulHours: selectedPrediction.estimatedRulHours,
      baseRisk30d: selectedPrediction.failureProbability30d,
      loadFactorPct,
      ambientTempDeltaC,
      coolingEfficiencyPct,
    });
  }, [
    selectedPrediction,
    loadFactorPct,
    ambientTempDeltaC,
    coolingEfficiencyPct,
  ]);

  const trajectoryData = useMemo(() => {
    if (!selectedPrediction || !simulationResult) return [];
    return [
      {
        window: 'Now',
        baseline: Number((selectedPrediction.failureProbability7d * 0.4).toFixed(1)),
        simulated: Number((selectedPrediction.failureProbability7d * 0.45).toFixed(1)),
      },
      {
        window: '7 Days',
        baseline: selectedPrediction.failureProbability7d,
        simulated: Number(
          Math.min(99, selectedPrediction.failureProbability7d * (simulationResult.projectedRiskPct / Math.max(1, selectedPrediction.failureProbability30d))).toFixed(1)
        ),
      },
      {
        window: '30 Days',
        baseline: selectedPrediction.failureProbability30d,
        simulated: simulationResult.projectedRiskPct,
      },
      {
        window: '90 Days',
        baseline: selectedPrediction.failureProbability90d,
        simulated: Number(
          Math.min(99.5, simulationResult.projectedRiskPct * 1.32).toFixed(1)
        ),
      },
    ];
  }, [selectedPrediction, simulationResult]);

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0E141F] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="pred-machine-select" className="text-xs font-medium text-slate-300">
            Target Asset
          </label>
          <select
            id="pred-machine-select"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-100 focus:border-cyan-500 focus:outline-none"
          >
            {predictions.map((p) => (
              <option key={p.machineId} value={p.machineId}>
                {p.machineId} — {p.machineName}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">Prediction Horizon</span>
          <div
            role="group"
            aria-label="Prediction horizon"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B12] p-1"
          >
            {(['7d', '30d', '90d'] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`rounded-md px-3 py-1.5 font-mono text-xs font-medium transition-colors whitespace-nowrap ${
                  horizon === h
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {h.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ChartCard
          title={`Fleet Failure Probability (${horizon.toUpperCase()})`}
          subtitle="Top 8 assets ranked by predicted probability (%)"
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={sortedRankings.slice(0, 8)} layout="vertical" margin={{ left: 12 }}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" horizontal={false} />
              <XAxis type="number" domain={[0, 100]} stroke="#64748B" fontSize={11} />
              <YAxis
                type="category"
                dataKey="machineId"
                stroke="#94A3B8"
                fontSize={11}
                width={74}
              />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <ReferenceLine x={65} stroke="#EF4444" strokeDasharray="4 4" />
              <Bar
                dataKey="activeRisk"
                name={`Risk (${horizon}) %`}
                fill="#F59E0B"
                radius={[0, 4, 4, 0]}
                barSize={18}
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title={`Baseline vs. Stress-Simulated Failure Curve (${selectedPrediction?.machineId})`}
          subtitle="Projected probability drift under operating load parameters"
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trajectoryData}>
              <CartesianGrid stroke="#1E293B" strokeDasharray="3 3" />
              <XAxis dataKey="window" stroke="#64748B" fontSize={11} />
              <YAxis domain={[0, 100]} stroke="#64748B" fontSize={11} />
              <Tooltip contentStyle={TOOLTIP_STYLE} />
              <Line
                type="monotone"
                dataKey="baseline"
                name="Baseline Forecast (%)"
                stroke="#06B6D4"
                strokeWidth={2}
              />
              <Line
                type="monotone"
                dataKey="simulated"
                name="What-If Simulated (%)"
                stroke="#EF4444"
                strokeWidth={2}
                strokeDasharray="5 5"
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Interactive What-If RUL Stress Simulator + Feature Attribution */}
      {selectedPrediction && simulationResult && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <section className="rounded-xl border border-slate-800 bg-[#0E141F] p-5 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 text-cyan-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-100">
                  Interactive What-If RUL Stress Simulator
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  setLoadFactorPct(100);
                  setAmbientTempDeltaC(0);
                  setCoolingEfficiencyPct(95);
                }}
                className="rounded-lg border border-slate-700 bg-[#131C2B] px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Reset Nominal
              </button>
            </div>

            <div className="mt-4 space-y-5">
              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="sim-load" className="font-medium text-slate-300">
                    Operating Load Factor
                  </label>
                  <span className="font-mono text-cyan-400 tabular-nums">
                    {loadFactorPct}%
                  </span>
                </div>
                <input
                  id="sim-load"
                  type="range"
                  min={60}
                  max={130}
                  value={loadFactorPct}
                  onChange={(e) => setLoadFactorPct(Number(e.target.value))}
                  className="mt-2 w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="sim-temp" className="font-medium text-slate-300">
                    Ambient Thermal Delta
                  </label>
                  <span className="font-mono text-amber-400 tabular-nums">
                    {ambientTempDeltaC >= 0 ? `+${ambientTempDeltaC}` : ambientTempDeltaC} °C
                  </span>
                </div>
                <input
                  id="sim-temp"
                  type="range"
                  min={-5}
                  max={20}
                  value={ambientTempDeltaC}
                  onChange={(e) => setAmbientTempDeltaC(Number(e.target.value))}
                  className="mt-2 w-full accent-amber-400"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs">
                  <label htmlFor="sim-cooling" className="font-medium text-slate-300">
                    Cooling Manifold Efficiency
                  </label>
                  <span className="font-mono text-emerald-400 tabular-nums">
                    {coolingEfficiencyPct}%
                  </span>
                </div>
                <input
                  id="sim-cooling"
                  type="range"
                  min={50}
                  max={100}
                  value={coolingEfficiencyPct}
                  onChange={(e) => setCoolingEfficiencyPct(Number(e.target.value))}
                  className="mt-2 w-full accent-emerald-400"
                />
              </div>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-3 border-t border-slate-800 pt-4 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-3.5">
                <div className="text-xs text-slate-400">Simulated RUL</div>
                <div className="mt-1 font-mono text-xl font-semibold text-cyan-400 tabular-nums">
                  {simulationResult.projectedRulHours}h
                </div>
                <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                  Delta: {simulationResult.rulDeltaHours >= 0 ? '+' : ''}
                  {simulationResult.rulDeltaHours}h
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-3.5">
                <div className="text-xs text-slate-400">Simulated 30d Risk</div>
                <div className="mt-1 font-mono text-xl font-semibold text-amber-400 tabular-nums">
                  {simulationResult.projectedRiskPct}%
                </div>
                <div className="mt-0.5 font-mono text-xs text-slate-400 tabular-nums">
                  Delta: {simulationResult.riskDeltaPct >= 0 ? '+' : ''}
                  {simulationResult.riskDeltaPct}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-3.5">
                <div className="text-xs text-slate-400">Projected Classification</div>
                <div className="mt-2">
                  <StatusIndicator status={simulationResult.statusImpact} />
                </div>
              </div>
            </div>
          </section>

          <section className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0E141F] p-5 lg:col-span-5">
            <div>
              <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-100">
                    Root-Cause Attribution
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {selectedPrediction.machineId} · Model confidence{' '}
                    <span className="font-mono tabular-nums">
                      {selectedPrediction.confidencePct}%
                    </span>
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-2 text-xs">
                <div>
                  <span className="text-slate-400">Primary Failure Mode: </span>
                  <span className="font-medium text-slate-100">
                    {selectedPrediction.primaryFailureMode}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400">Recommended Action: </span>
                  <span className="text-slate-200">
                    {selectedPrediction.recommendedAction}
                  </span>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                {selectedPrediction.attributions.map((attr) => (
                  <div key={attr.factor}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300">{attr.factor}</span>
                      <span className="font-mono text-slate-200 tabular-nums">
                        {attr.reading} ({attr.contributionPct}%)
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-cyan-500"
                        style={{ width: `${attr.contributionPct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                openWorkOrderModal({
                  machineId: selectedPrediction.machineId,
                  title: `Preventive intervention: ${selectedPrediction.primaryFailureMode}`,
                  relatedSensor: 'AI Risk',
                  problemDescription: `AI prediction (${selectedPrediction.failureProbability30d}% 30d failure probability, Est. RUL ${selectedPrediction.estimatedRulHours}h): ${selectedPrediction.primaryFailureMode}.`,
                  recommendedInspection: selectedPrediction.recommendedAction,
                  priority:
                    selectedPrediction.failureProbability30d >= 65
                      ? 'Critical'
                      : 'High',
                  notes: selectedPrediction.recommendedAction,
                })
              }
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400"
            >
              <Wrench className="h-4 w-4" aria-hidden="true" />
              <span>Schedule Maintenance for {selectedPrediction.machineId}</span>
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
