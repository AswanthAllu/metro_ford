import React, { useState } from 'react';
import { Check, CircleUserRound, Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { RegistrationView } from './RegistrationView';
import { FordLogo } from './ui/FordLogo';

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
    <div className="min-h-screen mfs-login-backdrop flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[780px] grid grid-cols-1 md:grid-cols-2 shadow-[0_20px_50px_rgba(0,0,0,0.45)] overflow-hidden rounded-[2px] mfs-card-enter">
        {/* Left Translucent Cyan Welcome Panel */}
        <div className="relative flex flex-col justify-between p-8 sm:p-10 bg-[#00aae7]/80 backdrop-blur-[2px] text-white min-h-[240px] md:min-h-[470px]">
          <div className="hidden md:block" aria-hidden="true" />

          <div className="my-auto text-right leading-[1.35] tracking-tight">
            <p className="text-[21px] sm:text-[23px] font-light text-white/95">Welcome to</p>
            <p className="text-[21px] sm:text-[23px] font-light text-white">Metro Ford Service</p>
            <p className="text-[21px] sm:text-[23px] font-light text-white/95">where everything</p>
            <p className="text-[21px] sm:text-[23px] font-light text-white/95">
              is for <span className="font-semibold text-white">you!</span>
            </p>
          </div>

          <div className="pt-6 text-right text-[11px] text-white/90 tracking-wide">
            Built by <span className="font-semibold text-white">Miracle</span> for Metro Ford!
          </div>
        </div>

        {/* Right Dark Charcoal Login Panel */}
        <div className="bg-[#232527] text-white p-8 sm:p-10 flex flex-col justify-between min-h-[470px]">
          <div>
            {/* Brand Lockup */}
            <div className="text-center">
              <div className="inline-flex flex-col items-center">
                <FordLogo className="w-16 h-6.5 mb-2" />
                <span className="font-display text-[20px] font-extrabold tracking-wide leading-none text-white">
                  METRO FORD
                </span>
                <span className="mt-1 text-[9.5px] font-semibold tracking-[0.22em] uppercase text-[#00aae7]">
                  SERVICE PORTAL
                </span>
              </div>

              <h1 className="mt-6 text-[15px] font-normal text-white/95 font-sans tracking-normal">
                {mode === 'LOGIN' && 'Login to your account'}
                {mode === 'FORGOT' && 'Reset your password'}
                {mode === 'RESET' && 'Set your new password'}
              </h1>
            </div>

            {error && (
              <div className="mt-4 px-3 py-2 rounded-[2px] bg-[#ef4048]/15 border border-[#ef4048]/50 text-[12.5px] text-white">
                {error}
              </div>
            )}
            {info && (
              <div className="mt-4 px-3 py-2 rounded-[2px] bg-[#00aae7]/15 border border-[#00aae7]/50 text-[12.5px] text-white break-all">
                {info}
              </div>
            )}

            {mode === 'LOGIN' && (
              <div className="mt-5 space-y-5">
                {/* Customer / Staff Segmented Toggle */}
                <div
                  role="tablist"
                  aria-label="Sign in account type"
                  className="relative grid grid-cols-2 p-0.5 bg-[#1a1c1e] border border-[#8c8c8c]/30 rounded-[2px]"
                >
                  <span
                    aria-hidden="true"
                    className={`absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-[2px] bg-[#2368a0] transition-transform duration-200 ease-out ${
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
                    className={`relative z-10 py-1.5 text-[11px] font-semibold tracking-wider rounded-[2px] transition-colors duration-200 ${
                      loginType === 'CUSTOMER' ? 'text-white' : 'text-[#8c8c8c] hover:text-white'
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
                    className={`relative z-10 py-1.5 text-[11px] font-semibold tracking-wider rounded-[2px] transition-colors duration-200 ${
                      loginType === 'STAFF' ? 'text-white' : 'text-[#8c8c8c] hover:text-white'
                    }`}
                  >
                    STAFF
                  </button>
                </div>

                <form key={loginType} onSubmit={handleLogin} className="space-y-5 mfs-form-switch">
                  {/* Username / Email */}
                  <div className="relative flex items-center border-b border-[#8c8c8c]/40 focus-within:border-[#00aae7] transition-colors">
                    <CircleUserRound className="w-4 h-4 text-[#00aae7] shrink-0 mr-2.5" strokeWidth={1.75} />
                    <input
                      type="text"
                      autoComplete="username"
                      aria-label={loginType === 'CUSTOMER' ? 'Customer Email' : 'Username'}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={loginType === 'CUSTOMER' ? 'Customer Email' : 'Username'}
                      className="w-full py-2 text-[13.5px] bg-transparent text-white placeholder:text-[#8c8c8c] focus:outline-none"
                      required
                    />
                  </div>

                  {/* Password */}
                  <div className="relative flex items-center border-b border-[#8c8c8c]/40 focus-within:border-[#00aae7] transition-colors">
                    <Lock className="w-4 h-4 text-[#00aae7] shrink-0 mr-2.5" strokeWidth={1.75} />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      aria-label="Password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter Password"
                      className="w-full py-2 pr-8 text-[13.5px] bg-transparent text-white placeholder:text-[#8c8c8c] focus:outline-none"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-0 top-1/2 -translate-y-1/2 p-1 text-[#8c8c8c] hover:text-white transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  {/* Login Button */}
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 text-[13.5px] font-medium text-white bg-[#00aae7] hover:bg-[#2368a0] rounded-[2px] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {loading ? 'Signing in...' : 'Login'}
                  </button>

                  {/* Remember Me & Forgot Password */}
                  <div className="flex items-center justify-between text-[12px] pt-1">
                    <label className="inline-flex items-center gap-2 text-[#b7b2b3] cursor-pointer select-none">
                      <span className="relative inline-flex items-center justify-center w-4 h-4">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="peer sr-only"
                        />
                        <span className="w-4 h-4 border border-[#00aae7] rounded-[2px] bg-transparent peer-checked:bg-[#00aae7]/15 transition-colors flex items-center justify-center">
                          {rememberMe && <Check className="w-3 h-3 text-[#00aae7]" strokeWidth={2.75} />}
                        </span>
                      </span>
                      Remember me
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setMode('FORGOT');
                      }}
                      className="text-[#b7b2b3] hover:text-white transition-colors cursor-pointer"
                    >
                      Forgot Password?
                    </button>
                  </div>

                  {/* Customer Sign Up */}
                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setInfo(null);
                        setMode('REGISTER');
                      }}
                      className="text-[12px] text-[#00aae7] hover:underline transition-colors cursor-pointer"
                    >
                      New customer? Sign Up
                    </button>
                  </div>
                </form>
              </div>
            )}

            {mode === 'FORGOT' && (
              <form onSubmit={handleForgot} className="mt-6 space-y-5 mfs-form-switch">
                <div className="relative flex items-center border-b border-[#8c8c8c]/40 focus-within:border-[#00aae7] transition-colors">
                  <CircleUserRound className="w-4 h-4 text-[#00aae7] shrink-0 mr-2.5" strokeWidth={1.75} />
                  <input
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="Account Email"
                    className="w-full py-2 text-[13.5px] bg-transparent text-white placeholder:text-[#8c8c8c] focus:outline-none"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 text-[13.5px] font-medium text-white bg-[#00aae7] hover:bg-[#2368a0] rounded-[2px] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loading ? 'Generating...' : 'Request Reset Token'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('LOGIN');
                  }}
                  className="w-full text-[12px] text-[#b7b2b3] hover:text-white transition-colors cursor-pointer"
                >
                  Back to Login
                </button>
              </form>
            )}

            {mode === 'RESET' && (
              <form onSubmit={handleReset} className="mt-6 space-y-5 mfs-form-switch">
                <input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Reset Token"
                  className="w-full py-2 text-[13px] font-mono bg-transparent text-white placeholder:text-[#8c8c8c] border-b border-[#8c8c8c]/40 focus:border-[#00aae7] focus:outline-none transition-colors"
                  required
                />
                <div className="relative flex items-center border-b border-[#8c8c8c]/40 focus-within:border-[#00aae7] transition-colors">
                  <Lock className="w-4 h-4 text-[#00aae7] shrink-0 mr-2.5" strokeWidth={1.75} />
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New Password (min 8 chars)"
                    className="w-full py-2 text-[13.5px] bg-transparent text-white placeholder:text-[#8c8c8c] focus:outline-none"
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 text-[13.5px] font-medium text-white bg-[#00aae7] hover:bg-[#2368a0] rounded-[2px] disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {loading ? 'Updating...' : 'Set Password & Activate'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setMode('LOGIN');
                  }}
                  className="w-full text-[12px] text-[#b7b2b3] hover:text-white transition-colors cursor-pointer"
                >
                  Back to Login
                </button>
              </form>
            )}
          </div>

          <div className="pt-6 text-center text-[11px] text-[#8c8c8c]">
            © 2026 Metro Ford Service · Built by Miracle
          </div>
        </div>
      </div>
    </div>
  );
}
