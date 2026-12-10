import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  ShieldCheck,
  User,
  Mail,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import OtpVerificationStep from '../components/OtpVerificationStep';
import { maskEmail } from '../utils/phone';

export default function RegisterPage() {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [pendingDestination, setPendingDestination] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    isSupabase,
    requestEmailOtp,
    completeEmailOtp,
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

    try {
      setLoading(true);
      await requestEmailOtp(cleanEmail, { shouldCreateUser: true, fullName: cleanName });
      setPendingDestination(cleanEmail);
      setOtpStep(true);
    } catch (err) {
      setError(err.message || 'Failed to send registration email OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (otpCode) => {
    await completeEmailOtp(pendingDestination, otpCode);
    navigate('/app', { replace: true });
  };

  const handleResendOtp = async () => {
    const cleanName = fullName.trim();
    await requestEmailOtp(pendingDestination, { shouldCreateUser: true, fullName: cleanName });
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
              : 'Passwordless Email OTP registration for CodeSage AI'}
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
              <span className="neu-input-hint">No password needed — verify with a 6-digit numeric OTP.</span>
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
