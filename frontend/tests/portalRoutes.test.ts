import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PortalLayout } from '../src/components/PortalLayout';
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

test('assistant shortcut follows portal access and hides on the assistant page', () => {
  const render = (actor: AuthUser, section: 'dashboard' | 'assistant' = 'dashboard') => {
    const portal = portalForUser(actor);
    assert.ok(portal);
    return renderToStaticMarkup(createElement(PortalLayout, {
      portal, user: actor, section, onNavigate: () => {}, onLogout: () => {}, children: null,
    }));
  };
  const customer = user('CUSTOMER');
  assert.match(render(customer), /aria-label="Open Booking Assistant" href="\/customer\/assistant"|href="\/customer\/assistant" aria-label="Open Booking Assistant"/);
  assert.doesNotMatch(render(customer, 'assistant'), /aria-label="Open Booking Assistant"/);
  assert.doesNotMatch(render({ ...customer, permissions: [] }), /aria-label="Open Booking Assistant"/);
  assert.doesNotMatch(render(user('TECHNICIAN', 'GENERAL')), /aria-label="Open .*Assistant"/);

  const manager = user('SERVICE_MANAGER');
  manager.permissions.push('workshop.approve_repair_plan');
  assert.match(render(manager), /aria-label="Open Repair Analysis"/);
  manager.permissions = manager.permissions.filter((permission) => permission !== 'assistant.use');
  assert.doesNotMatch(render(manager), /aria-label="Open Repair Analysis"/);
});
