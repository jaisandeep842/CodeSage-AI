import React from "react";

export default function ProgressBar({ percent = 0, label, sublabel, height = 14 }) {
  const clamped = Math.min(100, Math.max(0, percent));

  return (
    <div style={{ width: "100%" }}>
      {(label || sublabel) && (
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            marginBottom: "6px",
            fontSize: "0.85rem",
          }}
        >
          {label && <span style={{ fontWeight: 600 }}>{label}</span>}
          {sublabel && <span style={{ color: "var(--text-muted)" }}>{sublabel}</span>}
        </div>
      )}
      <div className="neu-progress-track" style={{ height: `${height}px` }} role="progressbar" aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
        <div className="neu-progress-fill" style={{ width: `${clamped}%` }} />
      </div>
    </div>
  );
}

