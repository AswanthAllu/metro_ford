import React, { useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Search } from 'lucide-react';
import {
  ALLOWED_BOOKING_TRANSITIONS,
  BookingStatus,
  DealerDatabase,
  STATUS_LABELS,
  ServiceType,
  UserRole,
} from '../types/dealer';
import {
  formatShortDate,
  getBookingWindowDates,
} from '../services/dealerStore';
import { apiRequest } from '../services/apiClient';
import { Modal } from './ui/Modal';
import { bookingStatusTextClass } from './ui/statusStyles';
import { dealerApi } from '../services/api';

interface BookingsViewProps {
  db: DealerDatabase;
  role: UserRole;
  onCreateBooking: (input: {
    customerId: string;
    vehicleId: string;
    serviceType: ServiceType;
    startDate: string;
    durationDays: number;
    requestedServiceSummary: string;
    source: 'STAFF' | 'AI_ASSISTANT';
  }) => Promise<{ ok: boolean; error?: string; suggestedStartDate?: string }>;
  onTransitionStatus: (bookingId: string, nextStatus: BookingStatus) => void;
  onOpenCheckIn: (bookingId: string) => void;
  onOpenServiceRecord: (serviceRecordId: string) => void;
  onWorkspaceRefresh?: () => Promise<void>;
  onToast?: (msg: string, tone?: 'success' | 'error') => void;
  newBookingOpen: boolean;
  onSetNewBookingOpen: (open: boolean) => void;
}

interface Capacity {
  general_service_limit: number;
  general_service_available: number;
  repair_limit: number;
  repair_available: number;
}

export function BookingsView({
  db,
  role,
  onCreateBooking,
  onTransitionStatus,
  onOpenCheckIn,
  onOpenServiceRecord,
  onWorkspaceRefresh,
  onToast,
  newBookingOpen,
  onSetNewBookingOpen,
}: BookingsViewProps) {
  const windowDates = getBookingWindowDates();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<string>('ALL');

  // New Booking Form state
  const [customerId, setCustomerId] = useState(db.customers[0]?.id ?? '');
  const [vehicleId, setVehicleId] = useState('');
  const [serviceType, setServiceType] = useState<ServiceType>('GENERAL');
  const [startDate, setStartDate] = useState(windowDates[0]);
  const [durationDays, setDurationDays] = useState(1);
  const [summary, setSummary] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [capacities, setCapacities] = useState<Record<string, Capacity>>({});
  const [capacityError, setCapacityError] = useState(false);
  const [suggestedDate, setSuggestedDate] = useState<string | undefined>(undefined);
  const [rescheduleBookingId, setRescheduleBookingId] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(windowDates[0]);
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [receptionServiceRecordId, setReceptionServiceRecordId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all(windowDates.map(async (date) => ({
      date,
      result: await apiRequest<Capacity>(`/api/bookings/capacity?booking_date=${date}`),
    }))).then((results) => {
      if (!active) return;
      const available: Record<string, Capacity> = {};
      for (const { date, result } of results) if (result.ok && result.data) available[date] = result.data;
      setCapacities(available);
      setCapacityError(results.some(({ result }) => !result.ok || !result.data));
    });
    return () => { active = false; };
  }, [windowDates.join(','), db.bookings]);

  const effectiveCustomerId = db.customers.some((c) => c.id === customerId)
    ? customerId
    : db.customers[0]?.id ?? '';

  const customerVehicles = useMemo(
    () => db.vehicles.filter((v) => v.customerId === effectiveCustomerId),
    [db.vehicles, effectiveCustomerId],
  );

  const effectiveVehicleId = customerVehicles.some((v) => v.id === vehicleId)
    ? vehicleId
    : customerVehicles[0]?.id ?? '';

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.bookings.filter((bk) => {
      if (statusFilter !== 'ALL' && bk.status !== statusFilter) return false;
      if (dateFilter !== 'ALL' && bk.startDate !== dateFilter) return false;
      if (typeFilter !== 'ALL' && bk.serviceType !== typeFilter) return false;
      if (!q) return true;
      const cust = db.customers.find((c) => c.id === bk.customerId);
      const veh = db.vehicles.find((v) => v.id === bk.vehicleId);
      const model = db.vehicleModels.find((m) => m.id === veh?.modelId);
      return (
        bk.bookingNumber.toLowerCase().includes(q) ||
        (cust?.fullName.toLowerCase().includes(q) ?? false) ||
        (cust?.phone.toLowerCase().includes(q) ?? false) ||
        (veh?.registrationNumber.toLowerCase().includes(q) ?? false) ||
        (model?.name.toLowerCase().includes(q) ?? false) ||
        bk.startDate.includes(q)
      );
    });
  }, [db, search, statusFilter, dateFilter, typeFilter]);

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    setSuggestedDate(undefined);

    if (!effectiveVehicleId) {
      setFormError('Selected customer has no registered Ford vehicle. Register a vehicle first.');
      return;
    }

    setSubmitting(true);
    const res = await onCreateBooking({
      customerId: effectiveCustomerId,
      vehicleId: effectiveVehicleId,
      serviceType,
      startDate,
      durationDays: serviceType === 'GENERAL' ? 1 : durationDays,
      requestedServiceSummary: summary,
      source: 'STAFF',
    });
    setSubmitting(false);

    if (!res.ok) {
      setFormError(res.error ?? 'Could not create booking.');
      setSuggestedDate(res.suggestedStartDate);
      return;
    }

    setSummary('');
    setDurationDays(1);
    onSetNewBookingOpen(false);
  };

  return (
    <div className="space-y-6">
      {capacityError && <p role="alert" className="text-sm text-[#ef4048]">Some booking availability could not be loaded.</p>}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {windowDates.map((date) => {
          const cap = capacities[date];
          const isSelected = dateFilter === date;
          return (
            <button
              key={date}
              type="button"
              onClick={() => setDateFilter(isSelected ? 'ALL' : date)}
              className={`text-left bg-white rounded-xl p-4 border transition-colors ${
                isSelected ? 'border-[#232527] ring-1 ring-[#232527]' : 'border-[#b7b2b3]/60 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-medium text-[#232527]">{formatShortDate(date)}</span>
                {isSelected && <span className="text-[12.5px] font-medium text-[#232527]">Filtered</span>}
              </div>
              <div className="mt-3 space-y-2 text-sm text-[#232527]/80">
                <p>General: {cap ? `${cap.general_service_available} / ${cap.general_service_limit} available` : 'Unavailable'}</p>
                <p>Repair: {cap ? `${cap.repair_available} / ${cap.repair_limit} available` : 'Unavailable'}</p>
              </div>
            </button>
          );
        })}
      </section>

      {/* Filter & Search Toolbar (F06) */}
      <section className="bg-white border border-[#b7b2b3]/60 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#b7b2b3]/60 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-[#8c8c8c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search booking #, customer, plate, date..."
              className="w-full pl-9 pr-3 py-2 text-[13.5px] bg-[#f5f6f7] border border-[#b7b2b3]/60 rounded-lg focus:bg-white transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => onSetNewBookingOpen(true)} className="rounded-md bg-[#232527] px-3 py-2 text-sm font-medium text-white hover:bg-[#232527]">New Booking</button>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg text-[#232527]/80"
            >
              <option value="ALL">All Types</option>
              <option value="GENERAL">General Service</option>
              <option value="REPAIR">Repair</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg text-[#232527]/80"
            >
              <option value="ALL">All Statuses</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {(dateFilter !== 'ALL' || statusFilter !== 'ALL' || typeFilter !== 'ALL' || search) && (
              <button
                type="button"
                onClick={() => {
                  setDateFilter('ALL');
                  setStatusFilter('ALL');
                  setTypeFilter('ALL');
                  setSearch('');
                }}
                className="px-3 py-2 text-[13.5px] font-medium text-[#232527]/80 hover:text-[#232527] whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[13.5px] text-[#8c8c8c] border-b border-[#b7b2b3]/60 bg-[#f5f6f7]/70">
              <tr>
                <th className="py-2.5 px-6 font-medium">Booking #</th>
                <th className="py-2.5 px-4 font-medium">Date / Span</th>
                <th className="py-2.5 px-4 font-medium">Customer & Vehicle</th>
                <th className="py-2.5 px-4 font-medium">Type & Source</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-6 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#b7b2b3]/30">
              {filteredBookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-6 text-center text-sm text-[#8c8c8c]">
                    {db.bookings.length === 0 ? (
                      <div className="space-y-2.5">
                        <p>No bookings recorded yet.</p>
                        <button
                          type="button"
                          onClick={() => onSetNewBookingOpen(true)}
                          className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-md hover:bg-[#232527] transition-colors"
                        >
                          Create Booking
                        </button>
                      </div>
                    ) : (
                      'No bookings match your filters.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredBookings.map((bk) => {
                  const cust = db.customers.find((c) => c.id === bk.customerId);
                  const veh = db.vehicles.find((v) => v.id === bk.vehicleId);
                  const model = db.vehicleModels.find((m) => m.id === veh?.modelId);
                  const sr = db.serviceRecords.find((s) => s.bookingId === bk.id);
                  const allowed = ALLOWED_BOOKING_TRANSITIONS[bk.status];
                  return (
                    <tr key={bk.id} className="hover:bg-[#232527]/6">
                      <td className="py-3 px-6 font-mono text-[13.5px] font-medium text-[#232527] whitespace-nowrap">
                        {bk.bookingNumber}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-[#232527]/80 whitespace-nowrap">
                        {bk.startDate}
                        {!bk.isServicePlus && bk.durationDays > 1 && <span className="text-[#8c8c8c]"> · {bk.durationDays}d</span>}
                        {bk.isServicePlus && <div className="text-xs text-[#8c8c8c]">
                          Repair from {bk.repairStartDate ?? 'unavailable'} · {bk.durationDays}d
                        </div>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[13.5px] font-medium text-[#232527]">{cust?.fullName}</div>
                        <div className="text-[12.5px] text-[#8c8c8c]">
                          {model?.name} · <span className="font-mono">{veh?.registrationNumber}</span>
                        </div>
                        <div className="text-[12.5px] text-[#8c8c8c] mt-0.5 line-clamp-1">
                          {bk.requestedServiceSummary}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[13.5px] text-[#232527]/80 whitespace-nowrap">
                        <div>{bk.isServicePlus ? 'General Service + Repair' : bk.serviceType === 'GENERAL' ? 'General Service' : 'Repair'}</div>
                        <div className="text-[12.5px] text-[#8c8c8c]">
                          {bk.source === 'AI_ASSISTANT' ? 'AI Assistant' : 'Staff Desk'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[13.5px] whitespace-nowrap">
                        <span className={bookingStatusTextClass(bk.status)}>
                          {STATUS_LABELS[bk.status]}
                        </span>
                      </td>
                      <td className="py-3 px-6 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {role === 'SERVICE_DESK' && bk.status === 'CONFIRMED' && (
                            <button
                              type="button"
                              onClick={() => onOpenCheckIn(bk.id)}
                              className="text-[13.5px] font-medium text-[#232527] hover:underline"
                            >
                              Check In
                            </button>
                          )}
                          {bk.status === 'CONFIRMED' && (
                            <button
                              type="button"
                              onClick={() => {
                                setRescheduleBookingId(bk.id);
                                setRescheduleDate(bk.startDate);
                                setRescheduleError(null);
                              }}
                              className="text-[13.5px] font-medium text-[#232527]/80 hover:underline"
                            >
                              Reschedule
                            </button>
                          )}
                          {sr && role === 'CUSTOMER' && (
                            <button
                              type="button"
                              onClick={() => setReceptionServiceRecordId(sr.id)}
                              className="text-[13.5px] font-medium text-[#232527] hover:underline"
                            >
                              Service Progress
                            </button>
                          )}
                          {sr && role === 'SERVICE_DESK' && (
                            <button
                              type="button"
                              onClick={() => setReceptionServiceRecordId(sr.id)}
                              className="text-[13.5px] font-medium text-[#232527]/80 hover:underline"
                            >
                              Reception Details
                            </button>
                          )}
                          {sr && role !== 'CUSTOMER' && role !== 'SERVICE_DESK' && (
                            <button
                              type="button"
                              onClick={() => onOpenServiceRecord(sr.id)}
                              className="text-[13.5px] font-medium text-[#232527]/80 hover:underline"
                            >
                              Service Record
                            </button>
                          )}
                          {allowed.includes('CANCELLED') && (
                            <button
                              type="button"
                              onClick={() => onTransitionStatus(bk.id, 'CANCELLED')}
                              className="text-[13.5px] font-medium text-[#ef4048] hover:underline"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* New Booking Modal (F03, F04, F05) */}
      <Modal
        open={newBookingOpen}
        onClose={() => {
          setFormError(null);
          setSuggestedDate(undefined);
          onSetNewBookingOpen(false);
        }}
        title="Create Service Booking"
        subtitle="Allocates capacity atomically across General (20/day) or Repair (5/day) slots."
      >
        <form onSubmit={handleBookingSubmit} className="space-y-4">
          {formError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048] space-y-2">
              <p>{formError}</p>
              {suggestedDate && (
                <button
                  type="button"
                  onClick={() => {
                    setStartDate(suggestedDate);
                    setFormError(null);
                    setSuggestedDate(undefined);
                  }}
                  className="text-[13.5px] font-medium text-[#232527] underline"
                >
                  Use suggested start date: {suggestedDate}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Customer</span>
              <select
                value={effectiveCustomerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setVehicleId('');
                }}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
                required
              >
                {db.customers.length === 0 ? (
                  <option value="">No customers registered yet</option>
                ) : (
                  db.customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.fullName} ({c.phone})
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Registered Ford Vehicle</span>
              <select
                value={effectiveVehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
                required
              >
                {customerVehicles.length === 0 ? (
                  <option value="">No vehicles registered</option>
                ) : (
                  customerVehicles.map((v) => {
                    const model = db.vehicleModels.find((m) => m.id === v.modelId);
                    return (
                      <option key={v.id} value={v.id}>
                        {v.year} {model?.name} · {v.registrationNumber}
                      </option>
                    );
                  })
                )}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Service Type</span>
              <select
                value={serviceType}
                onChange={(e) => {
                  const next = e.target.value as ServiceType;
                  setServiceType(next);
                  if (next === 'GENERAL') setDurationDays(1);
                }}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              >
                <option value="GENERAL">General Service</option>
                <option value="REPAIR">Repair</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Start Date</span>
              <select
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              >
                {windowDates.map((date) => {
                  const cap = capacities[date];
                  const rem = cap ? (serviceType === 'GENERAL' ? cap.general_service_available : cap.repair_available) : undefined;
                  return (
                    <option key={date} value={date}>
                      {date} ({rem === undefined ? 'availability unavailable' : rem === 0 ? 'Full' : `${rem} left`})
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Duration (Days)</span>
              <select
                value={serviceType === 'GENERAL' ? 1 : durationDays}
                disabled={serviceType === 'GENERAL'}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg disabled:bg-[#f5f6f7] disabled:text-[#8c8c8c]"
              >
                <option value={1}>1 service day</option>
                {serviceType === 'REPAIR' && (
                  <>
                    <option value={2}>2 consecutive days</option>
                    <option value={3}>3 consecutive days</option>
                  </>
                )}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Requested Service / Reported Concern</span>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={3}
              placeholder="e.g., 30,000 km oil & filter change, AC blowing warm air, front brake pulsation..."
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              required
            />
          </label>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => onSetNewBookingOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg hover:bg-[#232527]/8 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527] transition-colors"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              {submitting ? 'Saving...' : 'Confirm Booking'}
            </button>
          </div>
        </form>
      </Modal>
      <Modal
        open={Boolean(rescheduleBookingId)}
        onClose={() => setRescheduleBookingId(null)}
        title="Reschedule Booking"
        subtitle="Select a new date within the 3-day booking window"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rescheduleBookingId) return;
            setRescheduleError(null);
            void dealerApi
              .rescheduleBooking(rescheduleBookingId, `${rescheduleDate}T10:00:00`)
              .then(async (res) => {
                if (!res.ok) {
                  setRescheduleError(res.error ?? 'Could not reschedule booking.');
                  return;
                }
                setRescheduleBookingId(null);
                await onWorkspaceRefresh?.();
                onToast?.('Booking rescheduled.');
              });
          }}
          className="space-y-4"
        >
          {rescheduleError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">
              {rescheduleError}
            </div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">New Date</span>
            <select
              value={rescheduleDate}
              onChange={(e) => setRescheduleDate(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
            >
              {windowDates.map((d) => {
                const cap = capacities[d];
                return (
                  <option key={d} value={d}>
                    {formatShortDate(d)} ({d}){cap ? ` · GS ${cap.general_service_available} / Repair ${cap.repair_available}` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setRescheduleBookingId(null)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527]"
            >
              Confirm Reschedule
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(receptionServiceRecordId)}
        onClose={() => setReceptionServiceRecordId(null)}
        title={role === 'CUSTOMER' ? 'Service & Check-In Progress' : 'Reception Check-In Summary'}
        subtitle={
          role === 'CUSTOMER'
            ? 'Live check-in, workshop inspection, and repair conversion status.'
            : 'Check-in details recorded at reception. Workshop inspection is handled by the Service Manager.'
        }
      >
        {(() => {
          const sr = db.serviceRecords.find((s) => s.id === receptionServiceRecordId);
          if (!sr) return null;
          const bk = db.bookings.find((b) => b.id === sr.bookingId);
          const veh = db.vehicles.find((v) => v.id === sr.vehicleId);
          return (
            <dl className="space-y-2.5 text-[13.5px]">
              <div className="flex justify-between gap-4">
                <dt className="text-[#8c8c8c]">Booking #</dt>
                <dd className="font-mono font-medium text-[#232527]">{bk?.bookingNumber ?? sr.bookingId}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8c8c8c]">Vehicle Plate</dt>
                <dd className="font-mono text-[#232527]">{veh?.registrationNumber ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8c8c8c]">Check-In Odometer</dt>
                <dd className="font-mono text-[#232527]">{sr.odometerKm.toLocaleString()} km</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8c8c8c]">Service Stage</dt>
                <dd className="font-medium text-[#232527]">{sr.status.replace('_', ' ')}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#8c8c8c]">Repair Plan</dt>
                <dd className="font-medium text-[#232527]">
                  {bk?.isServicePlus
                    ? `Service Plus · Repair from ${bk.repairStartDate ?? 'scheduled'} (${bk.durationDays}d)`
                    : sr.repairPlanStatus.replaceAll('_', ' ')}
                </dd>
              </div>
              <div className="pt-2 border-t border-[#b7b2b3]/30">
                <dt className="text-[#8c8c8c] mb-1">Reported Concern</dt>
                <dd className="text-[#232527]">{sr.reportedConcern || '—'}</dd>
              </div>
              {sr.inspection && (
                <div>
                  <dt className="text-[#8c8c8c] mb-1">Confirmed Inspection Findings</dt>
                  <dd className="text-[#232527]/80">{sr.inspection.issueDescription || '—'}</dd>
                </div>
              )}
              {sr.workSummary && (
                <div>
                  <dt className="text-[#8c8c8c] mb-1">Completed Work Summary</dt>
                  <dd className="text-[#232527]">{sr.workSummary}</dd>
                </div>
              )}
              {role !== 'CUSTOMER' && sr.initialNotes && (
                <div>
                  <dt className="text-[#8c8c8c] mb-1">Reception Notes</dt>
                  <dd className="text-[#232527]/80">{sr.initialNotes}</dd>
                </div>
              )}
            </dl>
          );
        })()}
      </Modal>
    </div>
  );
}
