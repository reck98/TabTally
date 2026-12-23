import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { AuthLayout } from '../layouts/AuthLayout';
import { apiFetch, ApiError } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { AuthResponse, MessageResponse } from '../types';

export const RegisterPage: React.FC = () => {
  const { setSession } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<'form' | 'verify'>('form');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<MessageResponse>('/api/v1/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim(),
          email: email.trim(),
          password,
          confirm_password: confirmPassword,
        }),
      });
      if (res.requires_verification === false) {
        showToast('Account created. You can now sign in.');
        navigate('/login');
        return;
      }
      setDevCodeHint(res.dev_code || null);
      setStep('verify');
      showToast('Verification code sent to your email.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to register. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const auth = await apiFetch<AuthResponse>('/api/v1/auth/verify-email', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), code: code.trim() }),
      });
      setSession(auth);
      showToast('Email verified. Welcome to TabTally.');
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid or expired code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    setError(null);
    try {
      const res = await apiFetch<MessageResponse>('/api/v1/auth/resend-verification', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setDevCodeHint(res.dev_code || null);
      showToast(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not resend code.');
    }
  };

  return (
    <AuthLayout
      title={step === 'form' ? 'Create your account' : 'Verify your email'}
      subtitle={
        step === 'form'
          ? 'Start tracking outings and splitting bills accurately.'
          : 'Enter the 6-digit code sent to your inbox to finish setup.'
      }
    >
      {error && (
        <div
          role="alert"
          className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#FCEEEE] border border-[#E8B8B8] text-sm text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {step === 'form' ? (
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label htmlFor="reg-username" className="tt-label">
              Username
            </label>
            <input
              id="reg-username"
              type="text"
              required
              minLength={3}
              maxLength={30}
              autoComplete="username"
              className="tt-input"
              placeholder="aashish"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="reg-email" className="tt-label">
              Email address
            </label>
            <input
              id="reg-email"
              type="email"
              required
              autoComplete="email"
              className="tt-input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="reg-password" className="tt-label">
              Password
            </label>
            <input
              id="reg-password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="tt-input"
              placeholder="8+ chars, upper, lower, and a number"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="reg-confirm" className="tt-label">
              Confirm password
            </label>
            <input
              id="reg-confirm"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="tt-input"
              placeholder="Repeat your password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>

          <button type="submit" disabled={submitting} className="tt-btn-primary w-full mt-2">
            {submitting ? 'Creating account...' : 'Create account'}
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerify} className="space-y-4">
          <div className="px-3.5 py-2.5 rounded-lg bg-cream-light border border-beige text-sm text-brown">
            Sent to <span className="font-semibold">{email}</span>.
            {devCodeHint && (
              <div className="mt-1.5 text-xs text-burgundy font-medium">
                Dev mode code (not shown in production): <span className="tabular-nums font-bold">{devCodeHint}</span>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="ver-code" className="tt-label">
              6-digit verification code
            </label>
            <input
              id="ver-code"
              type="text"
              inputMode="numeric"
              required
              maxLength={6}
              className="tt-input text-center tracking-[0.4em] font-semibold text-lg tabular-nums"
              placeholder="000000"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
          <button type="submit" disabled={submitting || code.length < 6} className="tt-btn-primary w-full">
            {submitting ? 'Verifying...' : 'Verify email'}
          </button>
          <button type="button" onClick={handleResend} className="tt-btn-secondary w-full">
            Resend verification code
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-brown-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-burgundy hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};
