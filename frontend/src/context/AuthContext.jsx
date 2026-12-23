import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { getMe } from "../lib/api";
import {
  supabase,
  isSupabaseConfigured,
  sendEmailOtp,
  verifyEmailOtp,
  requestEmailChangeOtp,
  verifyEmailChangeOtp,
  refreshSupabaseSessionSingleFlight,
  supabaseSignOut,
  signUpWithPassword,
  signInWithPassword,
  requestPasswordReset,
  verifyRecoveryOtp,
  updatePassword,
} from "../lib/supabase";

const AuthContext = createContext();

function buildFallbackUserFromSupabase(sbUser) {
  if (!sbUser) return null;
  const meta = sbUser.user_metadata || {};
  const displayName =
    meta.full_name ||
    meta.name ||
    (sbUser.email ? sbUser.email.split("@")[0] : sbUser.phone) ||
    "CodeSage User";
  return {
    id: sbUser.id,
    name: displayName,
    full_name: displayName,
    email: sbUser.email || null,
    phone: sbUser.phone || null,
    avatar_url: meta.avatar_url || null,
    email_verified: Boolean(sbUser.email_confirmed_at || meta.email_verified),
    phone_verified: Boolean(sbUser.phone_confirmed_at || meta.phone_verified),
  };
}

export function isSessionExpiringSoon(session, bufferSeconds = 30) {
  if (!session?.expires_at) return false;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return session.expires_at <= nowSeconds + bufferSeconds;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem("codesage_token"));
  const [loading, setLoading] = useState(true);

  const mountedRef = useRef(true);
  const userRef = useRef(null);
  const activeSyncRef = useRef({ token: null, promise: null });
  const lastSyncedTokenRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const clearSessionState = useCallback(() => {
    localStorage.removeItem("codesage_token");
    lastSyncedTokenRef.current = null;
    userRef.current = null;
    activeSyncRef.current = { token: null, promise: null };
    if (mountedRef.current) {
      setToken(null);
      setUser(null);
    }
  }, []);

  const syncBackendProfile = useCallback(async (accessToken, sbUser = null, { force = false } = {}) => {
    if (!accessToken) {
      clearSessionState();
      return null;
    }

    localStorage.setItem("codesage_token", accessToken);
    if (mountedRef.current) {
      setToken((prev) => (prev === accessToken ? prev : accessToken));
    }

    // Deduplicate concurrent or duplicate profile fetches for the same token
    if (!force && activeSyncRef.current.token === accessToken && activeSyncRef.current.promise) {
      return activeSyncRef.current.promise;
    }
    if (!force && lastSyncedTokenRef.current === accessToken && userRef.current) {
      return userRef.current;
    }

    const syncPromise = (async () => {
      try {
        const profile = await getMe(accessToken);
        lastSyncedTokenRef.current = localStorage.getItem("codesage_token") || accessToken;
        userRef.current = profile;
        if (mountedRef.current) {
          setToken(lastSyncedTokenRef.current);
          setUser(profile);
        }
        return profile;
      } catch (err) {
        if (/session expired|could not validate credentials/i.test(err?.message || "")) {
          clearSessionState();
          return null;
        }
        if (sbUser) {
          const fallback = buildFallbackUserFromSupabase(sbUser);
          lastSyncedTokenRef.current = accessToken;
          userRef.current = fallback;
          if (mountedRef.current) {
            setUser(fallback);
          }
          return fallback;
        }
        clearSessionState();
        return null;
      } finally {
        if (activeSyncRef.current.token === accessToken) {
          activeSyncRef.current = { token: null, promise: null };
        }
      }
    })();

    activeSyncRef.current = { token: accessToken, promise: syncPromise };
    return syncPromise;
  }, [clearSessionState]);

  useEffect(() => {
    mountedRef.current = true;
    let bootCompleted = false;

    async function bootstrapAuth() {
      if (isSupabaseConfigured && supabase) {
        try {
          const { data } = await supabase.auth.getSession();
          let session = data?.session || null;

          // Proactively refresh if restored session is expired or about to expire
          if (session && isSessionExpiringSoon(session, 30)) {
            const refreshed = await refreshSupabaseSessionSingleFlight();
            session = refreshed || null;
          }

          if (!mountedRef.current) return;

          if (session?.access_token) {
            await syncBackendProfile(session.access_token, session.user);
          } else {
            clearSessionState();
          }
        } catch {
          if (mountedRef.current) clearSessionState();
        } finally {
          bootCompleted = true;
          if (mountedRef.current) setLoading(false);
        }
      } else {
        const savedToken = localStorage.getItem("codesage_token");
        if (savedToken) {
          await syncBackendProfile(savedToken, null);
        } else if (mountedRef.current) {
          setUser(null);
        }
        bootCompleted = true;
        if (mountedRef.current) setLoading(false);
      }
    }

    bootstrapAuth();

    let subscription = null;
    if (isSupabaseConfigured && supabase) {
      const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (!mountedRef.current) return;

        if (event === "SIGNED_OUT" || !session?.access_token) {
          clearSessionState();
          if (mountedRef.current) setLoading(false);
          return;
        }

        if (event === "TOKEN_REFRESHED") {
          localStorage.setItem("codesage_token", session.access_token);
          lastSyncedTokenRef.current = session.access_token;
          setToken((prev) => (prev === session.access_token ? prev : session.access_token));
          return;
        }

        if (event === "SIGNED_IN" || event === "USER_UPDATED" || (event === "INITIAL_SESSION" && bootCompleted)) {
          await syncBackendProfile(session.access_token, session.user, {
            force: event === "USER_UPDATED",
          });
          if (mountedRef.current) setLoading(false);
        }
      });
      subscription = data?.subscription || null;
    }

    const handleSessionExpired = async () => {
      if (!mountedRef.current) return;
      await supabaseSignOut();
      clearSessionState();
    };

    const handleStorageSync = (e) => {
      if (e.key === "codesage_token" && !e.newValue) {
        clearSessionState();
      } else if (e.key === "codesage_supabase_auth" && !e.newValue) {
        clearSessionState();
      }
    };

    window.addEventListener("codesage:session-expired", handleSessionExpired);
    window.addEventListener("storage", handleStorageSync);

    return () => {
      mountedRef.current = false;
      subscription?.unsubscribe?.();
      window.removeEventListener("codesage:session-expired", handleSessionExpired);
      window.removeEventListener("storage", handleStorageSync);
    };
  }, [clearSessionState, syncBackendProfile]);

  const requestEmailOtp = async (email, options = {}) => {
    return await sendEmailOtp(email, options);
  };

  const completeEmailOtp = async (email, otpCode) => {
    const data = await verifyEmailOtp(email, otpCode);
    const accessToken = data.session.access_token;
    return await syncBackendProfile(accessToken, data.user, { force: true });
  };

  // Password-based registration: sign up with password, then OTP verification
  const signUpWithPasswordAuth = async (email, password, fullName) => {
    const data = await signUpWithPassword(email, password, fullName);
    // After signUp, Supabase sends an OTP for email verification
    // The user needs to verify the OTP before the account is fully verified
    return data;
  };

  // Password-based login for verified users
  const signInWithPasswordAuth = async (email, password) => {
    const data = await signInWithPassword(email, password);
    const accessToken = data.session.access_token;
    return await syncBackendProfile(accessToken, data.user, { force: true });
  };

  // Password reset flow
  const requestPasswordResetAuth = async (email) => {
    return await requestPasswordReset(email);
  };

  const verifyRecoveryOtpAuth = async (email, otpCode) => {
    const data = await verifyRecoveryOtp(email, otpCode);
    const accessToken = data.session.access_token;
    return await syncBackendProfile(accessToken, data.user, { force: true });
  };

  const updatePasswordAuth = async (newPassword) => {
    return await updatePassword(newPassword);
  };

  const requestEmailChange = async (newEmail) => {
    return await requestEmailChangeOtp(newEmail);
  };

  const confirmEmailChange = async (newEmail, otpCode) => {
    const data = await verifyEmailChangeOtp(newEmail, otpCode);
    const activeToken = data.session?.access_token || localStorage.getItem("codesage_token");
    if (!activeToken) {
      throw new Error("Verification completed, but active session could not be refreshed.");
    }
    return await syncBackendProfile(activeToken, data.user, { force: true });
  };

  const refreshProfile = async () => {
    const activeToken = localStorage.getItem("codesage_token") || token;
    if (!activeToken) return null;
    return await syncBackendProfile(activeToken, null, { force: true });
  };

  const logout = async () => {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
      window.dispatchEvent(new CustomEvent("codesage:logout"));
    }
    await supabaseSignOut();
    clearSessionState();
  };

  const updateUser = (updatedUser) => {
    setUser(updatedUser);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        isAuthenticated: !!user && !!token,
        isSupabase: isSupabaseConfigured,
        requestEmailOtp,
        completeEmailOtp,
        signUpWithPasswordAuth,
        signInWithPasswordAuth,
        requestPasswordResetAuth,
        verifyRecoveryOtpAuth,
        updatePasswordAuth,
        requestEmailChange,
        confirmEmailChange,
        refreshProfile,
        logout,
        updateUser,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
