import { DealerDatabase, RepairCategory } from '../types/dealer';

const DEFAULT_REPAIR_CATEGORIES: RepairCategory[] = [
  { id: 'engine_mechanical', name: 'Engine & Mechanical', description: 'Powertrain, belts, mounts, and mechanical diagnostics' },
  { id: 'brakes', name: 'Brakes & Hydraulics', description: 'Brake pads, rotors, calipers, and ABS hydraulics' },
  { id: 'electrical', name: 'Electrical & Battery', description: 'Alternator, starter, 12V battery, and wiring' },
  { id: 'ac_cooling', name: 'AC & Cooling', description: 'Compressor, condenser, refrigerant, and radiator' },
  { id: 'suspension_steering', name: 'Suspension & Steering', description: 'Struts, control arms, alignment, and steering rack' },
];

export interface BackendNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export async function fetchDealerWorkspace(branchId?: string): Promise<{
  db: DealerDatabase;
  notifications: BackendNotification[];
} | null> {
  const url = branchId ? `/api/dealer/workspace?branchId=${encodeURIComponent(branchId)}` : '/api/dealer/workspace';
  const res = await fetch(url, { credentials: 'include' });
  if (!res.ok) return null;
  const json = await res.json();
  const d = json.data;

  const inspectionsBySr = new Map<string, Record<string, unknown>>();
  for (const insp of d.inspections ?? []) {
    inspectionsBySr.set(String(insp.service_record_id), insp);
  }

  const db: DealerDatabase = {
    vehicleModels: (d.vehicleModels ?? []).map((m: Record<string, unknown>) => ({
      id: String(m.id),
      name: String(m.name),
      yearRange: String(m.year_range),
      bodyStyle: String(m.body_style),
      engineOptions: String(m.engine_options),
    })),
    repairCategories: DEFAULT_REPAIR_CATEGORIES,
    customers: (d.customers ?? []).map((c: Record<string, unknown>) => ({
      id: String(c.id),
      fullName: String(c.full_name),
      phone: String(c.phone),
      email: String(c.email ?? ''),
      address: String(c.address ?? ''),
      createdAt: String(c.created_at),
    })),
    vehicles: (d.vehicles ?? []).map((v: Record<string, unknown>) => ({
      id: String(v.id),
      customerId: String(v.customer_id),
      modelId: String(v.model_id),
      registrationNumber: String(v.registration_number),
      vin: String(v.vin),
      year: Number(v.year),
      color: String(v.color),
      odometerKm: Number(v.odometer_km),
      createdAt: String(v.created_at),
    })),
    technicians: (d.technicians ?? []).map((t: Record<string, unknown>) => ({
      id: String(t.id),
      name: String(t.name),
      roleGroup: 'REPAIR',
      skillCategories: JSON.parse(String(t.skills_json || '[]')),
      active: t.status === 'ACTIVE',
      bayNumber: String(t.bay_number ?? 'Bay 01'),
    })),
    parts: (d.parts ?? []).map((p: Record<string, unknown>) => ({
      id: String(p.id),
      partNumber: String(p.part_number),
      name: String(p.name),
      category: String(p.category) as DealerDatabase['parts'][number]['category'],
      compatibleModelIds: JSON.parse(String(p.compatible_model_ids_json || '[]')),
      quantityAvailable: Number(p.quantity_available ?? 0),
      reorderThreshold: Number(p.reorder_threshold ?? 5),
      unitPrice: Number(p.unit_price ?? 0),
    })),
    bookings: (d.bookings ?? []).map((b: Record<string, unknown>) => ({
      id: String(b.id),
      bookingNumber: String(b.booking_number),
      customerId: String(b.customer_id),
      vehicleId: String(b.vehicle_id),
      serviceType: b.service_type as 'GENERAL' | 'REPAIR',
      requestedServiceSummary: String(b.requested_service_summary),
      source: b.source === 'AI_ASSISTANT' ? 'AI_ASSISTANT' : 'STAFF',
      status: String(b.status) as DealerDatabase['bookings'][number]['status'],
      startDate: String(b.start_date),
      durationDays: Number(b.duration_days),
      createdAt: String(b.created_at),
      updatedAt: String(b.updated_at),
    })),
    bookingAllocations: [],
    warranties: (d.warranties ?? []).map((w: Record<string, unknown>) => ({
      id: String(w.id),
      vehicleId: String(w.vehicle_id),
      coverageType: String(w.coverage_type),
      startDate: String(w.start_date),
      endDate: String(w.end_date),
      notes: String(w.notes ?? ''),
    })),
    serviceRecords: (d.serviceRecords ?? []).map((sr: Record<string, unknown>) => {
      const insp = inspectionsBySr.get(String(sr.id));
      return {
        id: String(sr.id),
        bookingId: String(sr.booking_id),
        customerId: String(sr.customer_id),
        vehicleId: String(sr.vehicle_id),
        checkInAt: String(sr.checked_in_at),
        odometerKm: Number(sr.odometer_at_check_in),
        reportedConcern: String(sr.reported_concern),
        initialNotes: String(sr.initial_notes ?? ''),
        status: String(sr.status) as 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED',
        repairPlanStatus: String(sr.repair_plan_status) as DealerDatabase['serviceRecords'][number]['repairPlanStatus'],
        isServicePlus: false,
        proposedPartIds: [],
        workSummary: sr.work_summary ? String(sr.work_summary) : undefined,
        completedAt: sr.completed_at ? String(sr.completed_at) : undefined,
        inspection: insp
          ? {
              id: String(insp.id),
              serviceRecordId: String(sr.id),
              issueDescription: String(insp.issue_description),
              inspectionNotes: String(insp.inspection_notes),
              repairCategoryId: String(insp.repair_category_id) as DealerDatabase['repairCategories'][number]['id'],
              estimatedDays: Number(insp.estimated_days),
              recommendedPartIds: JSON.parse(String(insp.recommended_part_ids_json || '[]')),
              recordedBy: String(insp.recorded_by_user_id ?? 'Technician'),
              recordedAt: String(insp.recorded_at),
            }
          : undefined,
      };
    }),
    serviceTasks: (d.repairTasks ?? []).map((t: Record<string, unknown>) => ({
      id: String(t.id),
      taskCode: t.task_code ? String(t.task_code) : undefined,
      serviceRecordId: String(t.service_record_id),
      technicianId: String(t.technician_user_id),
      title: String(t.title),
      skillRequired: String(t.category) as DealerDatabase['serviceTasks'][number]['skillRequired'],
      status: String(t.status) as DealerDatabase['serviceTasks'][number]['status'],
      workNotes: String(t.work_notes ?? ''),
      rejectionReason: t.rejection_reason ? String(t.rejection_reason) : undefined,
      assignedAt: String(t.assigned_at),
      startedAt: t.started_at ? String(t.started_at) : undefined,
      completedAt: t.completed_at ? String(t.completed_at) : undefined,
    })),
    serviceParts: [],
    stockMovements: (d.stockMovements ?? []).map((m: Record<string, unknown>) => ({
      id: String(m.id),
      partId: String(m.part_id),
      movementType: String(m.movement_type) as DealerDatabase['stockMovements'][number]['movementType'],
      quantityDelta: Number(m.quantity_delta),
      balanceAfter: 0,
      referenceId: m.service_record_id ? String(m.service_record_id) : undefined,
      reason: String(m.reason),
      actorRole: String(m.actor_user_id ?? 'STAFF'),
      createdAt: String(m.created_at),
    })),
    chatSessions: [],
    chatMessages: [],
  };

  return { db, notifications: d.notifications ?? [] };
}
