import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Loader2, ShieldCheck, UserPlus } from 'lucide-react';

interface RegistrationViewProps {
  onBackToLogin: (prefillEmail?: string, successMessage?: string) => void;
}

interface FieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function RegistrationView({ onBackToLogin }: RegistrationViewProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const validate = (): boolean => {
    const errors: FieldErrors = {};
    if (!fullName.trim()) {
      errors.fullName = 'Full name is required.';
    }
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      errors.email = 'Email address is required.';
    } else if (!EMAIL_RE.test(cleanEmail)) {
      errors.email = 'Please enter a valid email address.';
    }
    if (!password) {
      errors.password = 'Password is required.';
    } else if (password.length < 8) {
      errors.password = 'Password must be at least 8 characters.';
    }
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password.';
    } else if (password !== confirmPassword) {
      errors.confirmPassword = 'Passwords do not match.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setApiError(null);
    setSuccessMsg(null);
    if (!validate()) return;

    setLoading(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: fullName.trim(),
          email: email.trim().toLowerCase(),
          password,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg =
          typeof json?.error === 'string'
            ? json.error
            : json?.error?.message ?? json?.detail ?? 'Registration failed. Please check your details.';
        setApiError(errMsg);
        return;
      }

      const msg = json?.data?.message ?? 'Customer account created successfully. You can now sign in.';
      setSuccessMsg(msg);
      const registeredEmail = email.trim().toLowerCase();
      window.setTimeout(() => {
        onBackToLogin(registeredEmail, msg);
      }, 900);
    } catch {
      setApiError('Unable to reach the authentication server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const inputClass = (hasError?: string) =>
    `w-full h-10 px-3.5 text-[14px] bg-white border rounded-lg transition-colors duration-200 focus:outline-none focus:ring-2 ${
      hasError
        ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
        : 'border-slate-200 hover:border-slate-300 focus:border-[#007FB2] focus:ring-[#007FB2]/15'
    }`;

  return (
    <div className="min-h-screen mfs-auth-backdrop flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mfs-card-enter">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#e6f6fc] border border-[#b9e6f8] text-[#0D416B] text-xs font-semibold tracking-wide uppercase">
          <ShieldCheck className="w-4 h-4 text-[#007FB2]" />
          Metro Ford Service Portal
        </div>
        <h1 className="mt-4 font-display text-2xl font-semibold text-[#1b2430]">
          Create your customer account
        </h1>
        <p className="mt-1.5 text-sm text-slate-600">
          Register to book Ford service appointments and track your vehicle history.
        </p>
      </div>

      <div className="mt-7 sm:mx-auto sm:w-full sm:max-w-md mfs-card-enter">
        <div className="bg-white/95 backdrop-blur-md border border-slate-200/90 rounded-xl shadow-lg p-6 sm:p-8">
          {apiError && (
            <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-[13.5px] text-red-800">
              {apiError}
            </div>
          )}

          {successMsg && (
            <div role="status" className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-[13.5px] text-emerald-800 flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="space-y-4 mfs-form-switch">
            <div>
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Full Name</span>
                <input
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: undefined }));
                  }}
                  placeholder="Aarav Sharma"
                  className={inputClass(fieldErrors.fullName)}
                  required
                />
              </label>
              {fieldErrors.fullName && <p className="mt-1 text-xs text-red-600">{fieldErrors.fullName}</p>}
            </div>

            <div>
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Email Address</span>
                <input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: undefined }));
                  }}
                  placeholder="customer@example.com"
                  className={inputClass(fieldErrors.email)}
                  required
                />
              </label>
              {fieldErrors.email && <p className="mt-1 text-xs text-red-600">{fieldErrors.email}</p>}
            </div>

            <div>
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Password</span>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: undefined }));
                    }}
                    placeholder="Minimum 8 characters"
                    className={`${inputClass(fieldErrors.password)} pr-10`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
              {fieldErrors.password && <p className="mt-1 text-xs text-red-600">{fieldErrors.password}</p>}
            </div>

            <div>
              <label className="block space-y-1">
                <span className="text-[13.5px] font-medium text-slate-700">Confirm Password</span>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (fieldErrors.confirmPassword) setFieldErrors((p) => ({ ...p, confirmPassword: undefined }));
                    }}
                    placeholder="Re-enter your password"
                    className={`${inputClass(fieldErrors.confirmPassword)} pr-10`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </label>
              {fieldErrors.confirmPassword && <p className="mt-1 text-xs text-red-600">{fieldErrors.confirmPassword}</p>}
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-[14px] font-medium text-white bg-[#007FB2] rounded-lg hover:bg-[#006891] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed transition-all duration-150"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <UserPlus className="w-4 h-4" />
                  <span>Create Customer Account</span>
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-100 text-center text-[13px] text-slate-600">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => onBackToLogin()}
              className="text-[#007FB2] font-medium hover:underline"
            >
              Back to Login
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
