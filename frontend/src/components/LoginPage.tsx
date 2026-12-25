import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { RegistrationView } from './RegistrationView';

export function LoginPage() {
  const { login } = useAuth();
  const [mode, setMode] = useState<'LOGIN' | 'FORGOT' | 'RESET' | 'REGISTER'>('LOGIN');
  const [loginType, setLoginType] = useState<'CUSTOMER' | 'STAFF'>('STAFF');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');

  if (mode === 'REGISTER') {
    return (
      <RegistrationView
        onBackToLogin={(prefillEmail, successMessage) => {
          if (prefillEmail) setIdentifier(prefillEmail);
          if (successMessage) setInfo(successMessage);
          if (prefillEmail) setLoginType('CUSTOMER');
          setError(null);
          setMode('LOGIN');
        }}
      />
    );
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!identifier.trim() || !password) {
      setError('Please enter both your email/username and password.');
      return;
    }
    setLoading(true);
    const res = await login(identifier.trim(), password, rememberMe, loginType);
    setLoading(false);
    if (!res.ok) {
      setError(res.error ?? 'Invalid credentials.');
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.detail ?? json?.error ?? 'Request failed.');
      } else {
        setInfo(
          json?.data?.devResetToken
            ? `Reset token (dev): ${json.data.devResetToken}`
            : json?.data?.message ?? 'Check your email for reset instructions.',
        );
        if (json?.data?.devResetToken) {
          setResetToken(json.data.devResetToken);
          setMode('RESET');
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.detail ?? json?.error ?? 'Unable to reset password.');
      } else {
        setInfo(json?.data?.message ?? 'Password updated. Please sign in.');
        setMode('LOGIN');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen mfs-auth-backdrop flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mfs-card-enter">
        <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-[#e6f6fc] border border-[#b9e6f8] text-[#0d416b] text-xs font-semibold tracking-wide uppercase">
          <ShieldCheck className="w-4 h-4 text-[#007fb2]" />
          Metro Ford Service Portal
        </div>
        <h1 className="mt-4 font-display text-2xl font-semibold text-[#1b2430]">
          {mode === 'LOGIN' && 'Sign in to your dealership account'}
          {mode === 'FORGOT' && 'Reset your password'}
          {mode === 'RESET' && 'Set your new password'}
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          {mode === 'LOGIN'
            ? 'Your dashboard and permissions are assigned automatically by your account role.'
            : 'Metro Ford Service · Authorized Access'}
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md mfs-card-enter">
        <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-lg p-6 sm:p-8">
          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-[13.5px] text-red-800">
              {error}
            </div>
          )}
          {info && (
            <div className="mb-4 p-3 rounded-lg bg-[#e6f6fc] border border-[#b9e6f8] text-[13.5px] text-[#0d416b] break-all">
              {info}
            </div>
          )}

          {mode === 'LOGIN' && (
            <div className="space-y-4">
              {/* Customer / Staff Segmented Toggle */}
              <div
                role="tablist"
                aria-label="Sign in account type"
                className="relative grid grid-cols-2 p-1 bg-slate-100 border border-slate-200 rounded-lg"
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-md bg-[#007FB2] shadow-sm transition-transform duration-200 ease-out ${
                    loginType === 'STAFF' ? 'translate-x-full' : 'translate-x-0'
                  }`}
                />
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginType === 'CUSTOMER'}
                  onClick={() => {
                    setLoginType('CUSTOMER');
                    setError(null);
                  }}
                  className={`relative z-10 py-2 text-[13px] font-semibold tracking-wide rounded-md transition-colors duration-200 ${
                    loginType === 'CUSTOMER' ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  CUSTOMER
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginType === 'STAFF'}
                  onClick={() => {
                    setLoginType('STAFF');
                    setError(null);
                  }}
                  className={`relative z-10 py-2 text-[13px] font-semibold tracking-wide rounded-md transition-colors duration-200 ${
                    loginType === 'STAFF' ? 'text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  STAFF
                </button>
              </div>

              <form key={loginType} onSubmit={handleLogin} className="space-y-4 mfs-form-switch">
                <label className="block space-y-1">
                  <span className="text-[13.5px] font-medium text-slate-700">
                    {loginType === 'CUSTOMER' ? 'Customer Email' : 'Staff Email or Username'}
                  </span>
                  <input
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={loginType === 'CUSTOMER' ? 'aarav.sharma@example.com' : 'name@metroford.com'}
                    className="w-full px-3.5 py-2.5 text-[14px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#007FB2] focus:ring-2 focus:ring-[#007FB2]/15 transition-colors"
                    required
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[13.5px] font-medium text-slate-700">Password</span>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full px-3.5 py-2.5 pr-10 text-[14px] bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#007FB2] focus:ring-2 focus:ring-[#007FB2]/15 transition-colors"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </label>

                <div className="flex items-center justify-between text-[13px]">
                  <label className="inline-flex items-center gap-2 text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300 text-[#007fb2]"
                    />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setMode('FORGOT');
                    }}
                    className="text-[#0077a8] font-medium hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-[14px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891] disabled:opacity-60 transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  {loading ? 'Signing in...' : loginType === 'CUSTOMER' ? 'Sign In as Customer' : 'Sign In as Staff'}
                </button>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-center text-[13px] text-slate-600">
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setInfo(null);
                      setMode('REGISTER');
                    }}
                    className="inline-flex items-center gap-1.5 text-[#0077a8] font-medium hover:underline"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    Customer Sign Up
                  </button>
                </div>
              </form>
            </div>
          )}

          {mode === 'FORGOT' && (
            <form onSubmit={handleForgot} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Account Email</span>
                <input
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-[14px] border border-slate-200 rounded-lg"
                  required
                />
              </label>
              <button
                type="submit"
                disabled={loading}
                className="w-full px-4 py-2.5 text-[14px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]"
              >
                {loading ? 'Generating...' : 'Request Reset Token'}
              </button>
              <button
                type="button"
                onClick={() => setMode('LOGIN')}
                className="w-full text-[13px] text-slate-600 hover:text-slate-900"
              >
                Back to Login
              </button>
            </form>
          )}

          {mode === 'RESET' && (
            <form onSubmit={handleReset} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Reset Token</span>
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-[13.5px] font-mono border border-slate-200 rounded-lg"
                  required
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">New Password (min 8 chars)</span>
                <input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-[14px] border border-slate-200 rounded-lg"
                  required
                />
              </label>
              <button
                type="submit"
                disabled={loading}
                className="w-full px-4 py-2.5 text-[14px] font-medium text-white bg-[#007fb2] rounded-lg hover:bg-[#006891]"
              >
                {loading ? 'Updating...' : 'Set Password & Activate'}
              </button>
              <button
                type="button"
                onClick={() => setMode('LOGIN')}
                className="w-full text-[13px] text-slate-600 hover:text-slate-900"
              >
                Back to Login
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
