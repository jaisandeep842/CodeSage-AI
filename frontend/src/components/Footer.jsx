import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="neu-footer">
      <div className="neu-footer-inner">
        <div className="neu-footer-brand">
          <ShieldCheck size={20} color="var(--primary)" />
          <span className="neu-footer-title">CodeSage AI</span>
          <span className="neu-footer-sep">·</span>
          <span className="neu-footer-desc">Intelligent Automated Code Review</span>
        </div>

        <div className="neu-footer-links" style={{ display: 'flex', gap: '20px', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
          <Link to="/" style={{ color: 'inherit' }}>Home</Link>
          <a href="#features" style={{ color: 'inherit' }}>Features</a>
          <Link to="/app" style={{ color: 'inherit' }}>Playground</Link>
          <Link to="/reviews" style={{ color: 'inherit' }}>Reviews</Link>
          <Link to="/settings" style={{ color: 'inherit' }}>Settings</Link>
        </div>

        <div className="neu-footer-copy">
          <span>&copy; {year} CodeSage AI. Production-grade security.</span>
        </div>
      </div>
    </footer>
  );
}
