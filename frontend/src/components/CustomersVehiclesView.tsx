import React, { useMemo, useState } from 'react';
import { Car, Plus, Search, UserPlus } from 'lucide-react';
import { DealerDatabase, STATUS_LABELS, UserRole } from '../types/dealer';
import { formatDateTimeLocal, lookupWarranty } from '../services/dealerStore';
import { Modal } from './ui/Modal';
import { bookingStatusTextClass, warrantyStateLabel, warrantyStateTextClass } from './ui/statusStyles';

interface CustomersVehiclesViewProps {
  db: DealerDatabase;
  role?: UserRole;
  addCustomerOpen: boolean;
  onSetAddCustomerOpen: (open: boolean) => void;
  onCreateCustomer: (input: { fullName: string; phone: string; email: string; address: string }) => Promise<{
    ok: boolean;
    error?: string;
    customerId?: string;
  }>;
  onUpdateCustomer?: (
    customerId: string,
    input: { fullName: string; phone: string; email: string; address: string },
  ) => Promise<{ ok: boolean; error?: string }>;
  onCreateVehicle: (input: {
    customerId: string;
    modelId: string;
    registrationNumber: string;
    vin: string;
    year: number;
    color: string;
    odometerKm: number;
  }) => Promise<{ ok: boolean; error?: string; vehicleId?: string }>;
  onUpdateVehicle?: (
    vehicleId: string,
    input: {
      modelId: string;
      registrationNumber: string;
      vin: string;
      year: number;
      color: string;
      odometerKm: number;
    },
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function CustomersVehiclesView({
  db,
  role = 'SERVICE_DESK',
  addCustomerOpen,
  onSetAddCustomerOpen,
  onCreateCustomer,
  onUpdateCustomer,
  onCreateVehicle,
  onUpdateVehicle,
}: CustomersVehiclesViewProps) {
  const [search, setSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(db.customers[0]?.id ?? '');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [addVehicleOpen, setAddVehicleOpen] = useState(false);

  // Add Customer form
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [custError, setCustError] = useState<string | null>(null);
  const [savingCustomer, setSavingCustomer] = useState(false);

  // Add Vehicle form
  const [vehModelId, setVehModelId] = useState(db.vehicleModels[0]?.id ?? 'f150');
  const [vehReg, setVehReg] = useState('');
  const [vehVin, setVehVin] = useState('');
  const [vehYear, setVehYear] = useState(2024);
  const [vehColor, setVehColor] = useState('Oxford White');
  const [vehOdo, setVehOdo] = useState(12000);
  const [vehError, setVehError] = useState<string | null>(null);
  const [savingVehicle, setSavingVehicle] = useState(false);

  // Edit Customer & Edit Vehicle modals
  const [editCustomerOpen, setEditCustomerOpen] = useState(false);
  const [editCustName, setEditCustName] = useState('');
  const [editCustPhone, setEditCustPhone] = useState('');
  const [editCustEmail, setEditCustEmail] = useState('');
  const [editCustAddress, setEditCustAddress] = useState('');
  const [editCustError, setEditCustError] = useState<string | null>(null);
  const [savingEditCust, setSavingEditCust] = useState(false);

  const [editVehicleOpen, setEditVehicleOpen] = useState(false);
  const [editVehModelId, setEditVehModelId] = useState('');
  const [editVehReg, setEditVehReg] = useState('');
  const [editVehVin, setEditVehVin] = useState('');
  const [editVehYear, setEditVehYear] = useState(2024);
  const [editVehColor, setEditVehColor] = useState('');
  const [editVehOdo, setEditVehOdo] = useState(0);
  const [editVehError, setEditVehError] = useState<string | null>(null);
  const [savingEditVeh, setSavingEditVeh] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return db.customers;
    return db.customers.filter((c) => {
      const custVehicles = db.vehicles.filter((v) => v.customerId === c.id);
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        custVehicles.some(
          (v) =>
            v.registrationNumber.toLowerCase().includes(q) ||
            v.vin.toLowerCase().includes(q),
        )
      );
    });
  }, [db.customers, db.vehicles, search]);

  const activeCustomer =
    db.customers.find((c) => c.id === selectedCustomerId) ?? filteredCustomers[0] ?? db.customers[0];

  const customerVehicles = activeCustomer
    ? db.vehicles.filter((v) => v.customerId === activeCustomer.id)
    : [];

  const activeVehicle =
    (selectedVehicleId ? customerVehicles.find((v) => v.id === selectedVehicleId) : undefined) ??
    customerVehicles[0];

  const handleCustomerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCustomer) return;
    setCustError(null);
    setSavingCustomer(true);
    const res = await onCreateCustomer({
      fullName: custName,
      phone: custPhone,
      email: custEmail,
      address: custAddress,
    });
    setSavingCustomer(false);
    if (!res.ok) {
      setCustError(res.error ?? 'Failed to add customer.');
      return;
    }
    if (res.customerId) setSelectedCustomerId(res.customerId);
    setCustName('');
    setCustPhone('');
    setCustEmail('');
    setCustAddress('');
    onSetAddCustomerOpen(false);
  };

  const handleVehicleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCustomer || savingVehicle) return;
    setVehError(null);
    setSavingVehicle(true);
    const res = await onCreateVehicle({
      customerId: activeCustomer.id,
      modelId: vehModelId,
      registrationNumber: vehReg,
      vin: vehVin,
      year: vehYear,
      color: vehColor,
      odometerKm: vehOdo,
    });
    setSavingVehicle(false);
    if (!res.ok) {
      setVehError(res.error ?? 'Failed to register vehicle.');
      return;
    }
    if (res.vehicleId) setSelectedVehicleId(res.vehicleId);
    setVehReg('');
    setVehVin('');
    setAddVehicleOpen(false);
  };

  const warranty = activeVehicle ? lookupWarranty(db, activeVehicle.id) : undefined;
  const vehicleBookings = activeVehicle
    ? db.bookings.filter((b) => b.vehicleId === activeVehicle.id)
    : [];
  const vehicleHistory = activeVehicle
    ? db.serviceRecords
        .filter((s) => s.vehicleId === activeVehicle.id)
        .sort((a, b) => b.checkInAt.localeCompare(a.checkInAt))
    : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Directory Column */}
      <section className="lg:col-span-4 bg-white border border-[#b7b2b3]/60 rounded-xl overflow-hidden flex flex-col max-h-[340px] lg:max-h-[calc(100vh-196px)]">
        <div className="p-4 border-b border-[#b7b2b3]/60 space-y-3">
          {role === 'SERVICE_DESK' && <button type="button" onClick={() => onSetAddCustomerOpen(true)} className="rounded-md bg-[#0d416b] px-3 py-2 text-sm font-medium text-white">Add Customer</button>}
          <div className="relative">
            <Search className="w-4 h-4 text-[#8c8c8c] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, plate or VIN..."
              className="w-full pl-9 pr-3 py-2 text-[13.5px] bg-[#f5f6f7] border border-[#b7b2b3]/60 rounded-lg focus:bg-white"
            />
          </div>
          <p className="text-[12.5px] text-[#8c8c8c] font-mono tabular-nums">
            Showing {filteredCustomers.length} of {db.customers.length} customers
          </p>
        </div>

        <div className="overflow-y-auto divide-y divide-[#b7b2b3]/30">
          {filteredCustomers.length === 0 ? (
            <div className="p-6 text-center text-[13.5px] text-[#8c8c8c]">
              {db.customers.length === 0
                ? 'No customers registered yet.'
                : 'No customers match your search.'}
            </div>
          ) : (
            filteredCustomers.map((c) => {
              const vehCount = db.vehicles.filter((v) => v.customerId === c.id).length;
              const isSelected = activeCustomer?.id === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedCustomerId(c.id);
                    setSelectedVehicleId(null);
                  }}
                  className={`w-full text-left px-4 py-3 transition-colors ${
                    isSelected ? 'bg-[#00aae7]/10' : 'hover:bg-[#00aae7]/8'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-sm font-medium truncate ${isSelected ? 'text-[#0d416b]' : 'text-[#232527]'}`}>
                      {c.fullName}
                    </span>
                    <span className="text-[12.5px] font-mono tabular-nums text-[#8c8c8c] shrink-0">
                      {vehCount} veh
                    </span>
                  </div>
                  <p className="text-[13.5px] font-mono text-[#8c8c8c] mt-0.5">{c.phone}</p>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Right Customer & Vehicle Detail Column */}
      <section className="lg:col-span-8 space-y-6">
        {!activeCustomer ? (
          <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-8 sm:p-10 text-center space-y-3">
            <h2 className="text-base font-semibold text-[#232527]">No Customer Records Yet</h2>
            <p className="text-sm text-[#8c8c8c] max-w-md mx-auto">
              Register a customer to add their Ford vehicles, inspect warranty status, and track complete service history.
            </p>
            {role !== 'CUSTOMER' && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => onSetAddCustomerOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-md hover:bg-[#232527] transition-colors"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add First Customer
              </button>
            </div>
            )}
          </div>
        ) : (
          <>
            {/* Customer Summary */}
            <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-xl font-semibold text-[#232527]">{activeCustomer.fullName}</h2>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13.5px] text-[#232527]/80">
                    <span className="font-mono">{activeCustomer.phone}</span>
                    {activeCustomer.email && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeCustomer.email}</span>
                      </>
                    )}
                    {activeCustomer.address && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{activeCustomer.address}</span>
                      </>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {role !== 'CUSTOMER' && onUpdateCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditCustName(activeCustomer.fullName);
                        setEditCustPhone(activeCustomer.phone);
                        setEditCustEmail(activeCustomer.email ?? '');
                        setEditCustAddress(activeCustomer.address ?? '');
                        setEditCustError(null);
                        setEditCustomerOpen(true);
                      }}
                      className="px-3 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 hover:bg-[#00aae7]/8 rounded-lg transition-colors whitespace-nowrap shrink-0"
                    >
                      Edit Customer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAddVehicleOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-[#0d416b] bg-[#00aae7]/10 hover:bg-[#d2eef9] rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Register Vehicle
                  </button>
                </div>
              </div>

              {/* Vehicles Tabs */}
              <div className="mt-5 pt-4 border-t border-[#b7b2b3]/30">
                <p className="text-[13.5px] font-medium text-[#8c8c8c] mb-3">Registered Ford Vehicles</p>
                {customerVehicles.length === 0 ? (
                  <p className="text-[13.5px] text-[#8c8c8c]">No vehicles registered yet for this customer.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {customerVehicles.map((v) => {
                      const model = db.vehicleModels.find((m) => m.id === v.modelId);
                      const isActive = activeVehicle?.id === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setSelectedVehicleId(v.id)}
                          className={`inline-flex items-center gap-2 px-3.5 py-2 text-[13.5px] font-medium rounded-lg border transition-colors ${
                            isActive
                              ? 'bg-[#0d416b] text-white border-[#0d416b]'
                              : 'bg-white text-[#232527]/80 border-[#b7b2b3]/60 hover:border-slate-300'
                          }`}
                        >
                          <Car className="w-3.5 h-3.5" />
                          <span>{v.year} {model?.name}</span>
                          <span className="font-mono opacity-80">{v.registrationNumber}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {activeVehicle && (
              <>
                {/* Vehicle Specs & Honest Warranty Lookup (F02, F13) */}
                <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">Vehicle Profile</h3>
                      {role !== 'CUSTOMER' && onUpdateVehicle && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditVehModelId(activeVehicle.modelId);
                            setEditVehReg(activeVehicle.registrationNumber);
                            setEditVehVin(activeVehicle.vin ?? '');
                            setEditVehYear(activeVehicle.year);
                            setEditVehColor(activeVehicle.color ?? '');
                            setEditVehOdo(activeVehicle.odometerKm);
                            setEditVehError(null);
                            setEditVehicleOpen(true);
                          }}
                          className="text-xs font-medium text-[#0d416b] hover:underline"
                        >
                          Edit Vehicle
                        </button>
                      )}
                    </div>
                    <dl className="mt-3 space-y-2 text-[13.5px]">
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8c8c8c]">Model</dt>
                        <dd className="font-medium text-[#232527]">
                          {activeVehicle.year}{' '}
                          {db.vehicleModels.find((m) => m.id === activeVehicle.modelId)?.name}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8c8c8c]">Registration Plate</dt>
                        <dd className="font-mono text-[#232527]">{activeVehicle.registrationNumber}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8c8c8c]">VIN</dt>
                        <dd className="font-mono text-[#232527]">{activeVehicle.vin}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8c8c8c]">Color</dt>
                        <dd className="text-[#232527]">{activeVehicle.color}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-[#8c8c8c]">Last Odometer</dt>
                        <dd className="font-mono tabular-nums text-[#232527]">
                          {activeVehicle.odometerKm.toLocaleString()} km
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <div className="md:border-l md:border-[#b7b2b3]/30 md:pl-6">
                    <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">Warranty Lookup</h3>
                    {warranty && (
                      <div className="mt-3 space-y-2 text-[13.5px]">
                        <p className={warrantyStateTextClass(warranty.state)}>
                          {warrantyStateLabel(warranty.state)}
                        </p>
                        <p className="text-[#232527]/80 leading-relaxed">{warranty.detail}</p>
                        {warranty.record && (
                          <>
                            <p className="text-[#8c8c8c] font-mono">
                              Term: {warranty.record.startDate} to {warranty.record.endDate}
                            </p>
                            <p className="text-[#8c8c8c]">{warranty.record.terms}</p>
                            <p className="text-[#8c8c8c]">
                              Covered:{' '}
                              {warranty.record.coveredCategoryIds
                                .map((cid) => db.repairCategories.find((rc) => rc.id === cid)?.name ?? cid)
                                .join(', ')}
                            </p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Vehicle Service History & Previous Bookings (F18) */}
                <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 space-y-5">
                  <h3 className="font-display text-[15.5px] font-semibold text-[#232527] tracking-[-0.01em]">Service History & Bookings</h3>

                  {vehicleHistory.length === 0 && vehicleBookings.length === 0 ? (
                    <p className="text-[13.5px] text-[#8c8c8c]">No bookings or completed services recorded for this vehicle yet.</p>
                  ) : (
                    <div className="divide-y divide-[#b7b2b3]/30">
                      {vehicleHistory.map((sr) => {
                        const bk = db.bookings.find((b) => b.id === sr.bookingId);
                        const replaced = db.serviceParts.filter((sp) => sp.serviceRecordId === sr.id);
                        return (
                          <div key={sr.id} className="py-4 first:pt-0 space-y-1.5">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-medium text-[#232527]">{bk?.bookingNumber ?? sr.bookingId}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-[#8c8c8c]">{formatDateTimeLocal(sr.checkInAt)}</span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums text-[#8c8c8c]">{sr.odometerKm.toLocaleString()} km</span>
                              </div>
                              <span className={sr.status === 'COMPLETED' ? 'text-[#0d416b] font-medium' : 'text-[#0d416b] font-medium'}>
                                {sr.status.replace('_', ' ')}
                              </span>
                            </div>
                            <p className="text-sm font-medium text-[#232527]">{sr.reportedConcern}</p>
                            {sr.inspection && (
                              <p className="text-[13.5px] text-[#232527]/80">
                                Inspection ({db.repairCategories.find((c) => c.id === sr.inspection?.repairCategoryId)?.name}): {sr.inspection.issueDescription}
                              </p>
                            )}
                            {sr.workSummary && (
                              <p className="text-[13.5px] text-[#232527]/80">Work performed: {sr.workSummary}</p>
                            )}
                            {replaced.length > 0 && (
                              <p className="text-[13.5px] text-[#8c8c8c]">
                                Parts:{' '}
                                {replaced
                                  .map((sp) => {
                                    const p = db.parts.find((pt) => pt.id === sp.partId);
                                    return `${p?.partNumber ?? sp.partId} (${sp.actionType.toLowerCase()} ×${sp.quantity})`;
                                  })
                                  .join(', ')}
                              </p>
                            )}
                          </div>
                        );
                      })}

                      {vehicleBookings
                        .filter((b) => !vehicleHistory.some((sr) => sr.bookingId === b.id))
                        .map((bk) => (
                          <div key={bk.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-[13.5px]">
                            <div>
                              <span className="font-mono font-medium text-[#232527]">{bk.bookingNumber}</span>
                              <span className="mx-2 text-slate-300">·</span>
                              <span className="font-mono text-[#8c8c8c]">{bk.startDate}</span>
                              <span className="mx-2 text-slate-300">·</span>
                              <span className="text-[#232527]/80">{bk.requestedServiceSummary}</span>
                            </div>
                            <span className={bookingStatusTextClass(bk.status)}>{STATUS_LABELS[bk.status]}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </section>

      {/* Add Customer Modal (F01 duplicate phone check) */}
      <Modal
        open={addCustomerOpen}
        onClose={() => {
          setCustError(null);
          onSetAddCustomerOpen(false);
        }}
        title="Register Customer"
        subtitle="Phone number is checked to prevent duplicate customer profiles."
      >
        <form onSubmit={handleCustomerSubmit} className="space-y-4">
          {custError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">
              {custError}
            </div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Full Name</span>
            <input
              type="text"
              value={custName}
              onChange={(e) => setCustName(e.target.value)}
              placeholder="e.g., Alex Morgan"
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              required
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Phone Number</span>
              <input
                type="tel"
                value={custPhone}
                onChange={(e) => setCustPhone(e.target.value)}
                placeholder="555-0199"
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Email</span>
              <input
                type="email"
                value={custEmail}
                onChange={(e) => setCustEmail(e.target.value)}
                placeholder="alex@example.com"
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Address</span>
            <input
              type="text"
              value={custAddress}
              onChange={(e) => setCustAddress(e.target.value)}
              placeholder="Street, City"
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
            />
          </label>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => onSetAddCustomerOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg hover:bg-[#00aae7]/8"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingCustomer}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-lg hover:bg-[#232527]"
            >
              <UserPlus className="w-3.5 h-3.5" />
              Save Customer
            </button>
          </div>
        </form>
      </Modal>

      {/* Register Vehicle Modal (F02) */}
      <Modal
        open={addVehicleOpen}
        onClose={() => {
          setVehError(null);
          setAddVehicleOpen(false);
        }}
        title="Register Ford Vehicle"
        subtitle={activeCustomer ? `Linking to ${activeCustomer.fullName}` : undefined}
      >
        <form onSubmit={handleVehicleSubmit} className="space-y-4">
          {vehError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">
              {vehError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Ford Model</span>
              <select
                value={vehModelId}
                onChange={(e) => setVehModelId(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              >
                {db.vehicleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Model Year</span>
              <input
                type="number"
                min={2010}
                max={2027}
                value={vehYear}
                onChange={(e) => setVehYear(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
                required
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Registration Plate</span>
              <input
                type="text"
                value={vehReg}
                onChange={(e) => setVehReg(e.target.value)}
                placeholder="FRD-9901"
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono uppercase"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">VIN</span>
              <input
                type="text"
                value={vehVin}
                onChange={(e) => setVehVin(e.target.value)}
                placeholder="1FTFW1E89RFA99001"
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono uppercase"
                required
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Color</span>
              <input
                type="text"
                value={vehColor}
                onChange={(e) => setVehColor(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Odometer (km)</span>
              <input
                type="number"
                min={0}
                value={vehOdo}
                onChange={(e) => setVehOdo(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
          </div>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setAddVehicleOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg hover:bg-[#00aae7]/8"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingVehicle}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-lg hover:bg-[#232527]"
            >
              <Car className="w-3.5 h-3.5" />
              Save Vehicle
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Customer Modal */}
      <Modal
        open={editCustomerOpen}
        onClose={() => setEditCustomerOpen(false)}
        title="Edit Customer Details"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeCustomer || !onUpdateCustomer || savingEditCust) return;
            setEditCustError(null);
            setSavingEditCust(true);
            const res = await onUpdateCustomer(activeCustomer.id, {
              fullName: editCustName,
              phone: editCustPhone,
              email: editCustEmail,
              address: editCustAddress,
            });
            setSavingEditCust(false);
            if (!res.ok) {
              setEditCustError(res.error ?? 'Failed to update customer.');
              return;
            }
            setEditCustomerOpen(false);
          }}
          className="space-y-4"
        >
          {editCustError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">
              {editCustError}
            </div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Full Name</span>
            <input
              type="text"
              value={editCustName}
              onChange={(e) => setEditCustName(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              required
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Phone Number</span>
              <input
                type="tel"
                value={editCustPhone}
                onChange={(e) => setEditCustPhone(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Email</span>
              <input
                type="email"
                value={editCustEmail}
                onChange={(e) => setEditCustEmail(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-[#232527]/80">Address</span>
            <input
              type="text"
              value={editCustAddress}
              onChange={(e) => setEditCustAddress(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
            />
          </label>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditCustomerOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEditCust}
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-lg hover:bg-[#232527]"
            >
              Save Changes
            </button>
          </div>
        </form>
      </Modal>

      {/* Edit Vehicle Modal */}
      <Modal
        open={editVehicleOpen}
        onClose={() => setEditVehicleOpen(false)}
        title="Edit Vehicle Details"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!activeVehicle || !onUpdateVehicle || savingEditVeh) return;
            setEditVehError(null);
            setSavingEditVeh(true);
            const res = await onUpdateVehicle(activeVehicle.id, {
              modelId: editVehModelId,
              registrationNumber: editVehReg,
              vin: editVehVin,
              year: editVehYear,
              color: editVehColor,
              odometerKm: editVehOdo,
            });
            setSavingEditVeh(false);
            if (!res.ok) {
              setEditVehError(res.error ?? 'Failed to update vehicle.');
              return;
            }
            setEditVehicleOpen(false);
          }}
          className="space-y-4"
        >
          {editVehError && (
            <div className="p-3 bg-[#ef4048]/10 border border-[#ef4048]/40 rounded-lg text-[13.5px] text-[#ef4048]">
              {editVehError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Ford Model</span>
              <select
                value={editVehModelId}
                onChange={(e) => setEditVehModelId(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              >
                {db.vehicleModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Model Year</span>
              <input
                type="number"
                min={2010}
                max={2027}
                value={editVehYear}
                onChange={(e) => setEditVehYear(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
                required
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Registration Plate</span>
              <input
                type="text"
                value={editVehReg}
                onChange={(e) => setEditVehReg(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono uppercase"
                required
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">VIN</span>
              <input
                type="text"
                value={editVehVin}
                onChange={(e) => setEditVehVin(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono uppercase"
              />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Color</span>
              <input
                type="text"
                value={editVehColor}
                onChange={(e) => setEditVehColor(e.target.value)}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[13.5px] font-medium text-[#232527]/80">Odometer (km)</span>
              <input
                type="number"
                min={0}
                value={editVehOdo}
                onChange={(e) => setEditVehOdo(Number(e.target.value))}
                className="w-full px-3 py-2 text-[13.5px] bg-white border border-[#b7b2b3]/60 rounded-lg font-mono"
              />
            </label>
          </div>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setEditVehicleOpen(false)}
              className="px-4 py-2 text-[13.5px] font-medium text-[#232527]/80 bg-white border border-[#b7b2b3]/60 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingEditVeh}
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#0d416b] rounded-lg hover:bg-[#232527]"
            >
              Save Changes
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
