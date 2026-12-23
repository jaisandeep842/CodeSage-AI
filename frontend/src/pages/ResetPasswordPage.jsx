import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  Lock,
  Mail,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';

export default function ResetPasswordPage() {
  const [step, setStep] = useState('email'); // 'email' | 'otp' | 'password' | 'done'
  const [email, setEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [resetDestination, setResetDestination] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    requestPasswordResetAuth,
    verifyRecoveryOtpAuth,
    updatePasswordAuth,
  } = useAuth();
  const navigate = useNavigate();

  const handleRequestReset = async (e) => {
    e.preventDefault();
    setError('');

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setLoading(true);
      await requestPasswordResetAuth(cleanEmail);
      setResetDestination(cleanEmail);
      setStep('otp');
    } catch (err) {
      setError(err.message || 'Failed to send recovery code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (otp) => {
    setError('');
    try {
      setLoading(true);
      await verifyRecoveryOtpAuth(resetDestination, otp);
      setStep('password');
    } catch (err) {
      setError(err.message || 'Invalid recovery code. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setError('');

    if (!newPassword || newPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setLoading(true);
      await updatePasswordAuth(newPassword);
      setError('');
      setStep('done');
    } catch (err) {
      setError(err.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  const renderContent = () => {
    if (step === 'done') {
      return (
        <>
          <div className="neu-auth-header">
            <div className="neu-brand-icon-large">
              <CheckCircle2 size={32} color="var(--primary)" />
            </div>
            <h1 className="neu-auth-title">Password Reset Complete</h1>
            <p className="neu-auth-subtitle">
              Your password has been reset successfully. You can now sign in with your new password.
            </p>
          </div>
          <div style={{ textAlign: 'center', marginTop: '24px' }}>
            <button
              onClick={() => navigate('/login')}
              className="neu-btn neu-btn-primary neu-btn-block"
            >
              <ArrowRight size={18} />
              <span>Go to Sign In</span>
            </button>
          </div>
        </>
      );
    }

    if (step === 'email') {
      return (
        <>
          <div className="neu-auth-header">
            <div className="neu-brand-icon-large">
              <Lock size={32} color="var(--primary)" />
            </div>
            <h1 className="neu-auth-title">Reset Password</h1>
            <p className="neu-auth-subtitle">
              Enter your email and we'll send a 6-digit recovery code to reset your password.
            </p>
          </div>

          {error && (
            <div className="neu-alert neu-alert-danger" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleRequestReset} className="neu-form">
            <div className="neu-form-group">
              <label className="neu-label" htmlFor="reset-email">Email Address</label>
              <div className="neu-input-wrap">
                <Mail size={18} className="neu-input-icon" />
                <input
                  id="reset-email"
                  type="email"
                  className="neu-input"
                  placeholder="name@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  disabled={loading}
                />
              </div>
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary neu-btn-block"
              disabled={loading}
            >
              {loading ? (
                <span className="neu-btn-loading">
                  <span className="neu-spinner-inline"></span>
                  Sending Code...
                </span>
              ) : (
                <>
                  <span>Send Recovery Code</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>

          <div className="neu-auth-footer">
            <p>
              Remember your password?{' '}
              <button
                type="button"
                className="neu-link"
                onClick={() => navigate('/login')}
              >
                Sign in
              </button>
            </p>
          </div>
        </>
      );
    }

    if (step === 'otp') {
      return (
        <>
          <div className="neu-auth-header">
            <div className="neu-brand-icon-large">
              <Mail size={32} color="var(--primary)" />
            </div>
            <h1 className="neu-auth-title">Verify Recovery Code</h1>
            <p className="neu-auth-subtitle">
              Enter the 6-digit code sent to {resetDestination}
            </p>
          </div>

          {error && (
            <div className="neu-alert neu-alert-danger" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={(e) => { e.preventDefault(); handleVerifyOtp(otpCode); }} className="neu-form">
            <div className="neu-form-group">
              <label className="neu-label" htmlFor="reset-otp">Recovery Code</label>
              <div
                onPaste={(e) => {
                  const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
                  if (pasted) {
                    e.preventDefault();
                    setOtpCode(pasted);
                  }
                }}
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(6, 1fr)',
                  gap: '8px',
                  marginTop: '6px',
                }}
              >
                {[...Array(6)].map((_, idx) => (
                  <input
                    key={idx}
                    id={`reset-otp-digit-${idx}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={1}
                    value={otpCode[idx] || ''}
                    onChange={(e) => {
                      const val = e.target.value.replace(/\D/g, '');
                      const chars = otpCode.split('');
                      chars[idx] = val;
                      setOtpCode(chars.join('').slice(0, 6));
                    }}
                    className="neu-input"
                    style={{
                      textAlign: 'center',
                      fontSize: '1.25rem',
                      fontWeight: 700,
                      padding: '12px 4px',
                      letterSpacing: '0',
                    }}
                  />
                ))}
              </div>
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary neu-btn-block"
              disabled={loading || otpCode.length !== 6}
            >
              {loading ? (
                <span className="neu-btn-loading">
                  <span className="neu-spinner-inline"></span>
                  Verifying...
                </span>
              ) : (
                <>
                  <span>Verify Code</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>

            <button
              type="button"
              className="neu-btn neu-btn-secondary neu-btn-sm"
              style={{ marginTop: '12px' }}
              onClick={() => setStep('email')}
              disabled={loading}
            >
              <ArrowLeft size={14} />
              <span>Change Email</span>
            </button>
          </form>
        </>
      );
    }

    if (step === 'password') {
      return (
        <>
          <div className="neu-auth-header">
            <div className="neu-brand-icon-large">
              <Lock size={32} color="var(--primary)" />
            </div>
            <h1 className="neu-auth-title">Set New Password</h1>
            <p className="neu-auth-subtitle">
              Choose a new password for your account.
            </p>
          </div>

          {error && (
            <div className="neu-alert neu-alert-danger" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleResetPassword} className="neu-form">
            <div className="neu-form-group">
              <label className="neu-label" htmlFor="new-password">New Password</label>
              <div className="neu-input-wrap">
                <Lock size={18} className="neu-input-icon" />
                <input
                  id="new-password"
                  type="password"
                  className="neu-input"
                  placeholder="At least 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  disabled={loading}
                />
              </div>
              <span className="neu-input-hint">Must be at least 8 characters.</span>
            </div>

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="confirm-password">Confirm New Password</label>
              <div className="neu-input-wrap">
                <Lock size={18} className="neu-input-icon" />
                <input
                  id="confirm-password"
                  type="password"
                  className="neu-input"
                  placeholder="Confirm your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  required
                  disabled={loading}
                />
              </div>
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary neu-btn-block"
              disabled={loading}
            >
              {loading ? (
                <span className="neu-btn-loading">
                  <span className="neu-spinner-inline"></span>
                  Resetting Password...
                </span>
              ) : (
                <>
                  <span>Reset Password</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>

            <button
              type="button"
              className="neu-btn neu-btn-secondary neu-btn-sm"
              style={{ marginTop: '12px' }}
              onClick={() => setStep('otp')}
              disabled={loading}
            >
              <ArrowLeft size={14} />
              <span>Back to Verification</span>
            </button>
          </form>
        </>
      );
    }

    return null;
  };

  return (
    <div className="neu-auth-container">
      <div className="neu-card neu-auth-card">
        {renderContent()}
      </div>
    </div>
  );
}
