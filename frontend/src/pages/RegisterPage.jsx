import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  ShieldCheck,
  User,
  Mail,
  Lock,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import OtpVerificationStep from '../components/OtpVerificationStep';
import { maskEmail } from '../utils/phone';

export default function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pendingDestination, setPendingDestination] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    isSupabase,
    signUpWithPasswordAuth,
    completeEmailOtp,
    requestEmailOtp,
  } = useAuth();
  const navigate = useNavigate();

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');

    if (!isSupabase) {
      setError('Supabase authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable Email OTP registration.');
      return;
    }

    const cleanName = fullName.trim();
    if (!cleanName) {
      setError('Please enter your full name.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Please try again.');
      return;
    }

    try {
      setLoading(true);
      // Sign up with email, password, and name. Supabase sends a 6-digit OTP for email verification.
      await signUpWithPasswordAuth(cleanEmail, password, cleanName);
      setPendingDestination(cleanEmail);
      setOtpStep(true);
    } catch (err) {
      setError(err.message || 'Failed to register account.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (otpCode) => {
    await completeEmailOtp(pendingDestination, otpCode);
    navigate('/app', { replace: true });
  };

  const handleResendOtp = async () => {
    await requestEmailOtp(pendingDestination, { shouldCreateUser: true, fullName: fullName.trim() });
  };

  return (
    <div className="neu-auth-container">
      <div className="neu-card neu-auth-card">
        <div className="neu-auth-header">
          <div className="neu-brand-icon-large">
            <ShieldCheck size={32} color="var(--primary)" />
          </div>
          <h1 className="neu-auth-title">Create Account</h1>
          <p className="neu-auth-subtitle">
            {otpStep
              ? 'Enter your 6-digit code to finish setup'
              : 'Email, password, and OTP verification for CodeSage AI'}
          </p>
        </div>

        {error && !otpStep && (
          <div className="neu-alert neu-alert-danger" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        {otpStep ? (
          <OtpVerificationStep
            mode="email"
            maskedDestination={maskEmail(pendingDestination)}
            onVerify={handleVerifyOtp}
            onResend={handleResendOtp}
            onChangeDestination={() => {
              setOtpStep(false);
              setError('');
            }}
            submitLabel="Verify & Create Account"
          />
        ) : (
          <form onSubmit={handleRequestOtp} className="neu-form">
            <div className="neu-form-group">
              <label className="neu-label" htmlFor="reg-name">Full Name</label>
              <div className="neu-input-wrap">
                <User size={18} className="neu-input-icon" />
                <input
                  id="reg-name"
                  type="text"
                  className="neu-input"
                  placeholder="Alex Developer"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  autoComplete="name"
                  required
                  disabled={loading}
                />
              </div>
            </div>

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="reg-email">Email Address</label>
              <div className="neu-input-wrap">
                <Mail size={18} className="neu-input-icon" />
                <input
                  id="reg-email"
                  type="email"
                  className="neu-input"
                  placeholder="alex@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                  disabled={loading}
                />
              </div>
            </div>

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="reg-password">Password</label>
              <div className="neu-input-wrap">
                <Lock size={18} className="neu-input-icon" />
                <input
                  id="reg-password"
                  type="password"
                  className="neu-input"
                  placeholder="At least 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  disabled={loading}
                />
              </div>
              <span className="neu-input-hint">Must be at least 8 characters.</span>
            </div>

            <div className="neu-form-group">
              <label className="neu-label" htmlFor="reg-confirm-password">Confirm Password</label>
              <div className="neu-input-wrap">
                <Lock size={18} className="neu-input-icon" />
                <input
                  id="reg-confirm-password"
                  type="password"
                  className="neu-input"
                  placeholder="Re-enter your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  disabled={loading}
                />
              </div>
              <span className="neu-input-hint">Re-enter the same password.</span>
            </div>

            <button
              type="submit"
              className="neu-btn neu-btn-primary neu-btn-block"
              disabled={loading}
            >
              {loading ? (
                <span className="neu-btn-loading">
                  <span className="neu-spinner-inline"></span>
                  Sending OTP...
                </span>
              ) : (
                <>
                  <span>Continue</span>
                  <ArrowRight size={18} />
                </>
              )}
            </button>
          </form>
        )}

        <div className="neu-auth-footer">
          <p>
            Already have an account?{' '}
            <Link to="/login" className="neu-link">
              Sign In
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
