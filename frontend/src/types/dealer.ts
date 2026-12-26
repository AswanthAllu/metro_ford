export type UserRole =
  | 'ADMIN'
  | 'SERVICE_DESK'
  | 'SERVICE_MANAGER'
  | 'INVENTORY_MANAGER'
  | 'TECHNICIAN'
  | 'CUSTOMER';

export type NavSection =
  | 'dashboard'
  | 'bookings'
  | 'customers'
  | 'history'
  | 'profile'
  | 'workshop'
  | 'inventory'
  | 'parts_requests'
  | 'assistant'
  | 'staff_chat'
  | 'admin';

export type ServiceType = 'GENERAL' | 'REPAIR';

export type BookingSource = 'STAFF' | 'AI_ASSISTANT';

export type BookingStatus =
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED';

export type RepairPlanStatus =
  | 'NOT_REQUIRED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED';

export type TaskStatus = 'ASSIGNED' | 'IN_PROGRESS' | 'PENDING_APPROVAL' | 'REWORK_REQUIRED' | 'COMPLETED';

export type PartActionType = 'REPAIRED' | 'REPLACED';

export type StockMovementType = 'RECEIPT' | 'ADJUSTMENT' | 'SERVICE_DEDUCTION';

export type WarrantyCoverageState = 'ACTIVE' | 'EXPIRED' | 'NOT_COVERED';

export type ChatSessionType = 'BOOKING' | 'SERVICE_ASSISTANCE';

export type ChatActionStatus = 'PROPOSED' | 'APPROVED' | 'EXECUTED' | 'REJECTED' | 'FAILED';

export type RepairCategoryId =
  | 'engine_mechanical'
  | 'brakes'
  | 'electrical'
  | 'ac_cooling'
  | 'suspension_steering';

export interface VehicleModel {
  id: string;
  name: string;
  yearRange: string;
  bodyStyle: string;
  engineOptions: string;
}

export interface RepairCategory {
  id: RepairCategoryId;
  name: string;
  description: string;
}

export interface Customer {
  id: string;
  fullName: string;
  phone: string;
  email: string;
  address: string;
  createdAt: string;
}

export interface Vehicle {
  id: string;
  customerId: string;
  modelId: string;
  registrationNumber: string;
  vin: string;
  year: number;
  color: string;
  odometerKm: number;
  createdAt: string;
}

export interface Technician {
  id: string;
  name: string;
  roleGroup: ServiceType;
  skillCategories: Array<RepairCategoryId | 'general_service'>;
  active: boolean;
  bayNumber: string;
}

export interface Part {
  id: string;
  partNumber: string;
  name: string;
  description?: string;
  category: RepairCategoryId | 'general_service';
  compatibleModelIds: string[];
  quantityAvailable: number;
  onHandQty?: number;
  reservedQty?: number;
  consumedQty?: number;
  reorderThreshold: number;
  unitPrice: number;
  isActive?: boolean;
}

export interface Booking {
  id: string;
  bookingNumber: string;
  customerId: string;
  vehicleId: string;
  serviceType: ServiceType;
  requestedServiceSummary: string;
  source: BookingSource;
  status: BookingStatus;
  startDate: string; // YYYY-MM-DD
  durationDays: number;
  isServicePlus?: boolean;
  repairStartDate?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BookingAllocation {
  id: string;
  bookingId: string;
  date: string; // YYYY-MM-DD
  slotType: ServiceType;
}

export interface WarrantyRecord {
  id: string;
  vehicleId: string;
  coverageType: string;
  coveredCategoryIds: Array<RepairCategoryId | 'general_service'>;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  terms: string;
}

export interface Inspection {
  id: string;
  serviceRecordId: string;
  issueDescription: string;
  inspectionNotes: string;
  repairCategoryId: RepairCategoryId;
  estimatedDays: number;
  recommendedPartIds: string[];
  recordedAt: string;
  recordedBy: string;
}

export interface ServiceRecord {
  id: string;
  bookingId: string;
  vehicleId: string;
  customerId: string;
  checkInAt: string; // UTC ISO
  odometerKm: number;
  reportedConcern: string;
  initialNotes: string;
  status: 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED';
  repairPlanStatus: RepairPlanStatus;
  isServicePlus: boolean;
  proposedCategoryId?: RepairCategoryId;
  proposedDurationDays?: number;
  proposedPartIds: string[];
  managerApprovalNotes?: string;
  managerApprovedAt?: string;
  completedAt?: string;
  workSummary?: string;
  inspection?: Inspection;
}

export interface ServiceTask {
  id: string;
  taskCode?: string;
  serviceRecordId: string;
  technicianId: string;
  skillRequired: RepairCategoryId | 'general_service';
  title: string;
  status: TaskStatus;
  workNotes: string;
  rejectionReason?: string;
  assignedAt: string;
  startedAt?: string;
  completedAt?: string;
}

export interface ServicePartUsage {
  id: string;
  taskId: string;
  serviceRecordId: string;
  partId: string;
  actionType: PartActionType;
  quantity: number;
  compatibilityVerified: boolean;
  recordedAt: string;
  notes: string;
}

export interface StockMovement {
  id: string;
  partId: string;
  movementType: StockMovementType;
  quantityDelta: number;
  balanceAfter: number;
  referenceId?: string;
  reason: string;
  actorRole: string;
  createdAt: string;
}

export interface ProposedBookingActionPayload {
  customerId: string;
  customerName: string;
  vehicleId: string;
  vehicleLabel: string;
  serviceType: ServiceType;
  startDate: string;
  durationDays: number;
  summary: string;
}

export interface ProposedRepairPlanPayload {
  serviceRecordId: string;
  categoryId: RepairCategoryId;
  categoryName: string;
  estimatedDays: number;
  partIds: string[];
  rationale: string;
}

export interface ChatAction {
  id: string;
  actionType: 'CREATE_BOOKING' | 'APPLY_REPAIR_PLAN';
  status: ChatActionStatus;
  bookingPayload?: ProposedBookingActionPayload;
  planPayload?: ProposedRepairPlanPayload;
  resultMessage?: string;
  resolvedAt?: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  advisorySummary?: string;
  suggestedCategoryId?: string;
  suggestedCategoryName?: string;
  estimatedDays?: number;
  recommendedChecks?: string[];
  followUpQuestions?: string[];
  action?: ChatAction;
  isError?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  sessionType: ChatSessionType;
  relatedServiceRecordId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DealerDatabase {
  vehicleModels: VehicleModel[];
  repairCategories: RepairCategory[];
  customers: Customer[];
  vehicles: Vehicle[];
  technicians: Technician[];
  parts: Part[];
  bookings: Booking[];
  bookingAllocations: BookingAllocation[];
  warranties: WarrantyRecord[];
  serviceRecords: ServiceRecord[];
  serviceTasks: ServiceTask[];
  serviceParts: ServicePartUsage[];
  partsReservations?: Array<{ id: string; serviceOrderId: string; partId: string; quantity: number; status: string }>;
  stockMovements: StockMovement[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
}

export interface DailyCapacitySummary {
  date: string;
  generalCapacity: number;
  generalReserved: number;
  generalRemaining: number;
  repairCapacity: number;
  repairReserved: number;
  repairRemaining: number;
}

export interface ServiceResult<T = undefined> {
  ok: boolean;
  data?: T;
  error?: string;
  suggestedStartDate?: string;
}

export const GENERAL_CAPACITY_PER_DAY = 20;
export const REPAIR_CAPACITY_PER_DAY = 5;

export const ALLOWED_BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  CONFIRMED: ['CHECKED_IN', 'CANCELLED'],
  CHECKED_IN: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: 'Administrator',
  SERVICE_DESK: 'Service Desk',
  SERVICE_MANAGER: 'Service Manager',
  INVENTORY_MANAGER: 'Inventory Manager',
  TECHNICIAN: 'Technician',
  CUSTOMER: 'Customer Portal',
};

export const STATUS_LABELS: Record<BookingStatus, string> = {
  CONFIRMED: 'Confirmed',
  CHECKED_IN: 'Checked In',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};
