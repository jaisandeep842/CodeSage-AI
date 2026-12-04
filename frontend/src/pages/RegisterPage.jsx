import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ShieldCheck, User, Mail, Lock, ArrowRight, AlertCircle, CheckCircle2 } from 'lucide-react';

export default function RegisterPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [loading, setLoading] = useState(false);

  const { register, isSupabase, loginWithOAuth } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!name.trim()) {
      setError('Please enter your full name.');
      return;
    }

    if (!email.trim()) {
      setError('Please enter your email address.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    try {
      setLoading(true);
      const res = await register(name.trim(), email.trim(), password);
      if (res?.needsConfirmation) {
        setConfirmationSent(true);
      } else {
        navigate('/app', { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="neu-auth-container">
      <div className="neu-card neu-auth-card">
        <div className="neu-auth-header">
          <div className="neu-brand-icon-large">
            <ShieldCheck size={32} color="var(--primary)" />
          </div>
          <h1 className="neu-auth-title">Create Account</h1>
          <p className="neu-auth-subtitle">Get started with CodeSage AI code reviews</p>
          {isSupabase && (
            <div style={{ marginTop: '8px' }}>
              <span className="neu-badge-pill" style={{ fontSize: '0.75rem', borderColor: 'rgba(16, 185, 129, 0.3)', color: '#10b981' }}>
                Supabase Auth Enabled
              </span>
            </div>
          )}
        </div>

        {confirmationSent ? (
          <div className="neu-alert neu-alert-success" style={{ margin: '20px 0', padding: '16px', display: 'flex', gap: '12px', alignItems: 'flex-start' }} role="alert">
            <CheckCircle2 size={24} color="var(--success)" style={{ flexShrink: 0, marginTop: '2px' }} />
            <div>
              <strong style={{ display: 'block', marginBottom: '4px' }}>Verification Email Sent!</strong>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                We've sent a confirmation link to your email address. Please click the link to activate your account and sign in.
              </p>
              <div style={{ marginTop: '12px' }}>
                <Link to="/login" className="neu-btn neu-btn-primary neu-btn-sm">
                  Go to Sign In
                </Link>
              </div>
            </div>
          </div>
        ) : (
          <>
            {error && (
              <div className="neu-alert neu-alert-danger" role="alert">
                <AlertCircle size={18} />
                <span>{error}</span>
              </div>
            )}

        <form onSubmit={handleSubmit} className="neu-form">
          <div className="neu-form-group">
            <label className="neu-label" htmlFor="reg-name">Full Name</label>
            <div className="neu-input-wrap">
              <User size={18} className="neu-input-icon" />
              <input
                id="reg-name"
                type="text"
                className="neu-input"
                placeholder="Alex Developer"
                value={name}
                onChange={(e) => setName(e.target.value)}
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
                placeholder="Minimum 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
                minLength={8}
                disabled={loading}
              />
            </div>
            <span className="neu-input-hint">Must be at least 8 characters</span>
          </div>

          <div className="neu-form-group">
            <label className="neu-label" htmlFor="reg-confirm">Confirm Password</label>
            <div className="neu-input-wrap">
              <Lock size={18} className="neu-input-icon" />
              <input
                id="reg-confirm"
                type="password"
                className="neu-input"
                placeholder="Re-enter password"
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
                Creating Account...
              </span>
            ) : (
              <>
                <span>Register & Continue</span>
                <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>

        {isSupabase && (
          <div style={{ marginTop: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', margin: '16px 0', gap: '12px' }}>
              <div style={{ flex: 1, height: '1px', background: 'rgba(255, 255, 255, 0.08)' }}></div>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Or register with
              </span>
              <div style={{ flex: 1, height: '1px', background: 'rgba(255, 255, 255, 0.08)' }}></div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <button
                type="button"
                className="neu-btn neu-btn-secondary"
                onClick={() => loginWithOAuth('github')}
                style={{ justifyContent: 'center', padding: '10px 14px', fontSize: '0.86rem' }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                </svg>
                <span>GitHub</span>
              </button>

              <button
                type="button"
                className="neu-btn neu-btn-secondary"
                onClick={() => loginWithOAuth('google')}
                style={{ justifyContent: 'center', padding: '10px 14px', fontSize: '0.86rem' }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>Google</span>
              </button>
            </div>
          </div>
        )}
      </>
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

