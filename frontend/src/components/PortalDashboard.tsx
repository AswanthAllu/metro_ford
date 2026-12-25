import { useEffect, useState } from 'react';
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
  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <p className="text-sm font-medium text-[#0077a8]">{portal.title}</p>
        <h2 className="mt-1 text-2xl font-semibold">Welcome, {userName}</h2>
        <p className="mt-2 text-sm text-slate-600">Your workspace reflects the information available to your account.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((card) => <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-5"><p className="text-sm text-slate-500">{card.label}</p><p className="mt-2 text-3xl font-semibold">{card.value}</p></div>)}
      </div>
      <div className="flex flex-wrap gap-3">
        {portal.sections.filter((item) => item.id !== 'dashboard' && (!item.permission || permissions.includes(item.permission))).map((item) => (
          <button type="button" key={item.id} onClick={() => onNavigate(item.id)} className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-[#0077a8] hover:bg-sky-50">{item.label}</button>
        ))}
        {portal.role === 'SERVICE_DESK' && onOpenNewBooking && (
          <button type="button" onClick={onOpenNewBooking} className="rounded-lg bg-[#007fb2] px-4 py-2 text-sm font-medium text-white hover:bg-[#006891]">
            New Booking
          </button>
        )}
        {portal.role === 'SERVICE_DESK' && onOpenAddCustomer && (
          <button type="button" onClick={onOpenAddCustomer} className="rounded-lg border border-[#007fb2] bg-white px-4 py-2 text-sm font-medium text-[#0077a8] hover:bg-sky-50">
            Register Customer
          </button>
        )}
      </div>
      {portal.role === 'SERVICE_DESK' && (
        <>
          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-[#1b2430]">4-Day Live Booking Capacity</h3>
                <p className="text-xs text-slate-500">General Service: 20/day · Repair: 5/day</p>
              </div>
              <button type="button" onClick={() => onNavigate('bookings')} className="text-sm font-medium text-[#0077a8] hover:underline">
                Open Bookings &amp; Check-in
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {windowDates.map((d) => {
                const cap = deskCapacities[d];
                return (
                  <div key={d} className="rounded-lg border border-slate-200 p-4 space-y-2">
                    <p className="text-sm font-medium text-[#1b2430]">{formatShortDate(d)}</p>
                    <p className="text-xs text-slate-600">
                      General: <span className="font-mono font-medium">{cap ? `${cap.general_service_available} / ${cap.general_service_limit} left` : '—'}</span>
                    </p>
                    <p className="text-xs text-slate-600">
                      Repair: <span className="font-mono font-medium">{cap ? `${cap.repair_available} / ${cap.repair_limit} left` : '—'}</span>
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="font-semibold text-[#1b2430]">Reception &amp; Check-in Queue</h3>
              <span className="text-xs font-mono text-slate-500">
                {db.bookings.filter((b) => b.status === 'CONFIRMED').length} awaiting check-in
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {db.bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'CHECKED_IN').slice(0, 8).map((bk) => {
                const cust = db.customers.find((c) => c.id === bk.customerId);
                const veh = db.vehicles.find((v) => v.id === bk.vehicleId);
                return (
                  <div key={bk.id} className="px-6 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-[#1b2430]">
                        <span className="font-mono">{bk.bookingNumber}</span> · {cust?.fullName ?? 'Customer'} ·{' '}
                        <span className="font-mono">{veh?.registrationNumber ?? '—'}</span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {bk.startDate} · {bk.serviceType === 'GENERAL' ? 'General Service' : `Repair (${bk.durationDays}d)`} · {bk.status}
                      </div>
                    </div>
                    {bk.status === 'CONFIRMED' && onOpenCheckIn ? (
                      <button
                        type="button"
                        onClick={() => onOpenCheckIn(bk.id)}
                        className="rounded-md bg-[#007fb2] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#006891]"
                      >
                        Check In
                      </button>
                    ) : (
                      <span className="text-xs font-medium text-sky-700">Checked in · Queued for Service Manager</span>
                    )}
                  </div>
                );
              })}
              {db.bookings.filter((b) => b.status === 'CONFIRMED' || b.status === 'CHECKED_IN').length === 0 && (
                <p className="px-6 py-6 text-sm text-slate-500 text-center">No active bookings in the reception queue.</p>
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
              { label: 'Jobs Awaiting Rework', value: managerDash.jobsAwaitingRework },
              { label: 'Completed Services', value: managerDash.completedServices },
            ].map((kpi) => (
              <div key={kpi.label} className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs text-slate-500">{kpi.label}</p>
                <p className="mt-1.5 text-2xl font-semibold text-[#1b2430] font-mono tabular-nums">{kpi.value}</p>
              </div>
            ))}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-[#1b2430]">Workshop Capacity Overview</h3>
              <button type="button" onClick={() => onNavigate('workshop')} className="text-sm font-medium text-[#0077a8] hover:underline">
                Open Workshop &amp; Approvals
              </button>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {managerDash.capacityOverview.map((c) => (
                <div key={c.date} className="rounded-lg border border-slate-200 p-4 space-y-1.5">
                  <p className="text-sm font-medium text-[#1b2430]">{formatShortDate(c.date)}</p>
                  <p className="text-xs text-slate-600">
                    General: <span className="font-mono font-medium">{c.generalAvailable} / {c.generalLimit} left</span>
                  </p>
                  <p className="text-xs text-slate-600">
                    Repair: <span className="font-mono font-medium">{c.repairAvailable} / {c.repairLimit} left</span>
                  </p>
                </div>
              ))}
            </div>
          </section>

          {managerDash.alerts.length > 0 && (
            <section className="rounded-xl border border-amber-200 bg-white p-5 space-y-2">
              <h3 className="font-semibold text-[#1b2430]">Operational Alerts &amp; Reminders</h3>
              <ul className="list-disc pl-5 text-sm text-slate-700 space-y-1">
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
          <section key={proposal.id} className="rounded-xl border border-amber-200 bg-white p-5">
            <h3 className="font-semibold">Repair proposal awaiting your decision</h3>
            <p className="mt-2 text-sm">Estimated total: {proposal.estimated_total}</p>
            <p className="mt-1 text-sm">Estimated repair duration: {proposal.estimated_days} days</p>
            <ul className="mt-2 list-disc pl-5 text-sm">
              {proposal.items.map((item, index) => {
                if (!item || typeof item !== 'object' || !('description' in item)) return null;
                return <li key={index}>{String(item.description)}</li>;
              })}
            </ul>
            {proposal.suggested_parts.length > 0 && (
              <p className="mt-2 text-sm">Suggested parts: {proposal.suggested_parts.join(', ')}</p>
            )}
            {decisionError && <p role="alert" className="mt-2 text-sm text-red-700">{decisionError}</p>}
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={pendingDecision} onClick={() => void decide(proposal.id, 'APPROVED')} className="rounded bg-[#007fb2] px-3 py-2 text-sm text-white">Approve</button>
              <button type="button" disabled={pendingDecision} onClick={() => void decide(proposal.id, 'REJECTED')} className="rounded border border-red-300 px-3 py-2 text-sm text-red-700">Reject</button>
            </div>
          </section>)}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-semibold">Notifications</h3>
          {notificationError ? <p role="alert" className="mt-2 text-sm text-red-700">{notificationError}</p> :
            notifications.length ? <ul className="mt-2 space-y-2 text-sm text-slate-600">{notifications.map((item) => <li key={item.booking_id}>{item.message}</li>)}</ul> :
              <p className="mt-2 text-sm text-slate-500">No notifications.</p>}
        </section>
      </>}
    </div>
  );
}
