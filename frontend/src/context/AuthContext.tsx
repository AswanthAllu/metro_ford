import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { API_BASE } from '../services/apiClient';

export interface AuthRole {
  id: string;
  code: string;
  name: string;
}

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  fullName: string;
  phone: string;
  accountType: 'STAFF' | 'CUSTOMER';
  status: 'ACTIVE' | 'INACTIVE' | 'INVITED';
  branchId: string | null;
  branchName: string | null;
  roles: AuthRole[];
  permissions: string[];
  sessionId: string;
  employee?: {
    employeeCode: string;
    department: string;
    designation: string;
    skills: string[];
    roleGroup: string | null;
    bayNumber: string | null;
  };
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (identifier: string, password: string, rememberMe?: boolean, accountType?: 'CUSTOMER' | 'STAFF') => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  hasPermission: (code: string) => boolean;
  hasAnyPermission: (codes: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/me`, { credentials: 'include' });
      if (!res.ok) {
        setUser(null);
        return;
      }
      const json = await res.json();
      setUser(json?.data?.user ?? null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(async (identifier: string, password: string, _rememberMe = false, accountType?: 'CUSTOMER' | 'STAFF') => {
    try {
      const cleanEmail = identifier.trim().toLowerCase();
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg =
          typeof json?.error === 'string'
            ? json.error
            : json?.error?.message ?? json?.detail ?? 'Invalid credentials.';
        return { ok: false, error: errMsg };
      }

      const me = await fetch(`${API_BASE}/api/auth/me`, { credentials: 'include' });
      if (!me.ok) {
        return { ok: false, error: 'Unable to verify the authenticated account.' };
      }
      const verified = await me.json();
      if (!verified?.data?.user) {
        return { ok: false, error: 'Unexpected response from authentication server.' };
      }
      if (accountType && verified.data.user.accountType !== accountType) {
        await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {});
        return {
          ok: false,
          error: `This account is a ${verified.data.user.accountType} account. Please switch to the ${verified.data.user.accountType} tab.`,
        };
      }
      window.history.replaceState(null, '', '/');
      window.dispatchEvent(new PopStateEvent('popstate'));
      setUser(verified.data.user);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Unable to reach authentication server.' };
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include' });
    } finally {
      setUser(null);
    }
  }, []);

  const hasPermission = useCallback(
    (code: string) => Boolean(user?.permissions.includes(code)),
    [user],
  );

  const hasAnyPermission = useCallback(
    (codes: string[]) => Boolean(user && codes.some((c) => user.permissions.includes(c))),
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshMe, hasPermission, hasAnyPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

export function usePermissions() {
  const { user, hasPermission, hasAnyPermission } = useAuth();
  return {
    permissions: user?.permissions ?? [],
    roles: user?.roles ?? [],
    hasPermission,
    hasAnyPermission,
  };
}

export function PermissionGuard({
  permission,
  anyOf,
  fallback = null,
  children,
}: {
  permission?: string;
  anyOf?: string[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  const { hasPermission, hasAnyPermission } = usePermissions();
  const allowed = permission
    ? hasPermission(permission)
    : anyOf
      ? hasAnyPermission(anyOf)
      : true;
  return allowed ? <>{children}</> : <>{fallback}</>;
}

export function ProtectedRoute({
  permission,
  anyOf,
  children,
}: {
  permission?: string;
  anyOf?: string[];
  children: React.ReactNode;
}) {
  const { user, hasPermission, hasAnyPermission } = useAuth();
  if (!user) return null;
  const allowed = permission
    ? hasPermission(permission)
    : anyOf
      ? hasAnyPermission(anyOf)
      : true;
  if (!allowed) {
    return (
      <div className="bg-white border border-[#b7b2b3]/60 rounded-xl p-8 text-center max-w-lg mx-auto mt-10">
        <p className="text-xs font-mono uppercase tracking-wider text-[#ef4048] font-semibold">403 · Unauthorized</p>
        <h2 className="font-display text-xl font-semibold text-[#232527] mt-2">
          You do not have permission to access this module.
        </h2>
        <p className="text-sm text-[#8c8c8c] mt-2">
          Contact your Metro Ford Service Administrator if your role requires additional permissions.
        </p>
      </div>
    );
  }
  return <>{children}</>;
}

