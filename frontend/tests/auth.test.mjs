import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  normalizePhoneToE164,
  validatePhoneInput,
  splitE164Phone,
  maskEmail,
  maskPhone,
} from "../src/utils/phone.js";

import {
  mapSupabaseOtpError,
  refreshSupabaseSessionSingleFlight,
  supabaseSignOut,
  sendEmailOtp,
  verifyEmailOtp,
  sendPhoneOtp,
  verifyPhoneOtp,
  requestEmailChangeOtp,
  verifyEmailChangeOtp,
  requestPhoneChangeOtp,
  verifyPhoneChangeOtp,
  isSupabaseConfigured,
  signUpWithPassword,
  signInWithPassword,
  requestPasswordReset,
  verifyRecoveryOtp,
  updatePassword,
} from "../src/lib/supabase.js";

import { generateReviewPdf } from "../src/lib/pdf.js";

import {
  getMe,
  getReviews,
  createReview,
  uploadFileChunked,
  downloadCorrectedZip,
  uploadAvatar,
  deleteAvatar,
  fetchAuthorizedBlobUrl,
  setTokenRefreshHandler,
} from "../src/lib/api.js";

function installMockBrowserEnv(initialToken = "expired-token") {
  const originals = {
    fetch: globalThis.fetch,
    localStorage: globalThis.localStorage,
    window: globalThis.window,
    document: globalThis.document,
    CustomEvent: globalThis.CustomEvent,
  };

  const storageMap = new Map();
  if (initialToken) {
    storageMap.set("codesage_token", initialToken);
  }
  const eventsFired = [];

  globalThis.localStorage = {
    getItem: (k) => storageMap.get(k) ?? null,
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };

  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };

  globalThis.window = {
    dispatchEvent: (ev) => {
      eventsFired.push(ev.type);
      return true;
    },
    URL: {
      createObjectURL: () => "blob:mock-url",
      revokeObjectURL: () => {},
    },
  };

  globalThis.document = {
    createElement: () => ({ href: "", download: "", click: () => {} }),
    body: { appendChild: () => {}, removeChild: () => {} },
  };

  return {
    storageMap,
    eventsFired,
    restore() {
      setTokenRefreshHandler(null);
      globalThis.fetch = originals.fetch;
      globalThis.localStorage = originals.localStorage;
      globalThis.window = originals.window;
      globalThis.document = originals.document;
      globalThis.CustomEvent = originals.CustomEvent;
    },
  };
}

test("E.164 phone normalization and validation for +91 and international numbers", () => {
  assert.equal(normalizePhoneToE164("+91", "98765 43210"), "+919876543210");
  assert.equal(normalizePhoneToE164("+91", "09876543210"), "+919876543210");
  assert.equal(normalizePhoneToE164("+91", "919876543210"), "+919876543210");
  assert.equal(normalizePhoneToE164("+1", "(415) 555-2671"), "+14155552671");

  const validIn = validatePhoneInput("+91", "9876543210");
  assert.equal(validIn.valid, true);
  assert.equal(validIn.e164, "+919876543210");

  assert.equal(validatePhoneInput("+91", "12345").valid, false);
  assert.equal(validatePhoneInput("+1", "4155552671").valid, true);
  assert.deepEqual(splitE164Phone("+919876543210"), { countryCode: "+91", nationalNumber: "9876543210" });
  assert.deepEqual(splitE164Phone("+14155552671"), { countryCode: "+1", nationalNumber: "4155552671" });
});

test("Email and phone masking for OTP verification step", () => {
  assert.equal(maskEmail("alex@example.com"), "al**@example.com");
  assert.equal(maskEmail("a@b.co"), "a***@b.co");
  assert.equal(maskPhone("+919876543210"), "+91 ******3210");
});

test("OTP error mapping surfaces clear user-facing errors", () => {
  assert.match(mapSupabaseOtpError({ message: "Token has expired or is invalid" }, "email"), /expired/i);
  assert.match(mapSupabaseOtpError({ status: 429, message: "over_sms_send_rate_limit" }, "phone"), /Too many OTP requests/i);
  assert.match(mapSupabaseOtpError({ message: "Signups not allowed for otp" }, "phone"), /No account found/i);
  assert.match(mapSupabaseOtpError({ message: "Twilio SMS provider not enabled" }, "phone"), /SMS OTP delivery failed/i);
});

test("Single-flight Supabase SDK session refresh deduplicates concurrent refresh calls", async () => {
  const env = installMockBrowserEnv("old-token");
  let refreshCalls = 0;
  const mockClient = {
    auth: {
      async refreshSession() {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return { data: { session: { access_token: "fresh-sdk-token" } }, error: null };
      },
    },
  };

  try {
    const [s1, s2, s3] = await Promise.all([
      refreshSupabaseSessionSingleFlight(mockClient),
      refreshSupabaseSessionSingleFlight(mockClient),
      refreshSupabaseSessionSingleFlight(mockClient),
    ]);

    assert.equal(refreshCalls, 1);
    assert.equal(s1.access_token, "fresh-sdk-token");
    assert.equal(s2.access_token, "fresh-sdk-token");
    assert.equal(s3.access_token, "fresh-sdk-token");
    assert.equal(env.storageMap.get("codesage_token"), "fresh-sdk-token");
  } finally {
    env.restore();
  }
});

test("Concurrent 401 requests trigger one refresh and preserve headers/bodies on single retry", async () => {
  const env = installMockBrowserEnv("expired-token");
  let refreshCalls = 0;
  setTokenRefreshHandler(async () => {
    refreshCalls += 1;
    await new Promise((r) => setTimeout(r, 15));
    return "refreshed-token";
  });

  const capturedRequests = [];
  globalThis.fetch = async (url, init) => {
    capturedRequests.push({
      url,
      method: init?.method,
      auth: init?.headers?.Authorization,
      contentType: init?.headers?.["Content-Type"],
      body: init?.body,
    });
    if (init?.headers?.Authorization === "Bearer expired-token") {
      return new Response(JSON.stringify({ detail: "Token expired" }), { status: 401 });
    }
    return new Response(JSON.stringify({ id: "rev-123", review_id: "rev-123", ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const [me, revs, created] = await Promise.all([
      getMe(),
      getReviews(),
      createReview(["file-1", "file-2"]),
    ]);

    assert.equal(refreshCalls, 1);
    assert.equal(me.ok, true);
    assert.equal(revs.ok, true);
    assert.equal(created.review_id, "rev-123");

    const retriedPost = capturedRequests.find(
      (r) => r.method === "POST" && r.url.endsWith("/api/reviews") && r.auth === "Bearer refreshed-token"
    );
    assert.ok(retriedPost, "Expected retried POST /api/reviews with refreshed token");
    assert.equal(retriedPost.contentType, "application/json");
    assert.equal(retriedPost.body, JSON.stringify({ file_ids: ["file-1", "file-2"] }));
  } finally {
    env.restore();
  }
});

test("Refresh failure and persistent 401 notify session-expired, clear token, and never loop", async () => {
  const env = installMockBrowserEnv("expired-token");

  // Case A: refresh returns null
  let fetchCount = 0;
  setTokenRefreshHandler(async () => null);
  globalThis.fetch = async () => {
    fetchCount += 1;
    return new Response(JSON.stringify({ detail: "Expired" }), { status: 401 });
  };

  try {
    await assert.rejects(() => getMe(), /Expired|Session expired/i);
    assert.equal(fetchCount, 1);
    assert.equal(env.storageMap.has("codesage_token"), false);
    assert.ok(env.eventsFired.includes("codesage:session-expired"));

    // Case B: refresh returns token, but retry still returns 401 -> stops after 1 retry
    env.storageMap.set("codesage_token", "expired-token");
    env.eventsFired.length = 0;
    fetchCount = 0;
    setTokenRefreshHandler(async () => "bad-refreshed-token");

    await assert.rejects(() => getMe("expired-token"), /Expired|Session expired/i);
    assert.equal(fetchCount, 2); // initial + 1 retry only
    assert.equal(env.storageMap.has("codesage_token"), false);
    assert.ok(env.eventsFired.includes("codesage:session-expired"));
  } finally {
    env.restore();
  }
});

test("Chunked upload and ZIP export refresh 401 cleanly and abort immediately on failed refresh", async () => {
  const env = installMockBrowserEnv("expired-token");
  let refreshCalls = 0;
  setTokenRefreshHandler(async () => {
    refreshCalls += 1;
    return "fresh-upload-token";
  });

  const sampleBytes = new Uint8Array([112, 114, 105, 110, 116, 40, 49, 41]); // "print(1)"
  const mockFile = {
    name: "sample.py",
    size: sampleBytes.length,
    slice: (start, end) => ({
      arrayBuffer: async () => sampleBytes.slice(start, end).buffer,
    }),
    arrayBuffer: async () => sampleBytes.buffer,
  };

  globalThis.fetch = async (url, init) => {
    const auth = init?.headers?.Authorization;
    if (url.endsWith("/api/uploads/init") && auth === "Bearer expired-token") {
      return new Response(JSON.stringify({ detail: "Expired" }), { status: 401 });
    }
    if (url.endsWith("/api/uploads/init")) {
      return new Response(JSON.stringify({ upload_id: "up-1", chunk_size: 1024 }), { status: 201 });
    }
    if (url.includes("/chunks/0")) {
      assert.equal(auth, "Bearer fresh-upload-token");
      return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
    }
    if (url.endsWith("/api/uploads/up-1/complete")) {
      assert.equal(auth, "Bearer fresh-upload-token");
      return new Response(JSON.stringify({ file_id: "f-1", name: "sample.py", size: 8 }), { status: 200 });
    }
    if (url.endsWith("/api/reviews/rev-1/export-zip")) {
      if (auth === "Bearer expired-token") {
        return new Response(JSON.stringify({ detail: "Expired" }), { status: 401 });
      }
      return new Response(new Blob(["PK"]), { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  try {
    const uploaded = await uploadFileChunked(mockFile, "expired-token", () => {});
    assert.equal(uploaded.file_id, "f-1");
    assert.equal(refreshCalls, 1);

    await downloadCorrectedZip("rev-1", "expired-token");
    assert.equal(refreshCalls, 2);

    // Failed chunk refresh aborts immediately without sleeping for 3 retries
    setTokenRefreshHandler(async () => null);
    let chunkAttempts = 0;
    globalThis.fetch = async (url) => {
      if (url.endsWith("/api/uploads/init")) {
        return new Response(JSON.stringify({ upload_id: "up-2", chunk_size: 1024 }), { status: 201 });
      }
      chunkAttempts += 1;
      return new Response(JSON.stringify({ detail: "Expired" }), { status: 401 });
    };
    await assert.rejects(() => uploadFileChunked(mockFile, "expired-token"), /Session expired/i);
    assert.equal(chunkAttempts, 1);
  } finally {
    env.restore();
  }
});

test("supabaseSignOut clears stored access token cleanly", async () => {
  const env = installMockBrowserEnv("active-token");
  try {
    await supabaseSignOut();
    assert.equal(env.storageMap.has("codesage_token"), false);
  } finally {
    env.restore();
  }
});

test("App routes protect /app, /reviews, /reviews/:id, /profile, /settings via ProtectedRoute", () => {
  const appSrc = fs.readFileSync(path.resolve("src/App.jsx"), "utf8");
  const protectedSrc = fs.readFileSync(path.resolve("src/components/ProtectedRoute.jsx"), "utf8");

  for (const routePath of ['"/app"', '"/reviews"', '"/reviews/:id"', '"/profile"', '"/settings"']) {
    assert.ok(appSrc.includes(routePath), `Missing route ${routePath}`);
  }
  const protectedMatches = appSrc.match(/<ProtectedRoute>/g) || [];
  assert.equal(protectedMatches.length, 5);
  assert.ok(protectedSrc.includes("!isAuthenticated"));
  assert.ok(protectedSrc.includes('Navigate to="/login"'));
});

test("LoginPage and RegisterPage support password-based auth with Email OTP fallback", () => {
  const loginSrc = fs.readFileSync(path.resolve("src/pages/LoginPage.jsx"), "utf8");
  const registerSrc = fs.readFileSync(path.resolve("src/pages/RegisterPage.jsx"), "utf8");

  // RegisterPage: password + confirm password fields, then OTP verification
  assert.ok(/type=["']password["']/.test(registerSrc), "RegisterPage must render password input");
  assert.ok(registerSrc.includes("confirmPassword") || registerSrc.includes("confirm_password") || registerSrc.includes("confirm password"), "RegisterPage must render confirm password input");
  assert.equal(/GitHub|Google/i.test(registerSrc), false, "RegisterPage must not render OAuth buttons");
  assert.equal(/requestPhoneOtp|completePhoneOtp|Mobile OTP/i.test(registerSrc), false, "RegisterPage must not render Mobile SMS OTP signup");
  assert.ok(registerSrc.includes("OtpVerificationStep"), "RegisterPage must use OtpVerificationStep for OTP verification");
  assert.ok(registerSrc.includes("signUpWithPassword") || registerSrc.includes("requestEmailOtp"), "RegisterPage must support email/password signup with OTP verification");

  // LoginPage: password login for verified users, OTP fallback
  assert.ok(/type=["']password["']/.test(loginSrc), "LoginPage must render password input");
  assert.equal(/GitHub|Google/i.test(loginSrc), false, "LoginPage must not render OAuth buttons");
  assert.equal(/requestPhoneOtp|completePhoneOtp|Mobile OTP/i.test(loginSrc), false, "LoginPage must not render Mobile SMS OTP login");
  assert.ok(loginSrc.includes("OtpVerificationStep"), "LoginPage must use OtpVerificationStep for OTP fallback");
  assert.ok(loginSrc.includes("signInWithPassword") || loginSrc.includes("requestEmailOtp"), "LoginPage must support password login with OTP fallback");
  assert.ok(loginSrc.includes("Forgot Password") || loginSrc.includes("forgot password") || loginSrc.includes("reset-password"), "LoginPage must have password reset link");
});

test("Navbar dropdown and SettingsPage implement avatar, profile-only mobile storage, and verified email updates", () => {
  const navbarSrc = fs.readFileSync(path.resolve("src/components/Navbar.jsx"), "utf8");
  const settingsSrc = fs.readFileSync(path.resolve("src/pages/SettingsPage.jsx"), "utf8");

  for (const token of ["UserAvatar", "My Profile", "Account Settings", "Logout", "/profile", "/settings"]) {
    assert.ok(navbarSrc.includes(token), `Navbar missing ${token}`);
  }
  for (const token of [
    "UserAvatar",
    "uploadAvatar",
    "deleteAvatar",
    "URL.createObjectURL",
    "OtpVerificationStep",
    "requestEmailChange",
    "confirmEmailChange",
    "COUNTRY_CODES",
    "validatePhoneInput",
    "splitE164Phone",
    "Unverified (Profile Only)",
  ]) {
    assert.ok(settingsSrc.includes(token), `SettingsPage missing ${token}`);
  }
  assert.equal(/requestPhoneChange|confirmPhoneChange/i.test(settingsSrc), false, "SettingsPage must not allow SMS phone verification");
});

test("OTP helpers fail explicitly without simulating delivery when Supabase is unconfigured", async () => {
  assert.equal(isSupabaseConfigured, false);
  await assert.rejects(() => sendEmailOtp("user@example.com"), /not configured/i);
  await assert.rejects(() => verifyEmailOtp("user@example.com", "123456"), /not configured/i);
  await assert.rejects(() => sendPhoneOtp("+919876543210"), /not configured/i);
  await assert.rejects(() => verifyPhoneOtp("+919876543210", "123456"), /not configured/i);
  await assert.rejects(() => requestEmailChangeOtp("new@example.com"), /not configured/i);
  await assert.rejects(() => verifyEmailChangeOtp("new@example.com", "123456"), /not configured/i);
  await assert.rejects(() => requestPhoneChangeOtp("+919876543210"), /not configured/i);
  await assert.rejects(() => verifyPhoneChangeOtp("+919876543210", "123456"), /not configured/i);
  // New password-based auth functions also fail when unconfigured
  await assert.rejects(() => signUpWithPassword("user@example.com", "password123", "Test User"), /not configured/i);
  await assert.rejects(() => signInWithPassword("user@example.com", "password123"), /not configured/i);
  await assert.rejects(() => requestPasswordReset("user@example.com"), /not configured/i);
  await assert.rejects(() => verifyRecoveryOtp("user@example.com", "123456"), /not configured/i);
  await assert.rejects(() => updatePassword("newpassword123"), /not configured/i);
  assert.match(mapSupabaseOtpError({ message: "Email address already exists" }, "email"), /already linked/i);
});

test("Avatar upload, fetch, and delete refresh 401 tokens once", async () => {
  const env = installMockBrowserEnv("expired-token");
  let refreshCalls = 0;
  setTokenRefreshHandler(async () => {
    refreshCalls += 1;
    return "fresh-avatar-token";
  });

  globalThis.FormData = class MockFormData {
    append() {}
  };
  globalThis.URL = {
    createObjectURL: () => "blob:avatar-ok",
    revokeObjectURL: () => {},
  };

  globalThis.fetch = async (url, init) => {
    const auth = init?.headers?.Authorization;
    if (auth === "Bearer expired-token") {
      return new Response(JSON.stringify({ detail: "Expired" }), { status: 401 });
    }
    if (url.endsWith("/api/auth/me/avatar") && init?.method === "POST") {
      return new Response(JSON.stringify({ id: "u-1", avatar_url: "/api/auth/avatar/u-1/p.png" }), { status: 200 });
    }
    if (url.includes("/api/auth/avatar/u-1/p.png")) {
      return new Response(new Blob(["PNG"]), { status: 200 });
    }
    if (url.endsWith("/api/auth/me/avatar") && init?.method === "DELETE") {
      return new Response(JSON.stringify({ id: "u-1", avatar_url: null }), { status: 200 });
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  try {
    const uploaded = await uploadAvatar({ name: "p.png" }, "expired-token");
    assert.equal(uploaded.avatar_url, "/api/auth/avatar/u-1/p.png");

    const blobUrl = await fetchAuthorizedBlobUrl("/api/auth/avatar/u-1/p.png", "expired-token");
    assert.equal(blobUrl, "blob:avatar-ok");

    const deleted = await deleteAvatar("expired-token");
    assert.equal(deleted.avatar_url, null);
    assert.equal(refreshCalls, 3);
  } finally {
    delete globalThis.FormData;
    env.restore();
  }
});

test("PDF report generator supports phone-only users without crashing", () => {
  const env = installMockBrowserEnv("active-token");
  const sampleReview = {
    id: "rev-pdf-1234",
    summary: { total_findings: 1, high: 1, medium: 0, low: 0 },
    files: [
      {
        name: "app.py",
        relative_path: "app.py",
        findings: [
          {
            line: 5,
            severity: "High",
            category: "Security",
            title: "Hardcoded token",
            explanation: "Move secrets to env vars.",
            fix: "os.environ['TOKEN']",
          },
        ],
      },
    ],
  };

  try {
    assert.doesNotThrow(() => {
      generateReviewPdf(sampleReview, { phone: "+919876543210", email: null });
    });
  } finally {
    env.restore();
    const strayPdf = path.resolve("CodeSage_AI_Report_rev-pdf-.pdf");
    if (fs.existsSync(strayPdf)) {
      fs.unlinkSync(strayPdf);
    }
  }
});
