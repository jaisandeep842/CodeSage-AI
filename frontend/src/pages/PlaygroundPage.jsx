import React, { useState, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  UploadCloud,
  FileCode,
  Trash2,
  Play,
  AlertCircle,
  CheckCircle2,
  Plus,
  HardDrive,
  FileText,
  Loader2
} from 'lucide-react';
import ProgressBar from '../components/ProgressBar';
import { uploadFileChunked, createReview, formatBytes } from '../lib/api';

const MAX_TOTAL_BYTES = 1073741824; // 1 GB
const ACCEPTED_EXTENSIONS = [
  '.py', '.js', '.jsx', '.ts', '.tsx', '.java', '.c', '.cpp',
  '.h', '.hpp', '.cs', '.go', '.rs', '.php', '.rb', '.kt',
  '.swift', '.html', '.css', '.sql', '.txt', '.md', '.json',
  '.yaml', '.yml', '.zip'
];

export default function PlaygroundPage() {
  const { token } = useAuth();
  const [uploadMode, setUploadMode] = useState('files'); // 'files' | 'project'
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [uploadProgress, setUploadProgress] = useState({}); // { fileName: { pct, status, error } }
  const [isUploading, setIsUploading] = useState(false);
  const [globalError, setGlobalError] = useState('');
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef(null);
  const navigate = useNavigate();

  // Compute total size
  const totalSizeBytes = selectedFiles.reduce((acc, f) => acc + f.size, 0);
  const totalSizePct = Math.min(100, (totalSizeBytes / MAX_TOTAL_BYTES) * 100);

  // Validate extension
  const isExtensionValid = (filename) => {
    const lower = filename.toLowerCase();
    return ACCEPTED_EXTENSIONS.some(ext => lower.endsWith(ext));
  };

  const handleAddFiles = (incomingFileList) => {
    setGlobalError('');
    const newFiles = Array.from(incomingFileList);
    const validToAdd = [];
    let currentTotal = totalSizeBytes;

    for (const file of newFiles) {
      // Check extension
      if (!isExtensionValid(file.name)) {
        setGlobalError(`File "${file.name}" has an unsupported format. Please upload source code files.`);
        continue;
      }

      // Check single file size > 1 GB
      if (file.size > MAX_TOTAL_BYTES) {
        setGlobalError(`File "${file.name}" exceeds the 1 GB maximum upload limit.`);
        continue;
      }

      // Check cumulative size
      if (currentTotal + file.size > MAX_TOTAL_BYTES) {
        setGlobalError(`Adding "${file.name}" would exceed the total 1 GB review limit (${formatBytes(MAX_TOTAL_BYTES)}).`);
        break;
      }

      // Avoid exact duplicates in list
      const alreadyExists = selectedFiles.some(
        f => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified
      );
      if (!alreadyExists) {
        validToAdd.push(file);
        currentTotal += file.size;
      }
    }

    if (validToAdd.length > 0) {
      setSelectedFiles(prev => [...prev, ...validToAdd]);
    }
  };

  const handleFileChange = (e) => {
    if (e.target.files && e.target.files.length > 0) {
      handleAddFiles(e.target.files);
    }
    // reset input so the same file can be re-added if removed
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleAddFiles(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    setDragOver(true);
  };

  const handleDragLeave = () => {
    setDragOver(false);
  };

  const removeFile = (index) => {
    if (isUploading) return;
    setSelectedFiles(prev => prev.filter((_, i) => i !== index));
    setGlobalError('');
  };

  const clearAllFiles = () => {
    if (isUploading) return;
    setSelectedFiles([]);
    setUploadProgress({});
    setGlobalError('');
  };

  const handleStartReview = async () => {
    if (selectedFiles.length === 0) {
      setGlobalError('Please select at least one source file to review.');
      return;
    }

    setGlobalError('');
    setIsUploading(true);

    const initialProgress = {};
    selectedFiles.forEach(f => {
      initialProgress[f.name] = { pct: 0, status: 'Waiting to upload...', error: null };
    });
    setUploadProgress(initialProgress);

    const uploadedFileIds = [];

    try {
      // Sequentially upload each file in 8 MB chunks
      for (const file of selectedFiles) {
        setUploadProgress(prev => ({
          ...prev,
          [file.name]: { pct: 0, status: 'Preparing upload...', error: null }
        }));

        const result = await uploadFileChunked(file, token, (progress) => {
          const pct = typeof progress === 'object' ? progress.percent : progress;
          const statusText = typeof progress === 'object' ? progress.text : 'Uploading...';
          setUploadProgress(prev => ({
            ...prev,
            [file.name]: { pct, status: statusText, error: null }
          }));
        });

        if (result.is_project && result.project_file_ids && result.project_file_ids.length > 0) {
          uploadedFileIds.push(...result.project_file_ids);
        } else {
          uploadedFileIds.push(result.file_id);
        }
        setUploadProgress(prev => ({
          ...prev,
          [file.name]: { pct: 100, status: 'Uploaded & Verified', error: null }
        }));
      }

      // Trigger the review job
      const reviewJob = await createReview(uploadedFileIds, token);
      const targetId = reviewJob.review_id || reviewJob.id;
      navigate(`/reviews/${targetId}`);
    } catch (err) {
      setGlobalError(err.message || 'An error occurred during file upload or review initialization.');
      setIsUploading(false);
    }
  };

  return (
    <div className="neu-playground-container">
      <div className="neu-playground-header">
        <h1 className="neu-page-title">Playground</h1>
        <p className="neu-page-subtitle">
          Upload source code files for deep automated review, bug detection, and fix suggestions.
        </p>
      </div>

      {globalError && (
        <div className="neu-alert neu-alert-danger" role="alert">
          <AlertCircle size={18} />
          <span>{globalError}</span>
        </div>
      )}

      {/* Mode Switcher Tabs */}
      <div className="neu-filter-tabs" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '24px' }}>
        <button
          type="button"
          className={`neu-tab-btn ${uploadMode === 'files' ? 'active' : ''}`}
          onClick={() => { setUploadMode('files'); setSelectedFiles([]); setGlobalError(''); }}
          style={{ padding: '16px 20px', textAlign: 'left', borderRadius: 'var(--radius-lg)' }}
        >
          <div style={{ fontWeight: 800, fontSize: '1rem', color: uploadMode === 'files' ? 'var(--primary)' : 'var(--text-main)', marginBottom: '4px' }}>
            Mode A: Single or Multiple Files
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Upload one or more source files (.py, .js, .ts, .cpp, .html, .sql, etc.)
          </div>
        </button>

        <button
          type="button"
          className={`neu-tab-btn ${uploadMode === 'project' ? 'active' : ''}`}
          onClick={() => { setUploadMode('project'); setSelectedFiles([]); setGlobalError(''); }}
          style={{ padding: '16px 20px', textAlign: 'left', borderRadius: 'var(--radius-lg)' }}
        >
          <div style={{ fontWeight: 800, fontSize: '1rem', color: uploadMode === 'project' ? 'var(--primary)' : 'var(--text-main)', marginBottom: '4px' }}>
            Mode B: Complete Software Project (ZIP)
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
            Upload complete ZIP archive. Unpacks directory structure & detects entry points
          </div>
        </button>
      </div>

      {/* Main Upload Area */}
      <div
        className={`neu-dropzone ${dragOver ? 'neu-dropzone-active' : ''} ${isUploading ? 'neu-dropzone-disabled' : ''}`}
        onDrop={isUploading ? undefined : handleDrop}
        onDragOver={isUploading ? undefined : handleDragOver}
        onDragLeave={isUploading ? undefined : handleDragLeave}
        onClick={() => !isUploading && fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        aria-label="Upload files by dragging or clicking"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept={uploadMode === 'project' ? '.zip' : undefined}
          multiple={uploadMode === 'files'}
          onChange={handleFileChange}
          style={{ display: 'none' }}
          disabled={isUploading}
        />
        <div className="neu-dropzone-inner">
          <div className="neu-upload-icon-circle">
            <UploadCloud size={40} color="var(--primary)" />
          </div>
          <h3 className="neu-dropzone-title">
            {uploadMode === 'project' ? (
              <>Drag & Drop project <span className="neu-browse-link">ZIP archive</span> here</>
            ) : (
              <>Drag & Drop source files here, or <span className="neu-browse-link">browse</span></>
            )}
          </h3>
          <p className="neu-dropzone-desc">
            {uploadMode === 'project' ? (
              'Upload your entire software codebase (frontend, backend, full-stack) as a .zip. Safely extracts and preserves directory structure.'
            ) : (
              'Supports Python, JavaScript, TypeScript, C/C++, Go, Rust, Java, C#, PHP, Swift, Kotlin, SQL, and more.'
            )}
          </p>
          <div className="neu-dropzone-meta">
            <span className="neu-badge-pill">Up to 1 GB Capacity</span>
            <span className="neu-badge-pill">{uploadMode === 'project' ? 'Zip-Bomb Protected' : 'Multi-File Support'}</span>
            <span className="neu-badge-pill">SHA-256 Verified</span>
          </div>
        </div>
      </div>

      {/* File List & Capacity Section */}
      {selectedFiles.length > 0 && (
        <div className="neu-card neu-files-panel">
          <div className="neu-files-panel-header">
            <div className="neu-capacity-info">
              <div className="neu-capacity-text">
                <span className="neu-capacity-label">Total Size:</span>
                <span className="neu-capacity-val">{formatBytes(totalSizeBytes)}</span>
                <span className="neu-capacity-limit">/ {formatBytes(MAX_TOTAL_BYTES)} max</span>
              </div>
              <ProgressBar
                percent={totalSizePct}
                height="8px"
                variant={totalSizePct > 90 ? 'danger' : 'primary'}
                showLabel={false}
              />
            </div>

            <div className="neu-panel-actions">
              <button
                type="button"
                className="neu-btn neu-btn-secondary neu-btn-sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                title="Add more files"
              >
                <Plus size={16} />
                <span>Add Files</span>
              </button>
              <button
                type="button"
                className="neu-btn neu-btn-secondary neu-btn-sm"
                onClick={clearAllFiles}
                disabled={isUploading}
                title="Clear selected files"
              >
                <Trash2 size={16} />
                <span>Clear All</span>
              </button>
            </div>
          </div>

          {/* Files List */}
          <div className="neu-file-items">
            {selectedFiles.map((file, idx) => {
              const fileProgress = uploadProgress[file.name];
              return (
                <div key={`${file.name}-${idx}`} className="neu-file-row">
                  <div className="neu-file-info">
                    <FileCode size={20} className="neu-file-icon" />
                    <div className="neu-file-details">
                      <span className="neu-file-name" title={file.name}>{file.name}</span>
                      <span className="neu-file-size">{formatBytes(file.size)}</span>
                    </div>
                  </div>

                  {/* Progress when uploading */}
                  {isUploading && fileProgress && (
                    <div className="neu-file-upload-status">
                      <ProgressBar
                        percent={fileProgress.pct}
                        height="6px"
                        statusText={fileProgress.status}
                        variant={fileProgress.pct === 100 ? 'success' : 'primary'}
                        showLabel={true}
                      />
                    </div>
                  )}

                  {!isUploading && (
                    <button
                      type="button"
                      className="neu-btn neu-btn-icon neu-btn-remove"
                      onClick={() => removeFile(idx)}
                      title={`Remove ${file.name}`}
                      aria-label={`Remove ${file.name}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Submit Action */}
          <div className="neu-files-footer">
            <button
              type="button"
              className="neu-btn neu-btn-primary neu-btn-lg neu-btn-review"
              onClick={handleStartReview}
              disabled={isUploading || selectedFiles.length === 0}
            >
              {isUploading ? (
                <>
                  <span className="neu-spinner-inline"></span>
                  <span>Uploading & Initiating Review...</span>
                </>
              ) : (
                <>
                  <Play size={18} />
                  <span>Start AI Review ({selectedFiles.length} {selectedFiles.length === 1 ? 'file' : 'files'})</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
