import React, { useEffect, useState } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { useFactory } from '../../context/FactoryContext';
import type { RelatedSensorType, WorkOrderPriority } from '../../types/factory';
import { getRecommendedInspectionForSensor } from '../../utils/maintenanceWorkflow';

const SENSOR_OPTIONS: ReadonlyArray<RelatedSensorType> = [
  'Temperature',
  'Vibration',
  'Pressure',
  'RPM',
  'Current',
  'AI Risk',
  'General',
];

export function CreateWorkOrderModal() {
  const {
    machines,
    activeRole,
    isWorkOrderModalOpen,
    workOrderPrefill,
    closeWorkOrderModal,
    createWorkOrder,
  } = useFactory();

  const [title, setTitle] = useState('');
  const [machineId, setMachineId] = useState('');
  const [relatedSensor, setRelatedSensor] = useState<RelatedSensorType>('Vibration');
  const [priority, setPriority] = useState<WorkOrderPriority>('High');
  const [scheduledInspection, setScheduledInspection] = useState('2026-12-05');
  const [estimatedHours, setEstimatedHours] = useState('4');
  const [problemDescription, setProblemDescription] = useState('');
  const [recommendedInspection, setRecommendedInspection] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (isWorkOrderModalOpen) {
      const targetMachine = workOrderPrefill?.machineId ?? machines[0]?.id ?? '';
      const sensor = workOrderPrefill?.relatedSensor ?? 'Vibration';
      setTitle(workOrderPrefill?.title ?? '');
      setMachineId(targetMachine);
      setRelatedSensor(sensor);
      setPriority(workOrderPrefill?.priority ?? 'High');
      setScheduledInspection(
        workOrderPrefill?.scheduledInspection ?? workOrderPrefill?.dueDate ?? '2026-12-05'
      );
      setEstimatedHours(
        workOrderPrefill?.estimatedHours ? String(workOrderPrefill.estimatedHours) : '4'
      );
      setProblemDescription(
        workOrderPrefill?.problemDescription ?? workOrderPrefill?.notes ?? ''
      );
      setRecommendedInspection(
        workOrderPrefill?.recommendedInspection ??
          (targetMachine ? getRecommendedInspectionForSensor(sensor, targetMachine) : '')
      );
      setFormError(null);
    }
  }, [isWorkOrderModalOpen, workOrderPrefill, machines]);

  useEffect(() => {
    if (!isWorkOrderModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeWorkOrderModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isWorkOrderModalOpen, closeWorkOrderModal]);

  if (!isWorkOrderModalOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeRole === 'viewer') {
      setFormError(
        'Permission denied: Viewer role cannot create work orders. Switch to Operator, Engineer, Supervisor, or Admin.'
      );
      return;
    }
    if (title.trim().length < 3) {
      setFormError('Work order title must be at least 3 characters.');
      return;
    }
    if (!machineId) {
      setFormError('Select a target machine.');
      return;
    }
    if (problemDescription.trim().length < 5) {
      setFormError('Problem description must be at least 5 characters.');
      return;
    }
    if (!recommendedInspection.trim()) {
      setFormError('Recommended inspection procedure is required.');
      return;
    }
    if (!scheduledInspection.trim()) {
      setFormError('Scheduled inspection date is required.');
      return;
    }
    const hoursNum = Number(estimatedHours);
    if (!Number.isFinite(hoursNum) || hoursNum <= 0) {
      setFormError('Estimated hours must be greater than zero.');
      return;
    }

    createWorkOrder({
      title,
      machineId,
      relatedSensor,
      problemDescription,
      recommendedInspection,
      priority,
      scheduledInspection,
      dueDate: scheduledInspection,
      estimatedHours: hoursNum,
      notes: problemDescription,
      linkedAlertId: workOrderPrefill?.linkedAlertId,
    });
    closeWorkOrderModal();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-wo-heading"
    >
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-xl border border-slate-700 bg-[#0E141F] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 id="create-wo-heading" className="text-lg font-semibold text-slate-100">
              Create Maintenance Work Order
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {workOrderPrefill?.linkedAlertId
                ? `Generated from Alert ${workOrderPrefill.linkedAlertId} · Enters Pending Review`
                : 'New requests enter Pending Review and require authorized approval.'}
            </p>
          </div>
          <button
            type="button"
            onClick={closeWorkOrderModal}
            aria-label="Close work order dialog"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 px-3 py-2.5 text-xs text-amber-200">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              Safety Gate: Submitting creates a <strong>Pending Review</strong> ticket only. Physical
              maintenance is never initiated automatically — Supervisor/Admin approval and technician
              assignment are required first.
            </span>
          </div>

          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
            >
              {formError}
            </div>
          )}

          <div>
            <label htmlFor="wo-title" className="block text-xs font-medium text-slate-300">
              Work Order Summary
            </label>
            <input
              id="wo-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Inspect spindle bearing housing"
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="wo-machine" className="block text-xs font-medium text-slate-300">
                Machine ID
              </label>
              <select
                id="wo-machine"
                value={machineId}
                onChange={(e) => {
                  const nextMachine = e.target.value;
                  setMachineId(nextMachine);
                  if (!workOrderPrefill?.recommendedInspection) {
                    setRecommendedInspection(
                      getRecommendedInspectionForSensor(relatedSensor, nextMachine)
                    );
                  }
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                {machines.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.id} — {m.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wo-sensor" className="block text-xs font-medium text-slate-300">
                Related Sensor / Signal
              </label>
              <select
                id="wo-sensor"
                value={relatedSensor}
                onChange={(e) => {
                  const nextSensor = e.target.value as RelatedSensorType;
                  setRelatedSensor(nextSensor);
                  setRecommendedInspection(
                    getRecommendedInspectionForSensor(nextSensor, machineId || 'asset')
                  );
                }}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                {SENSOR_OPTIONS.map((sensor) => (
                  <option key={sensor} value={sensor}>
                    {sensor}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="wo-priority" className="block text-xs font-medium text-slate-300">
                Priority
              </label>
              <select
                id="wo-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as WorkOrderPriority)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              >
                <option value="Critical">Critical</option>
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Low">Low</option>
              </select>
            </div>

            <div>
              <label htmlFor="wo-due" className="block text-xs font-medium text-slate-300">
                Scheduled Inspection
              </label>
              <input
                id="wo-due"
                type="date"
                value={scheduledInspection}
                onChange={(e) => setScheduledInspection(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 focus:border-cyan-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="wo-hours" className="block text-xs font-medium text-slate-300">
                Est. Hours
              </label>
              <input
                id="wo-hours"
                type="number"
                step="0.5"
                min="0.5"
                value={estimatedHours}
                onChange={(e) => setEstimatedHours(e.target.value)}
                className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 font-mono text-sm text-slate-100 tabular-nums focus:border-cyan-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="wo-problem" className="block text-xs font-medium text-slate-300">
              Problem Description
            </label>
            <textarea
              id="wo-problem"
              rows={2}
              value={problemDescription}
              onChange={(e) => setProblemDescription(e.target.value)}
              placeholder="Describe abnormal sensor behavior, fault symptom, or AI risk trigger..."
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="wo-inspection" className="block text-xs font-medium text-slate-300">
              Recommended Inspection
            </label>
            <textarea
              id="wo-inspection"
              rows={2}
              value={recommendedInspection}
              onChange={(e) => setRecommendedInspection(e.target.value)}
              placeholder="Specify LOTO isolation and inspection steps for technician..."
              className="mt-1.5 w-full rounded-lg border border-slate-700 bg-[#070B12] px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={closeWorkOrderModal}
              className="rounded-lg border border-slate-700 bg-[#131C2B] px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-cyan-400 whitespace-nowrap shrink-0"
            >
              Submit for Review
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
