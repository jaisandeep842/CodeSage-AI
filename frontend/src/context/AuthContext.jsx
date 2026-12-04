import React, { createContext, useContext, useState, useEffect } from "react";
import { getMe, login as apiLogin, register as apiRegister } from "../lib/api";
import {
  isSupabaseConfigured,
  supabaseSignIn,
  supabaseSignUp,
  supabaseSignOut,
  supabaseGetUser,
  supabaseRefreshSession,
  redirectToOAuth,
  parseOAuthHash
} from "../lib/supabase";

const AuthContext = createContext();

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem("codesage_token"));
  const [authError, setAuthError] = useState("");
  const [loading, setLoading] = useState(true);

  const persistSession = (accessToken, refreshToken = null) => {
    localStorage.setItem("codesage_token", accessToken);
    if (refreshToken) {
      localStorage.setItem("codesage_refresh_token", refreshToken);
    }
    setToken(accessToken);
  };

  // Check for OAuth redirect hash or load existing token
  useEffect(() => {
    async function initAuth() {
      let activeToken = token;

      // Handle OAuth redirect callback (e.g. #access_token=... from GitHub/Google)
      if (window.location.hash) {
        const oauthData = parseOAuthHash(window.location.hash);
        if (oauthData?.error) {
          setAuthError(oauthData.error_description || oauthData.error);
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        } else if (oauthData?.access_token) {
          activeToken = oauthData.access_token;
          persistSession(activeToken, oauthData.refresh_token);
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
      }

      if (activeToken) {
        try {
          const userData = await getMe(activeToken);
          setUser(userData);
        } catch (err) {
          console.warn("Backend user load note:", err.message);
          if (isSupabaseConfigured) {
            let validToken = activeToken;
            let sbUser = await supabaseGetUser(validToken);

            // Try refreshing an expired Supabase access token
            if (!sbUser) {
              const refreshToken = localStorage.getItem("codesage_refresh_token");
              if (refreshToken) {
                const refreshed = await supabaseRefreshSession(refreshToken);
                if (refreshed?.access_token) {
                  validToken = refreshed.access_token;
                  persistSession(validToken, refreshed.refresh_token || refreshToken);
                  sbUser = refreshed.user || (await supabaseGetUser(validToken));
                }
              }
            }

            if (sbUser) {
              try {
                const backendUser = await getMe(validToken);
                setUser(backendUser);
              } catch {
                setUser({
                  id: sbUser.id,
                  email: sbUser.email,
                  name: sbUser.user_metadata?.name || sbUser.user_metadata?.full_name || sbUser.email?.split("@")[0] || "CodeSage User"
                });
              }
            } else {
              logout();
            }
          } else {
            logout();
          }
        }
      } else {
        setUser(null);
      }
      setLoading(false);
    }

    initAuth();
  }, [token]);

  const login = async (email, password) => {
    setAuthError("");
    if (isSupabaseConfigured) {
      const sbData = await supabaseSignIn(email, password);
      const accessToken = sbData.access_token;
      persistSession(accessToken, sbData.refresh_token);

      try {
        const userData = await getMe(accessToken);
        setUser(userData);
        return userData;
      } catch {
        const fallbackUser = {
          id: sbData.user?.id,
          email: sbData.user?.email,
          name: sbData.user?.user_metadata?.name || sbData.user?.email?.split("@")[0] || "CodeSage User"
        };
        setUser(fallbackUser);
        return fallbackUser;
      }
    } else {
      const data = await apiLogin(email, password);
      persistSession(data.access_token);
      setUser(data.user);
      return data.user;
    }
  };

  const register = async (name, email, password) => {
    setAuthError("");
    if (isSupabaseConfigured) {
      const sbData = await supabaseSignUp(email, password, name);
      if (sbData.session?.access_token) {
        const accessToken = sbData.session.access_token;
        persistSession(accessToken, sbData.session.refresh_token);

        try {
          const userData = await getMe(accessToken);
          setUser(userData);
          return userData;
        } catch {
          const fallbackUser = {
            id: sbData.user?.id,
            email: sbData.user?.email,
            name: name
          };
          setUser(fallbackUser);
          return fallbackUser;
        }
      } else {
        return {
          needsConfirmation: true,
          email: sbData.user?.email || email
        };
      }
    } else {
      const data = await apiRegister(name, email, password);
      persistSession(data.access_token);
      setUser(data.user);
      return data.user;
    }
  };

  const loginWithOAuth = (provider) => {
    redirectToOAuth(provider);
  };

  const logout = () => {
    if (isSupabaseConfigured && token) {
      supabaseSignOut(token);
    }
    localStorage.removeItem("codesage_token");
    localStorage.removeItem("codesage_refresh_token");
    setToken(null);
    setUser(null);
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
        authError,
        isAuthenticated: !!user && !!token,
        isSupabase: isSupabaseConfigured,
        login,
        register,
        loginWithOAuth,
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



