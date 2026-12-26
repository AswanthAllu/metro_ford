import { addDaysISO, createSeedDatabase, formatLocalDateISO } from '../data/seedData';
import {
  ALLOWED_BOOKING_TRANSITIONS,
  Booking,
  BookingSource,
  BookingStatus,
  ChatAction,
  ChatMessage,
  ChatSession,
  ChatSessionType,
  Customer,
  DailyCapacitySummary,
  DealerDatabase,
  GENERAL_CAPACITY_PER_DAY,
  Part,
  PartActionType,
  REPAIR_CAPACITY_PER_DAY,
  RepairCategoryId,
  ServicePartUsage,
  ServiceRecord,
  ServiceResult,
  ServiceTask,
  ServiceType,
  StockMovement,
  StockMovementType,
  TaskStatus,
  Technician,
  Vehicle,
  WarrantyCoverageState,
  WarrantyRecord,
} from '../types/dealer';

const STORAGE_KEY = 'metro_ford_service_db_v2';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizePhone(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function getBookingWindowDates(): string[] {
  const today = formatLocalDateISO(new Date());
  return [3, 4, 5, 6, 7].map((offset) => addDaysISO(today, offset));
}

export function loadDatabase(): DealerDatabase {
  try {
    // Clear legacy seeded storage key so old dummy data does not persist
    window.localStorage.removeItem('metro_ford_service_db_v1');
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const seed = createSeedDatabase();
      saveDatabase(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as DealerDatabase;
    if (!parsed || !Array.isArray(parsed.bookings) || !Array.isArray(parsed.customers)) {
      const seed = createSeedDatabase();
      saveDatabase(seed);
      return seed;
    }
    return parsed;
  } catch {
    return createSeedDatabase();
  }
}

export function saveDatabase(db: DealerDatabase): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota issues
  }
}

export function resetDatabase(): DealerDatabase {
  const seed = createSeedDatabase();
  saveDatabase(seed);
  return seed;
}

export function formatShortDate(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const today = formatLocalDateISO(new Date());
  const tomorrow = addDaysISO(today, 1);
  const label = dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (dateISO === today) return `Today · ${label}`;
  if (dateISO === tomorrow) return `Tomorrow · ${label}`;
  return label;
}

export function formatDateTimeLocal(iso: string): string {
  const dt = new Date(iso);
  return dt.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
  }).format(amount);
}

// ---------- F04: Live Daily Capacity ----------
export function getDailyCapacity(db: DealerDatabase, date: string): DailyCapacitySummary {
  const activeAllocations = db.bookingAllocations.filter((a) => {
    if (a.date !== date) return false;
    const booking = db.bookings.find((b) => b.id === a.bookingId);
    return booking && booking.status !== 'CANCELLED';
  });

  const generalReserved = activeAllocations.filter((a) => a.slotType === 'GENERAL').length;
  const repairReserved = activeAllocations.filter((a) => a.slotType === 'REPAIR').length;

  return {
    date,
    generalCapacity: GENERAL_CAPACITY_PER_DAY,
    generalReserved,
    generalRemaining: Math.max(0, GENERAL_CAPACITY_PER_DAY - generalReserved),
    repairCapacity: REPAIR_CAPACITY_PER_DAY,
    repairReserved,
    repairRemaining: Math.max(0, REPAIR_CAPACITY_PER_DAY - repairReserved),
  };
}

export function findNextAvailableStartDate(
  db: DealerDatabase,
  serviceType: ServiceType,
  durationDays: number,
  fromDate: string,
  excludeBookingId?: string,
): string | undefined {
  for (let offset = 1; offset <= 14; offset++) {
    const candidate = addDaysISO(fromDate, offset);
    const fits = checkRangeCapacity(db, candidate, durationDays, serviceType, excludeBookingId);
    if (fits.ok) return candidate;
  }
  return undefined;
}

function checkRangeCapacity(
  db: DealerDatabase,
  startDate: string,
  durationDays: number,
  serviceType: ServiceType,
  excludeBookingId?: string,
): { ok: boolean; blockedDate?: string } {
  const limit = serviceType === 'GENERAL' ? GENERAL_CAPACITY_PER_DAY : REPAIR_CAPACITY_PER_DAY;
  for (let i = 0; i < durationDays; i++) {
    const dt = addDaysISO(startDate, i);
    const reservedCount = db.bookingAllocations.filter((a) => {
      if (a.date !== dt || a.slotType !== serviceType) return false;
      if (excludeBookingId && a.bookingId === excludeBookingId) return false;
      const booking = db.bookings.find((b) => b.id === a.bookingId);
      return booking && booking.status !== 'CANCELLED';
    }).length;

    if (reservedCount >= limit) {
      return { ok: false, blockedDate: dt };
    }
  }
  return { ok: true };
}

// ---------- F01: Customer Management ----------
export function createCustomer(
  db: DealerDatabase,
  input: { fullName: string; phone: string; email: string; address: string },
): ServiceResult<{ db: DealerDatabase; customer: Customer }> {
  const fullName = input.fullName.trim();
  const phone = input.phone.trim();
  if (!fullName || !phone) {
    return { ok: false, error: 'Customer full name and phone number are required.' };
  }
  const normalized = normalizePhone(phone);
  if (normalized.length < 7) {
    return { ok: false, error: 'Enter a valid phone number (at least 7 digits).' };
  }
  const duplicate = db.customers.find((c) => normalizePhone(c.phone) === normalized);
  if (duplicate) {
    return {
      ok: false,
      error: `Duplicate phone detected: ${duplicate.fullName} is already registered with ${duplicate.phone}.`,
    };
  }

  const customer: Customer = {
    id: makeId('cust'),
    fullName,
    phone,
    email: input.email.trim(),
    address: input.address.trim(),
    createdAt: new Date().toISOString(),
  };

  return {
    ok: true,
    data: { db: { ...db, customers: [customer, ...db.customers] }, customer },
  };
}

// ---------- F02: Vehicle Registration ----------
export function createVehicle(
  db: DealerDatabase,
  input: {
    customerId: string;
    modelId: string;
    registrationNumber: string;
    vin: string;
    year: number;
    color: string;
    odometerKm: number;
  },
): ServiceResult<{ db: DealerDatabase; vehicle: Vehicle }> {
  const reg = input.registrationNumber.trim().toUpperCase();
  const vin = input.vin.trim().toUpperCase();

  if (!db.customers.some((c) => c.id === input.customerId)) {
    return { ok: false, error: 'Select a valid registered customer.' };
  }
  if (!db.vehicleModels.some((m) => m.id === input.modelId)) {
    return { ok: false, error: 'Select a supported Ford model.' };
  }
  if (!reg || !vin) {
    return { ok: false, error: 'Registration plate and VIN are required.' };
  }
  if (db.vehicles.some((v) => v.registrationNumber.toUpperCase() === reg)) {
    return { ok: false, error: `Registration plate ${reg} is already registered.` };
  }
  if (db.vehicles.some((v) => v.vin.toUpperCase() === vin)) {
    return { ok: false, error: `VIN ${vin} is already registered in the system.` };
  }

  const vehicle: Vehicle = {
    id: makeId('veh'),
    customerId: input.customerId,
    modelId: input.modelId,
    registrationNumber: reg,
    vin,
    year: input.year,
    color: input.color.trim() || 'Oxford White',
    odometerKm: Math.max(0, Number(input.odometerKm) || 0),
    createdAt: new Date().toISOString(),
  };

  return {
    ok: true,
    data: { db: { ...db, vehicles: [vehicle, ...db.vehicles] }, vehicle },
  };
}

// ---------- F03 / F04 / F05: Service Booking & Atomic Multi-day Allocation ----------
export function createBooking(
  db: DealerDatabase,
  input: {
    customerId: string;
    vehicleId: string;
    serviceType: ServiceType;
    startDate: string;
    durationDays: number;
    requestedServiceSummary: string;
    source: BookingSource;
  },
): ServiceResult<{ db: DealerDatabase; booking: Booking }> {
  const customer = db.customers.find((c) => c.id === input.customerId);
  if (!customer) return { ok: false, error: 'Customer record not found.' };

  const vehicle = db.vehicles.find((v) => v.id === input.vehicleId);
  if (!vehicle) return { ok: false, error: 'Vehicle record not found.' };

  if (vehicle.customerId !== customer.id) {
    return { ok: false, error: 'Selected vehicle does not belong to the chosen customer.' };
  }

  const durationDays =
    input.serviceType === 'GENERAL' ? 1 : Math.min(3, Math.max(1, Math.round(input.durationDays || 1)));

  const capCheck = checkRangeCapacity(db, input.startDate, durationDays, input.serviceType);
  if (!capCheck.ok && capCheck.blockedDate) {
    const suggested = findNextAvailableStartDate(db, input.serviceType, durationDays, input.startDate);
    const label = input.serviceType === 'GENERAL' ? 'General Service (20/day)' : 'Repair (5/day)';
    return {
      ok: false,
      suggestedStartDate: suggested,
      error: `${label} capacity is full on ${capCheck.blockedDate}. ${
        durationDays > 1 ? 'Atomic multi-day allocation rejected — no partial slots reserved.' : ''
      }${suggested ? ` Next available start date: ${suggested}.` : ''}`.trim(),
    };
  }

  const existingNumbers = db.bookings
    .map((b) => Number(b.bookingNumber.replace(/\D/g, '')))
    .filter((n) => !Number.isNaN(n));
  const nextNum = (existingNumbers.length > 0 ? Math.max(...existingNumbers) : 2655) + 1;

  const now = new Date().toISOString();
  const booking: Booking = {
    id: makeId('bk'),
    bookingNumber: `MFS-${nextNum}`,
    customerId: customer.id,
    vehicleId: vehicle.id,
    serviceType: input.serviceType,
    requestedServiceSummary: input.requestedServiceSummary.trim() || (input.serviceType === 'GENERAL' ? 'General service check-up' : 'Diagnostic & repair'),
    source: input.source,
    status: 'CONFIRMED',
    startDate: input.startDate,
    durationDays,
    createdAt: now,
    updatedAt: now,
  };

  const newAllocations = Array.from({ length: durationDays }, (_, i) => ({
    id: makeId('alloc'),
    bookingId: booking.id,
    date: addDaysISO(input.startDate, i),
    slotType: input.serviceType,
  }));

  return {
    ok: true,
    data: {
      db: {
        ...db,
        bookings: [booking, ...db.bookings],
        bookingAllocations: [...db.bookingAllocations, ...newAllocations],
      },
      booking,
    },
  };
}

// ---------- F06: Controlled Status Transitions ----------
export function transitionBookingStatus(
  db: DealerDatabase,
  bookingId: string,
  nextStatus: BookingStatus,
): ServiceResult<{ db: DealerDatabase; booking: Booking }> {
  const booking = db.bookings.find((b) => b.id === bookingId);
  if (!booking) return { ok: false, error: 'Booking not found.' };

  const allowed = ALLOWED_BOOKING_TRANSITIONS[booking.status];
  if (!allowed.includes(nextStatus)) {
    return {
      ok: false,
      error: `Invalid status transition from ${booking.status} to ${nextStatus}.`,
    };
  }

  const now = new Date().toISOString();
  const updatedBooking: Booking = { ...booking, status: nextStatus, updatedAt: now };

  const updatedBookings = db.bookings.map((b) => (b.id === bookingId ? updatedBooking : b));
  // Release capacity allocations on CANCELLED
  const updatedAllocations =
    nextStatus === 'CANCELLED'
      ? db.bookingAllocations.filter((a) => a.bookingId !== bookingId)
      : db.bookingAllocations;

  return {
    ok: true,
    data: {
      db: {
        ...db,
        bookings: updatedBookings,
        bookingAllocations: updatedAllocations,
      },
      booking: updatedBooking,
    },
  };
}

// ---------- F07: Vehicle Check-In ----------
export function checkInBooking(
  db: DealerDatabase,
  input: {
    bookingId: string;
    odometerKm: number;
    reportedConcern: string;
    initialNotes: string;
  },
): ServiceResult<{ db: DealerDatabase; serviceRecord: ServiceRecord }> {
  const booking = db.bookings.find((b) => b.id === input.bookingId);
  if (!booking) return { ok: false, error: 'Booking not found.' };
  if (booking.status !== 'CONFIRMED') {
    return { ok: false, error: `Only CONFIRMED bookings can be checked in (current: ${booking.status}).` };
  }
  const existing = db.serviceRecords.find((s) => s.bookingId === booking.id);
  if (existing) {
    return { ok: false, error: 'A service record already exists for this booking.' };
  }

  const now = new Date().toISOString();
  const updatedBookings = db.bookings.map((b) =>
    b.id === booking.id ? { ...b, status: 'CHECKED_IN' as BookingStatus, updatedAt: now } : b,
  );

  const odometer = Math.max(0, Math.round(input.odometerKm || 0));
  const updatedVehicles = db.vehicles.map((v) =>
    v.id === booking.vehicleId && odometer > v.odometerKm ? { ...v, odometerKm: odometer } : v,
  );

  const serviceRecord: ServiceRecord = {
    id: makeId('srv'),
    bookingId: booking.id,
    vehicleId: booking.vehicleId,
    customerId: booking.customerId,
    checkInAt: now,
    odometerKm: odometer,
    reportedConcern: input.reportedConcern.trim() || booking.requestedServiceSummary,
    initialNotes: input.initialNotes.trim(),
    status: 'CHECKED_IN',
    repairPlanStatus: 'NOT_REQUIRED',
    isServicePlus: false,
    proposedPartIds: [],
  };

  return {
    ok: true,
    data: {
      db: {
        ...db,
        bookings: updatedBookings,
        vehicles: updatedVehicles,
        serviceRecords: [serviceRecord, ...db.serviceRecords],
      },
      serviceRecord,
    },
  };
}

// ---------- F08: Record Inspection ----------
export function recordInspection(
  db: DealerDatabase,
  input: {
    serviceRecordId: string;
    issueDescription: string;
    inspectionNotes: string;
    repairCategoryId: RepairCategoryId;
    estimatedDays: number;
    recommendedPartIds: string[];
    recordedBy: string;
  },
): ServiceResult<{ db: DealerDatabase; serviceRecord: ServiceRecord }> {
  const sr = db.serviceRecords.find((s) => s.id === input.serviceRecordId);
  if (!sr) return { ok: false, error: 'Service record not found.' };
  if (sr.status === 'COMPLETED') {
    return { ok: false, error: 'Cannot modify inspection on a completed service record.' };
  }
  if (!input.issueDescription.trim()) {
    return { ok: false, error: 'Issue description is required.' };
  }

  const estimatedDays = Math.min(3, Math.max(1, Math.round(input.estimatedDays || 1)));
  const hasLowStockPart = input.recommendedPartIds.some((pid) => {
    const part = db.parts.find((p) => p.id === pid);
    return part && part.quantityAvailable <= part.reorderThreshold;
  });

  const inspection = {
    id: makeId('insp'),
    serviceRecordId: sr.id,
    issueDescription: input.issueDescription.trim(),
    inspectionNotes: input.inspectionNotes.trim(),
    repairCategoryId: input.repairCategoryId,
    estimatedDays,
    recommendedPartIds: input.recommendedPartIds,
    recordedAt: new Date().toISOString(),
    recordedBy: input.recordedBy,
  };

  const updatedRecord: ServiceRecord = {
    ...sr,
    inspection,
    proposedCategoryId: input.repairCategoryId,
    proposedDurationDays: estimatedDays,
    proposedPartIds: input.recommendedPartIds,
    isServicePlus: hasLowStockPart || estimatedDays > 1,
    repairPlanStatus: 'PENDING_APPROVAL',
  };

  return {
    ok: true,
    data: {
      db: {
        ...db,
        serviceRecords: db.serviceRecords.map((s) => (s.id === sr.id ? updatedRecord : s)),
      },
      serviceRecord: updatedRecord,
    },
  };
}

// ---------- F13: Honest Warranty Lookup ----------
export function lookupWarranty(
  db: DealerDatabase,
  vehicleId: string,
  categoryId?: RepairCategoryId | 'general_service',
): { state: WarrantyCoverageState; record?: WarrantyRecord; detail: string } {
  const today = formatLocalDateISO(new Date());
  const records = db.warranties.filter((w) => w.vehicleId === vehicleId);

  if (records.length === 0) {
    return {
      state: 'NOT_COVERED',
      detail: 'No warranty record on file for this vehicle.',
    };
  }

  // Prefer active matching record
  const activeRecords = records.filter((w) => w.startDate <= today && w.endDate >= today);
  if (activeRecords.length > 0) {
    const match = categoryId
      ? activeRecords.find((w) => w.coveredCategoryIds.includes(categoryId))
      : activeRecords[0];
    if (match) {
      return {
        state: 'ACTIVE',
        record: match,
        detail: `${match.coverageType} active through ${match.endDate}.`,
      };
    }
    return {
      state: 'NOT_COVERED',
      record: activeRecords[0],
      detail: `${activeRecords[0].coverageType} is active, but does not cover this repair category.`,
    };
  }

  const latest = [...records].sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  return {
    state: 'EXPIRED',
    record: latest,
    detail: `${latest.coverageType} expired on ${latest.endDate}.`,
  };
}

// ---------- F10: Service Manager Repair Plan Approval ----------
export function reviewRepairPlan(
  db: DealerDatabase,
  input: {
    serviceRecordId: string;
    decision: 'APPROVE' | 'REJECT';
    durationDays: number;
    partIds: string[];
    notes: string;
  },
): ServiceResult<{ db: DealerDatabase; serviceRecord: ServiceRecord }> {
  const sr = db.serviceRecords.find((s) => s.id === input.serviceRecordId);
  if (!sr) return { ok: false, error: 'Service record not found.' };
  const booking = db.bookings.find((b) => b.id === sr.bookingId);
  if (!booking) return { ok: false, error: 'Linked booking not found.' };

  const now = new Date().toISOString();

  if (input.decision === 'REJECT') {
    const updatedRecord: ServiceRecord = {
      ...sr,
      repairPlanStatus: 'REJECTED',
      managerApprovalNotes: input.notes.trim() || 'Repair plan rejected by Service Manager.',
      managerApprovedAt: now,
    };
    return {
      ok: true,
      data: {
        db: {
          ...db,
          serviceRecords: db.serviceRecords.map((s) => (s.id === sr.id ? updatedRecord : s)),
        },
        serviceRecord: updatedRecord,
      },
    };
  }

  const requestedDays = Math.min(3, Math.max(1, Math.round(input.durationDays || sr.proposedDurationDays || 1)));

  // If upgrading from GENERAL or increasing duration, validate atomic repair capacity
  if (booking.serviceType === 'GENERAL' || requestedDays !== booking.durationDays) {
    const check = checkRangeCapacity(db, booking.startDate, requestedDays, 'REPAIR', booking.id);
    if (!check.ok && check.blockedDate) {
      const suggested = findNextAvailableStartDate(db, 'REPAIR', requestedDays, booking.startDate, booking.id);
      return {
        ok: false,
        suggestedStartDate: suggested,
        error: `Cannot expand repair allocation: Repair capacity (5/day) is full on ${check.blockedDate}.${
          suggested ? ` Suggested alternative start: ${suggested}.` : ''
        }`,
      };
    }
  }

  const updatedBooking: Booking = {
    ...booking,
    serviceType: 'REPAIR',
    durationDays: requestedDays,
    updatedAt: now,
  };

  const remainingAllocations = db.bookingAllocations.filter((a) => a.bookingId !== booking.id);
  const newAllocations = Array.from({ length: requestedDays }, (_, i) => ({
    id: makeId('alloc'),
    bookingId: booking.id,
    date: addDaysISO(booking.startDate, i),
    slotType: 'REPAIR' as ServiceType,
  }));

  const updatedRecord: ServiceRecord = {
    ...sr,
    repairPlanStatus: 'APPROVED',
    proposedDurationDays: requestedDays,
    proposedPartIds: input.partIds,
    isServicePlus: requestedDays > 1 || sr.isServicePlus,
    managerApprovalNotes: input.notes.trim() || 'Approved for repair execution and technician assignment.',
    managerApprovedAt: now,
  };

  return {
    ok: true,
    data: {
      db: {
        ...db,
        bookings: db.bookings.map((b) => (b.id === booking.id ? updatedBooking : b)),
        bookingAllocations: [...remainingAllocations, ...newAllocations],
        serviceRecords: db.serviceRecords.map((s) => (s.id === sr.id ? updatedRecord : s)),
      },
      serviceRecord: updatedRecord,
    },
  };
}

// ---------- F14: Deterministic Technician Workload & Assignment ----------
export function getTechnicianActiveTaskCount(db: DealerDatabase, technicianId: string): number {
  return db.serviceTasks.filter((t) => t.technicianId === technicianId && t.status !== 'COMPLETED').length;
}

export function recommendTechnician(
  db: DealerDatabase,
  skillRequired: RepairCategoryId | 'general_service',
): Technician | undefined {
  const eligible = db.technicians
    .filter((t) => t.active && t.skillCategories.includes(skillRequired))
    .map((tech) => ({ tech, load: getTechnicianActiveTaskCount(db, tech.id) }))
    .sort((a, b) => a.load - b.load || a.tech.name.localeCompare(b.tech.name));
  return eligible[0]?.tech;
}

export function assignTechnicianTask(
  db: DealerDatabase,
  input: {
    serviceRecordId: string;
    technicianId?: string;
    title?: string;
  },
): ServiceResult<{ db: DealerDatabase; task: ServiceTask }> {
  const sr = db.serviceRecords.find((s) => s.id === input.serviceRecordId);
  if (!sr) return { ok: false, error: 'Service record not found.' };
  const booking = db.bookings.find((b) => b.id === sr.bookingId);
  if (!booking) return { ok: false, error: 'Linked booking not found.' };

  if (booking.serviceType === 'REPAIR' && sr.repairPlanStatus === 'PENDING_APPROVAL') {
    return { ok: false, error: 'Service Manager must approve the repair plan before assigning a technician.' };
  }
  if (sr.repairPlanStatus === 'REJECTED') {
    return { ok: false, error: 'Cannot assign technician to a rejected repair plan.' };
  }

  const skillRequired: RepairCategoryId | 'general_service' =
    sr.proposedCategoryId ?? sr.inspection?.repairCategoryId ?? 'general_service';

  const chosenTech = input.technicianId
    ? db.technicians.find((t) => t.id === input.technicianId)
    : recommendTechnician(db, skillRequired);

  if (!chosenTech || !chosenTech.active) {
    return { ok: false, error: 'Selected technician is inactive or not found.' };
  }
  if (!chosenTech.skillCategories.includes(skillRequired)) {
    return {
      ok: false,
      error: `${chosenTech.name} does not hold the required skill category (${skillRequired}).`,
    };
  }

  const now = new Date().toISOString();
  const categoryName =
    skillRequired === 'general_service'
      ? 'General Service'
      : db.repairCategories.find((c) => c.id === skillRequired)?.name ?? skillRequired;

  const task: ServiceTask = {
    id: makeId('task'),
    serviceRecordId: sr.id,
    technicianId: chosenTech.id,
    skillRequired,
    title: input.title?.trim() || `${categoryName} — ${sr.reportedConcern.slice(0, 60)}`,
    status: 'ASSIGNED',
    workNotes: '',
    assignedAt: now,
  };

  return {
    ok: true,
    data: {
      db: {
        ...db,
        serviceTasks: [task, ...db.serviceTasks],
      },
      task,
    },
  };
}

// ---------- F15: Technician Task Status & Work Notes ----------
export function updateTaskExecution(
  db: DealerDatabase,
  input: { taskId: string; status?: TaskStatus; workNotes: string },
): ServiceResult<{ db: DealerDatabase; task: ServiceTask }> {
  const task = db.serviceTasks.find((t) => t.id === input.taskId);
  if (!task) return { ok: false, error: 'Task not found.' };

  const nextStatus = input.status ?? task.status;
  const trimmedNotes = input.workNotes.trim();

  if (nextStatus === 'COMPLETED' && !trimmedNotes) {
    return {
      ok: false,
      error: 'Record work notes detailing service performed before marking this task completed.',
    };
  }

  const now = new Date().toISOString();
  const updatedTask: ServiceTask = {
    ...task,
    status: nextStatus,
    workNotes: input.workNotes,
    startedAt: nextStatus === 'IN_PROGRESS' && !task.startedAt ? now : task.startedAt,
    completedAt: nextStatus === 'COMPLETED' ? now : task.completedAt,
  };

  let updatedRecords = db.serviceRecords;
  let updatedBookings = db.bookings;
  const sr = db.serviceRecords.find((s) => s.id === task.serviceRecordId);
  if (sr && nextStatus === 'IN_PROGRESS' && sr.status === 'CHECKED_IN') {
    updatedRecords = db.serviceRecords.map((s) =>
      s.id === sr.id ? { ...s, status: 'IN_PROGRESS' as const } : s,
    );
    updatedBookings = db.bookings.map((b) =>
      b.id === sr.bookingId && b.status === 'CHECKED_IN'
        ? { ...b, status: 'IN_PROGRESS' as BookingStatus, updatedAt: now }
        : b,
    );
  }

  return {
    ok: true,
    data: {
      db: {
        ...db,
        serviceTasks: db.serviceTasks.map((t) => (t.id === task.id ? updatedTask : t)),
        serviceRecords: updatedRecords,
        bookings: updatedBookings,
      },
      task: updatedTask,
    },
  };
}

// ---------- F16: Parts Usage & Stock Deduction ----------
export function recordTaskPartUsage(
  db: DealerDatabase,
  input: {
    taskId: string;
    partId: string;
    actionType: PartActionType;
    quantity: number;
    notes: string;
  },
): ServiceResult<{ db: DealerDatabase; usage: ServicePartUsage; movement?: StockMovement }> {
  const task = db.serviceTasks.find((t) => t.id === input.taskId);
  if (!task) return { ok: false, error: 'Task not found.' };
  const sr = db.serviceRecords.find((s) => s.id === task.serviceRecordId);
  if (!sr) return { ok: false, error: 'Service record not found.' };
  const vehicle = db.vehicles.find((v) => v.id === sr.vehicleId);
  const part = db.parts.find((p) => p.id === input.partId);
  if (!part) return { ok: false, error: 'Part not found in catalogue.' };

  const quantity = Math.max(1, Math.round(input.quantity || 1));
  const compatibilityVerified = vehicle ? part.compatibleModelIds.includes(vehicle.modelId) : false;

  // ONLY REPLACED reduces stock!
  if (input.actionType === 'REPLACED' && part.quantityAvailable < quantity) {
    return {
      ok: false,
      error: `Insufficient stock for ${part.partNumber}: ${part.quantityAvailable} available, ${quantity} requested.`,
    };
  }

  const now = new Date().toISOString();
  const usage: ServicePartUsage = {
    id: makeId('sp'),
    taskId: task.id,
    serviceRecordId: sr.id,
    partId: part.id,
    actionType: input.actionType,
    quantity,
    compatibilityVerified,
    recordedAt: now,
    notes: input.notes.trim(),
  };

  let updatedParts = db.parts;
  let updatedMovements = db.stockMovements;
  let movement: StockMovement | undefined;

  if (input.actionType === 'REPLACED') {
    const newQty = part.quantityAvailable - quantity;
    updatedParts = db.parts.map((p) => (p.id === part.id ? { ...p, quantityAvailable: newQty } : p));
    movement = {
      id: makeId('sm'),
      partId: part.id,
      movementType: 'SERVICE_DEDUCTION',
      quantityDelta: -quantity,
      balanceAfter: newQty,
      referenceId: sr.id,
      reason: `Replaced during task (${vehicle?.registrationNumber ?? sr.vehicleId})`,
      actorRole: 'Technician',
      createdAt: now,
    };
    updatedMovements = [movement, ...db.stockMovements];
  }

  return {
    ok: true,
    data: {
      db: {
        ...db,
        parts: updatedParts,
        serviceParts: [usage, ...db.serviceParts],
        stockMovements: updatedMovements,
      },
      usage,
      movement,
    },
  };
}

// ---------- F17: Complete Service Record ----------
export function completeServiceRecord(
  db: DealerDatabase,
  serviceRecordId: string,
  workSummary: string,
): ServiceResult<{ db: DealerDatabase; serviceRecord: ServiceRecord }> {
  const sr = db.serviceRecords.find((s) => s.id === serviceRecordId);
  if (!sr) return { ok: false, error: 'Service record not found.' };

  const tasks = db.serviceTasks.filter((t) => t.serviceRecordId === sr.id);
  const openTasks = tasks.filter((t) => t.status !== 'COMPLETED');
  if (openTasks.length > 0) {
    return {
      ok: false,
      error: `Complete all ${openTasks.length} open technician task(s) before closing this service record.`,
    };
  }

  const now = new Date().toISOString();
  const updatedRecord: ServiceRecord = {
    ...sr,
    status: 'COMPLETED',
    completedAt: now,
    workSummary: workSummary.trim() || tasks.map((t) => t.workNotes).filter(Boolean).join(' ') || 'Service completed.',
  };

  const updatedBookings = db.bookings.map((b) =>
    b.id === sr.bookingId ? { ...b, status: 'COMPLETED' as BookingStatus, updatedAt: now } : b,
  );

  return {
    ok: true,
    data: {
      db: {
        ...db,
        serviceRecords: db.serviceRecords.map((s) => (s.id === sr.id ? updatedRecord : s)),
        bookings: updatedBookings,
      },
      serviceRecord: updatedRecord,
    },
  };
}

// ---------- F12: Stock Receipt & Adjustment ----------
export function adjustPartStock(
  db: DealerDatabase,
  input: {
    partId: string;
    movementType: Exclude<StockMovementType, 'SERVICE_DEDUCTION'>;
    quantityDelta: number;
    reason: string;
    actorRole: string;
  },
): ServiceResult<{ db: DealerDatabase; movement: StockMovement }> {
  const part = db.parts.find((p) => p.id === input.partId);
  if (!part) return { ok: false, error: 'Part not found.' };

  const delta = Math.round(input.quantityDelta);
  if (delta === 0) return { ok: false, error: 'Quantity change must be non-zero.' };
  const newBalance = part.quantityAvailable + delta;
  if (newBalance < 0) {
    return { ok: false, error: `Adjustment would cause negative stock (current: ${part.quantityAvailable}).` };
  }

  const movement: StockMovement = {
    id: makeId('sm'),
    partId: part.id,
    movementType: input.movementType,
    quantityDelta: delta,
    balanceAfter: newBalance,
    reason: input.reason.trim() || (input.movementType === 'RECEIPT' ? 'Stock receipt' : 'Manual inventory adjustment'),
    actorRole: input.actorRole,
    createdAt: new Date().toISOString(),
  };

  return {
    ok: true,
    data: {
      db: {
        ...db,
        parts: db.parts.map((p) => (p.id === part.id ? { ...p, quantityAvailable: newBalance } : p)),
        stockMovements: [movement, ...db.stockMovements],
      },
      movement,
    },
  };
}

export function createPart(
  db: DealerDatabase,
  input: {
    partNumber: string;
    name: string;
    category: RepairCategoryId | 'general_service';
    compatibleModelIds: string[];
    quantityAvailable: number;
    reorderThreshold: number;
    unitPrice: number;
    actorRole: string;
  },
): ServiceResult<{ db: DealerDatabase; part: Part }> {
  const partNumber = input.partNumber.trim().toUpperCase();
  const name = input.name.trim();
  if (!partNumber || !name) {
    return { ok: false, error: 'Part number and name are required.' };
  }
  if (db.parts.some((p) => p.partNumber.toUpperCase() === partNumber)) {
    return { ok: false, error: `Part number ${partNumber} already exists.` };
  }
  const qty = Math.max(0, Math.round(input.quantityAvailable || 0));
  const part: Part = {
    id: makeId('part'),
    partNumber,
    name,
    category: input.category,
    compatibleModelIds: input.compatibleModelIds,
    quantityAvailable: qty,
    reorderThreshold: Math.max(0, Math.round(input.reorderThreshold || 0)),
    unitPrice: Math.max(0, Number(input.unitPrice) || 0),
  };

  const movements =
    qty > 0
      ? [
          {
            id: makeId('sm'),
            partId: part.id,
            movementType: 'RECEIPT' as const,
            quantityDelta: qty,
            balanceAfter: qty,
            reason: 'Initial opening stock',
            actorRole: input.actorRole,
            createdAt: new Date().toISOString(),
          },
          ...db.stockMovements,
        ]
      : db.stockMovements;

  return {
    ok: true,
    data: {
      db: {
        ...db,
        parts: [part, ...db.parts],
        stockMovements: movements,
      },
      part,
    },
  };
}

// ---------- F20: Persistent AI Chat Sessions ----------
export function createChatSession(
  db: DealerDatabase,
  input: { title: string; sessionType: ChatSessionType; relatedServiceRecordId?: string },
): { db: DealerDatabase; session: ChatSession } {
  const now = new Date().toISOString();
  const session: ChatSession = {
    id: makeId('chat'),
    title: input.title.trim() || (input.sessionType === 'BOOKING' ? 'New Booking Chat' : 'Service Advisory Chat'),
    sessionType: input.sessionType,
    relatedServiceRecordId: input.relatedServiceRecordId,
    createdAt: now,
    updatedAt: now,
  };
  return {
    db: { ...db, chatSessions: [session, ...db.chatSessions] },
    session,
  };
}

export function deleteChatSession(db: DealerDatabase, sessionId: string): DealerDatabase {
  return {
    ...db,
    chatSessions: db.chatSessions.filter((s) => s.id !== sessionId),
    chatMessages: db.chatMessages.filter((m) => m.sessionId !== sessionId),
  };
}

export function appendChatMessage(
  db: DealerDatabase,
  message: Omit<ChatMessage, 'id' | 'createdAt'>,
): { db: DealerDatabase; message: ChatMessage } {
  const now = new Date().toISOString();
  const fullMessage: ChatMessage = {
    ...message,
    id: makeId('msg'),
    createdAt: now,
  };
  return {
    db: {
      ...db,
      chatMessages: [...db.chatMessages, fullMessage],
      chatSessions: db.chatSessions.map((s) =>
        s.id === message.sessionId ? { ...s, updatedAt: now } : s,
      ),
    },
    message: fullMessage,
  };
}

export function updateChatMessageAction(
  db: DealerDatabase,
  messageId: string,
  actionUpdate: Partial<ChatAction>,
): DealerDatabase {
  return {
    ...db,
    chatMessages: db.chatMessages.map((m) =>
      m.id === messageId && m.action
        ? {
            ...m,
            action: {
              ...m.action,
              ...actionUpdate,
              resolvedAt: new Date().toISOString(),
            },
          }
        : m,
    ),
  };
}

// ---------- Build Grounded Context Snapshot for Server-Side Gemini ----------
export function buildAIContextSnapshot(
  db: DealerDatabase,
  chatType: ChatSessionType,
  relatedServiceRecordId?: string,
) {
  const windowDates = getBookingWindowDates();
  const availability = windowDates.map((date) => getDailyCapacity(db, date));

  if (chatType === 'BOOKING') {
    const customersWithVehicles = db.customers.slice(0, 30).map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      vehicles: db.vehicles
        .filter((v) => v.customerId === c.id)
        .map((v) => ({
          id: v.id,
          modelId: v.modelId,
          modelName: db.vehicleModels.find((m) => m.id === v.modelId)?.name ?? v.modelId,
          registrationNumber: v.registrationNumber,
          year: v.year,
        })),
    }));

    return {
      today: windowDates[0],
      availability,
      supportedModels: db.vehicleModels.map((m) => ({ id: m.id, name: m.name })),
      customers: customersWithVehicles,
    };
  }

  const activeSr = relatedServiceRecordId
    ? db.serviceRecords.find((s) => s.id === relatedServiceRecordId)
    : undefined;

  const activeVehicle = activeSr ? db.vehicles.find((v) => v.id === activeSr.vehicleId) : undefined;
  const activeWarranty = activeVehicle
    ? lookupWarranty(db, activeVehicle.id, activeSr?.proposedCategoryId)
    : undefined;

  return {
    today: windowDates[0],
    repairCategories: db.repairCategories,
    availability,
    partsCatalog: db.parts.map((p) => ({
      id: p.id,
      partNumber: p.partNumber,
      name: p.name,
      category: p.category,
      compatibleModelIds: p.compatibleModelIds,
      quantityAvailable: p.quantityAvailable,
      reorderThreshold: p.reorderThreshold,
      lowStock: p.quantityAvailable <= p.reorderThreshold,
    })),
    activeServiceRecord: activeSr
      ? {
          id: activeSr.id,
          bookingId: activeSr.bookingId,
          reportedConcern: activeSr.reportedConcern,
          initialNotes: activeSr.initialNotes,
          inspection: activeSr.inspection,
          vehicle: activeVehicle
            ? {
                id: activeVehicle.id,
                modelId: activeVehicle.modelId,
                modelName: db.vehicleModels.find((m) => m.id === activeVehicle.modelId)?.name,
                registrationNumber: activeVehicle.registrationNumber,
                year: activeVehicle.year,
                odometerKm: activeVehicle.odometerKm,
              }
            : null,
          warrantyLookup: activeWarranty,
        }
      : null,
  };
}
