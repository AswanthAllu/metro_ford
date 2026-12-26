import { ArrowRight, CalendarCheck2, CheckSquare, MessageSquare, Package, Wrench } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { BackendProposal } from '../services/workspaceSync';
import {
  DealerDatabase,
  NavSection,
  STATUS_LABELS,
  UserRole,
} from '../types/dealer';
import {
  formatCurrency,
  formatDateTimeLocal,
  formatShortDate,
  getBookingWindowDates,
  getDailyCapacity,
  getTechnicianActiveTaskCount,
  lookupWarranty,
} from '../services/dealerStore';
import {
  bookingStatusTextClass,
  repairPlanLabel,
  repairPlanTextClass,
  taskStatusLabel,
  taskStatusTextClass,
  warrantyStateLabel,
  warrantyStateTextClass,
} from './ui/statusStyles';

interface DashboardViewProps {
  db: DealerDatabase;
  role: UserRole;
  proposals?: BackendProposal[];
  onWorkspaceRefresh?: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error') => void;
  selectedTechnicianId: string;
  onNavigate: (section: NavSection) => void;
  onOpenNewBooking: () => void;
  onOpenCheckIn: (bookingId: string) => void;
  onOpenServiceRecord: (serviceRecordId: string) => void;
  onOpenAssistantWithContext: (sessionType: 'BOOKING' | 'SERVICE_ASSISTANCE', serviceRecordId?: string) => void;
}

export function DashboardView({
  db,
  role,
  proposals = [],
  onWorkspaceRefresh,
  onToast,
  selectedTechnicianId,
  onNavigate,
  onOpenNewBooking,
  onOpenCheckIn,
  onOpenServiceRecord,
  onOpenAssistantWithContext,
}: DashboardViewProps) {
  const windowDates = getBookingWindowDates();
  const today = windowDates[0];
  const todayCap = getDailyCapacity(db, today);

  const todayBookings = db.bookings.filter((b) => b.startDate === today && b.status !== 'CANCELLED');
  const awaitingCheckIn = db.bookings.filter((b) => b.status === 'CONFIRMED' && b.startDate === today);
  const awaitingInspection = db.serviceRecords.filter((s) => s.status === 'CHECKED_IN' && !s.inspection);
  const pendingApprovals = db.serviceRecords.filter((s) => s.repairPlanStatus === 'PENDING_APPROVAL');
  const activeServices = db.serviceRecords.filter((s) => s.status === 'IN_PROGRESS');
  const lowStockParts = db.parts.filter((p) => p.quantityAvailable <= p.reorderThreshold);

  const getCustomer = (id: string) => db.customers.find((c) => c.id === id);
  const getVehicle = (id: string) => db.vehicles.find((v) => v.id === id);
  const getModelName = (modelId?: string) => db.vehicleModels.find((m) => m.id === modelId)?.name ?? 'Ford';

  if (role === 'CUSTOMER') {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <p className="text-[13.5px] font-medium text-[#0077a8]">Metro Ford Service · Customer Booking Window</p>
          <h2 className="text-2xl font-semibold text-[#1b2430] mt-1">
            Check live bay availability and schedule your Ford service.
          </h2>
          <p className="text-sm text-slate-600 mt-2 max-w-2xl">
            Bookings are accepted up to 3 days in advance on a first-come, first-served basis. Routine maintenance uses General Service bays (20/day); diagnostics and mechanical work use Repair bays (5/day).
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenNewBooking}
              className="inline-flex items-center gap-2 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
            >
              <CalendarCheck2 className="w-4 h-4" />
              Book Service Slot
            </button>
            <button
              type="button"
              onClick={() => onOpenAssistantWithContext('BOOKING')}
              className="inline-flex items-center gap-2 px-4 py-2 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-4 h-4" />
              Ask Booking Assistant
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {windowDates.map((date) => {
            const cap = getDailyCapacity(db, date);
            return (
              <div key={date} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-3">
                <p className="text-[13.5px] font-medium text-slate-500">{formatShortDate(date)}</p>
                <div className="space-y-3">
                  <div>
                    <div className="flex items-baseline justify-between text-[13.5px]">
                      <span className="text-slate-600">General Service</span>
                      <span className={`font-mono tabular-nums font-medium ${cap.generalRemaining === 0 ? 'text-red-700' : 'text-[#1b2430]'}`}>
                        {cap.generalRemaining} left / {cap.generalCapacity}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${cap.generalRemaining === 0 ? 'bg-red-600' : 'bg-[#007fb2]'}`}
                        style={{ width: `${Math.min(100, (cap.generalReserved / cap.generalCapacity) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex items-baseline justify-between text-[13.5px]">
                      <span className="text-slate-600">Repair Bays</span>
                      <span className={`font-mono tabular-nums font-medium ${cap.repairRemaining === 0 ? 'text-red-700' : 'text-[#1b2430]'}`}>
                        {cap.repairRemaining === 0 ? 'Full' : `${cap.repairRemaining} left`} / {cap.repairCapacity}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-1.5 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${cap.repairRemaining === 0 ? 'bg-red-600' : 'bg-[#00aae7]'}`}
                        style={{ width: `${Math.min(100, (cap.repairReserved / cap.repairCapacity) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <KpiCard label="My Vehicles" value={String(db.vehicles.length)} meta="Registered Ford vehicles" />
          <KpiCard label="My Bookings" value={String(db.bookings.length)} meta="Upcoming & past bookings" />
          <KpiCard label="Service History" value={String(db.serviceRecords.filter((s) => s.status === 'COMPLETED').length)} meta="Completed services" />
        </div>

        {proposals.filter((p) => p.manager_status === 'APPROVED' && p.customer_status === 'PENDING').length > 0 && (
          <div className="bg-white border border-amber-200 rounded-xl p-6 space-y-3">
            <h3 className="font-display text-[15.5px] font-semibold text-[#0D416B]">
              Repair Proposals Awaiting Your Approval
            </h3>
            <div className="divide-y divide-slate-100">
              {proposals
                .filter((p) => p.manager_status === 'APPROVED' && p.customer_status === 'PENDING')
                .map((prop) => (
                  <div key={prop.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#1b2430]">
                        Revision #{prop.revision_no} · Estimated Total: {formatCurrency(prop.estimated_total)}
                      </div>
                      <div className="text-xs text-slate-500">Manager Approved · Awaiting Customer Decision</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void apiRequest(`/api/proposals/${prop.id}/decision`, {
                            method: 'POST',
                            body: JSON.stringify({ decision: 'APPROVED' }),
                          }).then(async (r) => {
                            if (!r.ok) onToast?.(r.error ?? 'Failed to approve proposal.', 'error');
                            else {
                              onToast?.('Repair proposal approved.');
                              await onWorkspaceRefresh?.();
                            }
                          });
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        Approve Proposal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          void apiRequest(`/api/proposals/${prop.id}/decision`, {
                            method: 'POST',
                            body: JSON.stringify({ decision: 'REJECTED' }),
                          }).then(async (r) => {
                            if (!r.ok) onToast?.(r.error ?? 'Failed to reject proposal.', 'error');
                            else {
                              onToast?.('Repair proposal rejected.');
                              await onWorkspaceRefresh?.();
                            }
                          });
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 hover:bg-rose-100 rounded-lg"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">Supported Ford Models</h3>
          <div className="mt-4 divide-y divide-slate-100">
            {db.vehicleModels.map((model) => (
              <div key={model.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                <div className="font-medium text-[#1b2430]">{model.name}</div>
                <div className="text-[13.5px] text-slate-500">
                  {model.yearRange} · {model.bodyStyle} · {model.engineOptions}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (role === 'INVENTORY_MANAGER') {
    const totalUnits = db.parts.reduce((acc, p) => acc + p.quantityAvailable, 0);
    const totalValue = db.parts.reduce((acc, p) => acc + p.quantityAvailable * p.unitPrice, 0);
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard label="Parts in Catalogue" value={String(db.parts.length)} meta="5 Ford models mapped" />
          <KpiCard label="Low-Stock Alerts" value={String(lowStockParts.length)} meta="At or below threshold" accent={lowStockParts.length > 0 ? 'amber' : undefined} />
          <KpiCard label="Total Units On Hand" value={String(totalUnits)} meta="Live available stock" />
          <KpiCard label="Inventory Value" value={formatCurrency(totalValue)} meta="Retail catalogue basis" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">Parts Below Reorder Threshold</h2>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[#0077a8] hover:underline whitespace-nowrap shrink-0"
              >
                Open Inventory <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-[13.5px] text-slate-500 border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Part</th>
                    <th className="py-2.5 px-4 font-medium">Number</th>
                    <th className="py-2.5 px-4 font-medium text-right">Available</th>
                    <th className="py-2.5 px-4 font-medium text-right">Reorder At</th>
                    <th className="py-2.5 px-6 font-medium text-right">State</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lowStockParts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 px-6 text-center text-[13.5px] text-slate-500">
                        All parts are stocked above their reorder thresholds.
                      </td>
                    </tr>
                  ) : (
                    lowStockParts.map((part) => (
                      <tr key={part.id} className="hover:bg-slate-50/60">
                        <td className="py-3 px-6 font-medium text-[#1b2430]">{part.name}</td>
                        <td className="py-3 px-4 font-mono text-[13.5px] text-slate-600">{part.partNumber}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-[#1b2430] font-medium">{part.quantityAvailable}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-right text-slate-500">{part.reorderThreshold}</td>
                        <td className="py-3 px-6 text-right text-[13.5px] font-medium">
                          {part.quantityAvailable === 0 ? (
                            <span className="text-red-700">Out of Stock</span>
                          ) : part.quantityAvailable <= 1 ? (
                            <span className="text-red-700">Critical</span>
                          ) : (
                            <span className="text-amber-700">Low Stock</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-6">
            <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">Recent Stock Movements</h2>
            <div className="mt-4 divide-y divide-slate-100">
              {db.stockMovements.length === 0 ? (
                <p className="py-6 text-center text-[13.5px] text-slate-500">
                  No stock movements recorded yet. Receipts, adjustments, and service deductions will appear here.
                </p>
              ) : (
                db.stockMovements.slice(0, 6).map((sm) => {
                  const part = db.parts.find((p) => p.id === sm.partId);
                  return (
                    <div key={sm.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[13.5px] font-medium text-[#1b2430] truncate">{part?.partNumber ?? sm.partId} · {part?.name}</p>
                        <p className="text-[13.5px] text-slate-500 mt-0.5 truncate">{sm.reason}</p>
                        <p className="text-[12.5px] font-mono text-slate-400 mt-0.5">{formatDateTimeLocal(sm.createdAt)}</p>
                      </div>
                      <span className={`font-mono tabular-nums text-[13.5px] font-semibold shrink-0 ${sm.quantityDelta >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {sm.quantityDelta >= 0 ? `+${sm.quantityDelta}` : sm.quantityDelta}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  if (role === 'TECHNICIAN') {
    const activeTech = db.technicians.find((t) => t.id === selectedTechnicianId);
    if (!activeTech) {
      return (
        <div className="bg-white border border-slate-200 rounded-xl p-8 sm:p-10 text-center space-y-3">
          <h2 className="text-base font-semibold text-[#1b2430]">No Technician Profiles Configured</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Add technicians or assign service tasks in the Workshop to track active bay workload and repair progress here.
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => onNavigate('workshop')}
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors"
            >
              Open Workshop
            </button>
          </div>
        </div>
      );
    }
    const myTasks = db.serviceTasks.filter((t) => t.technicianId === activeTech.id);
    const openTasks = myTasks.filter((t) => t.status !== 'COMPLETED');
    const completedTasks = myTasks.filter((t) => t.status === 'COMPLETED');

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[13.5px] text-slate-500">Active Technician Station</p>
            <h2 className="text-lg font-semibold text-[#1b2430] mt-0.5">{activeTech.name} · {activeTech.bayNumber}</h2>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <KpiCard label="Assigned Open Tasks" value={String(openTasks.length)} meta={activeTech.bayNumber} />
          <KpiCard label="Completed Tasks" value={String(completedTasks.length)} meta="Recorded work notes" />
          <KpiCard label="Skill Categories" value={String(activeTech.skillCategories.length)} meta={activeTech.skillCategories.join(', ').replace(/_/g, ' ')} />
        </div>

        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">Task Queue</h2>
            <button
              type="button"
              onClick={() => onNavigate('workshop')}
              className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[#0077a8] hover:underline whitespace-nowrap shrink-0"
            >
              Open Workshop <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {myTasks.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No tasks currently assigned to {activeTech.name}.
              </div>
            ) : (
              myTasks.map((task) => {
                const sr = db.serviceRecords.find((s) => s.id === task.serviceRecordId);
                const veh = sr ? getVehicle(sr.vehicleId) : undefined;
                const usedParts = db.serviceParts.filter((sp) => sp.taskId === task.id);
                return (
                  <div key={task.id} className="px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-slate-500">
                        <span className={taskStatusTextClass(task.status)}>{taskStatusLabel(task.status)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{veh?.registrationNumber ?? '—'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getModelName(veh?.modelId)}</span>
                      </div>
                      <p className="text-sm font-medium text-[#1b2430] mt-1">{task.title}</p>
                      <p className="text-[13.5px] text-slate-500 mt-0.5">
                        {usedParts.length} part record(s) logged {task.workNotes ? '· Notes saved' : '· Work notes required to complete'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => sr && onOpenServiceRecord(sr.id)}
                      className="px-3.5 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
                    >
                      Open Task
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    );
  }

  // SERVICE_MANAGER or SERVICE_DESK primary dashboard
  const isManager = role === 'SERVICE_MANAGER';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Today's Bookings"
          value={String(todayBookings.length)}
          meta={`${awaitingCheckIn.length} awaiting check-in`}
        />
        <KpiCard
          label="General Capacity Left"
          value={`${todayCap.generalRemaining} / ${todayCap.generalCapacity}`}
          meta={`${todayCap.generalReserved} reserved today`}
        />
        <KpiCard
          label="Repair Capacity Left"
          value={`${todayCap.repairRemaining} / ${todayCap.repairCapacity}`}
          meta={todayCap.repairRemaining === 0 ? 'Today full' : `${todayCap.repairReserved} reserved today`}
          accent={todayCap.repairRemaining === 0 ? 'red' : undefined}
        />
        <KpiCard
          label={isManager ? 'Pending Approvals' : 'Low-Stock Parts'}
          value={String(isManager ? pendingApprovals.length : lowStockParts.length)}
          meta={isManager ? `${awaitingInspection.length} awaiting inspection` : 'At or below threshold'}
          accent={(isManager ? pendingApprovals.length : lowStockParts.length) > 0 ? 'amber' : undefined}
        />
      </div>

      {/* 4-day Live Capacity Overview */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-100">
          <div>
            <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">4-Day Live Slot Capacity</h2>
            <p className="text-[13.5px] text-slate-500 mt-0.5">General Service: 20 slots/day · Repair: 5 slots/day (multi-day repairs reserve consecutive days atomically)</p>
          </div>
          {!isManager && (
            <button
              type="button"
              onClick={() => onNavigate('bookings')}
              className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[#0077a8] hover:underline whitespace-nowrap shrink-0"
            >
              Manage Bookings <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 pt-4">
          {windowDates.map((date) => {
            const cap = getDailyCapacity(db, date);
            return (
              <div key={date} className="space-y-3">
                <p className="text-[13.5px] font-medium text-slate-700">{formatShortDate(date)}</p>
                <div className="space-y-2.5">
                  <div>
                    <div className="flex justify-between text-[13.5px]">
                      <span className="text-slate-500">General</span>
                      <span className="font-mono tabular-nums text-[#1b2430] font-medium">
                        {cap.generalReserved}/{cap.generalCapacity}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${cap.generalRemaining === 0 ? 'bg-red-600' : 'bg-[#007fb2]'}`}
                        style={{ width: `${Math.min(100, (cap.generalReserved / cap.generalCapacity) * 100)}%` }}
                      />
                    </div>
                  </div>
                  <div>
                    <div className="flex justify-between text-[13.5px]">
                      <span className="text-slate-500">Repair</span>
                      <span className={`font-mono tabular-nums font-medium ${cap.repairRemaining === 0 ? 'text-red-700' : 'text-[#1b2430]'}`}>
                        {cap.repairReserved}/{cap.repairCapacity}{cap.repairRemaining === 0 ? ' · Full' : ''}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-100 rounded-full mt-1 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${cap.repairRemaining === 0 ? 'bg-red-600' : 'bg-[#00aae7]'}`}
                        style={{ width: `${Math.min(100, (cap.repairReserved / cap.repairCapacity) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Main Operational Queue */}
        <section className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">
              {isManager ? 'Inspection & Repair Approval Queue' : "Today's Service Desk Queue"}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(isManager ? 'workshop' : 'bookings')}
              className="inline-flex items-center gap-1 text-[13.5px] font-medium text-[#0077a8] hover:underline whitespace-nowrap shrink-0"
            >
              View All <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {isManager ? (
            <div className="divide-y divide-slate-100">
              {[...pendingApprovals, ...awaitingInspection, ...activeServices].length === 0 ? (
                <div className="p-8 text-center space-y-2.5">
                  <p className="text-sm text-slate-600">No vehicles currently awaiting inspection or repair approval.</p>
                  <button
                    type="button"
                    onClick={onOpenNewBooking}
                    className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors"
                  >
                    Create Booking
                  </button>
                </div>
              ) : (
                [...pendingApprovals, ...awaitingInspection, ...activeServices].slice(0, 6).map((sr) => {
                  const veh = getVehicle(sr.vehicleId);
                  const warranty = lookupWarranty(db, sr.vehicleId, sr.proposedCategoryId);
                  return (
                    <div key={sr.id} className="px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50/60">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-slate-500">
                          <span className="font-mono text-[#1b2430] font-medium">{veh?.registrationNumber ?? '—'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{getModelName(veh?.modelId)}</span>
                          <span aria-hidden="true">·</span>
                          <span className={repairPlanTextClass(sr.repairPlanStatus)}>{repairPlanLabel(sr.repairPlanStatus)}</span>
                          <span aria-hidden="true">·</span>
                          <span className={warrantyStateTextClass(warranty.state)}>{warrantyStateLabel(warranty.state)}</span>
                        </div>
                        <p className="text-sm font-medium text-[#1b2430] mt-1">{sr.reportedConcern}</p>
                        <p className="text-[13.5px] text-slate-500 mt-0.5">
                          {sr.inspection ? `${sr.proposedDurationDays ?? 1} day est. · ${sr.isServicePlus ? 'Service Plus' : 'Standard repair'}` : 'Awaiting technician inspection findings'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {sr.repairPlanStatus === 'PENDING_APPROVAL' && (
                          <button
                            type="button"
                            onClick={() => onOpenAssistantWithContext('SERVICE_ASSISTANCE', sr.id)}
                            className="px-3 py-1.5 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                          >
                            AI Summary
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onOpenServiceRecord(sr.id)}
                          className="px-3 py-1.5 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
                        >
                          Review
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-[13.5px] text-slate-500 border-b border-slate-200 bg-slate-50/70">
                  <tr>
                    <th className="py-2.5 px-6 font-medium">Booking</th>
                    <th className="py-2.5 px-4 font-medium">Customer & Vehicle</th>
                    <th className="py-2.5 px-4 font-medium">Type</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    <th className="py-2.5 px-6 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {todayBookings.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 px-6 text-center text-sm text-slate-500">
                        <p>No bookings scheduled for today yet.</p>
                        <button
                          type="button"
                          onClick={onOpenNewBooking}
                          className="mt-3 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors"
                        >
                          Create First Booking
                        </button>
                      </td>
                    </tr>
                  ) : (
                    todayBookings.slice(0, 8).map((bk) => {
                      const cust = getCustomer(bk.customerId);
                      const veh = getVehicle(bk.vehicleId);
                      const sr = db.serviceRecords.find((s) => s.bookingId === bk.id);
                      return (
                        <tr key={bk.id} className="hover:bg-slate-50/60">
                          <td className="py-3 px-4 sm:px-6 font-mono text-[13.5px] text-[#1b2430] font-medium whitespace-nowrap">
                            {bk.bookingNumber}
                          </td>
                          <td className="py-3 px-4">
                            <div className="text-[13.5px] font-medium text-[#1b2430]">{cust?.fullName}</div>
                            <div className="text-[12.5px] text-slate-500 font-mono">
                              {getModelName(veh?.modelId)} · {veh?.registrationNumber}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[13.5px] text-slate-600 whitespace-nowrap">
                            {bk.serviceType === 'GENERAL' ? 'General' : `Repair (${bk.durationDays}d)`}
                          </td>
                          <td className="py-3 px-4 text-[13.5px] whitespace-nowrap">
                            <span className={bookingStatusTextClass(bk.status)}>{STATUS_LABELS[bk.status]}</span>
                          </td>
                          <td className="py-3 px-4 sm:px-6 text-right whitespace-nowrap">
                            {bk.status === 'CONFIRMED' ? (
                              <button
                                type="button"
                                onClick={() => onOpenCheckIn(bk.id)}
                                className="text-[13.5px] font-medium text-[#0077a8] hover:underline"
                              >
                                Check In
                              </button>
                            ) : sr ? (
                              <button
                                type="button"
                                onClick={() => onOpenServiceRecord(sr.id)}
                                className="text-[13.5px] font-medium text-slate-700 hover:underline"
                              >
                                View Service
                              </button>
                            ) : (
                              <span className="text-[13.5px] text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right Side: Technician Workload or Low Stock + Shortcuts */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-[15.5px] font-semibold text-[#1b2430] tracking-[-0.01em]">Technician Workload</h2>
            <p className="text-[13.5px] text-slate-500 mt-0.5">
              {db.technicians.length === 0
                ? 'No technicians configured yet'
                : `${db.technicians.filter((t) => t.active).length} active technician(s)`}
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {db.technicians.length === 0 ? (
              <p className="py-4 text-[13.5px] text-slate-500">
                Technician bay assignments and active task counts will appear here once added.
              </p>
            ) : (
              db.technicians.map((tech) => {
                const count = getTechnicianActiveTaskCount(db, tech.id);
                return (
                  <div key={tech.id} className="py-2 flex items-center justify-between gap-2 text-[13.5px]">
                    <div className="min-w-0">
                      <span className="font-medium text-[#1b2430] truncate block">{tech.name}</span>
                      <span className="text-[12.5px] text-slate-500">{tech.bayNumber} · {tech.roleGroup === 'GENERAL' ? 'General' : 'Repair'}</span>
                    </div>
                    <span className={`font-mono tabular-nums font-medium shrink-0 ${count > 0 ? 'text-[#0077a8]' : 'text-slate-400'}`}>
                      {count} active
                    </span>
                  </div>
                );
              })
            )}
          </div>
          <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('inventory')}
              className="flex items-center justify-center gap-1.5 px-3 py-2 text-[13.5px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Package className="w-3.5 h-3.5" />
              Parts ({lowStockParts.length} low)
            </button>
            <button
              type="button"
              onClick={() => onNavigate('workshop')}
              className="flex items-center justify-center gap-1.5 px-3 py-2 text-[13.5px] font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
            >
              <Wrench className="w-3.5 h-3.5" />
              Workshop
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  meta,
  accent,
}: {
  label: string;
  value: string;
  meta: string;
  accent?: 'amber' | 'red';
}) {
  const valueClass =
    accent === 'red'
      ? 'text-red-700'
      : accent === 'amber'
        ? 'text-amber-700'
        : 'text-[#1b2430]';

  return (
    <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
      <p className="text-[13.5px] font-medium text-slate-500">{label}</p>
      <p className={`mt-1.5 font-display text-[28px] font-semibold tabular-nums leading-tight tracking-tight ${valueClass}`}>
        {value}
      </p>
      <p className="mt-1 text-[13.5px] text-slate-500 truncate">{meta}</p>
    </div>
  );
}
