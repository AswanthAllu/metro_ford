import React, { useMemo, useState } from 'react';
import { CalendarPlus, Search } from 'lucide-react';
import {
  ALLOWED_BOOKING_TRANSITIONS,
  BookingStatus,
  DealerDatabase,
  STATUS_LABELS,
  ServiceType,
} from '../types/dealer';
import {
  formatShortDate,
  getBookingWindowDates,
  getDailyCapacity,
} from '../services/dealerStore';
import { Modal } from './ui/Modal';
import { bookingStatusTextClass } from './ui/statusStyles';

interface BookingsViewProps {
  db: DealerDatabase;
  onCreateBooking: (input: {
    customerId: string;
    vehicleId: string;
    serviceType: ServiceType;
    startDate: string;
    durationDays: number;
    requestedServiceSummary: string;
    source: 'STAFF' | 'AI_ASSISTANT';
  }) => { ok: boolean; error?: string; suggestedStartDate?: string };
  onTransitionStatus: (bookingId: string, nextStatus: BookingStatus) => void;
  onOpenCheckIn: (bookingId: string) => void;
  onOpenServiceRecord: (serviceRecordId: string) => void;
  newBookingOpen: boolean;
  onSetNewBookingOpen: (open: boolean) => void;
}

export function BookingsView({
  db,
  onCreateBooking,
  onTransitionStatus,
  onOpenCheckIn,
  onOpenServiceRecord,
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
  const [suggestedDate, setSuggestedDate] = useState<string | undefined>(undefined);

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

  const handleBookingSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuggestedDate(undefined);

    if (!effectiveVehicleId) {
      setFormError('Selected customer has no registered Ford vehicle. Register a vehicle first.');
      return;
    }

    const res = onCreateBooking({
      customerId: effectiveCustomerId,
      vehicleId: effectiveVehicleId,
      serviceType,
      startDate,
      durationDays: serviceType === 'GENERAL' ? 1 : durationDays,
      requestedServiceSummary: summary,
      source: 'STAFF',
    });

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
      {/* Live Daily Capacity Strip (F04) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {windowDates.map((date) => {
          const cap = getDailyCapacity(db, date);
          const isSelected = dateFilter === date;
          return (
            <button
              key={date}
              type="button"
              onClick={() => setDateFilter(isSelected ? 'ALL' : date)}
              className={`text-left bg-white rounded-xl p-4 border transition-colors ${
                isSelected ? 'border-[#007fb2] ring-1 ring-[#007fb2]' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-medium text-[#1b2430]">{formatShortDate(date)}</span>
                {isSelected && <span className="text-[12.5px] font-medium text-[#0077a8]">Filtered</span>}
              </div>
              <div className="mt-3 space-y-2">
                <div>
                  <div className="flex justify-between text-[13.5px]">
                    <span className="text-slate-500">General</span>
                    <span className="font-mono tabular-nums text-[#1b2430] font-medium">
                      {cap.generalRemaining} left · {cap.generalReserved}/{cap.generalCapacity}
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
                      {cap.repairRemaining === 0 ? 'Full' : `${cap.repairRemaining} left`} · {cap.repairReserved}/{cap.repairCapacity}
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
            </button>
          );
        })}
      </section>

      {/* Filter & Search Toolbar (F06) */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search booking #, customer, plate, date..."
              className="w-full pl-9 pr-3 py-2 text-[13.5px] bg-slate-50 border border-slate-200 rounded-lg focus:bg-white transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg text-slate-700"
            >
              <option value="ALL">All Types</option>
              <option value="GENERAL">General Service</option>
              <option value="REPAIR">Repair</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg text-slate-700"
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
                className="px-3 py-2 text-[13.5px] font-medium text-slate-600 hover:text-[#1b2430] whitespace-nowrap"
              >
                Clear Filters
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-[13.5px] text-slate-500 border-b border-slate-200 bg-slate-50/70">
              <tr>
                <th className="py-2.5 px-6 font-medium">Booking #</th>
                <th className="py-2.5 px-4 font-medium">Date / Span</th>
                <th className="py-2.5 px-4 font-medium">Customer & Vehicle</th>
                <th className="py-2.5 px-4 font-medium">Type & Source</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                <th className="py-2.5 px-6 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredBookings.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 px-6 text-center text-sm text-slate-500">
                    {db.bookings.length === 0 ? (
                      <div className="space-y-2.5">
                        <p>No bookings recorded yet.</p>
                        <button
                          type="button"
                          onClick={() => onSetNewBookingOpen(true)}
                          className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors"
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
                    <tr key={bk.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-6 font-mono text-[13.5px] font-medium text-[#1b2430] whitespace-nowrap">
                        {bk.bookingNumber}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-[13.5px] text-slate-600 whitespace-nowrap">
                        {bk.startDate}
                        {bk.durationDays > 1 && <span className="text-slate-400"> · {bk.durationDays}d</span>}
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-[13.5px] font-medium text-[#1b2430]">{cust?.fullName}</div>
                        <div className="text-[12.5px] text-slate-500">
                          {model?.name} · <span className="font-mono">{veh?.registrationNumber}</span>
                        </div>
                        <div className="text-[12.5px] text-slate-500 mt-0.5 line-clamp-1">
                          {bk.requestedServiceSummary}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-[13.5px] text-slate-600 whitespace-nowrap">
                        <div>{bk.serviceType === 'GENERAL' ? 'General Service' : 'Repair'}</div>
                        <div className="text-[12.5px] text-slate-400">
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
                          {bk.status === 'CONFIRMED' && (
                            <button
                              type="button"
                              onClick={() => onOpenCheckIn(bk.id)}
                              className="text-[13.5px] font-medium text-[#0077a8] hover:underline"
                            >
                              Check In
                            </button>
                          )}
                          {sr && (
                            <button
                              type="button"
                              onClick={() => onOpenServiceRecord(sr.id)}
                              className="text-[13.5px] font-medium text-slate-700 hover:underline"
                            >
                              Service Record
                            </button>
                          )}
                          {allowed.includes('CANCELLED') && (
                            <button
                              type="button"
                              onClick={() => onTransitionStatus(bk.id, 'CANCELLED')}
                              className="text-[13.5px] font-medium text-red-700 hover:underline"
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
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800 space-y-2">
              <p>{formError}</p>
              {suggestedDate && (
                <button
                  type="button"
                  onClick={() => {
                    setStartDate(suggestedDate);
                    setFormError(null);
                    setSuggestedDate(undefined);
                  }}
                  className="text-[13.5px] font-medium text-[#0077a8] underline"
                >
                  Use suggested start date: {suggestedDate}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Customer</span>
              <select
                value={effectiveCustomerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  setVehicleId('');
                }}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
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
              <span className="text-[13.5px] font-medium text-slate-700">Registered Ford Vehicle</span>
              <select
                value={effectiveVehicleId}
                onChange={(e) => setVehicleId(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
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
              <span className="text-[13.5px] font-medium text-slate-700">Service Type</span>
              <select
                value={serviceType}
                onChange={(e) => {
                  const next = e.target.value as ServiceType;
                  setServiceType(next);
                  if (next === 'GENERAL') setDurationDays(1);
                }}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              >
                <option value="GENERAL">General Service (20/day)</option>
                <option value="REPAIR">Repair (5/day)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Start Date</span>
              <select
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
              >
                {windowDates.map((date) => {
                  const cap = getDailyCapacity(db, date);
                  const rem = serviceType === 'GENERAL' ? cap.generalRemaining : cap.repairRemaining;
                  return (
                    <option key={date} value={date}>
                      {date} ({rem === 0 ? 'Full' : `${rem} left`})
                    </option>
                  );
                })}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-slate-700">Duration (Days)</span>
              <select
                value={serviceType === 'GENERAL' ? 1 : durationDays}
                disabled={serviceType === 'GENERAL'}
                onChange={(e) => setDurationDays(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg disabled:bg-slate-50 disabled:text-slate-400"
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
            <span className="text-[13.5px] font-medium text-slate-700">Requested Service / Reported Concern</span>
            <textarea
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              rows={3}
              placeholder="e.g., 30,000 km oil & filter change, AC blowing warm air, front brake pulsation..."
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              required
            />
          </label>

          <div className="pt-2 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={() => onSetNewBookingOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] transition-colors"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Confirm Booking
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
