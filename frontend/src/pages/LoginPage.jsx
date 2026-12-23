import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  ShieldCheck,
  Mail,
  Lock,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import OtpVerificationStep from '../components/OtpVerificationStep';
import { maskEmail } from '../utils/phone';

export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [usePasswordLogin, setUsePasswordLogin] = useState(true);
  const [pendingDestination, setPendingDestination] = useState('');
  const [otpStep, setOtpStep] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const {
    isSupabase,
    signInWithPasswordAuth,
    requestEmailOtp,
    completeEmailOtp,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || '/app';

  const handlePasswordLogin = async (e) => {
    e.preventDefault();
    setError('');

    if (!isSupabase) {
      setError('Supabase authentication is not configured yet.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    try {
      setLoading(true);
      await signInWithPasswordAuth(cleanEmail, password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message || 'Incorrect email or password.');
      setOtpStep(false);
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');

    if (!isSupabase) {
      setError('Supabase authentication is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable Email OTP sign-in.');
      return;
    }

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    try {
      setLoading(true);
      await requestEmailOtp(cleanEmail, { shouldCreateUser: false });
      setPendingDestination(cleanEmail);
      setOtpStep(true);
    } catch (err) {
      setError(err.message || 'Failed to send email OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (otpCode) => {
    await completeEmailOtp(pendingDestination, otpCode);
    navigate(from, { replace: true });
  };

  const handleResendOtp = async () => {
    await requestEmailOtp(pendingDestination, { shouldCreateUser: false });
  };

  return (
    <div className="neu-auth-container">
      <div className="neu-card neu-auth-card">
        <div className="neu-auth-header">
          <div className="neu-brand-icon-large">
            <ShieldCheck size={32} color="var(--primary)" />
          </div>
          <h1 className="neu-auth-title">Welcome Back</h1>
          <p className="neu-auth-subtitle">
            {otpStep
              ? 'Verify your one-time passcode'
              : 'Sign in securely with Email OTP — no password required'}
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
            submitLabel="Verify & Sign In"
          />
        ) : (
          <>
            <form onSubmit={handlePasswordLogin} className="neu-form">
              <div className="neu-form-group">
                <label className="neu-label" htmlFor="login-email">Registered Email Address</label>
                <div className="neu-input-wrap">
                  <Mail size={18} className="neu-input-icon" />
                  <input
                    id="login-email"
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

              <div className="neu-form-group">
                <label className="neu-label" htmlFor="login-password">Password</label>
                <div className="neu-input-wrap">
                  <Lock size={18} className="neu-input-icon" />
                  <input
                    id="login-password"
                    type="password"
                    className="neu-input"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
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
                    Signing In...
                  </span>
                ) : (
                  <>
                    <span>Sign In with Password</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>

            <div className="neu-form-group" style={{ display: 'flex', gap: '10px', marginTop: '16px', alignItems: 'center' }}>
              <button
                type="button"
                className="neu-btn neu-btn-secondary neu-btn-block"
                onClick={() => { setOtpStep(true); setError(''); }}
                disabled={loading}
              >
                Sign in with 6-digit OTP instead
              </button>
              <button
                type="button"
                className="neu-btn neu-btn-link"
                onClick={() => { navigate('/reset-password'); }}
                disabled={loading}
              >
                Forgot Password?
              </button>
            </div>
          </>
        )}

        <div className="neu-auth-footer">
          <p>
            Don't have an account?{' '}
            <Link to="/register" className="neu-link">
              Create an account
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
