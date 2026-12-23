import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LogOut, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { Modal } from '../components/Modal';

export const SettingsPage: React.FC = () => {
  const { user, refreshUser, logout } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [username, setUsername] = useState(user?.username || '');
  const [email, setEmail] = useState(user?.email || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await apiFetch('/api/v1/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ username: username.trim(), email: email.trim() }),
      });
      await refreshUser();
      showToast('Profile updated.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to update profile', 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      showToast('New passwords do not match.', 'error');
      return;
    }
    setSavingPassword(true);
    try {
      await apiFetch('/api/v1/users/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
          confirm_password: confirmPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('Password updated and other sessions revoked.');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Failed to change password', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    try {
      await apiFetch('/api/v1/users/me', {
        method: 'DELETE',
        body: JSON.stringify({
          confirmation: deleteConfirm.trim(),
          password: deletePassword || undefined,
        }),
      });
      await logout();
      showToast('Account deleted.');
      navigate('/login');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Could not delete account', 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-8 max-w-2xl">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-medium text-brown">Settings</h1>
        <p className="mt-1 text-[15px] text-brown-muted">Manage your profile, password, and account security.</p>
      </div>

      {/* Profile */}
      <form onSubmit={handleSaveProfile} className="tt-card p-6 space-y-4">
        <h2 className="font-display text-2xl font-medium text-brown">Profile</h2>
        <div>
          <label htmlFor="set-username" className="tt-label">Username</label>
          <input
            id="set-username"
            type="text"
            required
            className="tt-input"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="set-email" className="tt-label">Email address</label>
          <input
            id="set-email"
            type="email"
            required
            className="tt-input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="pt-2">
          <button type="submit" disabled={savingProfile} className="tt-btn-primary">
            {savingProfile ? 'Saving...' : 'Save profile'}
          </button>
        </div>
      </form>

      {/* Password */}
      <form onSubmit={handleChangePassword} className="tt-card p-6 space-y-4">
        <h2 className="font-display text-2xl font-medium text-brown">Change password</h2>
        <div>
          <label htmlFor="cp-current" className="tt-label">Current password</label>
          <input
            id="cp-current"
            type="password"
            required
            className="tt-input"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="cp-new" className="tt-label">New password</label>
          <input
            id="cp-new"
            type="password"
            required
            minLength={8}
            className="tt-input"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
        </div>
        <div>
          <label htmlFor="cp-confirm" className="tt-label">Confirm new password</label>
          <input
            id="cp-confirm"
            type="password"
            required
            minLength={8}
            className="tt-input"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </div>
        <div className="pt-2">
          <button type="submit" disabled={savingPassword} className="tt-btn-primary">
            {savingPassword ? 'Updating...' : 'Update password'}
          </button>
        </div>
      </form>

      {/* Session & Danger Zone */}
      <div className="tt-card p-6 space-y-4">
        <h2 className="font-display text-2xl font-medium text-brown">Session & account</h2>
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
            className="tt-btn-secondary"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-lg border border-[#E8B8B8] bg-[#FCEEEE] text-[#991B1B] text-[15px] font-medium hover:bg-[#F9DADA]"
          >
            <Trash2 className="w-4 h-4" />
            Delete account
          </button>
        </div>
      </div>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete account"
        description="This permanently deletes your account, outings, and history."
      >
        <form onSubmit={handleDeleteAccount} className="space-y-4">
          <div>
            <label htmlFor="del-pw" className="tt-label">Password (if set)</label>
            <input
              id="del-pw"
              type="password"
              className="tt-input"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="del-confirm" className="tt-label">Type DELETE to confirm</label>
            <input
              id="del-confirm"
              type="text"
              required
              className="tt-input"
              placeholder="DELETE"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
            />
          </div>
          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-2">
            <button type="button" onClick={() => setDeleteOpen(false)} className="tt-btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              disabled={deleting || deleteConfirm !== 'DELETE'}
              className="min-h-[44px] px-5 rounded-lg bg-[#991B1B] text-white font-medium disabled:opacity-50"
            >
              {deleting ? 'Deleting...' : 'Delete permanently'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
