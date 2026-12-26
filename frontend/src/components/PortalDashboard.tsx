import { useEffect, useState } from 'react';
import { Activity, ArrowUpRight, BarChart3, Layers3 } from 'lucide-react';
import type { DealerDatabase, NavSection } from '../types/dealer';
import type { Portal } from '../portalRoutes';
import type { BackendProposal } from '../services/workspaceSync';
import { apiRequest } from '../services/apiClient';

import { getBookingWindowDates, formatShortDate } from '../services/dealerStore';

export function PortalDashboard({
  db,
  portal,
  userName,
  permissions,
  proposals,
  onRefresh,
  onNavigate,
  onOpenNewBooking,
  onOpenAddCustomer,
  onOpenCheckIn,
}: {
  db: DealerDatabase;
  portal: Portal;
  userName: string;
  permissions: string[];
  proposals: BackendProposal[];
  onRefresh: () => Promise<void>;
  onNavigate: (section: NavSection) => void;
  onOpenNewBooking?: () => void;
  onOpenAddCustomer?: () => void;
  onOpenCheckIn?: (bookingId: string) => void;
}) {
  const [notifications, setNotifications] = useState<Array<{ booking_id: string; message: string }>>([]);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [pendingDecision, setPendingDecision] = useState(false);
  const [deskCapacities, setDeskCapacities] = useState<Record<string, {
    general_service_limit: number;
    general_service_available: number;
    repair_limit: number;
    repair_available: number;
  }>>({});
  const [managerDash, setManagerDash] = useState<{
    todaysAppointments: number;
    checkedInVehicles: number;
    awaitingInspection: number;
    pendingRepairProposals: number;
    customerApprovalsPending: number;
    managerApprovalsPending: number;
    technicianAssignments: number;
    activeGeneralJobs: number;
    activeRepairJobs: number;
    tasksAwaitingReview: number;
    jobsAwaitingRework: number;
    completedServices: number;
    capacityOverview: Array<{
      date: string;
      generalUsed: number;
      generalLimit: number;
      generalAvailable: number;
      repairUsed: number;
      repairLimit: number;
      repairAvailable: number;
    }>;
    alerts: Array<{ kind: string; message: string }>;
  } | null>(null);
  const windowDates = getBookingWindowDates();

  useEffect(() => {
    if (portal.role !== 'SERVICE_MANAGER') return;
    let active = true;
    void apiRequest<NonNullable<typeof managerDash>>('/api/workshop/manager-dashboard').then((res) => {
      if (active && res.ok && res.data) setManagerDash(res.data);
    });
    return () => { active = false; };
  }, [portal.role, db.serviceRecords.length, db.serviceTasks.length, db.bookings.length]);

  useEffect(() => {
    if (portal.role !== 'SERVICE_DESK') return;
    let active = true;
    void Promise.all(windowDates.map(async (d) => ({
      date: d,
      res: await apiRequest<{
        general_service_limit: number;
        general_service_available: number;
        repair_limit: number;
        repair_available: number;
      }>(`/api/bookings/capacity?booking_date=${d}`),
    }))).then((results) => {
      if (!active) return;
      const next: typeof deskCapacities = {};
      for (const { date, res } of results) {
        if (res.ok && res.data) next[date] = res.data;
      }
      setDeskCapacities(next);
    });
    return () => { active = false; };
  }, [portal.role, windowDates.join(','), db.bookings.length]);
  useEffect(() => {
    if (portal.role !== 'CUSTOMER') return;
    let active = true;
    void apiRequest<Array<{ booking_id: string; message: string }>>('/api/customers/me/notifications').then((result) => {
      if (!active) return;
      if (!result.ok || !result.data) setNotificationError(result.error ?? 'Unable to load notifications.');
      else setNotifications(result.data);
    });
    return () => { active = false; };
  }, [portal.role]);
  const decide = async (id: string, decision: 'APPROVED' | 'REJECTED') => {
    if (pendingDecision) return;
    setPendingDecision(true);
    setDecisionError(null);
    const result = await apiRequest(`/api/proposals/${id}/decision`, {
      method: 'POST', body: JSON.stringify({ decision }),
    });
    if (!result.ok) setDecisionError(result.error ?? 'Unable to save decision.');
    else await onRefresh();
    setPendingDecision(false);
  };
  const cards = portal.role === 'CUSTOMER'
    ? [{ label: 'My vehicles', value: db.vehicles.length }, { label: 'My bookings', value: db.bookings.length }, { label: 'Completed services', value: db.serviceRecords.filter((s) => s.status === 'COMPLETED').length }]
    : portal.role === 'SERVICE_DESK'
      ? [{ label: 'Bookings', value: db.bookings.length }, { label: 'Awaiting check-in', value: db.bookings.filter((b) => b.status === 'CONFIRMED').length }, { label: 'Customers', value: db.customers.length }]
      : portal.role === 'SERVICE_MANAGER'
        ? [{ label: 'Active services', value: db.serviceRecords.filter((s) => s.status !== 'COMPLETED').length }, { label: 'Plans awaiting review', value: db.serviceRecords.filter((s) => s.repairPlanStatus === 'PENDING_APPROVAL').length }, { label: 'Tasks awaiting review', value: db.serviceTasks.filter((t) => t.status === 'PENDING_APPROVAL').length }]
        : portal.role === 'INVENTORY_MANAGER'
          ? [{ label: 'Parts', value: db.parts.length }, { label: 'Low stock', value: db.parts.filter((p) => p.quantityAvailable <= p.reorderThreshold).length }, { label: 'Stock movements', value: db.stockMovements.length }]
          : [{ label: 'Assigned jobs', value: db.serviceTasks.length }, { label: 'In progress', value: db.serviceTasks.filter((t) => t.status === 'IN_PROGRESS').length }, { label: 'Submitted for approval', value: db.serviceTasks.filter((t) => t.status === 'PENDING_APPROVAL').length }];
  const cardIcons = [Layers3, Activity, BarChart3];
  const shortcuts = portal.sections.filter((item) => item.id !== 'dashboard' && (!item.permission || permissions.includes(item.permission)));
  return (
    <div className="space-y-7">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#232527] to-[#2368a0] px-6 py-7 text-white sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-32 h-72 w-72 rounded-full border-[40px] border-white/5" />
        <div aria-hidden="true" className="pointer-events-none absolute right-24 -bottom-28 h-48 w-48 rounded-full bg-[#232527]/10" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <span className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.17em] text-white/75">
              <span className="h-1.5 w-1.5 rounded-full bg-white" />
              {portal.title}
            </span>
            <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">Welcome, {userName}</h2>
            <p className="mt-2 max-w-lg text-sm leading-6 text-white/75">Everything you need for your service workspace, in one place.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {portal.role === 'SERVICE_DESK' && onOpenNewBooking && (
              <button
                type="button"
                onClick={onOpenNewBooking}
                className="rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-[#232527] hover:bg-white/90 transition-colors cursor-pointer"
              >
                New Booking
              </button>
            )}
            {portal.role === 'SERVICE_DESK' && onOpenAddCustomer && (
              <button
                type="button"
                onClick={onOpenAddCustomer}
                className="rounded-lg border border-white/40 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                Register Customer
              </button>
            )}
          </div>
        </div>
      </div>

      <section aria-labelledby="overview-heading" className="space-y-3">
        <div>
          <h3 id="overview-heading" className="font-display text-lg font-semibold text-[#232527]">Your overview</h3>
          <p className="mt-0.5 text-sm text-[#232527]/65">A snapshot of your workspace.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {cards.map((card, index) => {
            const Icon = cardIcons[index];
            return (
              <div key={card.label} className="rounded-xl border border-[#b7b2b3]/40 bg-white p-5 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium text-[#232527]/70">{card.label}</p>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#232527]/10 text-[#232527]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                </div>
                <p className="mt-2 font-display text-3xl font-semibold text-[#232527] tabular-nums">{card.value}</p>
              </div>
            );
          })}
        </div>
      </section>

      {shortcuts.length > 0 && (
        <section aria-labelledby="quick-access-heading" className="space-y-3">
          <div>
            <h3 id="quick-access-heading" className="font-display text-lg font-semibold text-[#232527]">Quick access</h3>
            <p className="mt-0.5 text-sm text-[#232527]/65">Go directly to a section of your portal.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {shortcuts.map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => onNavigate(item.id)}
                className="group flex items-center justify-between gap-3 rounded-xl border border-[#b7b2b3]/40 bg-white px-4 py-4 text-left text-sm font-semibold text-[#232527] shadow-sm transition-colors hover:border-[#232527]/50 hover:bg-[#232527]/5 cursor-pointer"
              >
                <span>{item.label}</span>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-[#232527] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      {portal.role === 'SERVICE_DESK' && (
        <>
          <section className="rounded-xl border border-[#b7b2b3]/60 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-semibold text-[#232527]">4-Day Live Booking Capacity</h3>
                <p className="text-xs text-[#8c8c8c]">General Service: 20/day · Repair: 5/day</p>
              </div>
              <button type="button" onClick={() => onNavigate('bookings')} className="text-sm font-medium text-[#232527] hover:text-[#232527] hover:underline">
                Open Bookings &amp; Check-in
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {windowDates.map((d) => {
                const cap = deskCapacities[d];
                const genUsed = cap ? cap.general_service_limit - cap.general_service_available : 0;
                const genPct = cap && cap.general_service_limit > 0 ? Math.min(100, (genUsed / cap.general_service_limit) * 100) : 0;
                const repUsed = cap ? cap.repair_limit - cap.repair_available : 0;
                const repPct = cap && cap.repair_limit > 0 ? Math.min(100, (repUsed / cap.repair_limit) * 100) : 0;
                return (
                  <div key={d} className="rounded-lg border border-[#b7b2b3]/60 p-4 space-y-3 bg-[#f5f6f7]/50">
                    <p className="text-sm font-semibold text-[#232527]">{formatShortDate(d)}</p>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#8c8c8c]">General</span>
                        <span className={`font-mono font-medium ${cap?.general_service_available === 0 ? 'text-[#ef4048]' : 'text-[#232527]'}`}>
                          {cap ? `${cap.general_service_available} / ${cap.general_service_limit} left` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#b7b2b3]/40 overflow-hidden">
                        <div className={`h-full rounded-full ${cap?.general_service_available === 0 ? 'bg-[#ef4048]' : 'bg-[#232527]'}`} style={{ width: `${genPct}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#8c8c8c]">Repair</span>
                        <span className={`font-mono font-medium ${cap?.repair_available === 0 ? 'text-[#ef4048]' : 'text-[#232527]'}`}>
                          {cap ? `${cap.repair_available} / ${cap.repair_limit} left` : '—'}
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#b7b2b3]/40 overflow-hidden">
                        <div className={`h-full rounded-full ${cap?.repair_available === 0 ? 'bg-[#ef4048]' : 'bg-[#232527]'}`} style={{ width: `${repPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-[#b7b2b3]/60 bg-white overflow-hidden">
            <div className="px-6 py-4 border-b border-[#b7b2b3]/45 flex items-center justify-between gap-2 bg-[#f5f6f7]/60">
              <h3 className="font-display font-semibold text-[#232527]">Reception &amp; Check-in Queue</h3>
              <span className="text-xs font-mono font-medium px-2.5 py-0.5 rounded-full bg-[#232527]/10 text-[#232527]">
                {db.bookings.filter((b) => b.status === 'CONFIRMED').length} awaiting check-in
              </span>
            </div>
            <div className="divide-y divide-[#b7b2b3]/30">
              {db.bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'CHECKED_IN').slice(0, 8).map((bk) => {
                const cust = db.customers.find((c) => c.id === bk.customerId);
                const veh = db.vehicles.find((v) => v.id === bk.vehicleId);
                return (
                  <div key={bk.id} className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-[#232527]/5 transition-colors">
                    <div>
                      <div className="text-sm font-medium text-[#232527]">
                        <span className="font-mono text-[#232527]">{bk.bookingNumber}</span> · {cust?.fullName ?? 'Customer'} ·{' '}
                        <span className="font-mono">{veh?.registrationNumber ?? '—'}</span>
                      </div>
                      <div className="text-xs text-[#8c8c8c] mt-0.5">
                        {bk.startDate} · {bk.serviceType === 'GENERAL' ? 'General Service' : `Repair (${bk.durationDays}d)`} · {bk.status}
                      </div>
                    </div>
                    {bk.status === 'CONFIRMED' && onOpenCheckIn ? (
                      <button
                        type="button"
                        onClick={() => onOpenCheckIn(bk.id)}
                        className="rounded-md bg-[#232527] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#232527] transition-colors cursor-pointer"
                      >
                        Check In
                      </button>
                    ) : (
                      <span className="text-xs font-medium px-2.5 py-1 rounded-md bg-[#232527]/12 text-[#232527]">
                        Checked in · Queued for Service Manager
                      </span>
                    )}
                  </div>
                );
              })}
              {db.bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'CHECKED_IN').length === 0 && (
                <p className="px-6 py-8 text-sm text-[#8c8c8c] text-center">No active bookings in the reception queue.</p>
              )}
            </div>
          </section>
        </>
      )}
      {portal.role === 'SERVICE_MANAGER' && managerDash && (
        <>
          <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[
              { label: "Today's Appointments", value: managerDash.todaysAppointments },
              { label: 'Checked-In Vehicles', value: managerDash.checkedInVehicles },
              { label: 'Awaiting Inspection', value: managerDash.awaitingInspection },
              { label: 'Pending Proposals', value: managerDash.pendingRepairProposals },
              { label: 'Customer Approvals Pending', value: managerDash.customerApprovalsPending },
              { label: 'Manager Approvals Pending', value: managerDash.managerApprovalsPending },
              { label: 'Technician Assignments', value: managerDash.technicianAssignments },
              { label: 'Active GS Jobs', value: managerDash.activeGeneralJobs },
              { label: 'Active Repair Jobs', value: managerDash.activeRepairJobs },
              { label: 'Tasks Awaiting Review', value: managerDash.tasksAwaitingReview },
              { label: 'Jobs Awaiting Rework', value: managerDash.jobsAwaitingRework, alert: managerDash.jobsAwaitingRework > 0 },
              { label: 'Completed Services', value: managerDash.completedServices },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className={`rounded-xl border bg-white p-4 transition-shadow hover:shadow-sm ${
                  kpi.alert ? 'border-[#ef4048]/60 border-l-4 border-l-[#ef4048]' : 'border-[#b7b2b3]/60'
                }`}
              >
                <p className="text-xs font-medium text-[#8c8c8c]">{kpi.label}</p>
                <p className={`mt-1.5 text-2xl font-semibold font-mono tabular-nums ${kpi.alert ? 'text-[#ef4048]' : 'text-[#232527]'}`}>
                  {kpi.value}
                </p>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-[#b7b2b3]/60 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-[#232527]">Workshop Capacity Overview</h3>
              <button type="button" onClick={() => onNavigate('workshop')} className="text-sm font-medium text-[#232527] hover:text-[#232527] hover:underline">
                Open Workshop &amp; Approvals
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {managerDash.capacityOverview.map((c) => {
                const genPct = c.generalLimit > 0 ? Math.min(100, (c.generalUsed / c.generalLimit) * 100) : 0;
                const repPct = c.repairLimit > 0 ? Math.min(100, (c.repairUsed / c.repairLimit) * 100) : 0;
                return (
                  <div key={c.date} className="rounded-lg border border-[#b7b2b3]/60 p-4 space-y-3 bg-[#f5f6f7]/50">
                    <p className="text-sm font-semibold text-[#232527]">{formatShortDate(c.date)}</p>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#8c8c8c]">General</span>
                        <span className="font-mono font-medium text-[#232527]">{c.generalAvailable} / {c.generalLimit} left</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#b7b2b3]/40 overflow-hidden">
                        <div className="h-full rounded-full bg-[#232527]" style={{ width: `${genPct}%` }} />
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#8c8c8c]">Repair</span>
                        <span className="font-mono font-medium text-[#232527]">{c.repairAvailable} / {c.repairLimit} left</span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-[#b7b2b3]/40 overflow-hidden">
                        <div className="h-full rounded-full bg-[#232527]" style={{ width: `${repPct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {managerDash.alerts.length > 0 && (
            <section className="rounded-xl border border-[#ef4048]/40 border-l-4 border-l-[#ef4048] bg-white p-5 space-y-2">
              <h3 className="font-display font-semibold text-[#232527]">Operational Alerts &amp; Reminders</h3>
              <ul className="list-disc pl-5 text-sm text-[#232527]/85 space-y-1">
                {managerDash.alerts.map((a, idx) => (
                  <li key={`${a.kind}-${idx}`}>{a.message}</li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {portal.role === 'CUSTOMER' && <>
        {proposals.filter((proposal) => {
          const record = db.serviceRecords.find((service) => service.id === proposal.service_order_id);
          const booking = db.bookings.find((item) => item.id === record?.bookingId);
          return proposal.customer_status === 'PENDING'
            && !proposals.some((other) => other.service_order_id === proposal.service_order_id && other.revision_no > proposal.revision_no)
            && (proposal.manager_status === 'APPROVED' || (proposal.manager_status === 'PENDING' && booking?.serviceType === 'GENERAL'));
        }).map((proposal) =>
          <section key={proposal.id} className="rounded-xl border border-[#232527]/50 border-l-4 border-l-[#232527] bg-white p-5">
            <h3 className="font-display font-semibold text-[#232527]">Repair proposal awaiting your decision</h3>
            <p className="mt-2 text-sm text-[#232527]">Estimated total: <span className="font-mono font-semibold">{proposal.estimated_total}</span></p>
            <p className="mt-1 text-sm text-[#8c8c8c]">Estimated repair duration: {proposal.estimated_days} days</p>
            <ul className="mt-2 list-disc pl-5 text-sm text-[#232527]/85">
              {proposal.items.map((item, index) => {
                if (!item || typeof item !== 'object' || !('description' in item)) return null;
                return <li key={index}>{String(item.description)}</li>;
              })}
            </ul>
            {proposal.suggested_parts.length > 0 && (
              <p className="mt-2 text-sm text-[#8c8c8c]">Suggested parts: {proposal.suggested_parts.join(', ')}</p>
            )}
            {decisionError && <p role="alert" className="mt-2 text-sm text-[#ef4048]">{decisionError}</p>}
            <div className="mt-4 flex gap-2.5">
              <button type="button" disabled={pendingDecision} onClick={() => void decide(proposal.id, 'APPROVED')} className="rounded-md bg-[#232527] hover:bg-[#232527] px-4 py-2 text-sm font-medium text-white transition-colors cursor-pointer">Approve</button>
              <button type="button" disabled={pendingDecision} onClick={() => void decide(proposal.id, 'REJECTED')} className="rounded-md border border-[#ef4048] px-4 py-2 text-sm font-medium text-[#ef4048] hover:bg-[#ef4048]/10 transition-colors cursor-pointer">Reject</button>
            </div>
          </section>)}
        <section className="rounded-xl border border-[#b7b2b3]/60 bg-white p-5">
          <h3 className="font-display font-semibold text-[#232527]">Notifications</h3>
          {notificationError ? <p role="alert" className="mt-2 text-sm text-[#ef4048]">{notificationError}</p> :
            notifications.length ? <ul className="mt-2 space-y-2 text-sm text-[#232527]/80">{notifications.map((item) => <li key={item.booking_id}>{item.message}</li>)}</ul> :
              <p className="mt-2 text-sm text-[#8c8c8c]">No notifications.</p>}
        </section>
      </>}
    </div>
  );
}
