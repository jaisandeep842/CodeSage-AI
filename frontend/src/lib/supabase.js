/**
 * CodeSage AI - Official @supabase/supabase-js Auth Integration
 * Passwordless OTP authentication (Email OTP & Mobile SMS OTP) + single-flight token refresh.
 */
import { createClient } from "@supabase/supabase-js";

const env = typeof import.meta !== "undefined" && import.meta.env ? import.meta.env : {};
export const SUPABASE_URL = (env.VITE_SUPABASE_URL || "")
  .trim()
  .replace(/\/+$/, "")
  .replace(/\/(rest|auth)\/v1$/i, "");
export const SUPABASE_ANON_KEY = (env.VITE_SUPABASE_ANON_KEY || "").trim();
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: "codesage_supabase_auth",
      },
    })
  : null;

const NOT_CONFIGURED_MSG =
  "Supabase authentication is not configured yet. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.";

/**
 * Maps raw Supabase Auth errors into clear user-facing messages.
 */
export function mapSupabaseOtpError(err, mode = "email") {
  const raw = err?.message || err?.error_description || String(err || "Authentication failed");
  const lower = raw.toLowerCase();

  if (lower.includes("already been registered") || lower.includes("already registered") || lower.includes("email_exists") || lower.includes("phone_exists") || lower.includes("already exists")) {
    return mode === "phone"
      ? "This mobile number is already linked to another account."
      : "This email address is already linked to another account.";
  }
  if (lower.includes("rate limit") || lower.includes("over_email_send_rate_limit") || lower.includes("over_sms_send_rate_limit") || err?.status === 429) {
    return "Too many OTP requests. Please wait a minute before trying again.";
  }
  if (lower.includes("signups not allowed for otp") || lower.includes("user not found")) {
    return "No account found for this " + (mode === "phone" ? "mobile number" : "email") + ". Please register first.";
  }
  if (lower.includes("expired") || lower.includes("otp_expired")) {
    return "Your verification code has expired. Please request a new OTP.";
  }
  if (lower.includes("invalid") && (lower.includes("otp") || lower.includes("token"))) {
    return "Invalid 6-digit verification code. Please double-check and try again.";
  }
  if (mode === "phone" && (lower.includes("sms") || lower.includes("phone provider") || lower.includes("twilio") || lower.includes("unsupported phone"))) {
    return `SMS OTP delivery failed: ${raw}. Verify that Supabase Phone Auth and an SMS provider are configured.`;
  }
  return raw;
}

/**
 * Sends a numeric Email OTP via Supabase signInWithOtp().
 */
export async function sendEmailOtp(email, { shouldCreateUser = true, fullName = "" } = {}) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanName = String(fullName || "").trim();

  const payload = {
    email: cleanEmail,
    options: {
      shouldCreateUser,
      ...(cleanName ? { data: { full_name: cleanName, name: cleanName } } : {}),
    },
  };

  const { data, error } = await supabase.auth.signInWithOtp(payload);
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  return data;
}

/**
 * Verifies a 6-digit Email OTP via Supabase verifyOtp().
 */
export async function verifyEmailOtp(email, token) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const { data, error } = await supabase.auth.verifyOtp({
    email: String(email || "").trim().toLowerCase(),
    token: String(token || "").trim(),
    type: "email",
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  if (!data?.session?.access_token) {
    throw new Error("Verification succeeded but no active session was returned.");
  }
  return data;
}

/**
 * Sends a Mobile SMS OTP via Supabase Phone Auth signInWithOtp().
 */
export async function sendPhoneOtp(phoneE164, { shouldCreateUser = true, fullName = "" } = {}) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const cleanName = String(fullName || "").trim();
  const payload = {
    phone: String(phoneE164 || "").trim(),
    options: {
      shouldCreateUser,
      channel: "sms",
      ...(cleanName ? { data: { full_name: cleanName, name: cleanName } } : {}),
    },
  };

  const { data, error } = await supabase.auth.signInWithOtp(payload);
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "phone"));
  }
  return data;
}

/**
 * Verifies a 6-digit SMS OTP via Supabase verifyOtp().
 */
export async function verifyPhoneOtp(phoneE164, token) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const { data, error } = await supabase.auth.verifyOtp({
    phone: String(phoneE164 || "").trim(),
    token: String(token || "").trim(),
    type: "sms",
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "phone"));
  }
  if (!data?.session?.access_token) {
    throw new Error("Verification succeeded but no active session was returned.");
  }
  return data;
}

/**
 * Single-flight session refresh to prevent duplicate concurrent refresh requests.
 */
let _refreshInFlight = null;

export async function refreshSupabaseSessionSingleFlight(client = supabase) {
  if (!client) return null;

  if (_refreshInFlight) {
    return _refreshInFlight;
  }

  _refreshInFlight = (async () => {
    try {
      const { data, error } = await client.auth.refreshSession();
      if (error || !data?.session?.access_token) {
        return null;
      }
      if (typeof localStorage !== "undefined") {
        localStorage.setItem("codesage_token", data.session.access_token);
      }
      return data.session;
    } catch {
      return null;
    } finally {
      _refreshInFlight = null;
    }
  })();

  return _refreshInFlight;
}

/**
 * Updates user metadata (e.g. full_name, avatar_url) on the Supabase user record.
 */
export async function updateSupabaseUserMetadata({ full_name, avatar_url, contact_phone } = {}) {
  if (!supabase) return null;
  const data = {};
  if (full_name !== undefined) {
    data.full_name = full_name;
    data.name = full_name;
  }
  if (avatar_url !== undefined) {
    data.avatar_url = avatar_url;
  }
  if (contact_phone !== undefined) {
    data.contact_phone = contact_phone;
  }
  const res = await supabase.auth.updateUser({ data });
  if (res.error) {
    throw new Error(res.error.message || "Failed to update Supabase user metadata");
  }
  return res.data?.user || null;
}

/**
 * Initiates a verified email update in Supabase (sends OTP to the new email).
 */
export async function requestEmailChangeOtp(newEmail) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);
  const cleanEmail = String(newEmail || "").trim().toLowerCase();
  const { data, error } = await supabase.auth.updateUser({ email: cleanEmail });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  return data;
}

/**
 * Confirms an email update with the 6-digit OTP sent to the new address.
 */
export async function verifyEmailChangeOtp(newEmail, token) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);
  const cleanEmail = String(newEmail || "").trim().toLowerCase();
  const { data, error } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: String(token || "").trim(),
    type: "email_change",
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  const refreshed = await refreshSupabaseSessionSingleFlight();
  return {
    ...data,
    session: refreshed || data?.session || null,
    user: refreshed?.user || data?.user || null,
  };
}

/**
 * Initiates a verified mobile number update in Supabase (sends SMS OTP to new phone).
 */
export async function requestPhoneChangeOtp(newPhoneE164) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);
  const cleanPhone = String(newPhoneE164 || "").trim();
  const { data, error } = await supabase.auth.updateUser({ phone: cleanPhone });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "phone"));
  }
  return data;
}

/**
 * Confirms a mobile number update with the 6-digit SMS OTP sent to the new phone.
 */
export async function verifyPhoneChangeOtp(newPhoneE164, token) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);
  const cleanPhone = String(newPhoneE164 || "").trim();
  const { data, error } = await supabase.auth.verifyOtp({
    phone: cleanPhone,
    token: String(token || "").trim(),
    type: "phone_change",
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "phone"));
  }
  const refreshed = await refreshSupabaseSessionSingleFlight();
  return {
    ...data,
    session: refreshed || data?.session || null,
    user: refreshed?.user || data?.user || null,
  };
}

/**
 * Signs out the active Supabase session cleanly.
 */
export async function supabaseSignOut() {
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem("codesage_token");
  }
  if (!supabase) return;
  try {
    await supabase.auth.signOut();
  } catch (err) {
    console.warn("Supabase signOut warning:", err);
  }
}

/**
 * Registers a new user with email and password via Supabase signUp.
 * Supabase will send a 6-digit OTP to the email for verification.
 */
export async function signUpWithPassword(email, password, fullName = "") {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanName = String(fullName || "").trim();

  const payload = {
    email: cleanEmail,
    password: String(password || ""),
    options: {
      data: {
        ...(cleanName ? { full_name: cleanName, name: cleanName } : {}),
      },
    },
  };

  const { data, error } = await supabase.auth.signUp(payload);
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  return data;
}

/**
 * Signs in an existing verified user with email and password.
 * Only works for users who have completed email verification.
 */
export async function signInWithPassword(email, password) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const cleanEmail = String(email || "").trim().toLowerCase();

  const { data, error } = await supabase.auth.signInWithPassword({
    email: cleanEmail,
    password: String(password || ""),
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  if (!data?.session?.access_token) {
    throw new Error("Sign in succeeded but no active session was returned.");
  }
  return data;
}

/**
 * Requests a password reset email (sends 6-digit recovery OTP).
 */
export async function requestPasswordReset(email) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const cleanEmail = String(email || "").trim().toLowerCase();

  const { data, error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
    redirectTo: `${window.location.origin}/reset-password`,
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  return data;
}

/**
 * Verifies a 6-digit recovery OTP for password reset.
 */
export async function verifyRecoveryOtp(email, token) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const { data, error } = await supabase.auth.verifyOtp({
    email: String(email || "").trim().toLowerCase(),
    token: String(token || "").trim(),
    type: "recovery",
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  if (!data?.session?.access_token) {
    throw new Error("Recovery verification succeeded but no active session was returned.");
  }
  return data;
}

/**
 * Updates the user's password after recovery OTP verification.
 */
export async function updatePassword(newPassword) {
  if (!supabase) throw new Error(NOT_CONFIGURED_MSG);

  const { data, error } = await supabase.auth.updateUser({
    password: String(newPassword || ""),
  });
  if (error) {
    throw new Error(mapSupabaseOtpError(error, "email"));
  }
  return data;
}
