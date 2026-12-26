import { DealerDatabase, RepairCategory } from '../types/dealer';
import { apiRequest } from './apiClient';

const DEFAULT_REPAIR_CATEGORIES: RepairCategory[] = [
  { id: 'engine_mechanical', name: 'Engine & Mechanical', description: 'Powertrain, belts, mounts, and mechanical diagnostics' },
  { id: 'brakes', name: 'Brakes & Hydraulics', description: 'Brake pads, rotors, calipers, and ABS hydraulics' },
  { id: 'electrical', name: 'Electrical & Battery', description: 'Alternator, starter, 12V battery, and wiring' },
  { id: 'ac_cooling', name: 'AC & Cooling', description: 'Compressor, condenser, refrigerant, and radiator' },
  { id: 'suspension_steering', name: 'Suspension & Steering', description: 'Struts, control arms, alignment, and steering rack' },
];

export interface BackendServiceType {
  id: string;
  name: string;
  category: 'SERVICE' | 'REPAIR' | 'BOTH';
  estimated_duration?: number;
  base_price?: number;
}

export interface BackendStaffChatMessage {
  id: string;
  channel: string;
  sender_user_id: string;
  sender_name: string;
  sender_role: string;
  message_text: string;
  created_at: string;
}

export interface BackendChecklistItem {
  id: string;
  service_order_id: string;
  item_key: string;
  label: string;
  status: 'PENDING' | 'COMPLETED' | 'NOT_APPLICABLE';
  na_reason?: string | null;
}

export interface BackendProposal {
  id: string;
  service_order_id: string;
  revision_no: number;
  items: Array<{ description?: string; category?: string; estimated_cost?: number; suggested_part_ids?: string[] }>;
  estimated_total: number;
  estimated_days: number | null;
  suggested_parts: string[];
  manager_status: string;
  customer_status: string;
}

export interface BackendPartsRequest {
  id: string;
  part_id: string;
  part_number: string;
  part_name: string;
  service_order_id: string;
  task_id: string | null;
  quantity: number;
  status: string;
  created_at: string;
}

export async function fetchDealerWorkspace(): Promise<{
  db: DealerDatabase;
  serviceTypes: BackendServiceType[];
  staffChatMessages: BackendStaffChatMessage[];
  checklists: BackendChecklistItem[];
  proposals: BackendProposal[];
  partsRequests: BackendPartsRequest[];
}> {
  const res = await apiRequest<Record<string, unknown>>('/api/dealer/workspace');
  if (!res.ok || !res.data) throw new Error(res.error ?? 'Unable to load the workspace.');
  const d = res.data as Record<string, unknown[]>;

  const inspectionsBySr = new Map<string, Record<string, unknown>>();
  for (const insp of (d.inspections ?? []) as Record<string, unknown>[]) {
    inspectionsBySr.set(String(insp.service_record_id), insp);
  }

  const db: DealerDatabase = {
    vehicleModels: ((d.vehicleModels ?? []) as Record<string, unknown>[]).map((m) => ({
      id: String(m.id),
      name: String(m.name),
      yearRange: String(m.year_range ?? '2021–2026'),
      bodyStyle: String(m.body_style ?? 'Ford'),
      engineOptions: String(m.engine_options ?? ''),
    })),
    repairCategories: DEFAULT_REPAIR_CATEGORIES,
    customers: ((d.customers ?? []) as Record<string, unknown>[]).map((c) => ({
      id: String(c.id),
      fullName: String(c.full_name),
      phone: String(c.phone ?? ''),
      email: String(c.email ?? ''),
      address: String(c.address ?? ''),
      createdAt: String(c.created_at ?? ''),
    })),
    vehicles: ((d.vehicles ?? []) as Record<string, unknown>[]).map((v) => ({
      id: String(v.id),
      customerId: String(v.customer_id),
      modelId: String(v.model_id),
      registrationNumber: String(v.registration_number),
      vin: String(v.vin ?? ''),
      year: Number(v.year ?? 2024),
      color: String(v.color ?? 'Oxford White'),
      odometerKm: Number(v.odometer_km ?? 0),
      createdAt: String(v.created_at ?? ''),
    })),
    technicians: ((d.technicians ?? []) as Record<string, unknown>[]).map((t) => ({
      id: String(t.id),
      name: String(t.name),
      roleGroup: String(t.role_group) === 'REPAIR' ? 'REPAIR' : 'GENERAL',
      skillCategories: Array.isArray(t.skills)
        ? (t.skills as DealerDatabase['technicians'][number]['skillCategories'])
        : [],
      active: t.status === 'ACTIVE',
      bayNumber: String(t.bay_number ?? 'Bay 01'),
    })),
    parts: ((d.parts ?? []) as Record<string, unknown>[]).map((p) => ({
      id: String(p.id),
      partNumber: String(p.part_number),
      name: String(p.name),
      description: p.description ? String(p.description) : undefined,
      category: String(p.category ?? 'engine_mechanical') as DealerDatabase['parts'][number]['category'],
      compatibleModelIds: Array.isArray(p.compatible_models)
        ? (p.compatible_models as string[])
        : [],
      quantityAvailable: Number(p.quantity_available ?? 0),
      onHandQty: Number(p.on_hand_qty ?? p.quantity_available ?? 0),
      reservedQty: Number(p.reserved_qty ?? 0),
      consumedQty: Number(p.consumed_qty ?? 0),
      reorderThreshold: Number(p.reorder_threshold ?? 5),
      unitPrice: Number(p.unit_price ?? 0),
      isActive: p.is_active === undefined ? true : Boolean(p.is_active),
    })),
    bookings: ((d.bookings ?? []) as Record<string, unknown>[]).map((b) => ({
      id: String(b.id),
      bookingNumber: String(b.booking_number),
      customerId: String(b.customer_id),
      vehicleId: String(b.vehicle_id),
      serviceType: b.service_type === 'REPAIR' || b.service_type === 'BOTH' ? 'REPAIR' : 'GENERAL',
      requestedServiceSummary: String(b.requested_service_summary ?? ''),
      source: b.source === 'AI_ASSISTANT' ? 'AI_ASSISTANT' : 'STAFF',
      status: String(b.status) as DealerDatabase['bookings'][number]['status'],
      startDate: String(b.start_date),
      durationDays: Number(b.duration_days ?? 1),
      isServicePlus: b.service_type === 'BOTH',
      repairStartDate: b.service_type === 'BOTH'
        ? ((d.bookingAllocations ?? []) as Record<string, unknown>[])
          .filter((allocation) => allocation.booking_id === b.id && allocation.service_type === 'REPAIR')
          .map((allocation) => String(allocation.date)).sort()[0]
        : undefined,
      createdAt: String(b.created_at ?? ''),
      updatedAt: String(b.updated_at ?? ''),
    })),
    bookingAllocations: ((d.bookingAllocations ?? []) as Record<string, unknown>[]).map((a) => ({
      id: String(a.id),
      bookingId: String(a.booking_id),
      date: String(a.date),
      slotType: a.service_type === 'REPAIR' ? 'REPAIR' : 'GENERAL',
    })),
    warranties: [],
    serviceRecords: ((d.serviceRecords ?? []) as Record<string, unknown>[]).map((sr) => {
      const insp = inspectionsBySr.get(String(sr.id));
      return {
        id: String(sr.id),
        bookingId: String(sr.booking_id),
        customerId: String(sr.customer_id),
        vehicleId: String(sr.vehicle_id),
        checkInAt: String(sr.checked_in_at),
        odometerKm: Number(sr.odometer_at_check_in ?? 0),
        reportedConcern: String(sr.reported_concern ?? ''),
        initialNotes: String(sr.initial_notes ?? ''),
        status: String(sr.status) as 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED',
        repairPlanStatus: String(sr.repair_plan_status ?? 'NOT_REQUIRED') as DealerDatabase['serviceRecords'][number]['repairPlanStatus'],
        isServicePlus: ((d.bookings ?? []) as Record<string, unknown>[])
          .some((booking) => booking.id === sr.booking_id && booking.service_type === 'BOTH'),
        proposedPartIds: [],
        workSummary: sr.work_summary ? String(sr.work_summary) : undefined,
        completedAt: sr.completed_at ? String(sr.completed_at) : undefined,
        inspection: insp
          ? {
              id: String(insp.id),
              serviceRecordId: String(sr.id),
              issueDescription: String(insp.findings ?? ''),
              inspectionNotes: String(insp.observations ?? ''),
              repairCategoryId: String(insp.repair_category_id ?? 'engine_mechanical') as DealerDatabase['repairCategories'][number]['id'],
              estimatedDays: Number(insp.estimated_days ?? 1),
              recommendedPartIds: Array.isArray(insp.recommended_part_ids)
                ? (insp.recommended_part_ids as string[])
                : [],
              recordedBy: String(insp.technician_user_id ?? 'Technician'),
              recordedAt: String(insp.recorded_at ?? ''),
            }
          : undefined,
      };
    }),
    serviceTasks: ((d.serviceTasks ?? []) as Record<string, unknown>[]).map((t) => ({
      id: String(t.id),
      taskCode: t.task_code ? String(t.task_code) : undefined,
      serviceRecordId: String(t.service_record_id),
      technicianId: String(t.technician_id ?? ''),
      title: String(t.title),
      skillRequired: String(t.category ?? 'general_service') as DealerDatabase['serviceTasks'][number]['skillRequired'],
      status: String(t.status) as DealerDatabase['serviceTasks'][number]['status'],
      workNotes: String(t.notes ?? ''),
      rejectionReason: t.rejection_reason ? String(t.rejection_reason) : undefined,
      assignedAt: String(t.assigned_at ?? ''),
      completedAt: t.completed_at ? String(t.completed_at) : undefined,
    })),
    serviceParts: [],
    partsReservations: ((d.partsReservations ?? []) as Record<string, unknown>[]).map((r) => ({
      id: String(r.id),
      serviceOrderId: String(r.service_order_id),
      partId: String(r.part_id),
      quantity: Number(r.quantity ?? 1),
      status: String(r.status ?? 'RESERVED'),
    })),
    stockMovements: ((d.stockMovements ?? []) as Record<string, unknown>[]).map((m) => ({
      id: String(m.id),
      partId: String(m.part_id),
      movementType: String(m.type ?? 'ADJUSTMENT') as DealerDatabase['stockMovements'][number]['movementType'],
      quantityDelta: Number(m.quantity_delta ?? 0),
      balanceAfter: 0,
      reason: String(m.reason ?? ''),
      actorRole: 'STAFF',
      createdAt: String(m.created_at ?? ''),
    })),
    chatSessions: [],
    chatMessages: [],
  };

  return {
    db,
    serviceTypes: ((d.serviceTypes ?? []) as unknown) as BackendServiceType[],
    staffChatMessages: ((d.staffChatMessages ?? []) as unknown) as BackendStaffChatMessage[],
    checklists: ((d.checklists ?? []) as unknown) as BackendChecklistItem[],
    proposals: ((d.proposals ?? []) as unknown) as BackendProposal[],
    partsRequests: ((d.partsRequests ?? []) as unknown) as BackendPartsRequest[],
  };
}
