import { refreshSupabaseSessionSingleFlight, isSupabaseConfigured } from "./supabase.js";

const env = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};
const BASE_URL = (env.VITE_API_BASE_URL || "http://localhost:8000").replace(/\/+$/, "");

let _tokenRefreshOverride = null;
let _sharedRefreshPromise = null;

export function setTokenRefreshHandler(fn) {
  _tokenRefreshOverride = typeof fn === "function" ? fn : null;
}

export function notifySessionExpired() {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("codesage_token");
  }
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("codesage:session-expired"));
  }
}

/**
 * Single-flight access token refresh shared across all concurrent 401 API calls.
 */
export async function refreshAccessTokenSingleFlight() {
  if (_sharedRefreshPromise) {
    return _sharedRefreshPromise;
  }

  _sharedRefreshPromise = (async () => {
    try {
      if (_tokenRefreshOverride) {
        const nextToken = await _tokenRefreshOverride();
        if (nextToken && typeof localStorage !== "undefined") {
          localStorage.setItem("codesage_token", nextToken);
        }
        return nextToken || null;
      }
      if (!isSupabaseConfigured) {
        return null;
      }
      const session = await refreshSupabaseSessionSingleFlight();
      return session?.access_token || null;
    } catch {
      return null;
    } finally {
      _sharedRefreshPromise = null;
    }
  })();

  return _sharedRefreshPromise;
}

/**
 * Standard fetch wrapper that handles JSON errors, auth tokens, and single-flight 401 refresh + retry once.
 */
async function request(endpoint, options = {}, _retried = false) {
  const url = `${BASE_URL}${endpoint}`;
  const headers = { ...options.headers };

  const authToken = options.token || (typeof localStorage !== "undefined" ? localStorage.getItem("codesage_token") : null);
  if (authToken) {
    headers["Authorization"] = `Bearer ${authToken}`;
  }

  let body = options.body;
  // Auto-detect JSON body
  if (body && !(body instanceof Blob || body instanceof ArrayBuffer || body instanceof FormData) && typeof body !== "string") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(body);
  }

  const res = await fetch(url, { ...options, body, headers });

  if (res.status === 401) {
    if (!_retried && authToken) {
      const refreshedToken = await refreshAccessTokenSingleFlight();
      if (refreshedToken) {
        return request(endpoint, { ...options, headers, body, token: refreshedToken }, true);
      }
    }
    notifySessionExpired();
    const errorData = await res.json().catch(() => ({ detail: "Session expired. Please sign in again." }));
    throw new Error(errorData.detail || "Session expired. Please sign in again.");
  }

  if (res.status === 429) {
    const retryAfter = res.headers.get("Retry-After") || "a few moments";
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.detail || `Rate limit reached. Please wait ${retryAfter} seconds before requesting another review.`);
  }

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(errorData.detail || `Request failed with status ${res.status}`);
  }

  // 204 No Content
  if (res.status === 204) return null;

  return await res.json();
}

/* ==============================================================================
   Auth Endpoints
   ============================================================================== */

export async function register(name, email, password) {
  return request("/api/auth/register", {
    method: "POST",
    body: { name, email, password },
  });
}

export async function login(email, password) {
  return request("/api/auth/login", {
    method: "POST",
    body: { email, password },
  });
}

export async function getMe(token) {
  return request("/api/auth/me", {
    method: "GET",
    token,
  });
}

export async function updateProfile(nameOrPayload, token) {
  const body =
    typeof nameOrPayload === "string"
      ? { name: nameOrPayload, full_name: nameOrPayload }
      : { ...nameOrPayload };
  return request("/api/auth/me", {
    method: "PATCH",
    body,
    token,
  });
}

export async function uploadAvatar(file, token, _retried = false) {
  const formData = new FormData();
  formData.append("file", file);
  const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("codesage_token") : "") || "";

  const res = await fetch(`${BASE_URL}/api/auth/me/avatar`, {
    method: "POST",
    headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    body: formData,
  });

  if (res.status === 401) {
    if (!_retried && authToken) {
      const refreshedToken = await refreshAccessTokenSingleFlight();
      if (refreshedToken) {
        return uploadAvatar(file, refreshedToken, true);
      }
    }
    notifySessionExpired();
    throw new Error("Session expired. Please sign in again.");
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to upload profile photo.");
  }

  return await res.json();
}

export async function deleteAvatar(token) {
  return request("/api/auth/me/avatar", {
    method: "DELETE",
    token,
  });
}

export async function fetchAuthorizedBlobUrl(apiPath, token, _retried = false) {
  const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("codesage_token") : "") || "";
  if (!authToken || !apiPath) return null;

  const url = apiPath.startsWith("http") ? apiPath : `${BASE_URL}${apiPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${authToken}` },
  });

  if (res.status === 401) {
    if (!_retried) {
      const refreshedToken = await refreshAccessTokenSingleFlight();
      if (refreshedToken) {
        return fetchAuthorizedBlobUrl(apiPath, refreshedToken, true);
      }
    }
    notifySessionExpired();
    return null;
  }

  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function changePassword(currentPassword, newPassword, token) {
  return request("/api/auth/change-password", {
    method: "POST",
    body: { current_password: currentPassword, new_password: newPassword },
    token,
  });
}

/* ==============================================================================
   Reviews Endpoints
   ============================================================================== */

export async function createReview(fileIds, token) {
  return request("/api/reviews", {
    method: "POST",
    body: { file_ids: fileIds },
    token,
  });
}

export async function getReviews(token) {
  return request("/api/reviews", {
    method: "GET",
    token,
  });
}

export async function getReviewDetail(reviewId, token) {
  return request(`/api/reviews/${reviewId}`, {
    method: "GET",
    token,
  });
}

export const getReview = getReviewDetail;

export async function deleteReview(reviewId, token) {
  return request(`/api/reviews/${reviewId}`, {
    method: "DELETE",
    token,
  });
}

export async function retryReview(reviewId, token) {
  return request(`/api/reviews/${reviewId}/retry`, {
    method: "POST",
    token,
  });
}

export async function downloadCorrectedZip(reviewId, token, _retried = false) {
  const authToken = token || (typeof localStorage !== "undefined" ? localStorage.getItem("codesage_token") : "") || "";
  const url = `${BASE_URL}/api/reviews/${reviewId}/export-zip`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${authToken}`,
    },
  });
  if (res.status === 401) {
    if (!_retried && authToken) {
      const refreshedToken = await refreshAccessTokenSingleFlight();
      if (refreshedToken) {
        return downloadCorrectedZip(reviewId, refreshedToken, true);
      }
    }
    notifySessionExpired();
    throw new Error("Session expired. Please sign in again.");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "Failed to download corrected project ZIP");
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = downloadUrl;
  a.download = `CodeSage_Corrected_${reviewId.slice(0, 8)}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(downloadUrl);
}

/* ==============================================================================
   Chunked, Resumable 1 GB Upload Engine
   ============================================================================== */

export const CHUNK_SIZE = 8 * 1024 * 1024; // 8 MB chunks
export const MAX_FILE_BYTES = 1073741824; // 1 GB

/**
 * Calculates SHA-256 incrementally in 4 MB memory slices without loading the full 1 GB file.
 */
export async function calculateStreamingSha256(file, onProgress) {
  const notify = (pct) => {
    if (typeof onProgress === "function") {
      try { onProgress(pct); } catch (e) {}
    }
  };

  // If file is small (< 16 MB), WebCrypto digest is instant
  if (file.size <= 16 * 1024 * 1024) {
    notify(50);
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    notify(100);
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  // Incremental SHA-256 algorithm for large files
  return new Promise((resolve, reject) => {
    const sliceSize = 4 * 1024 * 1024;
    let offset = 0;
    const reader = new FileReader();

    // Use pure JS streaming SHA-256 state
    const sha256 = createSha256Stream();

    reader.onload = function (e) {
      if (e.target.error) {
        reject(e.target.error);
        return;
      }
      const chunk = new Uint8Array(e.target.result);
      sha256.update(chunk);
      offset += chunk.length;

      notify(Math.round((offset / file.size) * 100));

      if (offset < file.size) {
        readNextSlice();
      } else {
        resolve(sha256.digest());
      }
    };

    reader.onerror = reject;

    function readNextSlice() {
      const slice = file.slice(offset, offset + sliceSize);
      reader.readAsArrayBuffer(slice);
    }

    readNextSlice();
  });
}

/**
 * Uploads a file in 8 MB chunks with up to 3 retries per chunk and live progress.
 * Supports both (file, token, onProgress) and (file, onProgress) with fallback.
 */
export async function uploadFileChunked(file, tokenOrProgress, maybeProgress) {
  let token = tokenOrProgress;
  let onProgress = maybeProgress;

  if (typeof tokenOrProgress === "function" && !maybeProgress) {
    onProgress = tokenOrProgress;
    token = localStorage.getItem("codesage_token") || "";
  } else if (!token) {
    token = localStorage.getItem("codesage_token") || "";
  }

  const notify = (data) => {
    if (typeof onProgress === "function") {
      try {
        onProgress(data);
      } catch (err) {
        console.warn("onProgress notification error:", err);
      }
    }
  };

  if (file.size > MAX_FILE_BYTES) {
    throw new Error(`File exceeds maximum size limit of 1 GB (${(file.size / (1024*1024*1024)).toFixed(2)} GB)`);
  }

  // 1. Calculate SHA-256
  notify({ stage: "hashing", percent: 0, text: "Computing checksum..." });
  const sha256 = await calculateStreamingSha256(file, (percent) => {
    notify({ stage: "hashing", percent, text: `Analyzing file... ${percent}%` });
  });

  // 2. Initialize Upload on backend
  notify({ stage: "initializing", percent: 100, text: "Preparing upload..." });
  const initRes = await request("/api/uploads/init", {
    method: "POST",
    body: {
      name: file.name,
      size: file.size,
      sha256,
      extension: file.name.slice(file.name.lastIndexOf(".")),
    },
    token,
  });

  const uploadId = initRes.upload_id;
  const chunkSize = initRes.chunk_size || CHUNK_SIZE;
  const totalChunks = Math.ceil(file.size / chunkSize);

  // Sync token in case init refreshed an expired token
  if (typeof localStorage !== "undefined") {
    token = localStorage.getItem("codesage_token") || token;
  }

  // 3. Upload chunks sequentially with retry logic
  let bytesUploaded = 0;

  for (let index = 0; index < totalChunks; index++) {
    const start = index * chunkSize;
    const end = Math.min(start + chunkSize, file.size);
    const chunkBlob = file.slice(start, end);

    let attempts = 0;
    let authRefreshedForChunk = false;
    let uploaded = false;
    let lastError = null;

    while (attempts < 3 && !uploaded) {
      attempts++;
      try {
        const chunkUrl = `${BASE_URL}/api/uploads/${uploadId}/chunks/${index}`;
        const chunkRes = await fetch(chunkUrl, {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/octet-stream",
          },
          body: chunkBlob,
        });

        if (chunkRes.status === 401) {
          if (!authRefreshedForChunk) {
            authRefreshedForChunk = true;
            const refreshedToken = await refreshAccessTokenSingleFlight();
            if (refreshedToken) {
              token = refreshedToken;
              attempts--;
              continue;
            }
          }
          notifySessionExpired();
          const authErr = new Error("Session expired. Please sign in again.");
          authErr.isAuthError = true;
          throw authErr;
        }

        if (!chunkRes.ok) {
          const errJson = await chunkRes.json().catch(() => ({}));
          throw new Error(errJson.detail || `Chunk upload failed (${chunkRes.status})`);
        }

        bytesUploaded += (end - start);
        const percent = Math.min(99, Math.round((bytesUploaded / file.size) * 100));
        notify({
          stage: "uploading",
          percent,
          chunk: index + 1,
          totalChunks,
          text: `Uploading chunk ${index + 1} of ${totalChunks} (${percent}%)`,
        });
        uploaded = true;
      } catch (err) {
        if (err?.isAuthError) {
          throw err;
        }
        lastError = err;
        if (attempts < 3) {
          // Exponential backoff retry
          await new Promise((res) => setTimeout(res, 1000 * Math.pow(2, attempts - 1)));
        }
      }
    }

    if (!uploaded) {
      throw new Error(`Failed to upload chunk ${index + 1}/${totalChunks} after 3 attempts: ${lastError?.message}`);
    }
  }

  // 4. Complete upload and assemble
  if (typeof localStorage !== "undefined") {
    token = localStorage.getItem("codesage_token") || token;
  }
  notify({ stage: "verifying", percent: 100, text: "Verifying checksum and assembling..." });
  const completeRes = await request(`/api/uploads/${uploadId}/complete`, {
    method: "POST",
    token,
  });

  notify({ stage: "done", percent: 100, text: "Upload complete" });
  return completeRes;
}

/**
 * Lightweight pure JavaScript streaming SHA-256 implementation.
 */
function createSha256Stream() {
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  let H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  let buffer = new Uint8Array(64);
  let bufferLength = 0;
  let totalBytes = 0;
  const W = new Uint32Array(64);

  function processBlock(block, offset) {
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4;
      W[i] = ((block[idx] << 24) | (block[idx + 1] << 16) | (block[idx + 2] << 8) | block[idx + 3]) >>> 0;
    }
    for (let i = 16; i < 64; i++) {
      const s0 = (((W[i - 15] >>> 7) | (W[i - 15] << 25)) ^ ((W[i - 15] >>> 18) | (W[i - 15] << 14)) ^ (W[i - 15] >>> 3)) >>> 0;
      const s1 = (((W[i - 2] >>> 17) | (W[i - 2] << 15)) ^ ((W[i - 2] >>> 19) | (W[i - 2] << 13)) ^ (W[i - 2] >>> 10)) >>> 0;
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];

    for (let i = 0; i < 64; i++) {
      const s1 = (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const temp1 = (h + s1 + ch + K[i] + W[i]) >>> 0;
      const s0 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const temp2 = (s0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return {
    update(data) {
      totalBytes += data.length;
      let dataOffset = 0;

      if (bufferLength > 0) {
        const needed = 64 - bufferLength;
        const toCopy = Math.min(needed, data.length);
        buffer.set(data.subarray(0, toCopy), bufferLength);
        bufferLength += toCopy;
        dataOffset += toCopy;

        if (bufferLength === 64) {
          processBlock(buffer, 0);
          bufferLength = 0;
        }
      }

      while (dataOffset + 64 <= data.length) {
        processBlock(data, dataOffset);
        dataOffset += 64;
      }

      if (dataOffset < data.length) {
        const remaining = data.subarray(dataOffset);
        buffer.set(remaining, bufferLength);
        bufferLength += remaining.length;
      }
    },
    digest() {
      const bitLength = totalBytes * 8;
      buffer[bufferLength++] = 0x80;

      if (bufferLength > 56) {
        while (bufferLength < 64) buffer[bufferLength++] = 0;
        processBlock(buffer, 0);
        bufferLength = 0;
      }

      while (bufferLength < 56) buffer[bufferLength++] = 0;

      // Append 64-bit length big-endian
      const highBits = Math.floor(bitLength / 0x100000000);
      const lowBits = bitLength >>> 0;

      buffer[56] = (highBits >>> 24) & 0xff;
      buffer[57] = (highBits >>> 16) & 0xff;
      buffer[58] = (highBits >>> 8) & 0xff;
      buffer[59] = highBits & 0xff;
      buffer[60] = (lowBits >>> 24) & 0xff;
      buffer[61] = (lowBits >>> 16) & 0xff;
      buffer[62] = (lowBits >>> 8) & 0xff;
      buffer[63] = lowBits & 0xff;

      processBlock(buffer, 0);

      return H.map((val) => val.toString(16).padStart(8, "0")).join("");
    }
  };
}

/**
 * Format bytes into human-readable string (e.g. 12.4 MB)
 */
export function formatBytes(bytes, decimals = 2) {
  if (!+bytes) return '0 B';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}
