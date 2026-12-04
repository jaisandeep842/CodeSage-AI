import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { 
  History, 
  Plus, 
  Trash2, 
  ExternalLink, 
  AlertCircle, 
  Clock, 
  FileCode, 
  CheckCircle2, 
  AlertTriangle,
  RefreshCw
} from 'lucide-react';
import SeverityBadge from '../components/SeverityBadge';
import { getReviews, deleteReview } from '../lib/api';

export default function HistoryPage() {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [deletingId, setDeletingId] = useState(null);

  const navigate = useNavigate();

  const loadHistory = async () => {
    try {
      setLoading(true);
      const data = await getReviews();
      setReviews(data);
      setError('');
    } catch (err) {
      setError(err.message || 'Failed to load review history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  const handleDelete = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm('Are you sure you want to delete this review report? This cannot be undone.')) {
      return;
    }

    try {
      setDeletingId(id);
      await deleteReview(id);
      setReviews(prev => prev.filter(r => r.id !== id));
    } catch (err) {
      alert('Failed to delete review: ' + err.message);
    } finally {
      setDeletingId(null);
    }
  };

  const formatDate = (isoString) => {
    if (!isoString) return 'N/A';
    try {
      const d = new Date(isoString);
      return d.toLocaleDateString(undefined, { 
        year: 'numeric', 
        month: 'short', 
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return isoString;
    }
  };

  const renderStatusBadge = (status) => {
    switch (status) {
      case 'done':
        return <span className="neu-badge-pill low"><CheckCircle2 size={13} /> Completed</span>;
      case 'partial':
        return <span className="neu-badge-pill medium"><AlertTriangle size={13} /> Partial</span>;
      case 'running':
      case 'queued':
        return <span className="neu-badge-pill high"><RefreshCw size={13} className="neu-spin-icon" /> In Progress</span>;
      case 'failed':
        return <span className="neu-badge-pill high"><AlertCircle size={13} /> Failed</span>;
      default:
        return <span className="neu-badge-pill">{status}</span>;
    }
  };

  if (loading) {
    return (
      <div className="neu-loading-screen">
        <div className="neu-card neu-loading-card">
          <div className="neu-spinner"></div>
          <p className="neu-loading-text">Loading review history...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="neu-history-container">
      <div className="neu-history-header">
        <div className="neu-history-title-wrap">
          <h1 className="neu-page-title">Recent Reviews</h1>
          <p className="neu-page-subtitle">Your private code review history and saved reports.</p>
        </div>
        <Link to="/app" className="neu-btn neu-btn-primary neu-btn-sm">
          <Plus size={16} />
          <span>New Review</span>
        </Link>
      </div>

      {error && (
        <div className="neu-alert neu-alert-danger" role="alert">
          <AlertCircle size={18} />
          <span>{error}</span>
        </div>
      )}

      {reviews.length === 0 ? (
        <div className="neu-card neu-empty-card">
          <History size={48} color="var(--primary)" />
          <h3>No Reviews Yet</h3>
          <p>You haven't run any code reviews. Upload your files in the playground to get started.</p>
          <Link to="/app" className="neu-btn neu-btn-primary">
            <Plus size={16} />
            <span>Go to Playground</span>
          </Link>
        </div>
      ) : (
        <div className="neu-history-list">
          {reviews.map((r) => {
            const summary = r.summary || {};
            const total = summary.total_findings || 0;
            const high = summary.high_severity || 0;
            const med = summary.medium_severity || 0;
            const low = summary.low_severity || 0;
            const fileCount = r.review_files?.length || 0;

            return (
              <div 
                key={r.id} 
                className="neu-card neu-history-item"
                onClick={() => navigate(`/reviews/${r.id}`)}
                role="button"
                tabIndex={0}
              >
                <div className="neu-history-main">
                  <div className="neu-history-top">
                    {renderStatusBadge(r.status)}
                    <span className="neu-history-date">
                      <Clock size={13} /> {formatDate(r.created_at)}
                    </span>
                  </div>

                  <div className="neu-history-files-summary">
                    <FileCode size={18} className="neu-file-icon" />
                    <span className="neu-history-files-text">
                      {fileCount} {fileCount === 1 ? 'file' : 'files'}:{' '}
                      {r.review_files?.map(rf => rf.file?.name).filter(Boolean).slice(0, 3).join(', ')}
                      {fileCount > 3 ? ` +${fileCount - 3} more` : ''}
                    </span>
                  </div>

                  <div className="neu-history-findings-row">
                    <span className="neu-findings-total-badge">
                      {total} {total === 1 ? 'finding' : 'findings'}
                    </span>
                    {high > 0 && <span className="neu-badge-pill high">{high} High</span>}
                    {med > 0 && <span className="neu-badge-pill medium">{med} Med</span>}
                    {low > 0 && <span className="neu-badge-pill low">{low} Low</span>}
                  </div>
                </div>

                <div className="neu-history-actions">
                  <button
                    type="button"
                    className="neu-btn neu-btn-secondary neu-btn-sm"
                    onClick={(e) => { e.stopPropagation(); navigate(`/reviews/${r.id}`); }}
                    title="View report"
                  >
                    <ExternalLink size={15} />
                    <span>View</span>
                  </button>
                  <button
                    type="button"
                    className="neu-btn neu-btn-icon neu-btn-danger-icon"
                    onClick={(e) => handleDelete(r.id, e)}
                    disabled={deletingId === r.id}
                    title="Delete review"
                    aria-label="Delete review"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
