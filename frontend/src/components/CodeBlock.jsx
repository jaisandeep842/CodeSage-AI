import React, { useState } from "react";
import { Copy, Check } from "lucide-react";

export default function CodeBlock({ code, title = "Suggested Fix" }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!code) return;
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!code) return null;

  return (
    <div
      style={{
        borderRadius: "var(--border-radius-sm)",
        overflow: "hidden",
        backgroundColor: "var(--code-bg)",
        color: "var(--code-text)",
        boxShadow: "var(--shadow-inset-sm)",
        margin: "12px 0",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          padding: "8px 14px",
          backgroundColor: "rgba(0, 0, 0, 0.25)",
          borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
          fontSize: "0.8rem",
          fontWeight: 600,
        }}
      >
        <span>{title}</span>
        <button
          onClick={handleCopy}
          className="neu-btn"
          style={{
            padding: "4px 10px",
            fontSize: "0.75rem",
            backgroundColor: "transparent",
            color: copied ? "var(--severity-low)" : "var(--code-text)",
            boxShadow: "none",
          }}
          title="Copy code snippet"
          aria-label="Copy code snippet"
        >
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        style={{
          padding: "14px",
          overflowX: "auto",
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: "0.85rem",
          lineHeight: "1.5",
          margin: 0,
        }}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

