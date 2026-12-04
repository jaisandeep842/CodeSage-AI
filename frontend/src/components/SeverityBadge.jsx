import React from "react";
import { AlertCircle, AlertTriangle, CheckCircle2 } from "lucide-react";

export default function SeverityBadge({ severity }) {
  const sev = (severity || "Medium").toLowerCase();

  if (sev === "high") {
    return (
      <span className="neu-badge badge-high" role="status">
        <AlertCircle size={14} />
        High
      </span>
    );
  }

  if (sev === "low") {
    return (
      <span className="neu-badge badge-low" role="status">
        <CheckCircle2 size={14} />
        Low
      </span>
    );
  }

  return (
    <span className="neu-badge badge-medium" role="status">
      <AlertTriangle size={14} />
      Medium
    </span>
  );
}

