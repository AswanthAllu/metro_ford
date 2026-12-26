import type { AuthUser } from './context/AuthContext';
import type { NavSection, UserRole } from './types/dealer';

export interface Portal {
  path: string;
  title: string;
  role: UserRole;
  sections: Array<{ id: NavSection; label: string; permission?: string }>;
}

const portals: Record<string, Portal> = {
  CUSTOMER: {
    path: 'customer', title: 'Customer Portal', role: 'CUSTOMER',
    sections: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'customers', label: 'My Vehicles', permission: 'vehicle.view' },
      { id: 'bookings', label: 'My Bookings', permission: 'booking.view' },
      { id: 'history', label: 'Service History', permission: 'booking.view' },
      { id: 'assistant', label: 'Booking Assistant', permission: 'assistant.use' },
      { id: 'profile', label: 'Profile' },
    ],
  },
  SERVICE_DESK: {
    path: 'service-desk', title: 'Service Desk', role: 'SERVICE_DESK',
    sections: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'customers', label: 'Customers & Vehicles', permission: 'customer.view' },
      { id: 'bookings', label: 'Bookings & Check-in', permission: 'booking.view' },
      { id: 'assistant', label: 'Booking Assistant', permission: 'assistant.use' },
    ],
  },
  SERVICE_MANAGER: {
    path: 'service-manager', title: 'Service Manager', role: 'SERVICE_MANAGER',
    sections: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'workshop', label: 'Workshop & Approvals', permission: 'workshop.view' },
      { id: 'assistant', label: 'Repair Analysis', permission: 'workshop.approve_repair_plan' },
      { id: 'staff_chat', label: 'Staff Chat', permission: 'chat.staff' },
    ],
  },
  INVENTORY_MANAGER: {
    path: 'inventory', title: 'Inventory Portal', role: 'INVENTORY_MANAGER',
    sections: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'inventory', label: 'Parts & Stock', permission: 'inventory.view' },
      { id: 'parts_requests', label: 'Parts Requests', permission: 'inventory.approve_request' },
      { id: 'staff_chat', label: 'Staff Chat', permission: 'chat.staff' },
    ],
  },
  GENERAL: {
    path: 'technician-general', title: 'General Service Technician', role: 'TECHNICIAN',
    sections: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'workshop', label: 'My Assigned Jobs', permission: 'workshop.view' },
      { id: 'parts_requests', label: 'Parts Requests', permission: 'inventory.request_parts' },
      { id: 'staff_chat', label: 'Staff Chat', permission: 'chat.staff' },
    ],
  },
  REPAIR: {
    path: 'technician-repair', title: 'Repair Technician', role: 'TECHNICIAN',
    sections: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'workshop', label: 'My Assigned Jobs', permission: 'workshop.view' },
      { id: 'parts_requests', label: 'Parts Requests', permission: 'inventory.request_parts' },
      { id: 'staff_chat', label: 'Staff Chat', permission: 'chat.staff' },
    ],
  },
  ADMIN: {
    path: 'admin', title: 'Admin Console', role: 'ADMIN',
    sections: [
      { id: 'dashboard', label: 'Dashboard', permission: 'users.view' },
      { id: 'admin', label: 'Administration', permission: 'users.view' },
    ],
  },
};

export function portalForUser(user: AuthUser): Portal | null {
  const code = user.roles[0]?.code;
  if (code === 'TECHNICIAN') {
    const group = user.employee?.roleGroup;
    return group === 'GENERAL' || group === 'REPAIR' ? portals[group] : null;
  }
  const role = code === 'SERVICE_DESK_EXECUTIVE' ? 'SERVICE_DESK' : code;
  return role === 'CUSTOMER' || role === 'SERVICE_DESK' || role === 'SERVICE_MANAGER'
    || role === 'INVENTORY_MANAGER' || role === 'ADMIN' ? portals[role] : null;
}

export function portalPath(portal: Portal, section: NavSection): string {
  return `/${portal.path}/${section.replace('_', '-')}`;
}

export function resolvePortalPath(portal: Portal, pathname: string, permissions: string[]): NavSection | null {
  const item = portal.sections.find((entry) => portalPath(portal, entry.id) === pathname);
  return item && (!item.permission || permissions.includes(item.permission)) ? item.id : null;
}
