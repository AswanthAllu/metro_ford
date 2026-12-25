import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuthUser } from '../src/context/AuthContext';
import { portalForUser, portalPath, resolvePortalPath } from '../src/portalRoutes';

function user(code: string, group: string | null = null): AuthUser {
  return {
    id: 'test-user', email: 'test@example.com', username: 'test', fullName: 'Test',
    phone: '', accountType: code === 'CUSTOMER' ? 'CUSTOMER' : 'STAFF', status: 'ACTIVE',
    branchId: null, branchName: null, sessionId: 'test',
    roles: [{ id: 'test-role', code, name: code }],
    permissions: ['booking.view', 'customer.view', 'vehicle.view', 'workshop.view', 'inventory.view',
      'inventory.request_parts', 'inventory.approve_request', 'assistant.use', 'chat.staff', 'users.view'],
    employee: { employeeCode: '', department: '', designation: '', skills: [], roleGroup: group, bayNumber: null },
  };
}

for (const [role, group, path] of [
  ['CUSTOMER', null, 'customer'],
  ['SERVICE_DESK_EXECUTIVE', null, 'service-desk'],
  ['SERVICE_MANAGER', null, 'service-manager'],
  ['INVENTORY_MANAGER', null, 'inventory'],
  ['TECHNICIAN', 'GENERAL', 'technician-general'],
  ['TECHNICIAN', 'REPAIR', 'technician-repair'],
  ['ADMIN', null, 'admin'],
] as const) {
  test(`${role} ${group ?? ''} is restricted to its own portal`, () => {
    const actor = user(role, group);
    const portal = portalForUser(actor);
    assert.ok(portal);
    assert.equal(portal.path, path);
    assert.equal(resolvePortalPath(portal, portalPath(portal, 'dashboard'), actor.permissions), 'dashboard');
    assert.equal(resolvePortalPath(portal, '/not-my-portal/dashboard', actor.permissions), null);
    const restricted = portal.sections.find((item) => item.permission);
    if (restricted) assert.equal(resolvePortalPath(portal, portalPath(portal, restricted.id), []), null);
  });
}

test('unknown roles and technician groups fail closed', () => {
  assert.equal(portalForUser(user('UNKNOWN')), null);
  assert.equal(portalForUser(user('TECHNICIAN')), null);
  assert.equal(portalForUser(user('GENERAL')), null);
});
