import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { 
  ShieldCheck, 
  ArrowRight, 
  Zap, 
  FileCheck, 
  Sliders, 
  FileText,
  AlertTriangle, 
  CheckCircle2, 
  Lock, 
  Layers,
  FileCode,
  HardDrive,
  Copy,
  Check
} from 'lucide-react';

export default function LandingPage() {
  const { user } = useAuth();
  
  // Interactive preview state
  const [activeTab, setActiveTab] = useState('buggy');
  const [copied, setCopied] = useState(false);

  const sampleSnippet = `// Vulnerable Authentication Handler
async function verifySessionToken(token) {
  if (!token) return { error: "Missing token" };

  // HIGH SEVERITY: Insecure decode without signature verification
  const payload = jwt.decode(token); 

  // Insecure direct object lookup
  const user = await db.users.find({ id: payload.sub });
  return { authenticated: true, user };
}`;

  const fixedSnippet = `// Recommended Secure Implementation
async function verifySessionToken(token) {
  if (!token) return { error: "Missing token" };

  try {
    // Verified with cryptographic secret & pinned algorithm
    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      algorithms: ['HS256']
    });

    const user = await db.users.find({ id: payload.sub });
    return { authenticated: true, user };
  } catch (err) {
    return { error: "Invalid or expired session signature" };
  }
}`;

  const handleCopy = (code) => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="neu-landing-container">
      {/* 1. Hero Section (Balanced 2-Column on Desktop, Stacked on Mobile) */}
      <section className="neu-hero-section">
        {/* Left Column: Heading & CTAs */}
        <div className="neu-hero-left">
          <div className="neu-hero-badge">
            <Zap size={14} color="var(--primary)" />
            <span>AI-Powered Automated Code Review</span>
          </div>

          <h1 className="neu-hero-title">
            Eliminate Bugs with <span className="neu-gradient-text">CodeSage AI</span>
          </h1>

          <p className="neu-hero-subtitle">
            Upload full codebases and archives up to 1 GB. CodeSage AI analyzes 300-line overlapping 
            context windows, detects critical security vulnerabilities, and generates production-ready 
            fixes with executive PDF audit reports.
          </p>

          <div className="neu-hero-actions">
            {user ? (
              <Link to="/app" className="neu-btn neu-btn-primary neu-btn-lg">
                <span>Go to Playground</span>
                <ArrowRight size={18} />
              </Link>
            ) : (
              <>
                <Link to="/register" className="neu-btn neu-btn-primary neu-btn-lg">
                  <span>Start Reviewing Free</span>
                  <ArrowRight size={18} />
                </Link>
                <Link to="/login" className="neu-btn neu-btn-secondary neu-btn-lg">
                  <span>Sign In</span>
                </Link>
              </>
            )}
          </div>

          <div className="neu-hero-stats">
            <div className="stat-item">
              <span className="stat-num">1 GB</span>
              <span className="stat-label">Max File Size</span>
            </div>
            <div className="stat-item">
              <span className="stat-num">300 Lines</span>
              <span className="stat-label">Overlap Context</span>
            </div>
            <div className="stat-item">
              <span className="stat-num">0 KB</span>
              <span className="stat-label">Key Exposure</span>
            </div>
          </div>
        </div>

        {/* Right Column: Interactive Code Review Preview Panel */}
        <div className="neu-hero-right">
          <div className="neu-card neu-preview-card">
            <div className="neu-preview-header">
              <div className="neu-window-dots">
                <span className="dot red"></span>
                <span className="dot yellow"></span>
                <span className="dot green"></span>
              </div>
              
              <div className="neu-preview-tabs">
                <button 
                  type="button"
                  className={`neu-tab-btn ${activeTab === 'buggy' ? 'active' : ''}`}
                  onClick={() => setActiveTab('buggy')}
                >
                  auth_guard.js (Findings)
                </button>
                <button 
                  type="button"
                  className={`neu-tab-btn ${activeTab === 'fixed' ? 'active' : ''}`}
                  onClick={() => setActiveTab('fixed')}
                >
                  Recommended Patch
                </button>
              </div>

              <span className="neu-file-tag">JavaScript</span>
            </div>

            <div className="neu-preview-body">
              {activeTab === 'buggy' ? (
                <div className="neu-code-display">
                  <pre className="neu-code-pre">
                    <code>{sampleSnippet}</code>
                  </pre>
                  <div className="neu-finding-callout neu-callout-high">
                    <div className="callout-head">
                      <span className="neu-badge-pill high">HIGH SEVERITY</span>
                      <span className="callout-line">Line 6</span>
                    </div>
                    <h4 className="callout-title">Unsigned JWT Token Verification</h4>
                    <p className="callout-desc">
                      Using <code>jwt.decode()</code> without HMAC signature validation permits attackers 
                      to forge user identity claims and hijack authenticated sessions.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="neu-code-display">
                  <div style={{ position: 'relative' }}>
                    <pre className="neu-code-pre">
                      <code>{fixedSnippet}</code>
                    </pre>
                    <button 
                      type="button" 
                      className="neu-codeblock-copy" 
                      onClick={() => handleCopy(fixedSnippet)}
                      title="Copy Patch"
                    >
                      {copied ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                    </button>
                  </div>
                  <div className="neu-finding-callout neu-callout-fixed">
                    <div className="callout-head">
                      <span className="neu-badge-pill low">PATCH READY</span>
                      <span className="callout-line">Applied Fix</span>
                    </div>
                    <p className="callout-desc">
                      Replaced unverified decode with strict <code>jwt.verify()</code> bound to <code>HS256</code> algorithm and environment secrets.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Features Grid Section */}
      <section className="neu-features-section" id="features">
        <div className="neu-section-header">
          <div className="neu-hero-badge" style={{ margin: '0 auto 12px' }}>
            <Layers size={14} color="var(--primary)" />
            <span>Enterprise Architecture</span>
          </div>
          <h2 className="neu-section-heading">Engineered for Production Repositories</h2>
          <p className="neu-section-subheading">
            Purpose-built for large engineering codebases with deep contextual intelligence and strict privacy.
          </p>
        </div>
        
        <div className="neu-feature-grid">
          <div className="neu-card neu-feature-card">
            <div className="neu-feature-icon">
              <HardDrive size={24} color="var(--primary)" />
            </div>
            <h3 className="neu-feature-title">1 GB Resumable Uploads</h3>
            <p className="neu-feature-text">
              Browser-side 8 MB slicing with incremental SHA-256 validation. Stream gigabyte-scale repositories directly to disk without overloading server memory.
            </p>
          </div>

          <div className="neu-card neu-feature-card">
            <div className="neu-feature-icon">
              <Zap size={24} color="var(--primary)" />
            </div>
            <h3 className="neu-feature-title">Overlapping Context Chunking</h3>
            <p className="neu-feature-text">
              Source files are partitioned into ~300 lines with 20 lines of sliding overlap, guaranteeing multi-line constructs and boundary vulnerabilities are caught.
            </p>
          </div>

          <div className="neu-card neu-feature-card">
            <div className="neu-feature-icon">
              <AlertTriangle size={24} color="var(--warning)" />
            </div>
            <h3 className="neu-feature-title">Severity Categorization</h3>
            <p className="neu-feature-text">
              Findings are categorized into High, Medium, and Low severity with precise line coordinates, comprehensive risk explanations, and drop-in code fixes.
            </p>
          </div>

          <div className="neu-card neu-feature-card">
            <div className="neu-feature-icon">
              <FileText size={24} color="var(--primary)" />
            </div>
            <h3 className="neu-feature-title">Branded PDF Reports</h3>
            <p className="neu-feature-text">
              Export client-side audit documentation with executive summary metrics, structured finding tables, and sanitized provider-free formatting.
            </p>
          </div>

          <div className="neu-card neu-feature-card">
            <div className="neu-feature-icon">
              <Lock size={24} color="var(--success)" />
            </div>
            <h3 className="neu-feature-title">Strict Tenant Isolation</h3>
            <p className="neu-feature-text">
              Multi-tenant SQL isolation filters queries strictly by authenticated user ID. UUID storage obfuscation ensures confidential code remains private.
            </p>
          </div>

          <div className="neu-card neu-feature-card">
            <div className="neu-feature-icon">
              <Sliders size={24} color="var(--primary)" />
            </div>
            <h3 className="neu-feature-title">Smart Response Caching</h3>
            <p className="neu-feature-text">
              Cryptographic SHA-256 content hashes cache identical file results, delivering zero-token, instant reviews on repeated analyses.
            </p>
          </div>
        </div>
      </section>

      {/* 3. Dedicated Code Review Workflow Preview Section */}
      <section className="neu-workflow-section">
        <div className="neu-section-header">
          <div className="neu-hero-badge" style={{ margin: '0 auto 12px' }}>
            <FileCode size={14} color="var(--primary)" />
            <span>Workflow Demonstration</span>
          </div>
          <h2 className="neu-section-heading">From Upload to Executive Report</h2>
          <p className="neu-section-subheading">
            Three simple steps to secure and improve your codebase with senior-level inspection.
          </p>
        </div>

        <div className="neu-workflow-grid">
          <div className="neu-card neu-workflow-step">
            <div className="step-number">01</div>
            <h3 className="step-title">Upload Codebase</h3>
            <p className="step-desc">
              Drag-and-drop source code or archives up to 1 GB. Chunks are streamed in 8 MB slices with automatic retries.
            </p>
          </div>

          <div className="neu-card neu-workflow-step">
            <div className="step-number">02</div>
            <h3 className="step-title">Automated AI Inspection</h3>
            <p className="step-desc">
              Worker threads divide files into overlapping 300-line segments and run comprehensive bug & vulnerability audits.
            </p>
          </div>

          <div className="neu-card neu-workflow-step">
            <div className="step-number">03</div>
            <h3 className="step-title">Remediate & Export</h3>
            <p className="step-desc">
              Filter issues by severity, copy code diffs directly into your IDE, and generate a branded PDF audit report.
            </p>
          </div>
        </div>
      </section>

      {/* 4. Final CTA Section */}
      <section className="neu-cta-section">
        <div className="neu-card neu-cta-card">
          <div className="neu-cta-content">
            <h2 className="neu-cta-title">Ready to Review Your Codebase?</h2>
            <p className="neu-cta-desc">
              Get comprehensive security findings, severity ratings, and automated patches in minutes.
            </p>
          </div>
          <div className="neu-cta-btn-wrap">
            {user ? (
              <Link to="/app" className="neu-btn neu-btn-primary neu-btn-lg">
                <span>Open Playground</span>
                <ArrowRight size={18} />
              </Link>
            ) : (
              <Link to="/register" className="neu-btn neu-btn-primary neu-btn-lg">
                <span>Create Free Account</span>
                <ArrowRight size={18} />
              </Link>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
