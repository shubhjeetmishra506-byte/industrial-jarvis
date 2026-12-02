import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Cpu, Eye, LayoutGrid, List, Search, Wrench } from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { PaginationBar } from '../components/ui/PaginationBar';
import { SkeletonLoader } from '../components/ui/SkeletonLoader';
import { StatusIndicator } from '../components/ui/StatusIndicator';
import { useFactory } from '../context/FactoryContext';
import type { MachineStatus, PlantZone } from '../types/factory';
import { filterMachines, paginateItems } from '../utils/factoryMetrics';

const STATUS_TABS: Array<MachineStatus | 'All'> = [
  'All',
  'Healthy',
  'Attention',
  'High Risk',
];

export function MachinesPage() {
  const { machines, isLoading, openMachineDetail, openWorkOrderModal } = useFactory();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialStatus = (searchParams.get('status') as MachineStatus | 'All') || 'All';
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<MachineStatus | 'All'>(
    STATUS_TABS.includes(initialStatus) ? initialStatus : 'All'
  );
  const [zoneFilter, setZoneFilter] = useState<PlantZone | 'All'>('All');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const paramStatus = searchParams.get('status') as MachineStatus | null;
    if (paramStatus && STATUS_TABS.includes(paramStatus)) {
      setStatusFilter(paramStatus);
      setPage(1);
    }
  }, [searchParams]);

  const filtered = useMemo(
    () =>
      filterMachines(machines, {
        search,
        status: statusFilter,
        zone: zoneFilter,
      }),
    [machines, search, statusFilter, zoneFilter]
  );

  const pageSize = viewMode === 'grid' ? 6 : 8;
  const paginated = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page, pageSize]
  );

  const handleStatusChange = (next: MachineStatus | 'All') => {
    setStatusFilter(next);
    setPage(1);
    if (next === 'All') {
      searchParams.delete('status');
    } else {
      searchParams.set('status', next);
    }
    setSearchParams(searchParams, { replace: true });
  };

  const resetFilters = () => {
    setSearch('');
    handleStatusChange('All');
    setZoneFilter('All');
    setPage(1);
  };

  return (
    <div className="space-y-5">
      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0E141F] p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-60">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search machine ID, name, line..."
              aria-label="Search machines"
              className="w-full rounded-lg border border-slate-700 bg-[#070B12] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <select
            value={zoneFilter}
            onChange={(e) => {
              setZoneFilter(e.target.value as PlantZone | 'All');
              setPage(1);
            }}
            aria-label="Filter by plant zone"
            className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            <option value="All">All Zones</option>
            <option value="CNC Machining">CNC Machining</option>
            <option value="Stamping & Press">Stamping & Press</option>
            <option value="Thermal & Turbines">Thermal & Turbines</option>
            <option value="Robotics & Assembly">Robotics & Assembly</option>
          </select>

          <div
            role="group"
            aria-label="Filter machines by status"
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B12] p-1"
          >
            {STATUS_TABS.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => handleStatusChange(tab)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === tab
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B12] p-1">
          <button
            type="button"
            onClick={() => {
              setViewMode('grid');
              setPage(1);
            }}
            aria-label="Grid view"
            aria-pressed={viewMode === 'grid'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              viewMode === 'grid'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Grid</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode('table');
              setPage(1);
            }}
            aria-label="Table view"
            aria-pressed={viewMode === 'table'}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              viewMode === 'table'
                ? 'bg-slate-800 text-slate-100'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Table</span>
          </button>
        </div>
      </div>

      {/* Content */}
      {isLoading ? (
        <SkeletonLoader variant={viewMode === 'grid' ? 'charts' : 'table'} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Cpu}
          title="No machines match current filters"
          description="Try clearing the search query or switching to All Zones and All status filters."
          actionLabel="Reset Filters"
          onAction={resetFilters}
        />
      ) : viewMode === 'grid' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {paginated.items.map((m) => (
              <article
                key={m.id}
                className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0E141F] p-5 transition-colors hover:border-slate-700"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono font-semibold text-cyan-400">
                          {m.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{m.zone}</span>
                        <span aria-hidden="true">·</span>
                        <span>{m.line}</span>
                      </div>
                      <h2 className="mt-1 text-base font-semibold text-slate-100">
                        {m.name}
                      </h2>
                    </div>
                    <StatusIndicator status={m.status} />
                  </div>

                  {/* Health bar */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400">Health Index</span>
                      <span className="font-mono font-semibold text-slate-100 tabular-nums">
                        {m.healthScore}% · RUL {m.rulHours}h
                      </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${
                          m.status === 'Healthy'
                            ? 'bg-emerald-500'
                            : m.status === 'Attention'
                              ? 'bg-amber-500'
                              : 'bg-rose-500'
                        }`}
                        style={{ width: `${m.healthScore}%` }}
                      />
                    </div>
                  </div>

                  {/* Sensor telemetry cells */}
                  <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-800 pt-4 text-xs">
                    <div>
                      <div className="text-slate-400">Temp</div>
                      <div className="mt-0.5 font-mono font-medium text-slate-100 tabular-nums">
                        {m.sensors.temperatureC} °C
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Vibration</div>
                      <div className="mt-0.5 font-mono font-medium text-slate-100 tabular-nums">
                        {m.sensors.vibrationMmS} mm/s
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Current</div>
                      <div className="mt-0.5 font-mono font-medium text-slate-100 tabular-nums">
                        {m.sensors.currentAmps} A
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">Pressure</div>
                      <div className="mt-0.5 font-mono font-medium text-slate-100 tabular-nums">
                        {m.sensors.pressureBar} bar
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">RPM</div>
                      <div className="mt-0.5 font-mono font-medium text-slate-100 tabular-nums">
                        {m.sensors.rpm}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400">30d Risk</div>
                      <div className="mt-0.5 font-mono font-medium text-amber-400 tabular-nums">
                        {m.failureRiskPct}%
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-800 pt-4">
                  <button
                    type="button"
                    onClick={() => openMachineDetail(m.id)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#131C2B] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-cyan-500/40 hover:text-cyan-300 whitespace-nowrap"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Inspect Telemetry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      openWorkOrderModal({
                        machineId: m.id,
                        title: `Preventive service for ${m.name}`,
                        relatedSensor: m.sensors.vibrationMmS > 5 ? 'Vibration' : 'Temperature',
                        problemDescription: `Machine ${m.id} status ${m.status} (${m.healthScore}% health, ${m.failureRiskPct}% failure risk).`,
                        priority: m.status === 'High Risk' ? 'Critical' : 'Medium',
                      })
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-cyan-500/15 px-3 py-2 text-xs font-medium text-cyan-300 transition-colors hover:bg-cyan-500/25 whitespace-nowrap"
                  >
                    <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Work Order</span>
                  </button>
                </div>
              </article>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
            <PaginationBar
              currentPage={paginated.currentPage}
              totalPages={paginated.totalPages}
              totalItems={paginated.totalItems}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-5 py-3 font-medium">Asset</th>
                  <th className="px-4 py-3 font-medium">Zone</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Health</th>
                  <th className="px-4 py-3 text-right font-medium">RUL</th>
                  <th className="px-4 py-3 text-right font-medium">Temp</th>
                  <th className="px-4 py-3 text-right font-medium">Vib</th>
                  <th className="px-4 py-3 text-right font-medium">RPM</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginated.items.map((m) => (
                  <tr key={m.id} className="transition-colors hover:bg-[#131C2B]/70">
                    <td className="px-5 py-3">
                      <div className="font-medium text-slate-100">{m.name}</div>
                      <div className="font-mono text-xs text-slate-400">
                        {m.id} · {m.line}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-300">{m.zone}</td>
                    <td className="px-4 py-3">
                      <StatusIndicator status={m.status} />
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-100 tabular-nums">
                      {m.healthScore}%
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-cyan-400 tabular-nums">
                      {m.rulHours}h
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                      {m.sensors.temperatureC} °C
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                      {m.sensors.vibrationMmS} mm/s
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                      {m.sensors.rpm}
                    </td>
                    <td className="px-5 py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openMachineDetail(m.id)}
                          className="rounded-lg border border-slate-700 bg-[#131C2B] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 whitespace-nowrap"
                        >
                          Inspect
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            openWorkOrderModal({
                              machineId: m.id,
                              title: `Inspect ${m.name}`,
                              relatedSensor: m.sensors.vibrationMmS > 5 ? 'Vibration' : 'Temperature',
                              problemDescription: `Machine ${m.id} status ${m.status} (${m.healthScore}% health, ${m.failureRiskPct}% failure risk).`,
                              priority: m.status === 'High Risk' ? 'Critical' : 'Medium',
                            })
                          }
                          className="rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 whitespace-nowrap"
                        >
                          Dispatch
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={paginated.currentPage}
            totalPages={paginated.totalPages}
            totalItems={paginated.totalItems}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
