import React, { useEffect, useState } from 'react';
import { CheckCircle2, MessageSquare, UserCheck } from 'lucide-react';
import {
  DealerDatabase,
  PartActionType,
  RepairCategoryId,
  TaskStatus,
  UserRole,
} from '../types/dealer';
import { dealerApi } from '../services/api';
import { BackendChecklistItem, BackendPartsRequest, BackendProposal } from '../services/workspaceSync';
import { apiRequest } from '../services/apiClient';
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
  currentUserId?: string;
  checklists?: BackendChecklistItem[];
  proposals?: BackendProposal[];
  partsRequests?: BackendPartsRequest[];
  onWorkspaceRefresh?: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error') => void;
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
  }) => Promise<{ ok: boolean; error?: string }>;
  onReviewRepairPlan: (input: {
    serviceRecordId: string;
    decision: 'APPROVE' | 'REJECT';
  }) => Promise<{ ok: boolean; error?: string }>;
  onAssignTechnician: (input: {
    serviceRecordId: string;
    technicianId?: string;
    title?: string;
    requiredSkill?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onUpdateTask: (input: {
    taskId: string;
    status?: TaskStatus;
    workNotes: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onRecordPartUsage: (input: {
    taskId: string;
    partId: string;
    actionType: PartActionType;
    quantity: number;
    notes: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onCompleteService: (serviceRecordId: string, workSummary: string) => Promise<{ ok: boolean; error?: string }>;
  onOpenAssistantWithContext: (sessionType: 'BOOKING' | 'SERVICE_ASSISTANCE', serviceRecordId?: string) => void;
}

export function WorkshopView({
  db,
  role,
  currentUserId,
  checklists = [],
  proposals = [],
  partsRequests = [],
  onWorkspaceRefresh,
  onToast,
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
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [releasedOrderIds, setReleasedOrderIds] = useState<Record<string, boolean>>({});
  const [reworkDraft, setReworkDraft] = useState<Record<string, string>>({});
  const [suggestions, setSuggestions] = useState<Array<{
    taskId: string;
    taskCode?: string;
    suggestedTechnicianId: string;
    suggestedTechnicianName: string;
    reason: string;
  }>>([]);

  useEffect(() => {
    if (role === 'SERVICE_MANAGER' || role === 'ADMIN') {
      void dealerApi.getSchedulingSuggestions().then((res) => {
        if (res.ok && res.data) setSuggestions(res.data);
      });
    }
  }, [role, db.serviceTasks.length]);

  const uniqueCheckInDates = Array.from(
    new Set(db.serviceRecords.map((sr) => sr.checkInAt.slice(0, 10)).filter(Boolean)),
  ).sort((a, b) => b.localeCompare(a));

  const records = db.serviceRecords
    .filter((sr) => {
      if (dateFilter !== 'ALL' && !sr.checkInAt.startsWith(dateFilter)) return false;
      if (statusFilter === 'PENDING_APPROVAL') return role === 'TECHNICIAN'
        ? db.serviceTasks.some((task) => task.serviceRecordId === sr.id && task.technicianId === currentUserId && task.status === 'PENDING_APPROVAL')
        : sr.repairPlanStatus === 'PENDING_APPROVAL';
      if (statusFilter === 'COMPLETED') return sr.status === 'COMPLETED';
      return sr.status !== 'COMPLETED';
    })
    .sort((a, b) => b.checkInAt.localeCompare(a.checkInAt));

  const generalRecords = records.filter((sr) => {
    const bk = db.bookings.find((b) => b.id === sr.bookingId);
    return bk?.serviceType !== 'REPAIR';
  });
  const repairRecords = records.filter((sr) => {
    const bk = db.bookings.find((b) => b.id === sr.bookingId);
    return bk?.serviceType === 'REPAIR';
  });

  const activeSr =
    (selectedServiceRecordId ? db.serviceRecords.find((s) => s.id === selectedServiceRecordId) : undefined) ??
    records[0] ??
    db.serviceRecords[0];

  const activeVehicle = activeSr ? db.vehicles.find((v) => v.id === activeSr.vehicleId) : undefined;
  const activeCustomer = activeSr ? db.customers.find((c) => c.id === activeSr.customerId) : undefined;
  const activeBooking = activeSr ? db.bookings.find((b) => b.id === activeSr.bookingId) : undefined;
  const activeProposal = proposals
    .filter((proposal) => proposal.service_order_id === activeSr?.id)
    .sort((a, b) => b.revision_no - a.revision_no)[0];
  const activeModel = db.vehicleModels.find((m) => m.id === activeVehicle?.modelId);
  const allLinkedTasks = activeSr ? db.serviceTasks.filter((t) => t.serviceRecordId === activeSr.id) : [];
  const linkedTasks =
    role === 'TECHNICIAN' && currentUserId
      ? allLinkedTasks.filter((t) => t.technicianId === currentUserId)
      : allLinkedTasks;
  const activeChecklist = activeSr
    ? checklists.filter((c) => c.service_order_id === activeSr.id)
    : [];

  // Inspection Form state
  const [issueDesc, setIssueDesc] = useState('');
  const [inspNotes, setInspNotes] = useState('');
  const [inspCategory, setInspCategory] = useState<RepairCategoryId>('engine_mechanical');
  const [inspDays, setInspDays] = useState(1);
  const [inspPartIds, setInspPartIds] = useState<string[]>([]);
  const [inspError, setInspError] = useState<string | null>(null);

  // Approval Form state
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [repairStart, setRepairStart] = useState('');
  const [capacity, setCapacity] = useState<{
    orderId: string; startDate: string; days: Array<{ date: string; available: number; limit: number }>;
  } | null>(null);
  const [conversionBusy, setConversionBusy] = useState(false);
  const [proposalDescription, setProposalDescription] = useState('');
  const [proposalSkillId, setProposalSkillId] = useState<RepairCategoryId>('engine_mechanical');
  const [proposalDays, setProposalDays] = useState<2 | 3>(2);
  const [proposalCost, setProposalCost] = useState('');
  const [proposalParts, setProposalParts] = useState<string[]>([]);

  // Technician assignment override
  const [overrideTechId, setOverrideTechId] = useState('');
  const [proposalItemIndex, setProposalItemIndex] = useState(0);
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
    setCompletionSummary(activeSr.workSummary ?? '');
    setInspError(null);
    setApprovalError(null);
    setRepairStart('');
    setCapacity(null);
    setProposalDescription('');
    setProposalCost('');
    setProposalParts([]);
    setProposalSkillId(activeSr.inspection?.repairCategoryId ?? 'engine_mechanical');
    setProposalDays(2);
    setAssignError(null);
    setTaskError(null);
    setCompleteError(null);
    setOverrideTechId('');
    setProposalItemIndex(0);
  }, [activeSr?.id]);

  const compatibleParts = activeVehicle
    ? db.parts.filter((p) => p.compatibleModelIds.includes(activeVehicle.modelId))
    : db.parts;

  const selectedProposalItem = activeProposal?.items[proposalItemIndex];
  const currentCapacity = capacity && activeSr && capacity.orderId === activeSr.id && capacity.startDate === repairStart ? capacity.days : null;
  const proposalSkill = db.repairCategories.find((category) => category.id === selectedProposalItem?.category)?.id;
  const skillRequired: RepairCategoryId | 'general_service' =
    (activeSr?.isServicePlus ? proposalSkill : undefined)
    ?? activeSr?.proposedCategoryId ?? activeSr?.inspection?.repairCategoryId ?? 'general_service';
  const eligibleTechs = db.technicians.filter(
    (t) => t.active && t.roleGroup === activeBooking?.serviceType && t.skillCategories.includes(skillRequired),
  );
  const recommendedTech = recommendTechnician(db, skillRequired);
  const autoRecommendedTech = eligibleTechs.find((t) => t.id === recommendedTech?.id) ?? eligibleTechs[0];

  const warranty = activeSr
    ? lookupWarranty(db, activeSr.vehicleId, activeSr.proposedCategoryId ?? activeSr.inspection?.repairCategoryId)
    : undefined;

  const handleToggleInspPart = (pid: string) => {
    setInspPartIds((prev) => (prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]));
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Queue */}
      <section className="lg:col-span-4 bg-white border border-[#b7b2b3]/60 rounded-xl overflow-hidden flex flex-col max-h-[320px] lg:max-h-[calc(100vh-196px)]">
        <div className="p-3 border-b border-[#b7b2b3]/60 flex items-center gap-1 bg-[#f5f6f7]/70">
          {(
            [
              ['ACTIVE', 'Active'],
              ['PENDING_APPROVAL', role === 'TECHNICIAN' ? 'Submitted' : 'Approvals'],
              ['COMPLETED', 'Completed'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`flex-1 px-2.5 py-1.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                statusFilter === key ? 'bg-white text-[#232527] shadow-sm' : 'text-[#232527]/80 hover:text-[#232527]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="px-3 py-2 border-b border-[#b7b2b3]/60 bg-white flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#8c8c8c]">Check-In Date</span>
          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-2.5 py-1 text-xs font-medium text-[#232527]/80 bg-[#f5f6f7] border border-[#b7b2b3]/60 rounded-md"
          >
            <option value="ALL">All Dates ({db.serviceRecords.length})</option>
            {uniqueCheckInDates.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-y-auto divide-y divide-[#b7b2b3]/50">
          {records.length === 0 ? (
            <div className="p-6 text-center text-[13.5px] text-[#8c8c8c]">No service records in this queue.</div>
          ) : (
            <>
              <div>
                <div className="px-4 py-2 bg-[#f5f6f7] border-b border-[#b7b2b3]/30 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#232527]">
                    Repair Check-Ins
                  </span>
                  <span className="text-xs font-mono font-semibold text-[#232527]">{repairRecords.length}</span>
                </div>
                {repairRecords.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-[#8c8c8c]">No repair check-ins</div>
                ) : (
                  <div className="divide-y divide-[#b7b2b3]/30">
                    {repairRecords.map((sr) => {
                      const veh = db.vehicles.find((v) => v.id === sr.vehicleId);
                      const bk = db.bookings.find((b) => b.id === sr.bookingId);
                      const isSelected = activeSr?.id === sr.id;
                      return (
                        <button
                          key={sr.id}
                          type="button"
                          onClick={() => onSelectServiceRecord(sr.id)}
                          className={`w-full text-left px-4 py-3.5 transition-colors ${
                            isSelected ? 'bg-[#232527]/10' : 'hover:bg-[#232527]/8'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[13.5px]">
                            <span className={`font-mono font-medium ${isSelected ? 'text-[#232527]' : 'text-[#232527]'}`}>
                              {bk?.bookingNumber ?? sr.id} · {veh?.registrationNumber}
                            </span>
                            <span className={repairPlanTextClass(sr.repairPlanStatus)}>
                              {sr.repairPlanStatus === 'NOT_REQUIRED'
                                ? sr.status.replace('_', ' ')
                                : repairPlanLabel(sr.repairPlanStatus)}
                            </span>
                          </div>
                          <p className="text-[13.5px] font-medium text-[#232527] mt-1 line-clamp-1">{sr.reportedConcern}</p>
                          <p className="text-[12.5px] text-[#8c8c8c] mt-0.5">
                            {formatDateTimeLocal(sr.checkInAt)}
                            {sr.isServicePlus ? ' · Service Plus' : ''}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="px-4 py-2 bg-[#f5f6f7] border-b border-[#b7b2b3]/30 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-[#232527]/80">
                    General Service Check-Ins
                  </span>
                  <span className="text-xs font-mono font-semibold text-[#232527]/80">{generalRecords.length}</span>
                </div>
                {generalRecords.length === 0 ? (
                  <div className="px-4 py-3 text-xs text-[#8c8c8c]">No general service check-ins</div>
                ) : (
                  <div className="divide-y divide-[#b7b2b3]/30">
                    {generalRecords.map((sr) => {
                      const veh = db.vehicles.find((v) => v.id === sr.vehicleId);
                      const bk = db.bookings.find((b) => b.id === sr.bookingId);
                      const isSelected = activeSr?.id === sr.id;
                      return (
                        <button
                          key={sr.id}
                          type="button"
                          onClick={() => onSelectServiceRecord(sr.id)}
                          className={`w-full text-left px-4 py-3.5 transition-colors ${
                            isSelected ? 'bg-[#232527]/10' : 'hover:bg-[#232527]/8'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[13.5px]">
                            <span className={`font-mono font-medium ${isSelected ? 'text-[#232527]' : 'text-[#232527]'}`}>
                              {bk?.bookingNumber ?? sr.id} · {veh?.registrationNumber}
                            </span>
                            <span className={repairPlanTextClass(sr.repairPlanStatus)}>
                              {sr.repairPlanStatus === 'NOT_REQUIRED'
                                ? sr.status.replace('_', ' ')
                                : repairPlanLabel(sr.repairPlanStatus)}
                            </span>
                          </div>
                          <p className="text-[13.5px] font-medium text-[#232527] mt-1 line-clamp-1">{sr.reportedConcern}</p>
                          <p className="text-[12.5px] text-[#8c8c8c] mt-0.5">
                            {formatDateTimeLocal(sr.checkInAt)}
                            {sr.isServicePlus ? ' · Service Plus' : ''}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </section>

      {/* Right Workspace Detail */}
      <section className="lg:col-span-8 space-y-5">
        {!activeSr ? (
          <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-8 sm:p-10 text-center space-y-2">
            <h2 className="text-base font-semibold text-[#232527]">No Active Service Records</h2>
            <p className="text-sm text-[#8c8c8c] max-w-md mx-auto">
              Check in a confirmed booking from the Bookings tab to record inspections, review repair plans, assign technicians, and log parts usage.
            </p>
          </div>
        ) : (
          <>
            {/* Service Header Card */}
            <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-[#8c8c8c]">
                    <span className="font-mono font-medium text-[#232527]">
                      {activeBooking?.bookingNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-[#232527]">
                      {activeVehicle?.year} {activeModel?.name} ({activeVehicle?.registrationNumber})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{activeCustomer?.fullName}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-[#232527] mt-1.5">
                    {activeSr.reportedConcern}
                  </h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[13.5px] text-[#8c8c8c]">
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
                        <span className="text-[#232527] font-medium">Service Plus Repair</span>
                      </>
                    )}
                  </div>
                </div>
                {role === 'SERVICE_MANAGER' && <button
                  type="button"
                  onClick={() => onOpenAssistantWithContext('SERVICE_ASSISTANCE', activeSr.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-[#232527] bg-[#232527]/10 hover:bg-[#f5f6f7] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Analyze with AI
                </button>}
              </div>
              {activeSr.initialNotes && (
                <p className="mt-3 pt-3 border-t border-[#b7b2b3]/30 text-[13.5px] text-[#232527]/80">
                  Intake note: {activeSr.initialNotes}
                </p>
              )}
              {(() => {
                const reservedForOrder = releasedOrderIds[activeSr.id]
                  ? []
                  : (db.partsReservations ?? []).filter(
                      (r) => r.serviceOrderId === activeSr.id && r.status === 'RESERVED',
                    );
                if (reservedForOrder.length === 0) return null;
                return (
                  <div className="mt-3 pt-3 border-t border-[#b7b2b3]/30 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[13px] text-[#232527]/80">
                      <span className="font-medium text-[#232527]">Reserved Parts:</span>{' '}
                      {reservedForOrder
                        .map((r) => {
                          const pt = db.parts.find((p) => p.id === r.partId);
                          return `${pt?.partNumber ?? r.partId} ×${r.quantity}`;
                        })
                        .join(', ')}
                    </div>
                    {(role === 'SERVICE_MANAGER' || role === 'ADMIN') && (
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await dealerApi.releaseUnusedParts(activeSr.id);
                          if (res.ok) {
                            setReleasedOrderIds((prev) => ({ ...prev, [activeSr.id]: true }));
                          }
                        }}
                        className="px-2.5 py-1 text-xs font-medium text-[#232527] bg-[#232527]/10 border border-[#232527]/40 rounded-md hover:bg-[#232527]/10"
                      >
                        Release Unused Parts
                      </button>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Step 1: Vehicle Inspection (F08) */}
            <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">01. Vehicle Inspection</h3>
                {activeSr.inspection && (
                  <span className="text-[13.5px] text-[#8c8c8c]">
                    Recorded by {activeSr.inspection.recordedBy} · {formatDateTimeLocal(activeSr.inspection.recordedAt)}
                  </span>
                )}
              </div>

              {inspError && (
                <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{inspError}</div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="block space-y-1">
                  <span className="text-[13.5px] font-medium text-[#232527]/80">Repair Category</span>
                  <select
                    value={inspCategory}
                    onChange={(e) => setInspCategory(e.target.value as RepairCategoryId)}
                    disabled={activeSr.status === 'COMPLETED' || activeSr.isServicePlus}
                    className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg disabled:bg-[#f5f6f7]"
                  >
                    {db.repairCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[13.5px] font-medium text-[#232527]/80">Estimated Duration</span>
                  <select
                    value={inspDays}
                    onChange={(e) => setInspDays(Number(e.target.value))}
                    disabled={activeSr.status === 'COMPLETED' || activeSr.isServicePlus}
                    className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg disabled:bg-[#f5f6f7]"
                  >
                    <option value={1}>1 service day</option>
                    <option value={2}>2 consecutive days</option>
                    <option value={3}>3 consecutive days</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-[#232527]/80">Issue Description</span>
                <input
                  type="text"
                  value={issueDesc}
                  onChange={(e) => setIssueDesc(e.target.value)}
                  disabled={activeSr.status === 'COMPLETED' || activeSr.isServicePlus}
                  placeholder="Describe verified defect or fault finding..."
                  className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg disabled:bg-[#f5f6f7]"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-[#232527]/80">Inspection Notes</span>
                <textarea
                  rows={2}
                  value={inspNotes}
                  onChange={(e) => setInspNotes(e.target.value)}
                  disabled={activeSr.status === 'COMPLETED' || activeSr.isServicePlus}
                  placeholder="Measurements, error codes, visual wear notes..."
                  className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg disabled:bg-[#f5f6f7]"
                />
              </label>

              <div className="space-y-2">
                <span className="text-[13.5px] font-medium text-[#232527]/80 block">
                  Recommended Compatible Parts ({activeModel?.name ?? 'Selected Model'})
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-40 overflow-y-auto border border-[#b7b2b3]/60 rounded-lg p-2.5">
                  {compatibleParts.map((part) => {
                    const checked = inspPartIds.includes(part.id);
                    const low = part.quantityAvailable <= part.reorderThreshold;
                    return (
                      <label
                        key={part.id}
                        className="flex items-start gap-2 p-1.5 rounded hover:bg-[#232527]/8 cursor-pointer text-[13.5px]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={activeSr.status === 'COMPLETED' || activeSr.isServicePlus}
                          onChange={() => handleToggleInspPart(part.id)}
                          className="mt-0.5 rounded border-slate-300 text-[#232527]"
                        />
                        <span className="min-w-0">
                          <span className="font-medium text-[#232527] block truncate">
                            {part.partNumber} · {part.name}
                          </span>
                          <span className={`text-[12.5px] font-mono tabular-nums ${low ? 'text-[#232527]' : 'text-[#8c8c8c]'}`}>
                            {part.quantityAvailable} in stock{low ? ' (Low Stock)' : ''}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {activeSr.status !== 'COMPLETED' && !activeSr.isServicePlus && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={async () => {
                      setInspError(null);
                      const res = await onRecordInspection({
                        serviceRecordId: activeSr.id,
                        issueDescription: issueDesc,
                        inspectionNotes: inspNotes,
                        repairCategoryId: inspCategory,
                        estimatedDays: inspDays,
                        recommendedPartIds: inspPartIds,
                        recordedBy: role === 'SERVICE_MANAGER' ? 'Service Manager' : 'Technician',
                      });
                      if (!res.ok) setInspError(res.error ?? 'Could not save inspection.');
                      else {
                        setProposalSkillId(inspCategory);
                        if (inspDays === 2 || inspDays === 3) setProposalDays(inspDays);
                      }
                    }}
                    className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527] transition-colors"
                  >
                    Save Inspection & Submit for Approval
                  </button>
                </div>
              )}
            </div>

            {/* Step 2: Service Manager Approval & Warranty Check (F10, F13) */}
            {role === 'SERVICE_MANAGER' && (activeSr.inspection || activeSr.repairPlanStatus !== 'NOT_REQUIRED') && (
              <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">02. Repair Approval & Warranty Check</h3>
                  <span className={`text-[13.5px] ${repairPlanTextClass(activeSr.repairPlanStatus)}`}>
                    {repairPlanLabel(activeSr.repairPlanStatus)}
                  </span>
                </div>

                {warranty && (
                  <div className="py-3 border-y border-[#b7b2b3]/30 text-[13.5px] flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <span className="text-[#8c8c8c] mr-2">Warranty status:</span>
                      <span className={warrantyStateTextClass(warranty.state)}>
                        {warrantyStateLabel(warranty.state)}
                      </span>
                      <p className="text-[#232527]/80 mt-1">{warranty.detail}</p>
                    </div>
                  </div>
                )}

                {activeSr.proposedPartIds.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[13.5px] font-medium text-[#232527]/80">Stock Availability Check</p>
                    <div className="divide-y divide-[#b7b2b3]/30">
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
                            ? 'text-[#ef4048]'
                            : part.quantityAvailable <= part.reorderThreshold
                              ? 'text-[#232527]'
                              : 'text-[#232527]';
                        return (
                          <div key={pid} className="py-2 flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                            <span className="text-[#232527]">
                              <span className="font-mono font-medium">{part.partNumber}</span> · {part.name}
                              {!compatible && <span className="text-[#ef4048] ml-2">(Compatibility unverified)</span>}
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
                  <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{approvalError}</div>
                )}

                {activeProposal && (
                  <div className="space-y-1 text-sm text-[#232527]/80">
                    <p>Manager: {activeProposal.manager_status} · Customer: {activeProposal.customer_status}</p>
                    <p>Estimated repair duration: {activeProposal.estimated_days} days</p>
                  </div>
                )}

                {activeBooking?.serviceType === 'GENERAL' && activeSr.inspection && activeSr.status !== 'COMPLETED' && (
                  <form className="space-y-3 border-t border-[#b7b2b3]/60 pt-4" onSubmit={async (event) => {
                    event.preventDefault();
                    if (conversionBusy || !proposalDescription.trim() || proposalCost.trim() === '') return;
                    const cost = Number(proposalCost);
                    if (!Number.isFinite(cost) || cost < 0) {
                      setApprovalError('Enter a non-negative estimated cost.');
                      return;
                    }
                    setConversionBusy(true);
                    setApprovalError(null);
                    const result = await dealerApi.reviseRepairPlan(activeSr.id, {
                      items: [{ description: proposalDescription.trim(), category: proposalSkillId, suggested_part_ids: proposalParts }],
                      estimated_days: proposalDays,
                      estimated_total: cost,
                    });
                    if (!result.ok) setApprovalError(result.error ?? 'Unable to create the repair proposal.');
                    else {
                      await onWorkspaceRefresh?.();
                      onToast?.('Repair proposal submitted for customer review.');
                      setProposalDescription('');
                      setProposalCost('');
                      setProposalParts([]);
                    }
                    setConversionBusy(false);
                  }}>
                    <h4 className="font-semibold text-sm">Create additional repair proposal</h4>
                    <label className="block text-sm">Repair description
                      <input required value={proposalDescription} onChange={(event) => setProposalDescription(event.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 px-2 py-1" />
                    </label>
                    <div className="flex flex-wrap gap-3">
                      <label className="text-sm">Required skill
                        <select value={proposalSkillId} onChange={(event) => {
                          const category = db.repairCategories.find((item) => item.id === event.target.value);
                          if (category) setProposalSkillId(category.id);
                        }} className="ml-2 rounded border border-slate-300 px-2 py-1">
                          {db.repairCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                        </select>
                      </label>
                      <label className="text-sm">Duration
                        <select value={proposalDays} onChange={(event) => setProposalDays(Number(event.target.value) === 3 ? 3 : 2)}
                          className="ml-2 rounded border border-slate-300 px-2 py-1">
                          <option value={2}>2 days</option><option value={3}>3 days</option>
                        </select>
                      </label>
                      <label className="text-sm">Estimated cost
                        <input required type="number" min="0" step="0.01" value={proposalCost}
                          onChange={(event) => setProposalCost(event.target.value)}
                          className="ml-2 w-28 rounded border border-slate-300 px-2 py-1" />
                      </label>
                    </div>
                    {db.parts.length > 0 && <fieldset className="text-sm">
                      <legend>Suggested parts (optional)</legend>
                      <div className="mt-1 max-h-32 overflow-y-auto">
                        {db.parts.map((part) => <label key={part.id} className="mr-3 inline-block">
                          <input type="checkbox" checked={proposalParts.includes(part.id)} onChange={(event) => {
                            const checked = event.target.checked;
                            setProposalParts((current) => checked
                              ? [...current, part.id] : current.filter((id) => id !== part.id));
                          }} /> {part.name}
                        </label>)}
                      </div>
                    </fieldset>}
                    <button disabled={conversionBusy} type="submit"
                      className="rounded border border-[#232527] px-3 py-2 text-sm text-[#232527] disabled:opacity-50">
                      Submit proposal
                    </button>
                  </form>
                )}

                {activeSr.status !== 'COMPLETED' && role === 'SERVICE_MANAGER' && activeProposal?.manager_status === 'PENDING' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap justify-end gap-2.5">
                      <button
                        type="button"
                        onClick={async () => {
                          setApprovalError(null);
                          const res = await onReviewRepairPlan({
                            serviceRecordId: activeSr.id,
                            decision: 'REJECT',
                          });
                          if (!res.ok) setApprovalError(res.error ?? 'Failed to reject plan.');
                        }}
                        className="px-4 py-2 text-[13.5px] font-medium text-[#ef4048] bg-white border border-[#ef4048]/40 rounded-lg hover:bg-[#ef4048]/10 transition-colors"
                      >
                        Reject Plan
                      </button>
                      <button
                        type="button"
                        disabled={activeBooking?.serviceType === 'GENERAL' && activeProposal.customer_status !== 'APPROVED'}
                        onClick={async () => {
                          setApprovalError(null);
                          const res = await onReviewRepairPlan({
                            serviceRecordId: activeSr.id,
                            decision: 'APPROVE',
                          });
                          if (!res.ok) setApprovalError(res.error ?? 'Failed to approve repair plan.');
                        }}
                        className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527] transition-colors disabled:opacity-50"
                      >
                        Approve Repair Plan
                      </button>
                    </div>
                  </div>
                )}

                {activeSr.status !== 'COMPLETED' && activeBooking?.serviceType === 'GENERAL'
                  && activeProposal?.manager_status === 'APPROVED' && activeProposal.customer_status === 'APPROVED' && (
                  <div className="space-y-3 border-t border-[#b7b2b3]/60 pt-4">
                    <label className="block text-sm">Repair start date
                      <input type="date" value={repairStart} disabled={conversionBusy} onChange={(event) => {
                        setRepairStart(event.target.value);
                        setCapacity(null);
                        setApprovalError(null);
                      }} className="ml-2 rounded border border-slate-300 px-2 py-1" />
                    </label>
                    <button type="button" disabled={!repairStart || conversionBusy} onClick={async () => {
                      setConversionBusy(true);
                      setApprovalError(null);
                      const result = await apiRequest<Array<{ date: string; available: number; limit: number }>>(
                        `/api/workshop/services/${activeSr.id}/conversion-capacity?start_date=${encodeURIComponent(repairStart)}`,
                      );
                      if (!result.ok || !result.data) setApprovalError(result.error ?? 'Unable to load repair capacity.');
                      else setCapacity({ orderId: activeSr.id, startDate: repairStart, days: result.data });
                      setConversionBusy(false);
                    }} className="rounded border border-slate-300 px-3 py-2 text-sm disabled:opacity-50">Check repair capacity</button>
                    {currentCapacity && <ul className="text-sm">{currentCapacity.map((day) =>
                      <li key={day.date}>{day.date}: {day.available} of {day.limit} repair slots available</li>
                    )}</ul>}
                    <button type="button" disabled={!repairStart || !currentCapacity || currentCapacity.some((day) => day.available < 1) || conversionBusy}
                      onClick={async () => {
                        setConversionBusy(true);
                        setApprovalError(null);
                        const result = await apiRequest(`/api/workshop/services/${activeSr.id}/convert`, {
                          method: 'POST', body: JSON.stringify({ start_date: repairStart }),
                        });
                        if (!result.ok) setApprovalError(result.error ?? 'Conversion failed.');
                        else {
                          await onWorkspaceRefresh?.();
                          onToast?.('Booking converted to Service Plus Repair.');
                        }
                        setConversionBusy(false);
                      }} className="rounded bg-[#232527] px-3 py-2 text-sm text-white disabled:opacity-50">
                      Convert to Service Plus Repair
                    </button>
                    <p className="text-xs text-[#8c8c8c]">Availability is rechecked when you convert.</p>
                  </div>
                )}
              </div>
            )}

            {/* Step 3: Technician Assignment & Execution (F14, F15, F16) */}
            <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 space-y-5">
              <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">03. Technician Assignment & Execution</h3>

              {assignError && (
                <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{assignError}</div>
              )}

              {activeSr.status !== 'COMPLETED' && role === 'SERVICE_MANAGER' && (
                <div className="space-y-3 pb-4 border-b border-[#b7b2b3]/30">
                  {activeSr.isServicePlus && activeProposal && (
                    <label className="block text-sm">Approved repair work
                      <select value={proposalItemIndex} onChange={(event) => {
                        setProposalItemIndex(Number(event.target.value));
                        setOverrideTechId('');
                      }} className="ml-2 rounded border border-slate-300 px-2 py-1">
                        {activeProposal.items.map((item, index) =>
                          <option key={index} value={index}>{item.description}</option>)}
                      </select>
                    </label>
                  )}
                  {suggestions.length > 0 && (
                    <div className="rounded-lg border border-[#232527]/35 bg-[#232527]/10 p-3 space-y-1">
                      <div className="text-xs font-semibold text-[#232527]">
                        Smart Scheduling Suggestions (Workload & Skill Matched)
                      </div>
                      {suggestions.map((s) => (
                        <div key={s.taskId} className="text-xs text-[#232527]/80">
                          <span className="font-mono font-medium">{s.taskCode ?? s.taskId.slice(0, 8)}</span> →{' '}
                          <span className="font-semibold text-[#232527]">{s.suggestedTechnicianName}</span> ({s.reason})
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-end gap-3">
                  <label className="flex-1 min-w-[220px] block space-y-1">
                    <span className="text-[13.5px] font-medium text-[#232527]/80">
                      Eligible Technician ({skillRequired.replace('_', ' ')})
                    </span>
                    <select
                      value={overrideTechId || autoRecommendedTech?.id || ''}
                      onChange={(e) => setOverrideTechId(e.target.value)}
                      className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
                    >
                      {eligibleTechs.length === 0 ? (
                        <option value="">No eligible technicians configured</option>
                      ) : (
                        eligibleTechs.map((tech) => {
                          const load = getTechnicianActiveTaskCount(db, tech.id);
                          return (
                            <option key={tech.id} value={tech.id}>
                              {tech.name} · {tech.roleGroup} · {tech.bayNumber} ({load} active{tech.id === autoRecommendedTech?.id ? ' — Recommended' : ''})
                            </option>
                          );
                        })
                      )}
                    </select>
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      setAssignError(null);
                      const res = await onAssignTechnician({
                        serviceRecordId: activeSr.id,
                        technicianId: overrideTechId || autoRecommendedTech?.id,
                        title: activeSr.isServicePlus ? selectedProposalItem?.description : undefined,
                        requiredSkill: activeSr.isServicePlus ? selectedProposalItem?.category : undefined,
                      });
                      if (!res.ok) setAssignError(res.error ?? 'Could not assign technician.');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527] transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    Assign Task
                  </button>
                </div>
                </div>
              )}

              {activeChecklist.length > 0 && (
                <div className="rounded-lg border border-[#b7b2b3]/60 bg-[#f5f6f7]/70 p-4 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#232527]">
                    {activeBooking?.serviceType === 'REPAIR'
                      ? 'Required Repair QC Checklist'
                      : 'Required General Service Checklist'}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {activeChecklist.map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 rounded-lg border border-[#b7b2b3]/60 bg-white px-3 py-2 text-xs">
                        <span className="font-medium text-[#232527]">{item.label}</span>
                        <div className="flex items-center gap-1.5">
                          <span className={`font-mono text-[11px] ${item.status === 'COMPLETED' ? 'text-[#232527]' : 'text-[#232527]'}`}>
                            {item.status}
                          </span>
                          {role === 'TECHNICIAN' && item.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              onClick={() => {
                                void dealerApi.updateChecklistItem(activeSr.id, item.id, 'COMPLETED').then(async (r) => {
                                  if (!r.ok) onToast?.(r.error ?? 'Checklist update failed.', 'error');
                                  else {
                                    onToast?.(`${item.label} marked completed.`);
                                    await onWorkspaceRefresh?.();
                                  }
                                });
                              }}
                              className="rounded bg-[#232527]/10 px-2 py-0.5 font-medium text-[#232527] hover:bg-[#232527]/10"
                            >
                              Complete
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {taskError && (
                <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{taskError}</div>
              )}

              {linkedTasks.length === 0 ? (
                <p className="text-[13.5px] text-[#8c8c8c]">No technician tasks assigned yet.</p>
              ) : (
                <div className="divide-y divide-[#b7b2b3]/50">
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
                                <span className="font-mono text-xs px-1.5 py-0.5 rounded bg-[#f5f6f7] text-[#232527] font-semibold">
                                  {task.taskCode}
                                </span>
                              )}
                              <p className="text-sm font-medium text-[#232527]">{task.title}</p>
                            </div>
                            <p className="text-[13.5px] text-[#8c8c8c] mt-0.5">
                              {tech?.name} · {tech?.bayNumber} · {activeBooking?.bookingNumber ?? 'Direct'} · Scheduled {activeBooking?.startDate ?? 'Today'}{activeBooking && activeBooking.durationDays > 1 ? ` (${activeBooking.durationDays}d)` : ''} · Assigned {formatDateTimeLocal(task.assignedAt)}
                            </p>
                            {partsRequests.filter((pr) => pr.task_id === task.id || (!pr.task_id && pr.service_order_id === activeSr.id)).length > 0 && (
                              <div className="mt-1.5 flex flex-wrap gap-1.5">
                                {partsRequests
                                  .filter((pr) => pr.task_id === task.id || (!pr.task_id && pr.service_order_id === activeSr.id))
                                  .map((pr) => (
                                    <span
                                      key={pr.id}
                                      className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium ${
                                        pr.status === 'APPROVED'
                                          ? 'bg-[#232527]/10 text-[#232527] border border-[#232527]/35'
                                          : pr.status === 'REJECTED'
                                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                            : 'bg-[#232527]/10 text-[#232527] border border-[#232527]/40'
                                      }`}
                                    >
                                      {pr.part_number} ×{pr.quantity}: {pr.status}
                                    </span>
                                  ))}
                              </div>
                            )}
                            {task.rejectionReason && (
                              <p className="text-xs text-[#ef4048] mt-1">Rework Reason: {task.rejectionReason}</p>
                            )}
                          </div>
                          <span className={`text-[13.5px] ${taskStatusTextClass(task.status)}`}>
                            {taskStatusLabel(task.status)}
                          </span>
                        </div>

                        <label className="block space-y-1">
                          <span className="text-[13.5px] font-medium text-[#232527]/80">Work Notes (required before completion)</span>
                          <textarea
                            rows={2}
                            value={currentNotes}
                            disabled={task.status === 'COMPLETED'}
                            onChange={(e) =>
                              setTaskNotesDraft((prev) => ({ ...prev, [task.id]: e.target.value }))
                            }
                            placeholder="Document work completed, torque checks, test drive observations..."
                            className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg disabled:bg-[#f5f6f7]"
                          />
                        </label>

                        {task.status !== 'COMPLETED' && (
                          <div className="flex flex-wrap items-center gap-2">
                            {role === 'TECHNICIAN' && task.status === 'ASSIGNED' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setTaskError(null);
                                  const res = await onUpdateTask({
                                    taskId: task.id,
                                    status: 'IN_PROGRESS',
                                    workNotes: currentNotes,
                                  });
                                  if (!res.ok) setTaskError(res.error ?? 'Error starting task.');
                                }}
                                className="px-3 py-1.5 text-[13.5px] font-medium text-[#232527] bg-[#232527]/10 hover:bg-[#f5f6f7] rounded-lg"
                              >
                                Start Task
                              </button>
                            )}
                            {role === 'TECHNICIAN' && task.status !== 'PENDING_APPROVAL' && <button
                              type="button"
                              onClick={async () => {
                                setTaskError(null);
                                const res = await onUpdateTask({
                                  taskId: task.id,
                                  workNotes: currentNotes,
                                });
                                if (!res.ok) setTaskError(res.error ?? 'Error saving notes.');
                              }}
                              className="px-3 py-1.5 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 hover:bg-[#232527]/8 rounded-lg"
                            >
                              Save Notes
                            </button>}
                            {role === 'TECHNICIAN' && task.status !== 'PENDING_APPROVAL' && (
                              <button
                                type="button"
                                onClick={async () => {
                                  setTaskError(null);
                                  const res = await onUpdateTask({
                                    taskId: task.id,
                                    status: 'PENDING_APPROVAL',
                                    workNotes: currentNotes,
                                  });
                                  if (!res.ok) setTaskError(res.error ?? 'Cannot submit task for approval.');
                                }}
                                className="px-3 py-1.5 text-[13.5px] font-medium text-white bg-[#232527] hover:bg-[#232527] rounded-lg"
                              >
                                Submit for Manager Approval
                              </button>
                            )}
                            {(role === 'SERVICE_MANAGER' || role === 'ADMIN') && task.status === 'PENDING_APPROVAL' && (
                              <div className="flex flex-wrap items-center gap-2 w-full pt-2 border-t border-[#b7b2b3]/30">
                                <button
                                  type="button"
                                  onClick={() => {
                                    void dealerApi.reviewTask(task.id, 'APPROVE').then(async (r) => {
                                      if (!r.ok) setTaskError(r.error ?? 'Task approval failed.');
                                      else {
                                        onToast?.('Task approved and marked COMPLETED.');
                                        await onWorkspaceRefresh?.();
                                      }
                                    });
                                  }}
                                  className="px-3 py-1.5 text-[13px] font-medium text-white bg-[#232527] hover:bg-[#232527] rounded-lg"
                                >
                                  Approve Task
                                </button>
                                <input
                                  type="text"
                                  value={reworkDraft[task.id] ?? ''}
                                  onChange={(e) => setReworkDraft((p) => ({ ...p, [task.id]: e.target.value }))}
                                  placeholder="Rework reason..."
                                  className="px-2.5 py-1.5 text-xs border border-[#b7b2b3]/60 rounded-lg min-w-[180px]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    const reason = (reworkDraft[task.id] ?? '').trim();
                                    if (!reason) {
                                      setTaskError('Enter a rework reason before requesting rework.');
                                      return;
                                    }
                                    void dealerApi.reviewTask(task.id, 'REJECT', reason).then(async (r) => {
                                      if (!r.ok) setTaskError(r.error ?? 'Rework request failed.');
                                      else {
                                        onToast?.('Task returned for rework.');
                                        await onWorkspaceRefresh?.();
                                      }
                                    });
                                  }}
                                  className="px-3 py-1.5 text-[13px] font-medium text-[#232527] bg-[#232527]/10 border border-[#232527]/40 hover:bg-[#232527]/10 rounded-lg"
                                >
                                  Request Rework
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {/* Parts Usage Logger (F16) */}
                        <div className="pt-3 border-t border-[#b7b2b3]/30 space-y-3">
                          <p className="text-[13.5px] font-medium text-[#232527]/80">
                            Parts Used · Replaced deducts stock & logs movement; Repaired does not deduct stock
                          </p>
                          {usedParts.length > 0 && (
                            <div className="space-y-1">
                              {usedParts.map((sp) => {
                                const pt = db.parts.find((p) => p.id === sp.partId);
                                return (
                                  <div key={sp.id} className="text-[13.5px] flex flex-wrap items-center justify-between gap-2 py-1">
                                    <span className="text-[#232527]">
                                      <span className="font-mono font-medium">{pt?.partNumber}</span> · {pt?.name} ×{sp.quantity}
                                      {!sp.compatibilityVerified && (
                                        <span className="text-[#232527] ml-2">Compatibility unverified</span>
                                      )}
                                    </span>
                                    <span className={sp.actionType === 'REPLACED' ? 'text-[#ef4048] font-medium' : 'text-[#232527]/80'}>
                                      {sp.actionType === 'REPLACED' ? 'Replaced (stock deducted)' : 'Repaired (no deduction)'}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {role === 'TECHNICIAN' && task.status !== 'COMPLETED' && (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                              <label className="sm:col-span-5 block space-y-1">
                                <span className="text-[12.5px] text-[#8c8c8c]">Part</span>
                                <select
                                  value={usagePartId}
                                  onChange={(e) => setUsagePartId(e.target.value)}
                                  className="w-full px-2.5 py-1.5 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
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
                                <span className="text-[12.5px] text-[#8c8c8c]">Action</span>
                                <select
                                  value={usageAction}
                                  onChange={(e) => setUsageAction(e.target.value as PartActionType)}
                                  className="w-full px-2.5 py-1.5 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
                                >
                                  <option value="REPLACED">Replaced (deducts stock)</option>
                                  <option value="REPAIRED">Repaired (no deduction)</option>
                                </select>
                              </label>
                              <label className="sm:col-span-2 block space-y-1">
                                <span className="text-[12.5px] text-[#8c8c8c]">Qty</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={usageQty}
                                  onChange={(e) => setUsageQty(Number(e.target.value))}
                                  className="w-full px-2.5 py-1.5 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={async () => {
                                  setTaskError(null);
                                  const res = await onRecordPartUsage({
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
            {role === 'SERVICE_MANAGER' && <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 space-y-3">
              <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">04. Service Completion</h3>
              {completeError && (
                <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">{completeError}</div>
              )}
              {activeSr.status === 'COMPLETED' ? (
                <div className="text-[13.5px] text-[#232527]/80 space-y-1">
                  <p className="text-[#232527] font-medium">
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
                    className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={async () => {
                        setCompleteError(null);
                        const res = await onCompleteService(activeSr.id, completionSummary);
                        if (!res.ok) setCompleteError(res.error ?? 'Could not complete service.');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527] transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Complete Service Record
                    </button>
                  </div>
                </div>
              )}
            </div>}
          </>
        )}
      </section>
    </div>
  );
}
