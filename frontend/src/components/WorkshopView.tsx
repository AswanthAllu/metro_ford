import React, { useEffect, useState } from 'react';
import { CheckCircle2, MessageSquare, UserCheck } from 'lucide-react';
import {
  DealerDatabase,
  PartActionType,
  RepairCategoryId,
  TaskStatus,
  UserRole,
} from '../types/dealer';
import {
  formatDateTimeLocal,
  getTechnicianActiveTaskCount,
  lookupWarranty,
  recommendTechnician,
} from '../services/dealerStore';
import {
  repairPlanLabel,
  repairPlanTextClass,
  taskStatusLabel,
  taskStatusTextClass,
  warrantyStateLabel,
  warrantyStateTextClass,
} from './ui/statusStyles';

interface WorkshopViewProps {
  db: DealerDatabase;
  role: UserRole;
  selectedServiceRecordId: string | null;
  onSelectServiceRecord: (id: string) => void;
  onRecordInspection: (input: {
    serviceRecordId: string;
    issueDescription: string;
    inspectionNotes: string;
    repairCategoryId: RepairCategoryId;
    estimatedDays: number;
    recommendedPartIds: string[];
    recordedBy: string;
  }) => { ok: boolean; error?: string };
  onReviewRepairPlan: (input: {
    serviceRecordId: string;
    decision: 'APPROVE' | 'REJECT';
    durationDays: number;
    partIds: string[];
    notes: string;
  }) => { ok: boolean; error?: string };
  onAssignTechnician: (input: {
    serviceRecordId: string;
    technicianId?: string;
    title?: string;
  }) => { ok: boolean; error?: string };
  onUpdateTask: (input: {
    taskId: string;
    status?: TaskStatus;
    workNotes: string;
  }) => { ok: boolean; error?: string };
  onRecordPartUsage: (input: {
    taskId: string;
    partId: string;
    actionType: PartActionType;
    quantity: number;
    notes: string;
  }) => { ok: boolean; error?: string };
  onCompleteService: (serviceRecordId: string, workSummary: string) => { ok: boolean; error?: string };
  onOpenAssistantWithContext: (sessionType: 'BOOKING' | 'SERVICE_ASSISTANCE', serviceRecordId?: string) => void;
}

export function WorkshopView({
  db,
  role,
  selectedServiceRecordId,
  onSelectServiceRecord,
  onRecordInspection,
  onReviewRepairPlan,
  onAssignTechnician,
  onUpdateTask,
  onRecordPartUsage,
  onCompleteService,
  onOpenAssistantWithContext,
}: WorkshopViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'PENDING_APPROVAL' | 'COMPLETED'>('ACTIVE');

  const records = db.serviceRecords
    .filter((sr) => {
      if (statusFilter === 'PENDING_APPROVAL') return sr.repairPlanStatus === 'PENDING_APPROVAL';
      if (statusFilter === 'COMPLETED') return sr.status === 'COMPLETED';
      return sr.status !== 'COMPLETED';
    })
    .sort((a, b) => b.checkInAt.localeCompare(a.checkInAt));

  const activeSr =
    (selectedServiceRecordId ? db.serviceRecords.find((s) => s.id === selectedServiceRecordId) : undefined) ??
    records[0] ??
    db.serviceRecords[0];

  const activeVehicle = activeSr ? db.vehicles.find((v) => v.id === activeSr.vehicleId) : undefined;
  const activeCustomer = activeSr ? db.customers.find((c) => c.id === activeSr.customerId) : undefined;
  const activeBooking = activeSr ? db.bookings.find((b) => b.id === activeSr.bookingId) : undefined;
  const activeModel = db.vehicleModels.find((m) => m.id === activeVehicle?.modelId);
  const linkedTasks = activeSr ? db.serviceTasks.filter((t) => t.serviceRecordId === activeSr.id) : [];

  // Inspection Form state
  const [issueDesc, setIssueDesc] = useState('');
  const [inspNotes, setInspNotes] = useState('');
  const [inspCategory, setInspCategory] = useState<RepairCategoryId>('engine_mechanical');
  const [inspDays, setInspDays] = useState(1);
  const [inspPartIds, setInspPartIds] = useState<string[]>([]);
  const [inspError, setInspError] = useState<string | null>(null);

  // Approval Form state
  const [approvalDays, setApprovalDays] = useState(1);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [approvalError, setApprovalError] = useState<string | null>(null);

  // Technician assignment override
  const [overrideTechId, setOverrideTechId] = useState('');
  const [assignError, setAssignError] = useState<string | null>(null);

  // Task notes & part usage
  const [taskNotesDraft, setTaskNotesDraft] = useState<Record<string, string>>({});
  const [usagePartId, setUsagePartId] = useState(db.parts[0]?.id ?? '');
  const [usageAction, setUsageAction] = useState<PartActionType>('REPLACED');
  const [usageQty, setUsageQty] = useState(1);
  const [usageNotes, setUsageNotes] = useState('');
  const [taskError, setTaskError] = useState<string | null>(null);
  const [completionSummary, setCompletionSummary] = useState('');
  const [completeError, setCompleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!activeSr) return;
    setIssueDesc(activeSr.inspection?.issueDescription ?? '');
    setInspNotes(activeSr.inspection?.inspectionNotes ?? '');
    setInspCategory(activeSr.inspection?.repairCategoryId ?? activeSr.proposedCategoryId ?? 'engine_mechanical');
    setInspDays(activeSr.proposedDurationDays ?? activeSr.inspection?.estimatedDays ?? 1);
    setInspPartIds(activeSr.proposedPartIds ?? []);
    setApprovalDays(activeSr.proposedDurationDays ?? activeSr.inspection?.estimatedDays ?? 1);
    setApprovalNotes(activeSr.managerApprovalNotes ?? '');
    setCompletionSummary(activeSr.workSummary ?? '');
    setInspError(null);
    setApprovalError(null);
    setAssignError(null);
    setTaskError(null);
    setCompleteError(null);
    setOverrideTechId('');
  }, [activeSr?.id]);

  const compatibleParts = activeVehicle
    ? db.parts.filter((p) => p.compatibleModelIds.includes(activeVehicle.modelId))
    : db.parts;

  const skillRequired: RepairCategoryId | 'general_service' =
    activeSr?.proposedCategoryId ?? activeSr?.inspection?.repairCategoryId ?? 'general_service';
  const eligibleTechs = db.technicians.filter(
    (t) => t.active && t.skillCategories.includes(skillRequired),
  );
  const autoRecommendedTech = recommendTechnician(db, skillRequired);

  const warranty = activeSr
    ? lookupWarranty(db, activeSr.vehicleId, activeSr.proposedCategoryId ?? activeSr.inspection?.repairCategoryId)
    : undefined;

  const handleToggleInspPart = (pid: string) => {
    setInspPartIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Queue */}
      <section className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[320px] lg:max-h-[calc(100vh-196px)]">
        <div className="p-3 border-b border-slate-200 flex items-center gap-1 bg-slate-50/70">
          {(
            [
              ['ACTIVE', 'Active'],
              ['PENDING_APPROVAL', 'Approvals'],
              ['COMPLETED', 'Completed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`flex-1 px-2.5 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === key ? 'bg-white text-[#1b2430] shadow-sm' : 'text-slate-600 hover:text-[#1b2430]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto divide-y divide-slate-100">
          {records.length === 0 ? (
            <div className="p-6 text-center text-[13.5px] text-slate-500">No service records in this queue.</div>
          ) : (
            records.map((sr) => {
              const veh = db.vehicles.find((v) => v.id === sr.vehicleId);
              const bk = db.bookings.find((b) => b.id === sr.bookingId);
              const isSelected = activeSr?.id === sr.id;
              return (
                <button
                  key={sr.id}
                  type="button"
                  onClick={() => onSelectServiceRecord(sr.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors ${
                    isSelected ? 'bg-[#e6f6fc]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[13.5px]">
                    <span className={`font-mono font-medium ${isSelected ? 'text-[#0077a8]' : 'text-[#1b2430]'}`}>
                      {bk?.bookingNumber ?? sr.id} · {veh?.registrationNumber}
                    </span>
                    <span className={repairPlanTextClass(sr.repairPlanStatus)}>
                      {sr.repairPlanStatus === 'NOT_REQUIRED'
                        ? sr.status.replace('_', ' ')
                        : repairPlanLabel(sr.repairPlanStatus)}
                    </span>
                  </div>
                  <p className="text-[13.5px] font-medium text-slate-800 mt-1 line-clamp-1">{sr.reportedConcern}</p>
                  <p className="text-[12.5px] text-slate-500 mt-0.5">
                    {formatDateTimeLocal(sr.checkInAt)}
                    {sr.isServicePlus ? ' · Service Plus' : ''}
                  </p>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Workspace Detail */}
      <section className="lg:col-span-8 space-y-5">
        {!activeSr ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center space-y-2">
            <h2 className="text-base font-semibold text-[#1b2430]">No Active Service Records</h2>
            <p className="text-sm text-slate-500 max-w-md mx-auto">
              Check in a confirmed booking from the Bookings tab to record inspections, review repair plans, assign technicians, and log parts usage.
            </p>
          </div>
        ) : (
          <>
            {/* Service Header Card */}
            <div className="bg-white border border-slate-200 rounded-xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-slate-500">
                    <span className="font-mono font-medium text-[#1b2430]">
                      {activeBooking?.bookingNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-slate-800">
                      {activeVehicle?.year} {activeModel?.name} ({activeVehicle?.registrationNumber})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeCustomer?.fullName}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-[#1b2430] mt-1.5">
                    {activeSr.reportedConcern}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13.5px] text-slate-500">
                    <span>Checked in {formatDateTimeLocal(activeSr.checkInAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{activeSr.odometerKm.toLocaleString()} km</span>
                    <span aria-hidden="true">·</span>
                    <span className={repairPlanTextClass(activeSr.repairPlanStatus)}>
                      Plan: {repairPlanLabel(activeSr.repairPlanStatus)}
                    </span>
                    {activeSr.isServicePlus && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 font-medium">Service Plus Repair</span>
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenAssistantWithContext('SERVICE_ASSISTANCE', activeSr.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-[#0077a8] bg-[#e6f6fc] hover:bg-[#d2eef9] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Analyze with AI
                </button>
              </div>
              {activeSr.initialNotes && (
                <p className="mt-3 pt-3 border-t border-slate-100 text-[13.5px] text-slate-600">
                  Intake note: {activeSr.initialNotes}
                </p>
              )}
            </div>

            {/* Step 1: Vehicle Inspection (F08) */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">01. Vehicle Inspection</h3>
                {activeSr.inspection && (
                  <span className="text-[13.5px] text-slate-500">
                    Recorded by {activeSr.inspection.recordedBy} · {formatDateTimeLocal(activeSr.inspection.recordedAt)}
                  </span>
                )}
              </div>

              {inspError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{inspError}</div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-[13.5px] font-medium text-slate-700">Repair Category</span>
                  <select
                    value={inspCategory}
                    onChange={(e) => setInspCategory(e.target.value as RepairCategoryId)}
                    disabled={activeSr.status === 'COMPLETED'}
                    className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                  >
                    {db.repairCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[13.5px] font-medium text-slate-700">Estimated Duration</span>
                  <select
                    value={inspDays}
                    onChange={(e) => setInspDays(Number(e.target.value))}
                    disabled={activeSr.status === 'COMPLETED'}
                    className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                  >
                    <option value={1}>1 service day</option>
                    <option value={2}>2 consecutive days</option>
                    <option value={3}>3 consecutive days</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Issue Description</span>
                <input
                  type="text"
                  value={issueDesc}
                  onChange={(e) => setIssueDesc(e.target.value)}
                  disabled={activeSr.status === 'COMPLETED'}
                  placeholder="Describe verified defect or fault finding..."
                  className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Inspection Notes</span>
                <textarea
                  rows={2}
                  value={inspNotes}
                  onChange={(e) => setInspNotes(e.target.value)}
                  disabled={activeSr.status === 'COMPLETED'}
                  placeholder="Measurements, error codes, visual wear notes..."
                  className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                />
              </label>

              <div className="space-y-2">
                <span className="text-[13.5px] font-medium text-slate-700 block">
                  Recommended Compatible Parts ({activeModel?.name ?? 'Selected Model'})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto border border-slate-200 rounded-lg p-2.5">
                  {compatibleParts.map((part) => {
                    const checked = inspPartIds.includes(part.id);
                    const low = part.quantityAvailable <= part.reorderThreshold;
                    return (
                      <label
                        key={part.id}
                        className="flex items-start gap-2 p-1.5 rounded hover:bg-slate-50 cursor-pointer text-[13.5px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={activeSr.status === 'COMPLETED'}
                          onChange={() => handleToggleInspPart(part.id)}
                          className="mt-0.5 rounded border-slate-300 text-[#0077a8]"
                        />
                        <span className="min-w-0">
                          <span className="font-medium text-[#1b2430] block truncate">
                            {part.partNumber} · {part.name}
                          </span>
                          <span className={`text-[12.5px] font-mono tabular-nums ${low ? 'text-amber-700' : 'text-slate-500'}`}>
                            {part.quantityAvailable} in stock{low ? ' (Low Stock)' : ''}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {activeSr.status !== 'COMPLETED' && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setInspError(null);
                      const res = onRecordInspection({
                        serviceRecordId: activeSr.id,
                        issueDescription: issueDesc,
                        inspectionNotes: inspNotes,
                        repairCategoryId: inspCategory,
                        estimatedDays: inspDays,
                        recommendedPartIds: inspPartIds,
                        recordedBy: role === 'SERVICE_MANAGER' ? 'Service Manager' : 'Technician',
                      });
                      if (!res.ok) setInspError(res.error ?? 'Could not save inspection.');
                    }}
                    className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors"
                  >
                    Save Inspection & Submit for Approval
                  </button>
                </div>
              )}
            </div>

            {/* Step 2: Service Manager Approval & Warranty Check (F10, F13) */}
            {(activeSr.inspection || activeSr.repairPlanStatus !== 'NOT_REQUIRED') && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">02. Repair Approval & Warranty Check</h3>
                  <span className={`text-[13.5px] ${repairPlanTextClass(activeSr.repairPlanStatus)}`}>
                    {repairPlanLabel(activeSr.repairPlanStatus)}
                  </span>
                </div>

                {warranty && (
                  <div className="py-3 border-y border-slate-100 text-[13.5px] flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-slate-500 mr-2">Warranty status:</span>
                      <span className={warrantyStateTextClass(warranty.state)}>
                        {warrantyStateLabel(warranty.state)}
                      </span>
                      <p className="text-slate-600 mt-1">{warranty.detail}</p>
                    </div>
                  </div>
                )}

                {activeSr.proposedPartIds.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[13.5px] font-medium text-slate-700">Stock Availability Check</p>
                    <div className="divide-y divide-slate-100">
                      {activeSr.proposedPartIds.map((pid) => {
                        const part = db.parts.find((p) => p.id === pid);
                        if (!part) return null;
                        const compatible = activeVehicle ? part.compatibleModelIds.includes(activeVehicle.modelId) : false;
                        const stateLabel =
                          part.quantityAvailable === 0
                            ? 'Insufficient'
                            : part.quantityAvailable <= part.reorderThreshold
                              ? 'Low Stock'
                              : 'Available';
                        const stateClass =
                          part.quantityAvailable === 0
                            ? 'text-red-700'
                            : part.quantityAvailable <= part.reorderThreshold
                              ? 'text-amber-700'
                              : 'text-emerald-700';
                        return (
                          <div key={pid} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                            <span className="text-[#1b2430]">
                              <span className="font-mono font-medium">{part.partNumber}</span> · {part.name}
                              {!compatible && <span className="text-red-700 ml-2">(Compatibility unverified)</span>}
                            </span>
                            <span className={`font-mono tabular-nums font-medium ${stateClass}`}>
                              {part.quantityAvailable} on hand · {stateLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {approvalError && (
                  <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{approvalError}</div>
                )}

                {activeSr.status !== 'COMPLETED' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="block space-y-1">
                        <span className="text-[13.5px] font-medium text-slate-700">Approved Duration</span>
                        <select
                          value={approvalDays}
                          onChange={(e) => setApprovalDays(Number(e.target.value))}
                          className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
                        >
                          <option value={1}>1 day</option>
                          <option value={2}>2 consecutive days</option>
                          <option value={3}>3 consecutive days</option>
                        </select>
                      </label>
                      <label className="block space-y-1 sm:col-span-2">
                        <span className="text-[13.5px] font-medium text-slate-700">Manager Notes</span>
                        <input
                          type="text"
                          value={approvalNotes}
                          onChange={(e) => setApprovalNotes(e.target.value)}
                          placeholder="Authorization details or customer approval note..."
                          className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setApprovalError(null);
                          const res = onReviewRepairPlan({
                            serviceRecordId: activeSr.id,
                            decision: 'REJECT',
                            durationDays: approvalDays,
                            partIds: activeSr.proposedPartIds,
                            notes: approvalNotes,
                          });
                          if (!res.ok) setApprovalError(res.error ?? 'Failed to reject plan.');
                        }}
                        className="px-4 py-2 text-[13.5px] font-medium text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors"
                      >
                        Reject Plan
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setApprovalError(null);
                          const res = onReviewRepairPlan({
                            serviceRecordId: activeSr.id,
                            decision: 'APPROVE',
                            durationDays: approvalDays,
                            partIds: activeSr.proposedPartIds,
                            notes: approvalNotes,
                          });
                          if (!res.ok) setApprovalError(res.error ?? 'Failed to approve repair plan.');
                        }}
                        className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors"
                      >
                        Approve Repair Plan
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Technician Assignment & Execution (F14, F15, F16) */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <h3 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">03. Technician Assignment & Execution</h3>

              {assignError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{assignError}</div>
              )}

              {activeSr.status !== 'COMPLETED' && (
                <div className="flex flex-wrap items-end gap-3 pb-4 border-b border-slate-100">
                  <label className="flex-1 min-w-[220px] block space-y-1">
                    <span className="text-[13.5px] font-medium text-slate-700">
                      Eligible Technician ({skillRequired.replace('_', ' ')})
                    </span>
                    <select
                      value={overrideTechId || autoRecommendedTech?.id || ''}
                      onChange={(e) => setOverrideTechId(e.target.value)}
                      className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
                    >
                      {eligibleTechs.length === 0 ? (
                        <option value="">No eligible technicians configured</option>
                      ) : (
                        eligibleTechs.map((tech) => {
                          const load = getTechnicianActiveTaskCount(db, tech.id);
                          return (
                            <option key={tech.id} value={tech.id}>
                              {tech.name} · {tech.bayNumber} ({load} active{tech.id === autoRecommendedTech?.id ? ' — Recommended' : ''})
                            </option>
                          );
                        })
                      )}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setAssignError(null);
                      const res = onAssignTechnician({
                        serviceRecordId: activeSr.id,
                        technicianId: overrideTechId || autoRecommendedTech?.id,
                      });
                      if (!res.ok) setAssignError(res.error ?? 'Could not assign technician.');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Assign Task
                  </button>
                </div>
              )}

              {taskError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{taskError}</div>
              )}

              {linkedTasks.length === 0 ? (
                <p className="text-[13.5px] text-slate-500">No technician tasks assigned yet.</p>
              ) : (
                <div className="divide-y divide-slate-200">
                  {linkedTasks.map((task) => {
                    const tech = db.technicians.find((t) => t.id === task.technicianId);
                    const usedParts = db.serviceParts.filter((sp) => sp.taskId === task.id);
                    const currentNotes = taskNotesDraft[task.id] ?? task.workNotes;
                    return (
                      <div key={task.id} className="py-4 first:pt-0 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              {task.taskCode && (
                                <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-slate-100 text-[#0d416b] font-semibold">
                                  {task.taskCode}
                                </span>
                              )}
                              <p className="text-sm font-medium text-[#1b2430]">{task.title}</p>
                            </div>
                            <p className="text-[13.5px] text-slate-500 mt-0.5">
                              {tech?.name} · {tech?.bayNumber} · Assigned {formatDateTimeLocal(task.assignedAt)}
                            </p>
                            {task.rejectionReason && (
                              <p className="text-xs text-red-700 mt-1">Rework Reason: {task.rejectionReason}</p>
                            )}
                          </div>
                          <span className={`text-[13.5px] ${taskStatusTextClass(task.status)}`}>
                            {taskStatusLabel(task.status)}
                          </span>
                        </div>

                        <label className="block space-y-1">
                          <span className="text-[13.5px] font-medium text-slate-700">Work Notes (required before completion)</span>
                          <textarea
                            rows={2}
                            value={currentNotes}
                            disabled={task.status === 'COMPLETED'}
                            onChange={(e) =>
                              setTaskNotesDraft((prev) => ({ ...prev, [task.id]: e.target.value }))
                            }
                            placeholder="Document work completed, torque checks, test drive observations..."
                            className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg disabled:bg-slate-50"
                          />
                        </label>

                        {task.status !== 'COMPLETED' && (
                          <div className="flex flex-wrap items-center gap-2">
                            {task.status === 'ASSIGNED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTaskError(null);
                                  const res = onUpdateTask({
                                    taskId: task.id,
                                    status: 'IN_PROGRESS',
                                    workNotes: currentNotes,
                                  });
                                  if (!res.ok) setTaskError(res.error ?? 'Error starting task.');
                                }}
                                className="px-3 py-1.5 text-[13.5px] font-medium text-[#0077a8] bg-[#e6f6fc] hover:bg-[#d2eef9] rounded-lg"
                              >
                                Start Task
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setTaskError(null);
                                const res = onUpdateTask({
                                  taskId: task.id,
                                  workNotes: currentNotes,
                                });
                                if (!res.ok) setTaskError(res.error ?? 'Error saving notes.');
                              }}
                              className="px-3 py-1.5 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                            >
                              Save Notes
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setTaskError(null);
                                const res = onUpdateTask({
                                  taskId: task.id,
                                  status: 'COMPLETED',
                                  workNotes: currentNotes,
                                });
                                if (!res.ok) setTaskError(res.error ?? 'Cannot complete task.');
                              }}
                              className="px-3 py-1.5 text-[13.5px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                            >
                              Mark Task Completed
                            </button>
                          </div>
                        )}

                        {/* Parts Usage Logger (F16) */}
                        <div className="pt-3 border-t border-slate-100 space-y-3">
                          <p className="text-[13.5px] font-medium text-slate-700">
                            Parts Used · Replaced deducts stock & logs movement; Repaired does not deduct stock
                          </p>
                          {usedParts.length > 0 && (
                            <div className="space-y-1">
                              {usedParts.map((sp) => {
                                const pt = db.parts.find((p) => p.id === sp.partId);
                                return (
                                  <div key={sp.id} className="text-[13.5px] flex flex-wrap items-center justify-between gap-2 py-1">
                                    <span className="text-slate-800">
                                      <span className="font-mono font-medium">{pt?.partNumber}</span> · {pt?.name} ×{sp.quantity}
                                      {!sp.compatibilityVerified && (
                                        <span className="text-amber-700 ml-2">Compatibility unverified</span>
                                      )}
                                    </span>
                                    <span className={sp.actionType === 'REPLACED' ? 'text-red-700 font-medium' : 'text-slate-600'}>
                                      {sp.actionType === 'REPLACED' ? 'Replaced (stock deducted)' : 'Repaired (no deduction)'}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {task.status !== 'COMPLETED' && (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                              <label className="sm:col-span-5 block space-y-1">
                                <span className="text-[12.5px] text-slate-500">Part</span>
                                <select
                                  value={usagePartId}
                                  onChange={(e) => setUsagePartId(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-[13.5px] bg-white border border-slate-200 rounded-lg"
                                >
                                  {db.parts.map((p) => {
                                    const isCompat = activeVehicle ? p.compatibleModelIds.includes(activeVehicle.modelId) : true;
                                    return (
                                      <option key={p.id} value={p.id}>
                                        {p.partNumber} · {p.name} ({p.quantityAvailable} left){!isCompat ? ' [Unverified]' : ''}
                                      </option>
                                    );
                                  })}
                                </select>
                              </label>
                              <label className="sm:col-span-3 block space-y-1">
                                <span className="text-[12.5px] text-slate-500">Action</span>
                                <select
                                  value={usageAction}
                                  onChange={(e) => setUsageAction(e.target.value as PartActionType)}
                                  className="w-full px-2.5 py-1.5 text-[13.5px] bg-white border border-slate-200 rounded-lg"
                                >
                                  <option value="REPLACED">Replaced (deducts stock)</option>
                                  <option value="REPAIRED">Repaired (no deduction)</option>
                                </select>
                              </label>
                              <label className="sm:col-span-2 block space-y-1">
                                <span className="text-[12.5px] text-slate-500">Qty</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={usageQty}
                                  onChange={(e) => setUsageQty(Number(e.target.value))}
                                  className="w-full px-2.5 py-1.5 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setTaskError(null);
                                  const res = onRecordPartUsage({
                                    taskId: task.id,
                                    partId: usagePartId,
                                    actionType: usageAction,
                                    quantity: usageQty,
                                    notes: usageNotes,
                                  });
                                  if (!res.ok) setTaskError(res.error ?? 'Failed to record part usage.');
                                  else setUsageNotes('');
                                }}
                                className="sm:col-span-2 px-3 py-1.5 text-[13.5px] font-medium text-white bg-slate-800 hover:bg-slate-900 rounded-lg whitespace-nowrap"
                              >
                                Log Part
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Step 4: Service Completion (F17) */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h3 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">04. Service Completion</h3>
              {completeError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{completeError}</div>
              )}
              {activeSr.status === 'COMPLETED' ? (
                <div className="text-[13.5px] text-slate-700 space-y-1">
                  <p className="text-emerald-700 font-medium">
                    Completed on {activeSr.completedAt ? formatDateTimeLocal(activeSr.completedAt) : '—'}
                  </p>
                  <p>{activeSr.workSummary}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <textarea
                    rows={2}
                    value={completionSummary}
                    onChange={(e) => setCompletionSummary(e.target.value)}
                    placeholder="Final customer-facing summary of completed work..."
                    className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setCompleteError(null);
                        const res = onCompleteService(activeSr.id, completionSummary);
                        if (!res.ok) setCompleteError(res.error ?? 'Could not complete service.');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Complete Service Record
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
