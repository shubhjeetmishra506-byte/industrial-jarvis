import React, { useMemo, useState } from 'react';
import { Download, Eye, FileBarChart2, Plus, Search, X } from 'lucide-react';
import { EmptyState } from '../components/ui/EmptyState';
import { PaginationBar } from '../components/ui/PaginationBar';
import { useFactory } from '../context/FactoryContext';
import type { FactoryReport, PlantZone, ReportCategory } from '../types/factory';
import { generateCsvContent, paginateItems } from '../utils/factoryMetrics';

export function ReportsPage() {
  const { reports, generateReport } = useFactory();
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<ReportCategory | 'All'>('All');
  const [page, setPage] = useState(1);
  const [previewReport, setPreviewReport] = useState<FactoryReport | null>(null);

  // Generate report form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ReportCategory>('Reliability Audit');
  const [zoneScope, setZoneScope] = useState<PlantZone | 'All Zones'>('All Zones');
  const [dateRange, setDateRange] = useState('2026-11-25 to 2026-12-02');
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      if (categoryFilter !== 'All' && r.category !== categoryFilter) return false;
      if (q) {
        const hay = `${r.id} ${r.title} ${r.zoneScope} ${r.summary}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reports, search, categoryFilter]);

  const pageSize = 5;
  const paginated = useMemo(
    () => paginateItems(filtered, page, pageSize),
    [filtered, page]
  );

  const handleGenerate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('Report title is required.');
      return;
    }
    setFormError(null);
    const created = generateReport({
      title,
      category,
      zoneScope,
      dateRange,
    });
    setTitle('');
    setPreviewReport(created);
  };

  const downloadReportCsv = (report: FactoryReport) => {
    const csv = generateCsvContent(
      [
        'Report ID',
        'Title',
        'Category',
        'Zone Scope',
        'Date Range',
        'Generated At',
        'Avg Health (%)',
        'Critical Assets',
        'Open Work Orders',
        'Summary',
      ],
      [
        [
          report.id,
          report.title,
          report.category,
          report.zoneScope,
          report.dateRange,
          report.generatedAt,
          report.avgHealthScore,
          report.criticalCount,
          report.openWorkOrders,
          report.summary,
        ],
      ]
    );
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${report.id.toLowerCase()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Report Generator Card */}
      <section className="rounded-xl border border-slate-800 bg-[#0E141F] p-5">
        <h2 className="text-base font-semibold text-slate-100">
          Generate Reliability Report
        </h2>
        <p className="mt-0.5 text-xs text-slate-400">
          Compile a point-in-time snapshot of machine health scores, high-risk assets, and open maintenance queues.
        </p>

        <form onSubmit={handleGenerate} className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label htmlFor="rep-title" className="block text-xs font-medium text-slate-300">
              Report Title
            </label>
            <input
              id="rep-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Weekly Plant 04 Reliability Audit"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="rep-cat" className="block text-xs font-medium text-slate-300">
              Category
            </label>
            <select
              id="rep-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ReportCategory)}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="Reliability Audit">Reliability Audit</option>
              <option value="Anomaly Summary">Anomaly Summary</option>
              <option value="Maintenance Compliance">Maintenance Compliance</option>
              <option value="Energy & Load">Energy &amp; Load</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label htmlFor="rep-zone" className="block text-xs font-medium text-slate-300">
              Zone Scope
            </label>
            <select
              id="rep-zone"
              value={zoneScope}
              onChange={(e) => setZoneScope(e.target.value as PlantZone | 'All Zones')}
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
            >
              <option value="All Zones">All Zones</option>
              <option value="CNC Machining">CNC Machining</option>
              <option value="Stamping & Press">Stamping &amp; Press</option>
              <option value="Thermal & Turbines">Thermal &amp; Turbines</option>
              <option value="Robotics & Assembly">Robotics &amp; Assembly</option>
            </select>
          </div>

          <div className="md:col-span-3 flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor="rep-range" className="block text-xs font-medium text-slate-300">
                Date Window
              </label>
              <input
                id="rep-range"
                type="text"
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-xs text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex h-[38px] items-center gap-1.5 rounded-lg bg-cyan-500 px-4 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Generate</span>
            </button>
          </div>
        </form>

        {formError && (
          <p role="alert" className="mt-2.5 text-xs text-rose-400">
            {formError}
          </p>
        )}
      </section>

      {/* Report Archive Filters */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#0E141F] p-4">
        <div className="relative min-w-64">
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
            placeholder="Search report archive..."
            aria-label="Search reports"
            className="w-full rounded-lg border border-slate-700 bg-[#070B12] py-2 pr-3 pl-9 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value as ReportCategory | 'All');
            setPage(1);
          }}
          aria-label="Filter reports by category"
          className="rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-xs font-medium text-slate-200 focus:border-cyan-500 focus:outline-none"
        >
          <option value="All">All Categories</option>
          <option value="Reliability Audit">Reliability Audit</option>
          <option value="Anomaly Summary">Anomaly Summary</option>
          <option value="Maintenance Compliance">Maintenance Compliance</option>
          <option value="Energy & Load">Energy &amp; Load</option>
        </select>
      </div>

      {/* Archive Table */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={FileBarChart2}
          title="No reports match your search"
          description="Clear the search filter or generate a new plant reliability report above."
          actionLabel="Reset Search"
          onAction={() => {
            setSearch('');
            setCategoryFilter('All');
            setPage(1);
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-[#0E141F]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-xs text-slate-400">
                  <th className="px-5 py-3 font-medium">Report</th>
                  <th className="px-4 py-3 font-medium">Scope</th>
                  <th className="px-4 py-3 text-right font-medium">Avg Health</th>
                  <th className="px-4 py-3 text-right font-medium">High Risk</th>
                  <th className="px-4 py-3 font-medium">Generated</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {paginated.items.map((rep) => (
                  <tr key={rep.id} className="transition-colors hover:bg-[#131C2B]/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono font-semibold text-cyan-400">
                          {rep.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{rep.category}</span>
                      </div>
                      <div className="mt-1 font-medium text-slate-100">{rep.title}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-300">
                      <div>{rep.zoneScope}</div>
                      <div className="font-mono text-slate-500">{rep.dateRange}</div>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-slate-100 tabular-nums">
                      {rep.avgHealthScore}%
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-rose-400 tabular-nums">
                      {rep.criticalCount}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                      {rep.generatedAt}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewReport(rep)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-[#131C2B] px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-cyan-500/40 whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadReportCsv(rep)}
                          className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/25 whitespace-nowrap"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>CSV</span>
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

      {/* Preview Modal */}
      {previewReport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-preview-title"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-700 bg-[#0E141F] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <div className="font-mono text-xs text-cyan-400">
                  {previewReport.id} · {previewReport.category}
                </div>
                <h3
                  id="report-preview-title"
                  className="mt-1 text-lg font-semibold text-slate-100"
                >
                  {previewReport.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewReport(null)}
                aria-label="Close report preview"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-3">
                <div className="text-xs text-slate-400">Avg Health</div>
                <div className="mt-1 font-mono text-xl font-semibold text-cyan-400 tabular-nums">
                  {previewReport.avgHealthScore}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-3">
                <div className="text-xs text-slate-400">High Risk</div>
                <div className="mt-1 font-mono text-xl font-semibold text-rose-400 tabular-nums">
                  {previewReport.criticalCount}
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 bg-[#070B12] p-3">
                <div className="text-xs text-slate-400">Open Orders</div>
                <div className="mt-1 font-mono text-xl font-semibold text-amber-400 tabular-nums">
                  {previewReport.openWorkOrders}
                </div>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-[#070B12] p-4 text-sm text-slate-300">
              <div className="text-xs text-slate-400">
                Scope: {previewReport.zoneScope} · Window: {previewReport.dateRange}
              </div>
              <p>{previewReport.summary}</p>
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setPreviewReport(null)}
                className="rounded-lg border border-slate-700 bg-[#131C2B] px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => downloadReportCsv(previewReport)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download CSV</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
