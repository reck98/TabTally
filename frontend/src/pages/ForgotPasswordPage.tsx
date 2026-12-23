import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AuthLayout } from '../layouts/AuthLayout';
import { apiFetch, ApiError } from '../services/api';
import { useToast } from '../contexts/ToastContext';
import type { MessageResponse } from '../types';

export const ForgotPasswordPage: React.FC = () => {
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<MessageResponse>('/api/v1/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setDevCodeHint(res.dev_code || null);
      setStep('reset');
      showToast(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to send reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await apiFetch<MessageResponse>('/api/v1/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          code: code.trim(),
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      showToast('Password updated. Please sign in.');
      navigate('/login');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title={step === 'request' ? 'Reset your password' : 'Choose a new password'}
      subtitle={
        step === 'request'
          ? 'Enter your email and we will send a time-limited reset code.'
          : 'Enter the reset code from your email along with a new password.'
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

      {step === 'request' ? (
        <form onSubmit={handleRequest} className="space-y-4">
          <div>
            <label htmlFor="fp-email" className="tt-label">
              Email address
            </label>
            <input
              id="fp-email"
              type="email"
              required
              className="tt-input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting ? 'Sending code...' : 'Send reset code'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleReset} className="space-y-4">
          {devCodeHint && (
            <div className="px-3.5 py-2 rounded-lg bg-cream-light border border-beige text-xs text-burgundy font-medium">
              Dev mode code: <span className="tabular-nums font-bold">{devCodeHint}</span>
            </div>
          )}
          <div>
            <label htmlFor="rp-code" className="tt-label">
              Reset code
            </label>
            <input
              id="rp-code"
              type="text"
              required
              className="tt-input text-center tracking-[0.35em] font-semibold tabular-nums"
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
            />
          </div>
          <div>
            <label htmlFor="rp-new" className="tt-label">
              New password
            </label>
            <input
              id="rp-new"
              type="password"
              required
              minLength={8}
              className="tt-input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="rp-confirm" className="tt-label">
              Confirm new password
            </label>
            <input
              id="rp-confirm"
              type="password"
              required
              minLength={8}
              className="tt-input"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </div>
          <button type="submit" disabled={submitting} className="tt-btn-primary w-full">
            {submitting ? 'Updating...' : 'Update password'}
          </button>
        </form>
      )}

      <p className="mt-6 text-center text-sm text-brown-muted">
        <Link to="/login" className="font-semibold text-burgundy hover:underline">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  );
};
