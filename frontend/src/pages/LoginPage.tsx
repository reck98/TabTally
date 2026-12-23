import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Mail, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { AuthLayout } from '../layouts/AuthLayout';
import { apiFetch, ApiError } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AuthResponse, MessageResponse } from '../types';

type LoginMode = 'password' | 'otp';

export const LoginPage: React.FC = () => {
  const { setSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mode, setMode] = useState<LoginMode>('password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpEmail, setOtpEmail] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const auth = await apiFetch<AuthResponse>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      setSession(auth);
      showToast(`Welcome back, ${auth.user.username}`);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<MessageResponse>('/api/v1/auth/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email: otpEmail.trim() }),
      });
      setOtpSent(true);
      setDevCodeHint(res.dev_code || null);
      showToast(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send sign-in code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const auth = await apiFetch<AuthResponse>('/api/v1/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ email: otpEmail.trim(), code: otpCode.trim() }),
      });
      setSession(auth);
      showToast(`Welcome back, ${auth.user.username}`);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or expired code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in to TabTally"
      subtitle="Choose password or a one-time email code to access your outings."
    >
      {/* Method switcher */}
      <div
        className="grid grid-cols-2 p-1 rounded-lg bg-cream border border-beige mb-6"
        role="tablist"
        aria-label="Sign-in method"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'password'}
          onClick={() => {
            setMode('password');
            setError(null);
          }}
          className={`flex items-center justify-center gap-2 h-10 rounded-md text-sm font-medium transition-colors ${
            mode === 'password'
              ? 'bg-white text-brown shadow-sm border border-beige/70'
              : 'text-brown-muted hover:text-brown'
          }`}
        >
          <KeyRound className="w-4 h-4" />
          Password
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'otp'}
          onClick={() => {
            setMode('otp');
            setError(null);
          }}
          className={`flex items-center justify-center gap-2 h-10 rounded-md text-sm font-medium transition-colors ${
            mode === 'otp'
              ? 'bg-white text-brown shadow-sm border border-beige/70'
              : 'text-brown-muted hover:text-brown'
          }`}
        >
          <Mail className="w-4 h-4" />
          Email OTP
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#FCEEEE] border border-[#E8B8B8] text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {mode === 'password' ? (
        <form onSubmit={handlePasswordLogin} className="space-y-4">
          <div>
            <label htmlFor="login-identifier" className="tt-label">
              Username or email
            </label>
            <input
              id="login-identifier"
              type="text"
              required
              autoComplete="username"
              className="tt-input"
              placeholder="aashish or you@example.com"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="login-password" className="text-[13px] font-medium text-brown">
                Password
              </label>
              <Link to="/forgot-password" className="text-xs font-medium text-burgundy hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                className="tt-input pr-11"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-brown-muted hover:text-brown"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button type="submit" disabled={submitting} className="tt-btn-primary w-full mt-2">
            {submitting ? 'Signing in...' : 'Sign in'}
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      ) : !otpSent ? (
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <div>
            <label htmlFor="otp-email" className="tt-label">
              Registered email address
            </label>
            <input
              id="otp-email"
              type="email"
              required
              autoComplete="email"
              className="tt-input"
              placeholder="you@example.com"
              value={otpEmail}
              onChange={(e) => setOtpEmail(e.target.value)}
            />
          </div>
          <p className="text-xs text-brown-muted">
            We will send a 6-digit one-time code that expires in 10 minutes.
          </p>
          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting ? 'Sending code...' : 'Send sign-in code'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-4">
          <div className="px-3.5 py-2.5 rounded-lg bg-cream-light border border-beige text-sm text-brown">
            Code sent to <span className="font-semibold">{otpEmail}</span>.
            {devCodeHint && (
              <div className="mt-1.5 text-xs text-burgundy font-medium">
                Dev mode code (not shown in production): <span className="tabular-nums font-bold">{devCodeHint}</span>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="otp-code" className="tt-label">
              6-digit sign-in code
            </label>
            <input
              id="otp-code"
              type="text"
              inputMode="numeric"
              required
              maxLength={6}
              className="tt-input text-center tracking-[0.4em] font-semibold text-lg tabular-nums"
              placeholder="000000"
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
          <button type="submit" disabled={submitting || otpCode.length < 6} className="tt-btn-primary w-full">
            {submitting ? 'Verifying...' : 'Verify and sign in'}
          </button>
          <button
            type="button"
            onClick={() => {
              setOtpSent(false);
              setOtpCode('');
              setError(null);
            }}
            className="tt-btn-secondary w-full"
          >
            Use a different email
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-brown-muted">
        New to TabTally?{' '}
        <Link to="/register" className="font-semibold text-burgundy hover:underline">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
};
