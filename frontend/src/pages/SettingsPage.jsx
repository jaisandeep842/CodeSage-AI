import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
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
  Key,
  Mail,
  Smartphone,
  Camera,
  Trash2,
  LogOut,
} from 'lucide-react';
import {
  updateProfile,
  changePassword,
  uploadAvatar,
  deleteAvatar,
} from '../lib/api';
import { updateSupabaseUserMetadata } from '../lib/supabase';
import UserAvatar from '../components/UserAvatar';
import OtpVerificationStep from '../components/OtpVerificationStep';
import {
  COUNTRY_CODES,
  validatePhoneInput,
  splitE164Phone,
  maskEmail,
} from '../utils/phone';

const MAX_AVATAR_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];

export default function SettingsPage({ initialSection = 'settings' }) {
  const {
    user,
    isSupabase,
    updateUser,
    requestEmailChange,
    confirmEmailChange,
    logout,
  } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();

  // Profile Form State (Full Name + Optional Unverified Mobile Number)
  const [name, setName] = useState(user?.full_name || user?.name || '');
  const initialPhone = splitE164Phone(user?.phone);
  const [countryCode, setCountryCode] = useState(initialPhone.countryCode);
  const [phoneInput, setPhoneInput] = useState(initialPhone.nationalNumber);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSuccess, setProfileSuccess] = useState('');
  const [profileError, setProfileError] = useState('');

  // Profile Photo Upload & Preview State
  const photoInputRef = useRef(null);
  const [selectedPhoto, setSelectedPhoto] = useState(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [photoSuccess, setPhotoSuccess] = useState('');

  // Email Update Verification Flow State
  const [editingEmail, setEditingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [emailOtpStep, setEmailOtpStep] = useState(false);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState('');
  const [emailSuccess, setEmailSuccess] = useState('');

  // Legacy Password Form State (only rendered when Supabase passwordless mode is disabled)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordError, setPasswordError] = useState('');

  useEffect(() => {
    setName(user?.full_name || user?.name || '');
    const parsed = splitE164Phone(user?.phone);
    setCountryCode(parsed.countryCode);
    setPhoneInput(parsed.nationalNumber);
  }, [user]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  const clearSelectedPhoto = () => {
    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setSelectedPhoto(null);
    setPhotoPreviewUrl('');
    if (photoInputRef.current) {
      photoInputRef.current.value = '';
    }
  };

  const handleSelectPhoto = (e) => {
    setPhotoError('');
    setPhotoSuccess('');
    const file = e.target.files?.[0];
    if (!file) return;

    const lowerName = (file.name || '').toLowerCase();
    const hasValidExt = ALLOWED_IMAGE_EXTS.some((ext) => lowerName.endsWith(ext));
    const hasValidMime = !file.type || ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase());

    if (!hasValidExt || !hasValidMime) {
      setPhotoError('Unsupported image format. Please choose a JPG, JPEG, PNG, or WebP file.');
      clearSelectedPhoto();
      return;
    }

    if (file.size > MAX_AVATAR_BYTES) {
      setPhotoError('Profile photo must be 5 MB or smaller.');
      clearSelectedPhoto();
      return;
    }

    if (photoPreviewUrl) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setSelectedPhoto(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
  };

  const handleSavePhoto = async () => {
    if (!selectedPhoto) return;
    setPhotoError('');
    setPhotoSuccess('');
    try {
      setPhotoUploading(true);
      const updated = await uploadAvatar(selectedPhoto);
      updateUser({ ...user, ...updated });
      clearSelectedPhoto();
      setPhotoSuccess('Profile photo updated successfully.');
    } catch (err) {
      setPhotoError(err.message || 'Failed to upload profile photo.');
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleRemovePhoto = async () => {
    setPhotoError('');
    setPhotoSuccess('');
    try {
      setPhotoUploading(true);
      const updated = await deleteAvatar();
      if (isSupabase) {
        await updateSupabaseUserMetadata({ avatar_url: null }).catch(() => null);
      }
      updateUser({ ...user, ...updated, avatar_url: null });
      clearSelectedPhoto();
      setPhotoSuccess('Profile photo removed.');
    } catch (err) {
      setPhotoError(err.message || 'Failed to remove profile photo.');
    } finally {
      setPhotoUploading(false);
    }
  };

  const getNormalizedPhoneOrError = () => {
    const trimmedPhone = phoneInput.trim();
    if (!trimmedPhone) {
      return { valid: true, e164: '' };
    }
    return validatePhoneInput(countryCode, trimmedPhone);
  };

  const handleUpdateProfile = async (e) => {
    e.preventDefault();
    setProfileError('');
    setProfileSuccess('');

    const cleanName = name.trim();
    if (!cleanName) {
      setProfileError('Display name cannot be empty.');
      return;
    }

    const phoneCheck = getNormalizedPhoneOrError();
    if (!phoneCheck.valid) {
      setProfileError(phoneCheck.error);
      return;
    }

    try {
      setProfileLoading(true);
      const updated = await updateProfile({
        name: cleanName,
        full_name: cleanName,
        phone: phoneCheck.e164,
      });
      if (isSupabase) {
        await updateSupabaseUserMetadata({
          full_name: cleanName,
          contact_phone: phoneCheck.e164 || null,
        }).catch(() => null);
      }
      updateUser({ ...user, ...updated });
      setProfileSuccess('Profile information successfully saved.');
    } catch (err) {
      setProfileError(err.message || 'Failed to update profile.');
    } finally {
      setProfileLoading(false);
    }
  };

  const handleStartEmailChange = async (e) => {
    e.preventDefault();
    setEmailError('');
    setEmailSuccess('');

    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setEmailError('Please enter a valid email address.');
      return;
    }
    if (cleanEmail === (user?.email || '').toLowerCase()) {
      setEmailError('This email address is already linked to your account.');
      return;
    }

    try {
      setEmailLoading(true);
      await requestEmailChange(cleanEmail);
      setPendingEmail(cleanEmail);
      setEmailOtpStep(true);
    } catch (err) {
      setEmailError(err.message || 'Failed to send verification OTP to the new email.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleVerifyEmailChange = async (otpCode) => {
    const updatedProfile = await confirmEmailChange(pendingEmail, otpCode);
    setEmailOtpStep(false);
    setEditingEmail(false);
    setNewEmail('');
    setPendingEmail('');
    setEmailSuccess(
      updatedProfile?.email
        ? `Email updated and verified (${updatedProfile.email}).`
        : 'Verification code confirmed. Check both addresses if double confirmation is enabled.'
    );
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (!currentPassword) {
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
      await changePassword(currentPassword, newPassword);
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

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const currentSavedParsed = splitE164Phone(user?.phone);
  const hasProfileChanges =
    name.trim() !== (user?.full_name || user?.name || '') ||
    phoneInput.trim() !== currentSavedParsed.nationalNumber ||
    (Boolean(phoneInput.trim()) && countryCode !== currentSavedParsed.countryCode);

  return (
    <div className="neu-settings-container">
      <div className="neu-settings-header">
        <h1 className="neu-page-title">
          {initialSection === 'profile' ? 'My Profile' : 'Account Settings'}
        </h1>
        <p className="neu-page-subtitle">
          Manage your profile photo, display name, contact details, authentication status, and theme preferences.
        </p>
      </div>

      <div className="neu-settings-grid">
        {/* Profile Information & Photo Card */}
        <div className="neu-card neu-settings-card">
          <div className="neu-card-header">
            <User size={20} color="var(--primary)" />
            <h2 className="neu-card-title">Profile Information</h2>
          </div>

          {/* Profile Photo Upload & Live Preview */}
          <div className="neu-avatar-upload-box">
            <UserAvatar user={user} previewUrl={photoPreviewUrl} size={74} />
            <div className="neu-avatar-upload-meta">
              <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>Profile Photo</div>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '8px' }}>
                JPG, JPEG, PNG, or WebP up to 5 MB.
              </div>
              <input
                ref={photoInputRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                onChange={handleSelectPhoto}
                style={{ display: 'none' }}
                disabled={photoUploading}
              />
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="neu-btn neu-btn-secondary neu-btn-sm"
                  onClick={() => photoInputRef.current?.click()}
                  disabled={photoUploading}
                >
                  <Camera size={14} />
                  <span>{selectedPhoto ? 'Change Selection' : user?.avatar_url ? 'Change Photo' : 'Upload Photo'}</span>
                </button>

                {selectedPhoto && (
                  <>
                    <button
                      type="button"
                      className="neu-btn neu-btn-primary neu-btn-sm"
                      onClick={handleSavePhoto}
                      disabled={photoUploading}
                    >
                      <Save size={14} />
                      <span>{photoUploading ? 'Saving...' : 'Save Photo'}</span>
                    </button>
                    <button
                      type="button"
                      className="neu-btn neu-btn-secondary neu-btn-sm"
                      onClick={clearSelectedPhoto}
                      disabled={photoUploading}
                    >
                      <span>Cancel</span>
                    </button>
                  </>
                )}

                {!selectedPhoto && user?.avatar_url && (
                  <button
                    type="button"
                    className="neu-btn neu-btn-secondary neu-btn-sm"
                    onClick={handleRemovePhoto}
                    disabled={photoUploading}
                    style={{ color: 'var(--danger)' }}
                  >
                    <Trash2 size={14} />
                    <span>Remove</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {photoPreviewUrl && (
            <div className="neu-alert" style={{ background: 'rgba(139, 92, 246, 0.08)', border: '1px solid rgba(139, 92, 246, 0.25)' }}>
              <CheckCircle2 size={16} color="var(--primary)" />
              <span>Preview ready. Click <strong>Save Photo</strong> to apply your new profile picture.</span>
            </div>
          )}
          {photoSuccess && (
            <div className="neu-alert neu-alert-success">
              <CheckCircle2 size={16} />
              <span>{photoSuccess}</span>
            </div>
          )}
          {photoError && (
            <div className="neu-alert neu-alert-danger">
              <AlertCircle size={16} />
              <span>{photoError}</span>
            </div>
          )}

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

          {/* Full Name & Optional Unverified Mobile Number Form */}
          <form onSubmit={handleUpdateProfile} className="neu-form">
            <div className="neu-form-group">
              <label className="neu-label" htmlFor="settings-name">Full Name</label>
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

            <div className="neu-form-group">
              <div className="neu-contact-header" style={{ marginBottom: '6px' }}>
                <label className="neu-label" htmlFor="settings-phone" style={{ marginBottom: 0 }}>
                  Mobile Number (Optional)
                </label>
                <span className="neu-verified-pill">
                  {user?.phone ? 'Unverified (Profile Only)' : 'Not Added'}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '130px 1fr', gap: '8px' }}>
                <select
                  className="neu-input"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  disabled={profileLoading}
                  aria-label="Country code"
                  style={{ paddingLeft: '10px', paddingRight: '8px' }}
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.iso} {c.code}
                    </option>
                  ))}
                </select>
                <div className="neu-input-wrap">
                  <Smartphone size={18} className="neu-input-icon" />
                  <input
                    id="settings-phone"
                    type="tel"
                    className="neu-input"
                    placeholder={countryCode === '+91' ? '9876543210' : 'Mobile number'}
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    disabled={profileLoading}
                  />
                </div>
              </div>
              <span className="neu-input-hint">
                Stored in your profile for contact reference only. SMS OTP verification is disabled.
              </span>
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary"
              disabled={profileLoading || !hasProfileChanges}
            >
              <Save size={16} />
              <span>{profileLoading ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </form>

          {/* Verified Email Address Section */}
          <div className="neu-contact-block">
            <div className="neu-contact-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Mail size={16} color="var(--primary)" />
                <span className="neu-label" style={{ marginBottom: 0 }}>Registered Email</span>
              </div>
              <span className={`neu-verified-pill ${user?.email_verified ? 'verified' : ''}`}>
                {user?.email_verified ? 'Verified' : user?.email ? 'Unverified' : 'Not Linked'}
              </span>
            </div>

            <div className="neu-contact-row">
              <span className="neu-contact-value">{user?.email || 'No email linked'}</span>
              {isSupabase && !editingEmail && (
                <button
                  type="button"
                  className="neu-btn neu-btn-secondary neu-btn-sm"
                  onClick={() => {
                    setEditingEmail(true);
                    setEmailOtpStep(false);
                    setEmailError('');
                    setEmailSuccess('');
                  }}
                >
                  <span>{user?.email ? 'Change Email' : 'Add Email'}</span>
                </button>
              )}
            </div>

            {emailSuccess && (
              <div className="neu-alert neu-alert-success">
                <CheckCircle2 size={16} />
                <span>{emailSuccess}</span>
              </div>
            )}
            {emailError && !emailOtpStep && (
              <div className="neu-alert neu-alert-danger">
                <AlertCircle size={16} />
                <span>{emailError}</span>
              </div>
            )}

            {editingEmail && isSupabase && (
              <div className="neu-inline-verify-box">
                {emailOtpStep ? (
                  <OtpVerificationStep
                    mode="email"
                    maskedDestination={maskEmail(pendingEmail)}
                    onVerify={handleVerifyEmailChange}
                    onResend={() => requestEmailChange(pendingEmail)}
                    onChangeDestination={() => {
                      setEmailOtpStep(false);
                      setEmailError('');
                    }}
                    submitLabel="Verify & Update Email"
                  />
                ) : (
                  <form onSubmit={handleStartEmailChange} className="neu-form">
                    <label className="neu-label" htmlFor="new-email-input">New Email Address</label>
                    <input
                      id="new-email-input"
                      type="email"
                      className="neu-input"
                      placeholder="newname@example.com"
                      value={newEmail}
                      onChange={(e) => setNewEmail(e.target.value)}
                      required
                      disabled={emailLoading}
                    />
                    <span className="neu-input-hint">
                      Your existing email stays active until you verify the 6-digit OTP sent to the new address.
                    </span>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                      <button
                        type="submit"
                        className="neu-btn neu-btn-primary neu-btn-sm"
                        disabled={emailLoading}
                      >
                        <span>{emailLoading ? 'Sending OTP...' : 'Send Verification OTP'}</span>
                      </button>
                      <button
                        type="button"
                        className="neu-btn neu-btn-secondary neu-btn-sm"
                        onClick={() => {
                          setEditingEmail(false);
                          setEmailError('');
                        }}
                        disabled={emailLoading}
                      >
                        <span>Cancel</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Authentication & Session Card */}
        {isSupabase ? (
          <div className="neu-card neu-settings-card">
            <div className="neu-card-header">
              <ShieldCheck size={20} color="var(--primary)" />
              <h2 className="neu-card-title">Passwordless Email OTP Auth</h2>
            </div>

            <p className="neu-settings-desc">
              Your CodeSage AI account is secured with Supabase Email OTP authentication. Email updates require OTP verification before taking effect.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
              <div className="neu-badge-pill" style={{ justifyContent: 'space-between', padding: '10px 14px' }}>
                <span>Email Verification</span>
                <strong style={{ color: user?.email_verified ? 'var(--success)' : 'var(--text-muted)' }}>
                  {user?.email_verified ? 'Verified' : user?.email ? 'Unverified' : 'Not Used'}
                </strong>
              </div>
              <div className="neu-badge-pill" style={{ justifyContent: 'space-between', padding: '10px 14px' }}>
                <span>Mobile Number (Profile)</span>
                <strong style={{ color: 'var(--text-muted)' }}>
                  {user?.phone ? 'Saved (Unverified — SMS Disabled)' : 'Not Added'}
                </strong>
              </div>
            </div>

            <div style={{ marginTop: 'auto', paddingTop: '14px', borderTop: 'var(--border-subtle)' }}>
              <button
                type="button"
                className="neu-btn neu-btn-secondary"
                onClick={handleLogout}
                style={{ color: 'var(--danger)' }}
              >
                <LogOut size={16} />
                <span>Log Out Securely</span>
              </button>
            </div>
          </div>
        ) : (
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

              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  className="neu-btn neu-btn-primary"
                  disabled={passwordLoading}
                >
                  <Lock size={16} />
                  <span>{passwordLoading ? 'Updating...' : 'Update Password'}</span>
                </button>
                <button
                  type="button"
                  className="neu-btn neu-btn-secondary"
                  onClick={handleLogout}
                  style={{ color: 'var(--danger)' }}
                >
                  <LogOut size={16} />
                  <span>Log Out</span>
                </button>
              </div>
            </form>
          </div>
        )}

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
