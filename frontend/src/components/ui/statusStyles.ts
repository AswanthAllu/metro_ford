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
      return 'text-[#0d416b] font-medium';
    case 'CHECKED_IN':
      return 'text-[#00aae7] font-medium';
    case 'IN_PROGRESS':
      return 'text-[#0d416b] font-semibold';
    case 'COMPLETED':
      return 'text-[#0d416b] font-semibold';
    case 'CANCELLED':
      return 'text-[#8c8c8c] line-through';
  }
}

export function repairPlanTextClass(status: RepairPlanStatus): string {
  switch (status) {
    case 'APPROVED':
      return 'text-[#0d416b] font-semibold';
    case 'PENDING_APPROVAL':
      return 'text-[#0d416b] font-medium';
    case 'REJECTED':
      return 'text-[#ef4048] font-medium';
    case 'NOT_REQUIRED':
      return 'text-[#8c8c8c]';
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
      return 'text-[#232527] font-medium';
    case 'IN_PROGRESS':
      return 'text-[#00aae7] font-medium';
    case 'PENDING_APPROVAL':
      return 'text-[#0d416b] font-medium';
    case 'REWORK_REQUIRED':
      return 'text-[#ef4048] font-medium';
    case 'COMPLETED':
      return 'text-[#0d416b] font-semibold';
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
      return 'text-[#0d416b] font-semibold';
    case 'EXPIRED':
      return 'text-[#ef4048] font-medium';
    case 'NOT_COVERED':
      return 'text-[#8c8c8c] font-medium';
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
