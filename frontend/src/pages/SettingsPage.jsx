import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  User,
  Lock,
  Sun,
  Moon,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Save,
  Key
} from 'lucide-react';
import { updateProfile, changePassword } from '../lib/api';
import { supabaseUpdatePassword } from '../lib/supabase';

export default function SettingsPage() {
  const { user, token, isSupabase, updateUser } = useAuth();
  const { theme, setTheme } = useTheme();

  // Profile Form State
  const [name, setName] = useState(user?.name || '');
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileError, setProfileError] = useState('');

  // Password Form State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    if (!name.trim()) {
      setProfileError('Display name cannot be empty.');
      return;
    }

    try {
      setProfileLoading(true);
      const updated = await updateProfile(name.trim());
      updateUser({ ...user, name: updated.name });
      setProfileSuccess('Display name successfully updated.');
    } catch (err) {
      setProfileError(err.message || 'Failed to update profile.');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!isSupabase && !currentPassword) {
      setPasswordError('Please provide your current password.');
      return;
    }

    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    try {
      setPasswordLoading(true);
      if (isSupabase) {
        await supabaseUpdatePassword(token, newPassword);
      } else {
        await changePassword(currentPassword, newPassword);
      }
      setPasswordSuccess('Password successfully updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setPasswordError(err.message || 'Failed to update password.');
    } finally {
      setPasswordLoading(false);
    }
  };

  return (
    <div className="neu-settings-container">
      <div className="neu-settings-header">
        <h1 className="neu-page-title">Account Settings</h1>
        <p className="neu-page-subtitle">Manage your profile, authentication credentials, and theme preferences.</p>
      </div>

      <div className="neu-settings-grid">
        {/* Profile Card */}
        <div className="neu-card neu-settings-card">
          <div className="neu-card-header">
            <User size={20} color="var(--primary)" />
            <h2 className="neu-card-title">Profile Information</h2>
          </div>

          {profileSuccess && (
            <div className="neu-alert neu-alert-success">
              <CheckCircle2 size={16} />
              <span>{profileSuccess}</span>
            </div>
          )}
          {profileError && (
            <div className="neu-alert neu-alert-danger">
              <AlertCircle size={16} />
              <span>{profileError}</span>
            </div>
          )}

          <form onSubmit={handleUpdateProfile} className="neu-form">
            <div className="neu-form-group">
              <label className="neu-label">Email Address (Read-only)</label>
              <input
                type="text"
                className="neu-input"
                value={user?.email || ''}
                disabled
              />
            </div>

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="settings-name">Display Name</label>
              <input
                id="settings-name"
                type="text"
                className="neu-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={profileLoading}
              />
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary"
              disabled={profileLoading || name === user?.name}
            >
              <Save size={16} />
              <span>{profileLoading ? 'Saving...' : 'Update Name'}</span>
            </button>
          </form>
        </div>

        {/* Change Password Card */}
        <div className="neu-card neu-settings-card">
          <div className="neu-card-header">
            <Key size={20} color="var(--primary)" />
            <h2 className="neu-card-title">Change Password</h2>
          </div>

          {passwordSuccess && (
            <div className="neu-alert neu-alert-success">
              <CheckCircle2 size={16} />
              <span>{passwordSuccess}</span>
            </div>
          )}
          {passwordError && (
            <div className="neu-alert neu-alert-danger">
              <AlertCircle size={16} />
              <span>{passwordError}</span>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="neu-form">
            {!isSupabase && (
              <div className="neu-form-group">
                <label className="neu-label" htmlFor="current-pw">Current Password</label>
                <input
                  id="current-pw"
                  type="password"
                  className="neu-input"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  required
                  disabled={passwordLoading}
                />
              </div>
            )}

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="new-pw">New Password (min 8 chars)</label>
              <input
                id="new-pw"
                type="password"
                className="neu-input"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                minLength={8}
                required
                disabled={passwordLoading}
              />
            </div>

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="confirm-pw">Confirm New Password</label>
              <input
                id="confirm-pw"
                type="password"
                className="neu-input"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                disabled={passwordLoading}
              />
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary"
              disabled={passwordLoading}
            >
              <Lock size={16} />
              <span>{passwordLoading ? 'Updating...' : 'Update Password'}</span>
            </button>
          </form>
        </div>

        {/* Theme Preferences Card */}
        <div className="neu-card neu-settings-card">
          <div className="neu-card-header">
            <Sun size={20} color="var(--primary)" />
            <h2 className="neu-card-title">Theme & Appearance</h2>
          </div>

          <p className="neu-settings-desc">
            CodeSage AI utilizes soft neumorphic styling engineered for high contrast and reduced eye strain.
          </p>

          <div className="neu-theme-toggle-grid">
            <button
              type="button"
              className={`neu-theme-option-btn ${theme === 'light' ? 'selected' : ''}`}
              onClick={() => setTheme('light')}
            >
              <Sun size={24} />
              <div className="theme-opt-text">
                <strong>Light Soft UI</strong>
                <span>Gentle, clean shadows (#e0e5ec)</span>
              </div>
            </button>

            <button
              type="button"
              className={`neu-theme-option-btn ${theme === 'dark' ? 'selected' : ''}`}
              onClick={() => setTheme('dark')}
            >
              <Moon size={24} />
              <div className="theme-opt-text">
                <strong>Dark Neumorphic</strong>
                <span>Subtle, sleek depth (#272b30)</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
