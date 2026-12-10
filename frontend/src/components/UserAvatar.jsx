import React, { useEffect, useState } from "react";
import { User } from "lucide-react";
import { fetchAuthorizedBlobUrl } from "../lib/api";

function getInitials(user) {
  const label = (user?.full_name || user?.name || user?.email || user?.phone || "").trim();
  if (!label) return "";
  if (label.startsWith("+")) return label.slice(-2);
  const parts = label.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return label.slice(0, 2).toUpperCase();
}

export default function UserAvatar({ user, previewUrl = "", size = 34, className = "" }) {
  const [resolvedUrl, setResolvedUrl] = useState("");
  const [imgFailed, setImgFailed] = useState(false);

  const rawUrl = previewUrl || user?.avatar_url || "";

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke = null;
    setImgFailed(false);

    if (!rawUrl) {
      setResolvedUrl("");
      return undefined;
    }

    // Local preview blob/data URL or external https URL
    if (previewUrl || rawUrl.startsWith("http://") || rawUrl.startsWith("https://") || rawUrl.startsWith("blob:")) {
      setResolvedUrl(rawUrl);
      return undefined;
    }

    // Protected backend avatar route requires Authorization Bearer token
    if (rawUrl.startsWith("/api/auth/")) {
      fetchAuthorizedBlobUrl(rawUrl)
        .then((blobUrl) => {
          if (!active) {
            if (blobUrl) URL.revokeObjectURL(blobUrl);
            return;
          }
          if (blobUrl) {
            objectUrlToRevoke = blobUrl;
            setResolvedUrl(blobUrl);
          } else {
            setResolvedUrl("");
          }
        })
        .catch(() => {
          if (active) setResolvedUrl("");
        });
    } else {
      setResolvedUrl("");
    }

    return () => {
      active = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [rawUrl, previewUrl]);

  const initials = getInitials(user);

  return (
    <span
      className={`neu-avatar ${className}`.trim()}
      style={{ width: `${size}px`, height: `${size}px`, fontSize: `${Math.max(11, Math.round(size * 0.36))}px` }}
    >
      {resolvedUrl && !imgFailed ? (
        <img
          src={resolvedUrl}
          alt={user?.full_name || user?.name || "User avatar"}
          className="neu-avatar-img"
          onError={() => setImgFailed(true)}
        />
      ) : initials ? (
        <span className="neu-avatar-initials">{initials}</span>
      ) : (
        <User size={Math.max(14, Math.round(size * 0.5))} />
      )}
    </span>
  );
}
