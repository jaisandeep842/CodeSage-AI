import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ShieldCheck,
  Download,
  ArrowLeft,
  Plus,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  Clock,
  FileCode,
  Filter,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Info,
  Copy,
  Check,
  HardDrive
} from 'lucide-react';
import SeverityBadge from '../components/SeverityBadge';
import CodeBlock from '../components/CodeBlock';
import ProgressBar from '../components/ProgressBar';
import { getReview, downloadCorrectedZip, retryReview } from '../lib/api';
import { generatePDFReport } from '../lib/pdf';

export default function ReviewDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [review, setReview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [severityFilter, setSeverityFilter] = useState('ALL'); // ALL | HIGH | MEDIUM | LOW
  const [categoryFilter, setCategoryFilter] = useState('ALL'); // ALL | Programming Errors | Security Vulnerabilities | Code Quality Issues | Project-Level Issues
  const [expandedFiles, setExpandedFiles] = useState({}); // { [fileId]: boolean }
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [zipExporting, setZipExporting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [copiedId, setCopiedId] = useState(null);

  const handleRetry = async () => {
    setIsRetrying(true);
    try {
      await retryReview(id);
      await fetchReviewStatus(false);
    } catch (err) {
      console.warn("Retry note:", err);
    } finally {
      setIsRetrying(false);
    }
  };

  // Polling ref
  const pollTimerRef = useRef(null);
  const pollFailuresRef = useRef(0);

  const fetchReviewStatus = async (isInitial = false) => {
    try {
      if (isInitial) setLoading(true);
      const data = await getReview(id);
      pollFailuresRef.current = 0;
      setReview(data);
      setError('');

      // Expand all files by default when finished
      if (data.status === 'done' || data.status === 'partial') {
        const initialExpand = {};
        const filesList = data.review_files || data.files || [];
        filesList.forEach(rf => {
          initialExpand[rf.id] = true;
        });
        setExpandedFiles(prev => ({ ...initialExpand, ...prev }));
      }

      // If review is finished, stop polling
      if (data.status === 'done' || data.status === 'partial' || data.status === 'failed') {
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      }
    } catch (err) {
      pollFailuresRef.current += 1;
      // Only abort polling on hard errors (404/401) or repeated network drops
      const isHardError = /not found|404|401|403/i.test(err.message || '');
      if (isInitial || isHardError || pollFailuresRef.current >= 5) {
        setError(err.message || 'Failed to load review details.');
        if (pollTimerRef.current) {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
        }
      }
    } finally {
      if (isInitial) setLoading(false);
    }
  };

  useEffect(() => {
    fetchReviewStatus(true);

    const stopPolling = () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };

    // Start 2-second polling for active reviews
    pollTimerRef.current = setInterval(() => {
      fetchReviewStatus(false);
    }, 2000);

    window.addEventListener('codesage:logout', stopPolling);
    window.addEventListener('codesage:session-expired', stopPolling);

    return () => {
      stopPolling();
      window.removeEventListener('codesage:logout', stopPolling);
      window.removeEventListener('codesage:session-expired', stopPolling);
    };
  }, [id]);

  const toggleFileExpand = (fileId) => {
    setExpandedFiles(prev => ({
      ...prev,
      [fileId]: !prev[fileId]
    }));
  };

  const handleDownloadPdf = async () => {
    if (!review) return;
    try {
      setPdfGenerating(true);
      generatePDFReport(review);
    } catch (err) {
      setError('Failed to generate PDF report: ' + err.message);
    } finally {
      setPdfGenerating(false);
    }
  };

  const handleDownloadZip = async () => {
    if (!review) return;
    try {
      setZipExporting(true);
      await downloadCorrectedZip(review.id);
    } catch (err) {
      setError('Failed to download corrected project ZIP: ' + err.message);
    } finally {
      setZipExporting(false);
    }
  };

  const handleCopyFix = (findingId, fixText) => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(fixText);
      setCopiedId(findingId);
      setTimeout(() => setCopiedId(null), 2000);
    }
  };

  if (loading) {
    return (
      <div className="neu-loading-screen">
        <div className="neu-card neu-loading-card">
          <div className="neu-spinner"></div>
          <p className="neu-loading-text">Analyzing code and project architecture...</p>
        </div>
      </div>
    );
  }

  if (error && !review) {
    return (
      <div className="neu-review-container">
        <div className="neu-card neu-error-card">
          <AlertCircle size={36} color="var(--danger)" />
          <h2>Review Not Found or Inaccessible</h2>
          <p>{error}</p>
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '4px' }}>
            Make sure the backend server is running on port 8000 (use start_backend.bat), then click Retry.
          </p>
          <div className="neu-error-actions">
            <button
              type="button"
              className="neu-btn neu-btn-primary"
              onClick={() => fetchReviewStatus(true)}
            >
              <RefreshCw size={16} /> Retry
            </button>
            <Link to="/app" className="neu-btn neu-btn-secondary">
              <Plus size={16} /> New Review
            </Link>
            <Link to="/reviews" className="neu-btn neu-btn-secondary">
              <ArrowLeft size={16} /> Review History
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const isProcessing = review.status === 'queued' || review.status === 'running';
  const summary = review.summary || {};
  const highCount = summary.high ?? summary.high_severity ?? 0;
  const mediumCount = summary.medium ?? summary.medium_severity ?? 0;
  const lowCount = summary.low ?? summary.low_severity ?? 0;
  const totalFindings = summary.total_findings ?? (highCount + mediumCount + lowCount);

  const categories = summary.categories || {
    "Programming Errors": 0,
    "Security Vulnerabilities": 0,
    "Code Quality Issues": 0,
    "Project-Level Issues": 0
  };

  const filesList = review.review_files || review.files || [];

  // Compute progress for running status
  const currentStep = summary.status_text || (review.status === 'queued' ? 'Review queued in worker pipeline...' : 'Analyzing code...');
  const progressPct = review.status === 'done'
    ? 100
    : summary.total_files && summary.current_file
      ? Math.min(95, Math.max(10, Math.round((summary.current_file / summary.total_files) * 100)))
      : summary.total_chunks && summary.current_chunk
        ? Math.round((summary.current_chunk / summary.total_chunks) * 100)
        : (review.status === 'queued' ? 15 : 45);

  // Filter findings across files
  const filterFindings = (findings = []) => {
    return findings.filter(f => {
      const sevMatch = severityFilter === 'ALL' || (f.severity || '').toUpperCase() === severityFilter;
      const catMatch = categoryFilter === 'ALL' || (f.category || 'Programming Errors') === categoryFilter;
      return sevMatch && catMatch;
    });
  };

  return (
    <div className="neu-review-container">
      {/* Top Breadcrumb & Action Bar */}
      <div className="neu-review-header">
        <div className="neu-review-header-left">
          <Link to="/reviews" className="neu-btn neu-btn-secondary neu-btn-sm" title="Back to History">
            <ArrowLeft size={16} />
            <span>History</span>
          </Link>
          <div className="neu-review-title-group">
            <h1 className="neu-page-title">Review Report</h1>
            <span className="neu-review-id-tag">ID: {review.id?.slice(0, 8)}</span>
          </div>
        </div>

        <div className="neu-review-header-right">
          <Link to="/app" className="neu-btn neu-btn-secondary neu-btn-sm">
            <Plus size={16} />
            <span>New Review</span>
          </Link>

          {(review.status === 'done' || review.status === 'partial') && (
            <>
              {/* Corrected Project ZIP Export CTA */}
              <button
                type="button"
                className="neu-btn neu-btn-primary neu-btn-sm"
                onClick={handleDownloadZip}
                disabled={zipExporting}
                title="Download the corrected project as a ready-to-use ZIP archive"
                style={{ background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)' }}
              >
                {zipExporting ? (
                  <>
                    <span className="neu-spinner-inline"></span>
                    <span>Bundling ZIP...</span>
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    <span>Download Corrected Project (ZIP)</span>
                  </>
                )}
              </button>

              {/* PDF Report Export */}
              <button
                type="button"
                className="neu-btn neu-btn-secondary neu-btn-sm"
                onClick={handleDownloadPdf}
                disabled={pdfGenerating}
                title="Download branded PDF report"
              >
                {pdfGenerating ? (
                  <>
                    <span className="neu-spinner-inline"></span>
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    <span>Download PDF</span>
                  </>
                )}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live Processing Card */}
      {isProcessing && (
        <div className="neu-card neu-progress-card">
          <div className="neu-progress-card-inner">
            <div className="neu-spinner-pulse">
              <RefreshCw size={28} className="neu-spin-icon" />
            </div>
            <div className="neu-progress-content">
              <div className="neu-progress-headline">
                <h3 className="neu-progress-title">Review in Progress</h3>
                <span className="neu-typing-dots">
                  <span>.</span><span>.</span><span>.</span>
                </span>
              </div>
              <p className="neu-progress-desc">{currentStep}</p>
              <ProgressBar
                percent={progressPct}
                height="10px"
                variant="primary"
                showLabel={true}
              />
              <p className="neu-progress-subnote">
                Live inspection running: AST security analysis, vulnerability detection, and cross-file verification.
              </p>
              <div style={{ marginTop: '14px', display: 'flex', gap: '10px' }}>
                <button
                  type="button"
                  className="neu-btn neu-btn-secondary neu-btn-sm"
                  onClick={handleRetry}
                  disabled={isRetrying}
                  title="Force resume or recheck background analysis"
                >
                  <RefreshCw size={14} className={isRetrying ? 'neu-spin-icon' : ''} />
                  <span>{isRetrying ? 'Resuming...' : 'Speed Up / Resume Analysis'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Partial Warning Banner */}
      {review.status === 'partial' && (
        <div className="neu-alert neu-alert-warning" role="alert">
          <AlertTriangle size={20} />
          <div>
            <strong>Partial Review Completed:</strong> {summary.partial_reason || 'The configured token budget per review was reached. Results reflect analyzed sections.'}
          </div>
        </div>
      )}

      {/* Review Failed Banner */}
      {review.status === 'failed' && (
        <div className="neu-alert neu-alert-danger" role="alert">
          <AlertCircle size={20} />
          <div>
            <strong>Review Encountered an Error:</strong> {summary.error || 'The background review worker was unable to complete the analysis.'}
          </div>
        </div>
      )}

      {/* Summary Metrics Bar */}
      {(review.status === 'done' || review.status === 'partial') && (
        <>
          <div className="neu-summary-grid">
            <div className="neu-card neu-summary-box">
              <span className="neu-summary-label">Total Findings</span>
              <span className="neu-summary-val">{totalFindings}</span>
            </div>
            <div className="neu-card neu-summary-box neu-box-high">
              <span className="neu-summary-label">High Severity</span>
              <span className="neu-summary-val text-high">{highCount}</span>
            </div>
            <div className="neu-card neu-summary-box neu-box-medium">
              <span className="neu-summary-label">Medium Severity</span>
              <span className="neu-summary-val text-medium">{mediumCount}</span>
            </div>
            <div className="neu-card neu-summary-box neu-box-low">
              <span className="neu-summary-label">Low Severity</span>
              <span className="neu-summary-val text-low">{lowCount}</span>
            </div>
            <div className="neu-card neu-summary-box">
              <span className="neu-summary-label">Files Analyzed</span>
              <span className="neu-summary-val">{filesList.length}</span>
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="neu-filter-bar" style={{ marginTop: '20px' }}>
            <span className="neu-filter-label">
              <Filter size={16} /> Filter by Category:
            </span>
            <div className="neu-filter-tabs">
              <button
                type="button"
                className={`neu-tab-btn ${categoryFilter === 'ALL' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('ALL')}
              >
                All Categories
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${categoryFilter === 'Security Vulnerabilities' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('Security Vulnerabilities')}
              >
                Security ({categories['Security Vulnerabilities'] || 0})
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${categoryFilter === 'Programming Errors' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('Programming Errors')}
              >
                Errors ({categories['Programming Errors'] || 0})
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${categoryFilter === 'Code Quality Issues' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('Code Quality Issues')}
              >
                Quality ({categories['Code Quality Issues'] || 0})
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${categoryFilter === 'Project-Level Issues' ? 'active' : ''}`}
                onClick={() => setCategoryFilter('Project-Level Issues')}
              >
                Project-Level ({categories['Project-Level Issues'] || 0})
              </button>
            </div>
          </div>

          {/* Severity Filter Tabs */}
          <div className="neu-filter-bar">
            <span className="neu-filter-label">
              <Filter size={16} /> Filter by Severity:
            </span>
            <div className="neu-filter-tabs">
              <button
                type="button"
                className={`neu-tab-btn ${severityFilter === 'ALL' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('ALL')}
              >
                All ({totalFindings})
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${severityFilter === 'HIGH' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('HIGH')}
              >
                High ({highCount})
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${severityFilter === 'MEDIUM' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('MEDIUM')}
              >
                Medium ({mediumCount})
              </button>
              <button
                type="button"
                className={`neu-tab-btn ${severityFilter === 'LOW' ? 'active' : ''}`}
                onClick={() => setSeverityFilter('LOW')}
              >
                Low ({lowCount})
              </button>
            </div>
          </div>

          {/* Files and Findings List */}
          <div className="neu-findings-list">
            {filesList.map((rf) => {
              const fileFindings = filterFindings(rf.findings || []);
              const isExpanded = expandedFiles[rf.id] !== false; // default open
              const displayPath = rf.relative_path || rf.name || 'source_file';

              return (
                <div key={rf.id} className="neu-card neu-file-report-card">
                  <div
                    className="neu-file-report-header"
                    onClick={() => toggleFileExpand(rf.id)}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="neu-file-header-left">
                      <FileCode size={20} className="neu-file-icon" />
                      <span className="neu-report-file-name" style={{ fontFamily: 'monospace', fontWeight: 700 }}>
                        {displayPath}
                      </span>
                      <span className="neu-badge-pill">
                        {rf.findings?.length || 0} {(rf.findings?.length === 1) ? 'finding' : 'findings'}
                      </span>
                    </div>

                    <div className="neu-file-header-right">
                      {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="neu-file-report-body">
                      {rf.error && (
                        <div className="neu-alert neu-alert-danger">
                          <span>File Error: {rf.error}</span>
                        </div>
                      )}

                      {fileFindings.length === 0 ? (
                        <div className="neu-empty-findings">
                          <CheckCircle2 size={24} color="var(--success)" />
                          <p>
                            {severityFilter === 'ALL' && categoryFilter === 'ALL'
                              ? 'No issues detected in this file. Looks clean!'
                              : `No matching findings under current filters for this file.`}
                          </p>
                        </div>
                      ) : (
                        <div className="neu-findings-cards">
                          {fileFindings.map((finding, fIdx) => (
                            <div key={finding.id || fIdx} className="neu-card neu-finding-card">
                              <div className="neu-finding-header">
                                <div className="neu-finding-header-left">
                                  <SeverityBadge severity={finding.severity} />
                                  <span className="neu-badge-pill" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                                    {finding.category || 'General'}
                                  </span>
                                  <span className="neu-line-badge">
                                    Line {finding.line > 0 ? finding.line : 'N/A'}
                                  </span>
                                </div>
                                <h3 className="neu-finding-title">{finding.title}</h3>
                              </div>

                              <div className="neu-finding-body">
                                <p className="neu-finding-explanation">
                                  {finding.explanation}
                                </p>

                                {finding.why_it_matters && (
                                  <div className="neu-alert neu-alert-warning" style={{ margin: '12px 0', padding: '10px 14px', fontSize: '0.88rem' }}>
                                    <strong>Why it matters:</strong> {finding.why_it_matters}
                                  </div>
                                )}

                                {finding.original_code && (
                                  <div style={{ marginTop: '12px' }}>
                                    <div style={{ fontSize: '0.78rem', color: 'var(--danger)', fontWeight: 700, marginBottom: '4px', textTransform: 'uppercase' }}>
                                      Problematic Code (Line {finding.line}):
                                    </div>
                                    <CodeBlock code={finding.original_code} />
                                  </div>
                                )}

                                {finding.fix && (
                                  <div className="neu-finding-fix" style={{ marginTop: '14px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                      <div className="neu-fix-label" style={{ color: 'var(--success)', fontWeight: 700 }}>
                                        Recommended Solution:
                                      </div>
                                      <button
                                        type="button"
                                        className="neu-btn neu-btn-secondary neu-btn-sm"
                                        onClick={() => handleCopyFix(finding.id || fIdx, finding.fix)}
                                        style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                      >
                                        {copiedId === (finding.id || fIdx) ? (
                                          <>
                                            <Check size={14} color="var(--success)" />
                                            <span>Copied!</span>
                                          </>
                                        ) : (
                                          <>
                                            <Copy size={14} />
                                            <span>Copy Fix</span>
                                          </>
                                        )}
                                      </button>
                                    </div>
                                    <CodeBlock code={finding.fix} />
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
