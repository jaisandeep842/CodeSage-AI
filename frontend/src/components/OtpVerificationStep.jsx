import React, { useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  ArrowLeft,
  Mail,
  Smartphone
} from 'lucide-react';

export default function OtpVerificationStep({
  mode = 'email',
  maskedDestination = '',
  onVerify,
  onResend,
  onChangeDestination,
  submitLabel = 'Verify & Continue',
  cooldownSeconds = 60,
}) {
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [countdown, setCountdown] = useState(cooldownSeconds);

  const inputRefs = useRef([]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (countdown <= 0) return undefined;
    const timer = setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [countdown]);

  const otpCode = digits.join('');

  const handleDigitChange = (index, value) => {
    setError('');
    const numeric = String(value || '').replace(/\D/g, '');
    if (!numeric) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    // Handle multi-digit paste/autofill directly into a cell
    if (numeric.length > 1) {
      const pasted = numeric.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      pasted.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setDigits(next);
      const focusIdx = Math.min(5, pasted.length);
      inputRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = numeric;
    setDigits(next);
    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    pasted.split('').forEach((ch, idx) => {
      next[idx] = ch;
    });
    setDigits(next);
    setError('');
    inputRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (otpCode.length !== 6) {
      setError('Please enter the complete 6-digit verification code.');
      return;
    }

    try {
      setVerifying(true);
      await onVerify(otpCode);
      setSuccessMsg('Verified! Redirecting to CodeSage AI...');
    } catch (err) {
      setError(err?.message || 'Verification failed. Please check your OTP and try again.');
    } finally {
      setVerifying(false);
    }
  };

  const handleResendClick = async () => {
    if (countdown > 0 || resending || verifying) return;
    setError('');
    setSuccessMsg('');

    try {
      setResending(true);
      await onResend();
      setDigits(['', '', '', '', '', '']);
      setCountdown(cooldownSeconds);
      setSuccessMsg('A new 6-digit verification code has been sent.');
      inputRefs.current[0]?.focus();
    } catch (err) {
      setError(err?.message || 'Failed to resend verification code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="neu-otp-wrap">
      <div
        className="neu-alert"
        style={{
          marginBottom: '18px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          background: 'rgba(139, 92, 246, 0.08)',
          border: '1px solid rgba(139, 92, 246, 0.25)',
        }}
      >
        {mode === 'phone' ? <Smartphone size={18} color="var(--primary)" /> : <Mail size={18} color="var(--primary)" />}
        <div style={{ fontSize: '0.88rem', lineHeight: 1.4 }}>
          Enter the 6-digit code sent to{' '}
          <strong style={{ color: 'var(--text-main)' }}>{maskedDestination}</strong>
        </div>
      </div>

      {error && (
        <div className="neu-alert neu-alert-danger" role="alert" style={{ marginBottom: '16px' }}>
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="neu-alert neu-alert-success" role="status" style={{ marginBottom: '16px' }}>
          <CheckCircle2 size={18} />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="neu-form">
        <div className="neu-form-group">
          <label className="neu-label" htmlFor="otp-digit-0">6-Digit Verification Code</label>
          <div
            onPaste={handlePaste}
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(6, 1fr)',
              gap: '8px',
              marginTop: '6px',
            }}
          >
            {digits.map((digit, idx) => (
              <input
                key={idx}
                id={`otp-digit-${idx}`}
                ref={(el) => { inputRefs.current[idx] = el; }}
                type="text"
                inputMode="numeric"
                autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                maxLength={6}
                value={digit}
                onChange={(e) => handleDigitChange(idx, e.target.value)}
                onKeyDown={(e) => handleKeyDown(idx, e)}
                disabled={verifying || resending}
                aria-label={`OTP digit ${idx + 1}`}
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
          disabled={verifying || resending || otpCode.length !== 6}
        >
          {verifying ? (
            <span className="neu-btn-loading">
              <span className="neu-spinner-inline"></span>
              Verifying Code...
            </span>
          ) : (
            <>
              <span>{submitLabel}</span>
              <ArrowRight size={18} />
            </>
          )}
        </button>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '10px',
            marginTop: '14px',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            className="neu-btn neu-btn-secondary neu-btn-sm"
            onClick={onChangeDestination}
            disabled={verifying || resending}
          >
            <ArrowLeft size={14} />
            <span>Change {mode === 'phone' ? 'Number' : 'Email'}</span>
          </button>

          <button
            type="button"
            className="neu-btn neu-btn-secondary neu-btn-sm"
            onClick={handleResendClick}
            disabled={countdown > 0 || verifying || resending}
          >
            <RefreshCw size={14} className={resending ? 'neu-spin-icon' : ''} />
            <span>
              {resending
                ? 'Sending...'
                : countdown > 0
                  ? `Resend OTP in ${countdown}s`
                  : 'Resend OTP'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
