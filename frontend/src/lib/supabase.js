/**
 * CodeSage AI - Supabase Authentication Client
 * Provides zero-dependency, production-ready Supabase Auth for web apps.
 * Works immediately in Vite and production builds without external bundles.
 */

const RAW_URL = import.meta.env.VITE_SUPABASE_URL || "";
export const SUPABASE_URL = RAW_URL.trim().replace(/\/+$/, "");
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || "").trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

function getHeaders(token = null) {
  const headers = {
    "apikey": SUPABASE_ANON_KEY,
    "Content-Type": "application/json",
  };
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }
  return headers;
}

/**
 * Register a new user with email, password, and metadata via Supabase
 */
export async function supabaseSignUp(email, password, name) {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.");
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password,
      data: {
        name: name.trim(),
        full_name: name.trim()
      }
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.msg || data.error_description || data.message || `Sign up failed (${res.status})`);
  }

  return data;
}

/**
 * Sign in with email and password via Supabase
 */
export async function supabaseSignIn(email, password) {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.");
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({
      email: email.trim().toLowerCase(),
      password
    })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || data.message || "Invalid email or password");
  }

  return data;
}

/**
 * Sign out current session
 */
export async function supabaseSignOut(token) {
  if (!isSupabaseConfigured || !token) return;

  try {
    await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
      method: "POST",
      headers: getHeaders(token)
    });
  } catch (err) {
    console.warn("Supabase sign out error:", err);
  }
}

/**
 * Refresh an expired Supabase session using the stored refresh token
 */
export async function supabaseRefreshSession(refreshToken) {
  if (!isSupabaseConfigured || !refreshToken) return null;

  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: getHeaders(),
    body: JSON.stringify({ refresh_token: refreshToken })
  });

  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

/**
 * Update authenticated user's password via Supabase
 */
export async function supabaseUpdatePassword(token, newPassword) {
  if (!isSupabaseConfigured || !token) {
    throw new Error("Active Supabase session required.");
  }

  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: "PUT",
    headers: getHeaders(token),
    body: JSON.stringify({ password: newPassword })
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.msg || data.error_description || data.message || "Failed to update password");
  }
  return data;
}

/**
 * Fetch authenticated user details from Supabase
 */
export async function supabaseGetUser(token) {
  if (!isSupabaseConfigured || !token) return null;

  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    method: "GET",
    headers: getHeaders(token)
  });

  if (!res.ok) return null;
  return await res.json().catch(() => null);
}

/**
 * Trigger OAuth login (e.g. 'github' or 'google')
 */
export function redirectToOAuth(provider) {
  if (!isSupabaseConfigured) {
    throw new Error("Supabase is not configured. Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.");
  }

  const redirectTo = `${window.location.origin}/app`;
  const url = `${SUPABASE_URL}/auth/v1/authorize?provider=${encodeURIComponent(provider)}&redirect_to=${encodeURIComponent(redirectTo)}`;
  window.location.href = url;
}

/**
 * Parse OAuth redirect hash parameters (e.g. #access_token=...&refresh_token=... or #error=...)
 */
export function parseOAuthHash(hash) {
  if (!hash || !hash.startsWith("#")) return null;
  const params = new URLSearchParams(hash.slice(1));
  const error = params.get("error");
  if (error) {
    return {
      error,
      error_description: params.get("error_description") || error,
    };
  }
  const access_token = params.get("access_token");
  if (!access_token) return null;

  return {
    access_token,
    refresh_token: params.get("refresh_token"),
    expires_in: params.get("expires_in"),
    token_type: params.get("token_type") || "bearer",
  };
}
