import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileText,
  Key,
  LayoutDashboard,
  Lock,
  Pencil,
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
import { apiRequest } from '../services/apiClient';

type AdminTab = 'dashboard' | 'users' | 'roles' | 'permissions' | 'audit' | 'settings';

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
  bayNumber?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  lastLoginAt?: string | null;
  roles: Array<{ id: string; code: string; name: string }>;
}

interface AdminRole {
  id: string;
  code: string;
  name: string;
  description: string;
  accessScope?: string;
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
  accessScope?: string;
  enabled?: boolean;
}

interface AuditLogRow {
  id: string;
  actor_name: string;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string;
  reason?: string | null;
  created_at: string;
}

interface SystemSettingsDto {
  gs_daily_capacity: number;
  repair_daily_capacity: number;
  booking_window_days: number;
  supported_repair_durations: number[];
  operational_notifications_enabled: boolean;
}

export function AdminPortalView({ onToast }: { onToast: (msg: string, tone?: 'success' | 'error') => void }) {
  const { user: currentUser } = useAuth();
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [recentActivities, setRecentActivities] = useState<AuditLogRow[]>([]);
  const [securityAlerts, setSecurityAlerts] = useState<AuditLogRow[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [settings, setSettings] = useState<SystemSettingsDto | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Create staff modal
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [empName, setEmpName] = useState('');
  const [empUsername, setEmpUsername] = useState('');
  const [empEmail, setEmpEmail] = useState('');
  const [empPhone, setEmpPhone] = useState('');
  const [empRoleId, setEmpRoleId] = useState('role_service_desk');
  const [empStatus, setEmpStatus] = useState<'INVITED' | 'ACTIVE'>('ACTIVE');
  const [empInitPwd, setEmpInitPwd] = useState('');
  const [createdInviteToken, setCreatedInviteToken] = useState<string | null>(null);

  // Edit staff modal
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editBay, setEditBay] = useState('');

  // Reset password modal
  const [resetUser, setResetUser] = useState<AdminUser | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetReason, setResetReason] = useState('');

  // Confirm status toggle modal
  const [confirmToggleUser, setConfirmToggleUser] = useState<AdminUser | null>(null);

  // Change role modal
  const [changeRoleUser, setChangeRoleUser] = useState<AdminUser | null>(null);
  const [nextRoleId, setNextRoleId] = useState('');
  const [nextRolePerms, setNextRolePerms] = useState<string[]>([]);
  const [changeRoleReason, setChangeRoleReason] = useState('');

  // Permission overview
  const [matrixRoleId, setMatrixRoleId] = useState('role_service_manager');
  const [matrixRolePerms, setMatrixRolePerms] = useState<string[]>([]);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dashRes, usersRes, rolesRes, permsRes, auditRes, settingsRes] = await Promise.all([
        apiRequest<{
          metrics: Record<string, number>;
          recentActivities: AuditLogRow[];
          securityAlerts: AuditLogRow[];
        }>('/api/admin/dashboard'),
        apiRequest<AdminUser[]>('/api/admin/users'),
        apiRequest<AdminRole[]>('/api/admin/roles'),
        apiRequest<PermissionDef[]>('/api/admin/permissions'),
        apiRequest<AuditLogRow[]>('/api/admin/audit-logs'),
        apiRequest<SystemSettingsDto>('/api/admin/settings'),
      ]);
      if ([dashRes, usersRes, rolesRes, permsRes, auditRes, settingsRes].some((r) => !r.ok)) {
        setLoadError('Some administration data could not be loaded.');
      }
      if (dashRes.ok && dashRes.data) {
        setMetrics(dashRes.data.metrics ?? {});
        setRecentActivities(dashRes.data.recentActivities ?? []);
        setSecurityAlerts(dashRes.data.securityAlerts ?? []);
      }
      if (usersRes.ok && usersRes.data) setUsers(usersRes.data);
      if (rolesRes.ok && rolesRes.data) setRoles(rolesRes.data);
      if (permsRes.ok && permsRes.data) setPermissions(permsRes.data);
      if (auditRes.ok && auditRes.data) setAuditLogs(auditRes.data);
      if (settingsRes.ok && settingsRes.data) setSettings(settingsRes.data);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Unable to load administration data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  useEffect(() => {
    if (!matrixRoleId) return;
    let active = true;
    setMatrixRolePerms([]);
    void apiRequest<string[]>(`/api/admin/roles/${matrixRoleId}/permissions`).then((result) => {
      if (!active) return;
      if (result.ok && result.data) setMatrixRolePerms(result.data);
    });
    return () => { active = false; };
  }, [matrixRoleId]);

  useEffect(() => {
    if (!nextRoleId) return;
    let active = true;
    setNextRolePerms([]);
    void apiRequest<string[]>(`/api/admin/roles/${nextRoleId}/permissions`).then((result) => {
      if (!active) return;
      if (result.ok && result.data) setNextRolePerms(result.data);
    });
    return () => { active = false; };
  }, [nextRoleId]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter && !u.roles.some((r) => r.code === roleFilter)) return false;
      if (statusFilter && u.status !== statusFilter) return false;
      if (!q) return true;
      const roleText = u.roles.map((r) => `${r.code} ${r.name}`).join(' ');
      return `${u.fullName} ${u.username} ${u.email} ${u.employeeCode ?? ''} ${roleText}`.toLowerCase().includes(q);
    });
  }, [users, userSearch, roleFilter, statusFilter]);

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
    const result = await apiRequest<{ invitationToken?: string }>('/api/admin/users', {
      method: 'POST',
      body: JSON.stringify({
        fullName: empName,
        username: empUsername || undefined,
        email: empEmail,
        phone: empPhone,
        roleId: empRoleId,
        status: empStatus,
        initialPassword: empStatus === 'ACTIVE' ? empInitPwd : undefined,
      }),
    });
    if (!result.ok) {
      onToast(result.error ?? 'Failed to create staff account.', 'error');
      return;
    }
    setCreatedInviteToken(result.data?.invitationToken ?? null);
    onToast(`Staff account ${empName} saved.`);
    setEmpName('');
    setEmpUsername('');
    setEmpEmail('');
    setEmpPhone('');
    setEmpInitPwd('');
    if (!result.data?.invitationToken) setCreateUserOpen(false);
    void loadAdminData();
  };

  const handleEditStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUser) return;
    const result = await apiRequest(`/api/admin/users/${editUser.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        fullName: editName,
        username: editUsername,
        phone: editPhone,
        bayNumber: editBay,
      }),
    });
    if (!result.ok) {
      onToast(result.error ?? 'Failed to update staff account.', 'error');
      return;
    }
    onToast(`Updated ${editName}.`);
    setEditUser(null);
    void loadAdminData();
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetUser) return;
    const result = await apiRequest(`/api/admin/users/${resetUser.id}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword: resetPwd, reason: resetReason }),
    });
    if (!result.ok) {
      onToast(result.error ?? 'Password reset failed.', 'error');
      return;
    }
    onToast(`Password reset for ${resetUser.fullName}.`);
    setResetUser(null);
    setResetPwd('');
    setResetReason('');
    void loadAdminData();
  };

  const handleChangeRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!changeRoleUser) return;
    const result = await apiRequest(`/api/admin/users/${changeRoleUser.id}/roles`, {
      method: 'PUT',
      body: JSON.stringify({ roleId: nextRoleId, reason: changeRoleReason }),
    });
    if (!result.ok) {
      onToast(result.error ?? 'Role change failed.', 'error');
      return;
    }
    onToast(`Role updated for ${changeRoleUser.fullName}.`);
    setChangeRoleUser(null);
    setChangeRoleReason('');
    void loadAdminData();
  };

  const handleConfirmToggleStatus = async () => {
    if (!confirmToggleUser) return;
    const next = confirmToggleUser.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const result = await apiRequest(`/api/admin/users/${confirmToggleUser.id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: next }),
    });
    if (!result.ok) {
      onToast(result.error ?? 'Status update failed.', 'error');
      setConfirmToggleUser(null);
      return;
    }
    onToast(`${confirmToggleUser.fullName} is now ${next}.`);
    setConfirmToggleUser(null);
    void loadAdminData();
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings || savingSettings) return;
    setSavingSettings(true);
    const result = await apiRequest<SystemSettingsDto>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setSavingSettings(false);
    if (!result.ok || !result.data) {
      onToast(result.error ?? 'Failed to update system configuration.', 'error');
      return;
    }
    setSettings(result.data);
    onToast('System configuration saved.');
    void loadAdminData();
  };

  const ADMIN_SIDEBAR: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'dashboard', label: 'Admin Dashboard', icon: LayoutDashboard },
    { id: 'users', label: 'Staff Management', icon: Users },
    { id: 'roles', label: 'Role Management', icon: Shield },
    { id: 'permissions', label: 'Permission Overview', icon: Key },
    { id: 'audit', label: 'Audit Logs', icon: FileText },
    { id: 'settings', label: 'System Configuration', icon: Settings },
  ];

  if (loading) return <p role="status">Loading administration data...</p>;
  if (loadError && users.length === 0) {
    return (
      <div role="alert" className="bg-white border border-[#ef4048]/40 rounded-xl p-6 space-y-3">
        <p className="text-sm text-[#ef4048]">{loadError}</p>
        <button type="button" onClick={() => void loadAdminData()} className="px-3 py-1.5 text-sm bg-[#232527] text-white rounded-md">Retry</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {tab === 'dashboard' && (
        <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#232527] to-[#2368a0] px-6 py-7 text-white sm:px-8 sm:py-9">
          <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-32 h-72 w-72 rounded-full border-[40px] border-white/5" />
          <div aria-hidden="true" className="pointer-events-none absolute right-24 -bottom-28 h-48 w-48 rounded-full bg-white/5" />
          <div className="relative max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-white/75">Admin console</p>
            <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              Welcome, {currentUser?.fullName ?? 'Administrator'}
            </h2>
            <p className="mt-2 text-sm leading-6 text-white/75">Manage staff, access, and dealership operations from one place.</p>
          </div>
        </section>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6">
      <aside className="bg-white border border-[#b7b2b3]/60 rounded-xl p-3 h-fit space-y-1 shadow-xs">
        <div className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wider text-[#232527] border-b border-[#b7b2b3]/30 mb-1">
          Administration
        </div>
        {ADMIN_SIDEBAR.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13.5px] font-medium transition-colors cursor-pointer ${
              tab === id
                ? 'bg-[#232527] text-white border-l-2 border-[#232527]'
                : 'text-[#232527]/80 hover:bg-[#232527]/10 hover:text-[#232527]'
            }`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${tab === id ? 'text-white' : 'text-[#8c8c8c]'}`} />
            <span>{label}</span>
          </button>
        ))}
      </aside>

      <div className="space-y-6 min-w-0">
        {tab === 'dashboard' && (
          <div className="space-y-6">
            {/* Primary 4 KPI Summary Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                { label: 'Total Staff Accounts', value: metrics.totalEmployees ?? 0, accent: 'border-t-[#232527]' },
                { label: 'Active Staff', value: metrics.activeEmployees ?? 0, accent: 'border-t-[#232527]' },
                { label: 'Inactive Staff', value: metrics.inactiveEmployees ?? 0, accent: 'border-t-[#8c8c8c]' },
                { label: 'Pending Invites', value: metrics.pendingInvitations ?? 0, accent: 'border-t-[#232527]' },
              ].map((m) => (
                <div key={m.label} className={`bg-white border border-[#b7b2b3]/60 border-t-2 ${m.accent} rounded-xl p-4 shadow-xs`}>
                  <div className="text-xs text-[#8c8c8c] font-medium">{m.label}</div>
                  <div className="font-display text-2xl font-semibold text-[#232527] mt-1.5 font-mono tabular-nums">{m.value}</div>
                </div>
              ))}
            </div>

            {/* Role Distribution & Configuration */}
            <section className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 shadow-xs">
              <div className="flex items-center justify-between gap-2 pb-3 mb-4 border-b border-[#b7b2b3]/35">
                <h3 className="font-display text-sm font-semibold text-[#232527]">Role Distribution &amp; Configuration</h3>
                <span className="text-xs font-mono text-[#232527] bg-[#232527]/10 px-2.5 py-0.5 rounded-full">
                  {metrics.totalRoles ?? 0} Configured Roles
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Service Desk', value: metrics.serviceDeskCount ?? 0 },
                  { label: 'Service Managers', value: metrics.serviceManagerCount ?? 0 },
                  { label: 'Inventory Managers', value: metrics.inventoryManagerCount ?? 0 },
                  { label: 'General Techs', value: metrics.generalTechCount ?? 0 },
                  { label: 'Repair Techs', value: metrics.repairTechCount ?? 0 },
                  { label: 'Administrators', value: metrics.adminCount ?? 0 },
                ].map((r) => (
                  <div key={r.label} className="rounded-lg bg-[#f5f6f7] border border-[#b7b2b3]/45 px-3.5 py-3">
                    <div className="text-[11.5px] text-[#8c8c8c] font-medium truncate">{r.label}</div>
                    <div className="font-display text-xl font-semibold text-[#232527] mt-1 font-mono tabular-nums">{r.value}</div>
                  </div>
                ))}
              </div>
            </section>

            {/* Activity & Security Alerts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 space-y-3 shadow-xs">
                <div className="flex items-center justify-between border-b border-[#b7b2b3]/35 pb-2.5">
                  <h3 className="font-display text-sm font-semibold text-[#232527]">Recent Administrative Activity</h3>
                  <span className="text-[11px] font-mono text-[#8c8c8c]">{recentActivities.length} events</span>
                </div>
                {recentActivities.length === 0 ? (
                  <p className="text-sm text-[#8c8c8c] py-4 text-center">No administrative events recorded yet.</p>
                ) : (
                  <ul className="divide-y divide-[#b7b2b3]/30 text-xs">
                    {recentActivities.map((a) => (
                      <li key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-mono font-semibold text-[#232527]">{a.action}</span>
                          <span className="text-[#232527]/80 ml-2">{a.actor_name} → {a.target_type}:{a.target_id}</span>
                        </div>
                        <span className="font-mono text-[#8c8c8c] shrink-0">{new Date(a.created_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 space-y-3 shadow-xs">
                <div className="flex items-center justify-between border-b border-[#b7b2b3]/35 pb-2.5">
                  <h3 className="font-display text-sm font-semibold text-[#232527]">Account Changes &amp; Security Alerts</h3>
                  <span className={`text-[11px] font-mono ${securityAlerts.length > 0 ? 'text-[#ef4048]' : 'text-[#8c8c8c]'}`}>
                    {securityAlerts.length} alerts
                  </span>
                </div>
                {securityAlerts.length === 0 ? (
                  <p className="text-sm text-[#8c8c8c] py-4 text-center">No security alerts recorded.</p>
                ) : (
                  <ul className="divide-y divide-[#b7b2b3]/30 text-xs">
                    {securityAlerts.map((a) => (
                      <li key={a.id} className="py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <span className="font-mono font-semibold text-[#ef4048]">{a.action}</span>
                          <span className="text-[#232527]/80 ml-2">{a.reason ?? `${a.target_type}:${a.target_id}`}</span>
                        </div>
                        <span className="font-mono text-[#8c8c8c] shrink-0">{new Date(a.created_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#232527]">Staff Account Management</h2>
                <p className="text-xs text-[#8c8c8c]">Create staff, edit details, assign roles, reset passwords, and manage activation.</p>
              </div>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void loadAdminData()} className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] border border-[#b7b2b3]/60 rounded-lg hover:bg-[#232527]/8">
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => { setCreatedInviteToken(null); setCreateUserOpen(true); }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527]"
                >
                  <Plus className="w-4 h-4" />
                  Create Staff
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#8c8c8c] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, username, email, role..."
                  className="w-full pl-9 pr-3 py-2 text-[13.5px] border border-[#b7b2b3]/60 rounded-lg"
                />
              </div>
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="px-3 py-2 text-[13.5px] border border-[#b7b2b3]/60 rounded-lg">
                <option value="">All Roles</option>
                {roles.map((r) => <option key={r.id} value={r.code}>{r.name}</option>)}
              </select>
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-[13.5px] border border-[#b7b2b3]/60 rounded-lg">
                <option value="">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
              </select>
            </div>

            {filteredUsers.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#8c8c8c]">No staff accounts match your filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-[#b7b2b3]/60 text-xs text-[#8c8c8c] uppercase">
                    <tr>
                      <th className="py-2.5 pr-4">Staff Member</th>
                      <th className="py-2.5 pr-4">Emp ID / Username</th>
                      <th className="py-2.5 pr-4">Role</th>
                      <th className="py-2.5 pr-4">Status</th>
                      <th className="py-2.5 pr-4">Last Login / Updated</th>
                      <th className="py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#b7b2b3]/30">
                    {filteredUsers.map((u) => (
                      <tr key={u.id}>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-[#232527]">{u.fullName}</div>
                          <div className="text-xs text-[#8c8c8c]">{u.email}</div>
                        </td>
                        <td className="py-3 pr-4 font-mono text-xs">
                          <div>{u.employeeCode ?? '—'}</div>
                          <div className="text-[#8c8c8c]">@{u.username}</div>
                        </td>
                        <td className="py-3 pr-4">
                          {u.roles.map((r) => (
                            <span key={r.id} className="inline-block px-2 py-0.5 text-xs font-medium rounded-full bg-[#232527]/10 text-[#232527]">
                              {r.name}
                            </span>
                          ))}
                        </td>
                        <td className="py-3 pr-4">
                          <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                            u.status === 'ACTIVE' ? 'bg-[#232527]/10 text-[#232527]' : 'bg-[#f5f6f7] text-[#232527]/80'
                          }`}>
                            {u.status}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-xs text-[#8c8c8c] font-mono">
                          <div>Login: {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : '—'}</div>
                          <div>Updated: {u.updatedAt ? new Date(u.updatedAt).toLocaleDateString() : '—'}</div>
                        </td>
                        <td className="py-3 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => {
                              setEditUser(u);
                              setEditName(u.fullName);
                              setEditUsername(u.username);
                              setEditPhone(u.phone);
                              setEditBay(u.bayNumber ?? '');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-[#b7b2b3]/60 rounded-md hover:bg-[#232527]/8"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => { setResetUser(u); setResetPwd(''); setResetReason(''); }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-[#b7b2b3]/60 rounded-md hover:bg-[#232527]/8"
                          >
                            <Lock className="w-3 h-3" /> Reset Pwd
                          </button>
                          {u.id !== currentUser?.id && (
                            <>
                              <button
                                type="button"
                                onClick={() => { setChangeRoleUser(u); setNextRoleId(u.roles[0]?.id ?? roles[0]?.id ?? ''); }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#232527] bg-[#232527]/10 rounded-md hover:bg-[#f5f6f7]"
                              >
                                <UserCog className="w-3 h-3" /> Role
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmToggleUser(u)}
                                className="px-2 py-1 text-xs font-medium border border-[#b7b2b3]/60 rounded-md hover:bg-[#232527]/8"
                              >
                                {u.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'roles' && (
          <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#232527]">Role Management</h2>
              <p className="text-xs text-[#8c8c8c]">Dealership roles are system-managed and enforced by backend authorization.</p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {roles.map((r) => (
                <div key={r.id} className="border border-[#b7b2b3]/60 rounded-xl p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="font-display font-semibold text-[#232527]">{r.name}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#f5f6f7] text-[#232527]/80">{r.code}</span>
                    </div>
                    <p className="text-xs text-[#232527]/80 mt-1">{r.description}</p>
                    <p className="text-[11px] font-mono text-[#8c8c8c] mt-1">Scope: {r.accessScope ?? 'DEALERSHIP'}</p>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[#8c8c8c] pt-2 border-t border-[#b7b2b3]/30">
                    <span>{r.permissionCount} permissions · {r.employeeCount} staff</span>
                    <button
                      type="button"
                      onClick={() => { setMatrixRoleId(r.id); setTab('permissions'); }}
                      className="text-[#232527] font-medium hover:underline"
                    >
                      View Permissions →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'permissions' && (
          <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#232527]">Permission Overview</h2>
                <p className="text-xs text-[#8c8c8c]">Backend-enforced permission matrix by role, description, scope, and status.</p>
              </div>
              <select value={matrixRoleId} onChange={(e) => setMatrixRoleId(e.target.value)} className="px-3 py-2 text-[13.5px] border border-[#b7b2b3]/60 rounded-lg">
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.code})</option>)}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12.5px]">
                <thead className="border-b border-[#b7b2b3]/60 text-xs text-[#8c8c8c] uppercase">
                  <tr>
                    <th className="py-2 pr-3">Module</th>
                    <th className="py-2 pr-3">Permission</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3">Access Scope</th>
                    <th className="py-2 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#b7b2b3]/30">
                  {permissionModules.flatMap(([mod, perms]) =>
                    perms.map((p) => {
                      const enabled = matrixRolePerms.includes(p.code);
                      return (
                        <tr key={p.id}>
                          <td className="py-2 pr-3 capitalize text-[#232527]/80">{mod.replace('_', ' ')}</td>
                          <td className="py-2 pr-3 font-mono text-[#232527]">{p.code}</td>
                          <td className="py-2 pr-3 text-[#232527]/80">{p.description}</td>
                          <td className="py-2 pr-3 font-mono text-xs text-[#8c8c8c]">{p.accessScope ?? 'DEALERSHIP'}</td>
                          <td className="py-2 text-right">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${enabled ? 'bg-[#232527]/10 text-[#232527]' : 'bg-[#f5f6f7] text-[#8c8c8c]'}`}>
                              {enabled ? 'Enabled' : 'Disabled'}
                            </span>
                          </td>
                        </tr>
                      );
                    }),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#232527]">Immutable Audit Logs</h2>
                <p className="text-xs text-[#8c8c8c]">Persistent administrative and security events (read-only).</p>
              </div>
              <button type="button" onClick={() => void loadAdminData()} className="px-3 py-1.5 text-xs border border-[#b7b2b3]/60 rounded-lg hover:bg-[#232527]/8">Refresh</button>
            </div>
            {auditLogs.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#8c8c8c]">No audit log entries recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[12.5px]">
                  <thead className="border-b border-[#b7b2b3]/60 text-xs text-[#8c8c8c] uppercase">
                    <tr>
                      <th className="py-2 pr-3">Timestamp</th>
                      <th className="py-2 pr-3">Actor</th>
                      <th className="py-2 pr-3">Action</th>
                      <th className="py-2 pr-3">Target</th>
                      <th className="py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#b7b2b3]/30">
                    {auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="py-2.5 pr-3 font-mono text-[#8c8c8c] whitespace-nowrap">{new Date(l.created_at).toLocaleString()}</td>
                        <td className="py-2.5 pr-3">{l.actor_name} <span className="text-[#8c8c8c]">({l.actor_email})</span></td>
                        <td className="py-2.5 pr-3 font-mono font-semibold text-[#232527]">{l.action}</td>
                        <td className="py-2.5 pr-3 font-mono">{l.target_type}:{l.target_id}</td>
                        <td className="py-2.5 text-[#232527]/80">{l.reason ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'settings' && settings && (
          <form onSubmit={handleSaveSettings} className="bg-white border border-[#b7b2b3]/60 rounded-xl p-6 space-y-4 max-w-2xl">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#232527]">System Configuration</h2>
              <p className="text-xs text-[#8c8c8c]">Business-approved capacity, booking window, and notification settings.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#232527]/80">GS Daily Capacity</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={settings.gs_daily_capacity}
                  onChange={(e) => setSettings({ ...settings, gs_daily_capacity: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#232527]/80">Repair Daily Capacity</span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={settings.repair_daily_capacity}
                  onChange={(e) => setSettings({ ...settings, repair_daily_capacity: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#232527]/80">Booking Window (Days)</span>
                <input
                  type="number"
                  min={1}
                  max={14}
                  value={settings.booking_window_days}
                  onChange={(e) => setSettings({ ...settings, booking_window_days: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg font-mono"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm text-[#232527]/80">
              <input
                type="checkbox"
                checked={settings.operational_notifications_enabled}
                onChange={(e) => setSettings({ ...settings, operational_notifications_enabled: e.target.checked })}
              />
              Enable operational notifications &amp; reminders
            </label>
            <div className="pt-2">
              <button type="submit" disabled={savingSettings} className="px-4 py-2 text-sm font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527] disabled:opacity-50">
                {savingSettings ? 'Saving...' : 'Save Configuration'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Create Staff Modal */}
      <Modal open={createUserOpen} onClose={() => setCreateUserOpen(false)} title="Create Staff Account">
        <form onSubmit={handleCreateEmployee} className="space-y-3">
          {createdInviteToken && (
            <div className="p-3 bg-[#232527]/10 border border-[#232527]/40 rounded-lg text-xs text-[#232527] break-all">
              <strong>Invitation Token:</strong> <span className="font-mono">{createdInviteToken}</span>
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Full Name</span>
              <input value={empName} onChange={(e) => setEmpName(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Username</span>
              <input value={empUsername} onChange={(e) => setEmpUsername(e.target.value)} placeholder="auto from email" className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg font-mono" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Email</span>
              <input type="email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Phone</span>
              <input value={empPhone} onChange={(e) => setEmpPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Assigned Role</span>
              <select value={empRoleId} onChange={(e) => setEmpRoleId(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Account Status</span>
              <select value={empStatus} onChange={(e) => setEmpStatus(e.target.value as 'INVITED' | 'ACTIVE')} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">
                <option value="ACTIVE">ACTIVE</option>
                <option value="INVITED">INVITED</option>
              </select>
            </label>
          </div>
          {empStatus === 'ACTIVE' && (
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Initial Password (min 8 chars)</span>
              <input type="password" minLength={8} value={empInitPwd} onChange={(e) => setEmpInitPwd(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
            </label>
          )}
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setCreateUserOpen(false)} className="px-4 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527]">Create Staff</button>
          </div>
        </form>
      </Modal>

      {/* Edit Staff Modal */}
      <Modal open={Boolean(editUser)} onClose={() => setEditUser(null)} title={`Edit Staff · ${editUser?.fullName ?? ''}`}>
        <form onSubmit={handleEditStaff} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#232527]/80">Full Name</span>
            <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Username</span>
              <input value={editUsername} onChange={(e) => setEditUsername(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg font-mono" required />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[#232527]/80">Phone</span>
              <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#232527]/80">Bay Number (Technicians)</span>
            <input value={editBay} onChange={(e) => setEditBay(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" />
          </label>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setEditUser(null)} className="px-4 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#232527] rounded-lg">Save Changes</button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal open={Boolean(resetUser)} onClose={() => setResetUser(null)} title={`Reset Password · ${resetUser?.fullName ?? ''}`}>
        <form onSubmit={handleResetPassword} className="space-y-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#232527]/80">New Password (min 8 chars, mixed case + digit + symbol)</span>
            <input type="password" minLength={8} value={resetPwd} onChange={(e) => setResetPwd(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
          </label>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#232527]/80">Audit Reason</span>
            <input value={resetReason} onChange={(e) => setResetReason(e.target.value)} placeholder="e.g., User requested password reset" className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
          </label>
          <div className="pt-2 flex justify-end gap-2">
            <button type="button" onClick={() => setResetUser(null)} className="px-4 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#232527] rounded-lg">Reset Password</button>
          </div>
        </form>
      </Modal>

      {/* Change Role Modal */}
      <Modal open={Boolean(changeRoleUser)} onClose={() => setChangeRoleUser(null)} title={`Change Role · ${changeRoleUser?.fullName ?? ''}`}>
        <form onSubmit={handleChangeRole} className="space-y-4">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#232527]/80">New Role</span>
            <select value={nextRoleId} onChange={(e) => setNextRoleId(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <div>
            <div className="text-xs font-medium text-[#232527]/80 mb-1.5">Permissions ({nextRolePerms.length})</div>
            <div className="max-h-32 overflow-y-auto p-2.5 bg-[#f5f6f7] border border-[#b7b2b3]/60 rounded-lg flex flex-wrap gap-1.5">
              {nextRolePerms.map((p) => (
                <span key={p} className="font-mono text-[11px] px-2 py-0.5 bg-white border border-[#b7b2b3]/60 rounded">{p}</span>
              ))}
            </div>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-medium text-[#232527]/80">Reason for Role Change</span>
            <textarea rows={2} value={changeRoleReason} onChange={(e) => setChangeRoleReason(e.target.value)} className="w-full px-3 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg" required />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setChangeRoleUser(null)} className="px-4 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">Cancel</button>
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527]">Confirm Role Change</button>
          </div>
        </form>
      </Modal>

      {/* Confirm Activate / Deactivate Modal */}
      <Modal
        open={Boolean(confirmToggleUser)}
        onClose={() => setConfirmToggleUser(null)}
        title={confirmToggleUser?.status === 'ACTIVE' ? 'Confirm Account Deactivation' : 'Confirm Account Activation'}
      >
        <div className="space-y-4 text-sm text-[#232527]/80">
          <p>
            Are you sure you want to {confirmToggleUser?.status === 'ACTIVE' ? 'deactivate' : 'activate'}{' '}
            <strong>{confirmToggleUser?.fullName}</strong>?
          </p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setConfirmToggleUser(null)} className="px-4 py-2 text-sm border border-[#b7b2b3]/60 rounded-lg">Cancel</button>
            <button
              type="button"
              onClick={() => void handleConfirmToggleStatus()}
              className="px-4 py-2 text-sm font-medium text-white bg-[#232527] rounded-lg hover:bg-[#232527]"
            >
              Confirm
            </button>
          </div>
        </div>
      </Modal>
      </div>
    </div>
  );
}
