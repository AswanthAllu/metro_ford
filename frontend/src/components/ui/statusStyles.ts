import {
  BookingStatus,
  RepairPlanStatus,
  TaskStatus,
  WarrantyCoverageState,
} from '../../types/dealer';

// Zero-pill semantic typography helpers: unboxed crisp text with AA contrast
export function bookingStatusTextClass(status: BookingStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'text-[#0077a8] font-medium';
    case 'CHECKED_IN':
      return 'text-amber-700 font-medium';
    case 'IN_PROGRESS':
      return 'text-sky-700 font-medium';
    case 'COMPLETED':
      return 'text-emerald-700 font-medium';
    case 'CANCELLED':
      return 'text-slate-500 line-through';
  }
}

export function repairPlanTextClass(status: RepairPlanStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'text-emerald-700 font-medium';
    case 'PENDING_APPROVAL':
      return 'text-amber-700 font-medium';
    case 'REJECTED':
      return 'text-red-700 font-medium';
    case 'NOT_REQUIRED':
      return 'text-slate-500';
  }
}

export function repairPlanLabel(status: RepairPlanStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'Approved';
    case 'PENDING_APPROVAL':
      return 'Pending Approval';
    case 'REJECTED':
      return 'Rejected';
    case 'NOT_REQUIRED':
      return 'Not Required';
  }
}

export function taskStatusTextClass(status: TaskStatus): string {
  switch (status) {
    case 'ASSIGNED':
      return 'text-slate-700 font-medium';
    case 'IN_PROGRESS':
      return 'text-sky-700 font-medium';
    case 'PENDING_APPROVAL':
      return 'text-amber-700 font-medium';
    case 'REWORK_REQUIRED':
      return 'text-red-700 font-medium';
    case 'COMPLETED':
      return 'text-emerald-700 font-medium';
  }
}

export function taskStatusLabel(status: TaskStatus): string {
  switch (status) {
    case 'ASSIGNED':
      return 'Assigned';
    case 'IN_PROGRESS':
      return 'In Progress';
    case 'PENDING_APPROVAL':
      return 'Pending Approval';
    case 'REWORK_REQUIRED':
      return 'Rework Required';
    case 'COMPLETED':
      return 'Completed';
  }
}

export function warrantyStateTextClass(state: WarrantyCoverageState): string {
  switch (state) {
    case 'ACTIVE':
      return 'text-emerald-700 font-medium';
    case 'EXPIRED':
      return 'text-amber-700 font-medium';
    case 'NOT_COVERED':
      return 'text-slate-600 font-medium';
  }
}

export function warrantyStateLabel(state: WarrantyCoverageState): string {
  switch (state) {
    case 'ACTIVE':
      return 'Active Coverage';
    case 'EXPIRED':
      return 'Expired';
    case 'NOT_COVERED':
      return 'Not Covered / Unknown';
  }
}
