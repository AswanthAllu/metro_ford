import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  Key,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  UserCog,
  Users,
} from 'lucide-react';
import { Modal } from './ui/Modal';
import { useAuth } from '../context/AuthContext';
import { encryptCredentialsWithRsa } from '../utils/rsaCrypto';

type AdminTab = 'dashboard' | 'users' | 'roles' | 'permissions' | 'branches' | 'audit' | 'settings';

interface AdminUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  phone: string;
  status: 'ACTIVE' | 'INACTIVE' | 'INVITED';
  branchId: string | null;
  branchName: string | null;
  employeeCode: string | null;
  department: string | null;
  designation: string | null;
  roles: Array<{ id: string; code: string; name: string }>;
}

interface AdminRole {
  id: string;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  isActive: boolean;
  permissionCount: number;
  employeeCount: number;
}

interface PermissionDef {
  id: string;
  code: string;
  module: string;
  action: string;
  description: string;
}

interface BranchRow {
  id: string;
  code: string;
  name: string;
  city: string;
  address: string;
  phone: string;
  is_active: number;
  general_daily_capacity: number;
  repair_daily_capacity: number;
  booking_window_days: number;
  employee_count: number;
}

export function AdminPortalView({ onToast }: { onToast: (msg: string, tone?: 'success' | 'error') => void }) {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [loading, setLoading] = useState(false);

  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [recentRoleChanges, setRecentRoleChanges] = useState<Array<Record<string, unknown>>>([]);
  const [recentActivities, setRecentActivities] = useState<Array<Record<string, unknown>>>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);

  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [empName, setEmpName] = useState('');
  const [empCode, setEmpCode] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empDept, setEmpDept] = useState('Workshop');
  const [empDesig, setEmpDesig] = useState('');
  const [empBranchId, setEmpBranchId] = useState('branch_main');
  const [empRoleId, setEmpRoleId] = useState('role_inventory_manager');
  const [empStatus, setEmpStatus] = useState<'INVITED' | 'ACTIVE'>('ACTIVE');
  const [empInitPwd, setEmpInitPwd] = useState('');
  const [createdInviteToken, setCreatedInviteToken] = useState<string | null>(null);

  const [changeRoleUser, setChangeRoleUser] = useState<AdminUser | null>(null);
  const [nextRoleId, setNextRoleId] = useState('');
  const [nextRolePerms, setNextRolePerms] = useState<string[]>([]);
  const [changeRoleReason, setChangeRoleReason] = useState('');

  const [createRoleOpen, setCreateRoleOpen] = useState(false);
  const [newRoleCode, setNewRoleCode] = useState('');
  const [newRoleName, setNewRoleName] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');

  const [matrixRoleId, setMatrixRoleId] = useState('role_service_manager');
  const [matrixRolePerms, setMatrixRolePerms] = useState<string[]>([]);

  const [createBranchOpen, setCreateBranchOpen] = useState(false);
  const [brCode, setBrCode] = useState('');
  const [brName, setBrName] = useState('');
  const [brCity, setBrCity] = useState('');
  const [brAddress, setBrAddress] = useState('');
  const [brPhone, setBrPhone] = useState('');

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const [dashRes, usersRes, rolesRes, permsRes, branchesRes, auditRes] = await Promise.all([
        fetch('/api/admin/dashboard', { credentials: 'include' }),
        fetch('/api/admin/users', { credentials: 'include' }),
        fetch('/api/admin/roles', { credentials: 'include' }),
        fetch('/api/admin/permissions', { credentials: 'include' }),
        fetch('/api/admin/branches', { credentials: 'include' }),
        fetch('/api/admin/audit-logs', { credentials: 'include' }),
      ]);
      if (dashRes.ok) {
        const d = await dashRes.json();
        setMetrics(d.data.metrics ?? {});
        setRecentRoleChanges(d.data.recentRoleChanges ?? []);
        setRecentActivities(d.data.recentActivities ?? []);
      }
      if (usersRes.ok) setUsers((await usersRes.json()).data ?? []);
      if (rolesRes.ok) setRoles((await rolesRes.json()).data ?? []);
      if (permsRes.ok) setPermissions((await permsRes.json()).data ?? []);
      if (branchesRes.ok) setBranches((await branchesRes.json()).data ?? []);
      if (auditRes.ok) setAuditLogs((await auditRes.json()).data ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (!matrixRoleId) return;
    fetch(`/api/admin/roles/${matrixRoleId}/permissions`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setMatrixRolePerms(j.data ?? []));
  }, [matrixRoleId]);

  useEffect(() => {
    if (!nextRoleId) return;
    fetch(`/api/admin/roles/${nextRoleId}/permissions`, { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => setNextRolePerms(j.data ?? []));
  }, [nextRoleId]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && !u.roles.some((r) => r.code === roleFilter)) return false;
      if (branchFilter && u.branchId !== branchFilter) return false;
      if (statusFilter && u.status !== statusFilter) return false;
      if (!q) return true;
      return `${u.fullName} ${u.email} ${u.employeeCode ?? ''} ${u.phone}`.toLowerCase().includes(q);
    });
  }, [users, userSearch, roleFilter, branchFilter, statusFilter]);

  const permissionModules = useMemo(() => {
    const map = new Map<string, PermissionDef[]>();
    for (const p of permissions) {
      const list = map.get(p.module) ?? [];
      list.push(p);
      map.set(p.module, list);
    }
    return Array.from(map.entries());
  }, [permissions]);

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    let credPayload: Record<string, unknown> = {
      email: empEmail,
      initialPassword: empStatus === 'ACTIVE' ? empInitPwd : undefined,
    };
    if (empStatus === 'ACTIVE' && empInitPwd && typeof window !== 'undefined' && window.crypto?.subtle) {
      const encrypted = await encryptCredentialsWithRsa(empEmail.trim().toLowerCase(), empInitPwd);
      credPayload = {
        encrypted_email: encrypted.encrypted_email,
        encrypted_password: encrypted.encrypted_password,
      };
    }
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        fullName: empName,
        employeeCode: empCode,
        phone: empPhone,
        department: empDept,
        designation: empDesig,
        branchId: empBranchId,
        roleId: empRoleId,
        status: empStatus,
        ...credPayload,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json?.error ?? json?.detail ?? 'Failed to create employee.', 'error');
      return;
    }
    setCreatedInviteToken(json?.data?.invitationToken ?? null);
    onToast(`Employee ${empName} created.`);
    setEmpName('');
    setEmpCode('');
    setEmpEmail('');
    setEmpPhone('');
    setEmpDesig('');
    setEmpInitPwd('');
    if (!json?.data?.invitationToken) {
      setCreateUserOpen(false);
    }
    void loadAdminData();
  };

  const handleChangeRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeRoleUser) return;
    const res = await fetch(`/api/admin/users/${changeRoleUser.id}/roles`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ roleId: nextRoleId, reason: changeRoleReason }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json?.error ?? json?.detail ?? 'Role change failed.', 'error');
      return;
    }
    onToast(`Role updated for ${changeRoleUser.fullName}.`);
    setChangeRoleUser(null);
    setChangeRoleReason('');
    void loadAdminData();
  };

  const handleToggleUserStatus = async (u: AdminUser) => {
    const next = u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const res = await fetch(`/api/admin/users/${u.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ status: next }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json?.error ?? json?.detail ?? 'Status update failed.', 'error');
      return;
    }
    onToast(`${u.fullName} is now ${next}.`);
    void loadAdminData();
  };

  const handleSaveMatrix = async () => {
    const res = await fetch(`/api/admin/roles/${matrixRoleId}/permissions`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ permissionCodes: matrixRolePerms, reason: 'Updated via Admin Permission Matrix' }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json?.error ?? 'Failed to update permissions.', 'error');
      return;
    }
    onToast('Role permissions updated. Affected user sessions invalidated.');
    void loadAdminData();
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ code: newRoleCode, name: newRoleName, description: newRoleDesc, permissionCodes: [] }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json?.error ?? 'Failed to create role.', 'error');
      return;
    }
    onToast(`Role ${newRoleName} created.`);
    setCreateRoleOpen(false);
    setNewRoleCode('');
    setNewRoleName('');
    setNewRoleDesc('');
    void loadAdminData();
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/branches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ code: brCode, name: brName, city: brCity, address: brAddress, phone: brPhone }),
    });
    const json = await res.json();
    if (!res.ok) {
      onToast(json?.error ?? 'Failed to create branch.', 'error');
      return;
    }
    onToast(`Branch ${brName} created.`);
    setCreateBranchOpen(false);
    setBrCode('');
    setBrName('');
    setBrCity('');
    setBrAddress('');
    setBrPhone('');
    void loadAdminData();
  };

  const ADMIN_SIDEBAR: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Admin Dashboard', icon: LayoutDashboard },
    { id: 'users', label: 'User Management', icon: Users },
    { id: 'roles', label: 'Role Management', icon: Shield },
    { id: 'permissions', label: 'Permission Management', icon: Key },
    { id: 'branches', label: 'Branch Management', icon: Building2 },
    { id: 'audit', label: 'Audit Logs', icon: Activity },
    { id: 'settings', label: 'System Settings', icon: Settings },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6">
      <aside className="bg-white border border-slate-200 rounded-xl p-3 h-fit space-y-1">
        <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Administration
        </div>
        {ADMIN_SIDEBAR.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors ${
              tab === id ? 'bg-[#e6f6fc] text-[#0d416b]' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{label}</span>
          </button>
        ))}
      </aside>

      <div className="space-y-6 min-w-0">
        {tab === 'dashboard' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              {[
                { label: 'Total Employees', value: metrics.totalEmployees ?? 0 },
                { label: 'Active', value: metrics.activeEmployees ?? 0 },
                { label: 'Inactive', value: metrics.inactiveEmployees ?? 0 },
                { label: 'Pending Invites', value: metrics.pendingInvitations ?? 0 },
                { label: 'Roles', value: metrics.totalRoles ?? 0 },
                { label: 'Branches', value: metrics.totalBranches ?? 0 },
              ].map((m) => (
                <div key={m.label} className="bg-white border border-slate-200 rounded-xl p-4">
                  <div className="text-xs text-slate-500 font-medium">{m.label}</div>
                  <div className="font-display text-2xl font-semibold text-[#1b2430] mt-1 font-mono">{m.value}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="font-display text-base font-semibold text-[#1b2430]">Recent Role & Permission Changes</h3>
                <div className="mt-3 divide-y divide-slate-100 text-[13px]">
                  {recentRoleChanges.length === 0 ? (
                    <p className="text-slate-500 py-4">No role or permission changes recorded yet.</p>
                  ) : (
                    recentRoleChanges.map((rc) => (
                      <div key={String(rc.id)} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-medium text-slate-800">{String(rc.change_type)}</span>
                          <span className="text-slate-500"> · {String(rc.target_user_name ?? rc.target_role_id ?? '')}</span>
                          {rc.reason ? <div className="text-xs text-slate-500">Reason: {String(rc.reason)}</div> : null}
                        </div>
                        <span className="text-xs font-mono text-slate-400">
                          {new Date(String(rc.created_at)).toLocaleString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <h3 className="font-display text-base font-semibold text-[#1b2430]">Recent Administrative Activity</h3>
                <div className="mt-3 divide-y divide-slate-100 text-[13px]">
                  {recentActivities.slice(0, 8).map((act) => (
                    <div key={String(act.id)} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-xs font-semibold text-[#0d416b]">{String(act.action)}</span>
                        <span className="text-slate-600"> · {String(act.actor_name ?? 'System')}</span>
                      </div>
                      <span className="text-xs font-mono text-slate-400">
                        {new Date(String(act.created_at)).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1b2430]">Employee & User Management</h2>
                <p className="text-xs text-slate-500">Create employees, assign roles, manage branch scope, and control account status.</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadAdminData()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedInviteToken(null);
                    setCreateUserOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]"
                >
                  <Plus className="w-4 h-4" />
                  Create Employee
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email, ID..."
                  className="w-full pl-9 pr-3 py-2 text-[13.5px] border border-slate-200 rounded-lg"
                />
              </div>
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="px-3 py-2 text-[13.5px] border border-slate-200 rounded-lg">
                <option value="">All Roles</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.code}>{r.name}</option>
                ))}
              </select>
              <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} className="px-3 py-2 text-[13.5px] border border-slate-200 rounded-lg">
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-[13.5px] border border-slate-200 rounded-lg">
                <option value="">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INVITED">INVITED</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13.5px]">
                <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 pr-4">Employee</th>
                    <th className="py-2.5 pr-4">Emp ID</th>
                    <th className="py-2.5 pr-4">Branch</th>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">{u.fullName}</div>
                        <div className="text-xs text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs">{u.employeeCode ?? '—'}</td>
                      <td className="py-3 pr-4 text-xs text-slate-700">{u.branchName ?? '—'}</td>
                      <td className="py-3 pr-4">
                        {u.roles.map((r) => (
                          <span key={r.id} className="inline-block px-2 py-0.5 text-xs font-medium rounded-full bg-[#e6f6fc] text-[#0d416b]">
                            {r.name}
                          </span>
                        ))}
                      </td>
                      <td className="py-3 pr-4">
                        <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                          u.status === 'ACTIVE'
                            ? 'bg-emerald-50 text-emerald-700'
                            : u.status === 'INVITED'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-600'
                        }`}>
                          {u.status}
                        </span>
                      </td>
                      <td className="py-3 text-right space-x-2 whitespace-nowrap">
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setChangeRoleUser(u);
                              setNextRoleId(u.roles[0]?.id ?? roles[0]?.id ?? '');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0d416b] bg-[#e6f6fc] rounded-md hover:bg-[#d2effa]"
                          >
                            <UserCog className="w-3.5 h-3.5" />
                            Change Role
                          </button>
                        )}
                        {u.id !== currentUser?.id && (
                          <button
                            type="button"
                            onClick={() => void handleToggleUserStatus(u)}
                            className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50"
                          >
                            {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'roles' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1b2430]">Role Management</h2>
                <p className="text-xs text-slate-500">System-critical roles are protected; create and manage custom dealership roles.</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateRoleOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]"
              >
                <Plus className="w-4 h-4" />
                Create Custom Role
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {roles.map((r) => (
                <div key={r.id} className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-display font-semibold text-[#1b2430]">{r.name}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700">{r.code}</span>
                    </div>
                    <p className="text-xs text-slate-600 mt-1">{r.description || 'Custom role'}</p>
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                    <span>{r.permissionCount} permissions · {r.employeeCount} users</span>
                    <button
                      type="button"
                      onClick={() => {
                        setMatrixRoleId(r.id);
                        setTab('permissions');
                      }}
                      className="text-[#0077a8] font-medium hover:underline"
                    >
                      Configure Permissions →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'permissions' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1b2430]">Permission Matrix</h2>
                <p className="text-xs text-slate-500">Granular backend-enforced permissions per role. Saving revokes active sessions for affected users.</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={matrixRoleId}
                  onChange={(e) => setMatrixRoleId(e.target.value)}
                  className="px-3 py-2 text-[13.5px] border border-slate-200 rounded-lg"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name} ({r.code})</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => void handleSaveMatrix()}
                  className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]"
                >
                  Save Permissions
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="py-2.5 pr-4">Module</th>
                    <th className="py-2.5">Assigned Permission Codes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {permissionModules.map(([mod, perms]) => (
                    <tr key={mod}>
                      <td className="py-3 pr-4 font-semibold capitalize text-slate-800 align-top w-40">{mod.replace('_', ' ')}</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-2">
                          {perms.map((p) => {
                            const checked = matrixRolePerms.includes(p.code);
                            return (
                              <label
                                key={p.id}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs cursor-pointer ${
                                  checked
                                    ? 'bg-[#e6f6fc] border-[#8fd7f4] text-[#0d416b] font-medium'
                                    : 'bg-white border-slate-200 text-slate-600'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setMatrixRolePerms((prev) =>
                                      checked ? prev.filter((x) => x !== p.code) : [...prev, p.code],
                                    )
                                  }
                                  className="rounded border-slate-300"
                                />
                                <span className="font-mono">{p.code}</span>
                              </label>
                            );
                          })}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'branches' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1b2430]">Branch Management</h2>
                <p className="text-xs text-slate-500">Dealership branches with isolated operational data and daily bay capacities.</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateBranchOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]"
              >
                <Plus className="w-4 h-4" />
                Add Branch
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {branches.map((b) => (
                <div key={b.id} className="border border-slate-200 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-display font-semibold text-[#1b2430]">{b.name}</span>
                    <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100">{b.code}</span>
                  </div>
                  <p className="text-xs text-slate-600">{b.address}, {b.city} · {b.phone}</p>
                  <div className="text-xs font-mono text-slate-700 pt-2 border-t border-slate-100 flex justify-between">
                    <span>GS: {b.general_daily_capacity}/day · Repair: {b.repair_daily_capacity}/day</span>
                    <span>{b.employee_count} staff</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#1b2430]">Immutable Audit Logs</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
                  <tr>
                    <th className="py-2 pr-3">Timestamp</th>
                    <th className="py-2 pr-3">Actor</th>
                    <th className="py-2 pr-3">Action</th>
                    <th className="py-2 pr-3">Target</th>
                    <th className="py-2 pr-3">Branch</th>
                    <th className="py-2">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((l) => (
                    <tr key={String(l.id)}>
                      <td className="py-2.5 pr-3 font-mono text-slate-500 whitespace-nowrap">
                        {new Date(String(l.created_at)).toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-3">{String(l.actor_name ?? 'System')}</td>
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[#0d416b]">{String(l.action)}</td>
                      <td className="py-2.5 pr-3 font-mono">{String(l.target_type)}:{String(l.target_id)}</td>
                      <td className="py-2.5 pr-3">{String(l.branch_name ?? l.branch_id ?? '—')}</td>
                      <td className="py-2.5 text-slate-600">{String(l.reason ?? '—')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'settings' && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h2 className="font-display text-lg font-semibold text-[#1b2430]">System Security & Operational Settings</h2>
            <ul className="text-[13.5px] text-slate-700 space-y-2 list-disc pl-5">
              <li>Password hashing: <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">scrypt</code> with per-user 16-byte random salt and timing-safe verification.</li>
              <li>Session transport: <code className="font-mono text-xs bg-slate-100 px-1.5 py-0.5 rounded">HttpOnly</code> cookie (<code className="font-mono text-xs">mfs_session</code>) with <code className="font-mono text-xs">SameSite=Lax</code>.</li>
              <li>Brute-force protection: Account locks for 15 minutes after 5 consecutive failed logins.</li>
              <li>Session invalidation: Automatically revokes active sessions upon role change, permission matrix edit, or deactivation.</li>
            </ul>
          </div>
        )}
      </div>

      <Modal open={createUserOpen} onClose={() => setCreateUserOpen(false)} title="Create New Employee">
        <form onSubmit={handleCreateEmployee} className="space-y-3">
          {createdInviteToken && (
            <div className="p-3 bg-[#e6f6fc] border border-[#8fd7f4] rounded-lg text-xs text-[#0d416b] break-all">
              <strong>Invitation Token (Dev):</strong> <span className="font-mono">{createdInviteToken}</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Full Name</span>
              <input value={empName} onChange={(e) => setEmpName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Employee ID</span>
              <input value={empCode} onChange={(e) => setEmpCode(e.target.value)} placeholder="EMP-108" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono" required />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Email</span>
              <input type="email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Phone</span>
              <input value={empPhone} onChange={(e) => setEmpPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Department</span>
              <input value={empDept} onChange={(e) => setEmpDept(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Designation</span>
              <input value={empDesig} onChange={(e) => setEmpDesig(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Dealership Branch</span>
              <select value={empBranchId} onChange={(e) => setEmpBranchId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Assigned Role</span>
              <select value={empRoleId} onChange={(e) => setEmpRoleId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                {roles.filter((r) => r.code !== 'CUSTOMER').map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Account Status</span>
              <select value={empStatus} onChange={(e) => setEmpStatus(e.target.value as 'INVITED' | 'ACTIVE')} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
                <option value="INVITED">INVITED (Send invite token)</option>
                <option value="ACTIVE">ACTIVE (Set password now)</option>
              </select>
            </label>
            {empStatus === 'ACTIVE' && (
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">Initial Password</span>
                <input type="password" minLength={8} value={empInitPwd} onChange={(e) => setEmpInitPwd(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
              </label>
            )}
          </div>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setCreateUserOpen(false)} className="px-4 py-2 text-sm border border-slate-200 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]">Create Employee</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(changeRoleUser)}
        onClose={() => setChangeRoleUser(null)}
        title={`Change Role · ${changeRoleUser?.fullName ?? ''}`}
        subtitle={`Current Role: ${changeRoleUser?.roles.map((r) => r.name).join(', ') ?? 'None'}`}
      >
        <form onSubmit={handleChangeRole} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">New Role</span>
            <select value={nextRoleId} onChange={(e) => setNextRoleId(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg">
              {roles.filter((r) => r.code !== 'CUSTOMER').map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </label>
          <div>
            <div className="text-xs font-medium text-slate-700 mb-1.5">Permissions Granted by Selected Role ({nextRolePerms.length})</div>
            <div className="max-h-32 overflow-y-auto p-2.5 bg-slate-50 border border-slate-200 rounded-lg flex flex-wrap gap-1.5">
              {nextRolePerms.map((p) => (
                <span key={p} className="font-mono text-[11px] px-2 py-0.5 bg-white border border-slate-200 rounded">{p}</span>
              ))}
            </div>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Reason for Role Change (Required for Audit Log)</span>
            <textarea rows={2} value={changeRoleReason} onChange={(e) => setChangeRoleReason(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setChangeRoleUser(null)} className="px-4 py-2 text-sm border border-slate-200 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]">Confirm Role Change</button>
          </div>
        </form>
      </Modal>

      <Modal open={createRoleOpen} onClose={() => setCreateRoleOpen(false)} title="Create Custom Role">
        <form onSubmit={handleCreateRole} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Role Code</span>
            <input value={newRoleCode} onChange={(e) => setNewRoleCode(e.target.value)} placeholder="SENIOR_TECHNICIAN" className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" required />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Role Name</span>
            <input value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} placeholder="Senior Technician" className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Description</span>
            <input value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateRoleOpen(false)} className="px-4 py-2 text-sm border border-slate-200 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#007fb2] rounded-lg">Create Role</button>
          </div>
        </form>
      </Modal>

      <Modal open={createBranchOpen} onClose={() => setCreateBranchOpen(false)} title="Create Dealership Branch">
        <form onSubmit={handleCreateBranch} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Branch Code</span>
              <input value={brCode} onChange={(e) => setBrCode(e.target.value)} placeholder="MFS-HYD-03" className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg" required />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">City</span>
              <input value={brCity} onChange={(e) => setBrCity(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Branch Name</span>
            <input value={brName} onChange={(e) => setBrName(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" required />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Address</span>
            <input value={brAddress} onChange={(e) => setBrAddress(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700">Phone</span>
            <input value={brPhone} onChange={(e) => setBrPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg" />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateBranchOpen(false)} className="px-4 py-2 text-sm border border-slate-200 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#007fb2] rounded-lg">Create Branch</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
