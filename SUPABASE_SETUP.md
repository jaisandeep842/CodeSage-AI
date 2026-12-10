# CodeSage AI — Supabase Passwordless Auth & Deployment Configuration

## 1. Environment Variables

### Frontend (`frontend/.env.local` locally, Vercel Environment Variables in production)
- `VITE_API_BASE_URL`: Backend API origin (`http://localhost:8000` locally, `https://your-backend.onrender.com` in production)
- `VITE_SUPABASE_URL`: Supabase Project URL (`https://<project-ref>.supabase.co`)
- `VITE_SUPABASE_ANON_KEY`: Supabase Publishable (`sb_publishable_...`) or public `anon` key

> Security rule: Never place `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, or `GROQ_API_KEY` in any `VITE_*` variable.

### Backend (`backend/.env` locally, Render/Railway Environment Variables in production)
- `SUPABASE_URL`: Supabase Project URL (used for `ES256`/`RS256` JWKS verification and strict `iss` validation)
- `SUPABASE_JWT_SECRET`: Required only if your Supabase project signs user JWTs with `HS256`
- `DATABASE_URL`: Supabase PostgreSQL pooler URL in production (`postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:6543/postgres`); `sqlite:///./codesage.db` locally
- `FRONTEND_ORIGIN`: Comma-separated allowed origins (e.g. `https://your-app.vercel.app,http://localhost:5173`)
- `GROQ_API_KEY`, `GROQ_MODEL`, `GROQ_BASE_URL`
- `S3_BUCKET`, `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (recommended in production for persistent uploads)

---

## 2. Supabase Dashboard — Email OTP Configuration

1. Open **Authentication → Providers → Email**:
   - Enable **Email** provider.
   - Enable **Confirm email** / **Email OTP** (passwordless sign-in via `signInWithOtp` + `verifyOtp`).
2. Open **Authentication → Emails** *(or **Email Templates**)* and update **ALL THREE** templates so users always receive a **6-digit numeric OTP** (instead of `{{ .ConfirmationURL }}` clickable links):
   - **Magic Link** *(used for passwordless login/OTP)*
   - **Confirm signup** *(used for new user signups when confirmation is active)*
   - **Change Email Address** *(used when updating an email address from Profile/Settings)*
   Use this HTML body on those templates:
   ```html
   <h2>Your CodeSage AI Verification Code</h2>
   <p>Enter this 6-digit code to verify your account:</p>
   <p style="font-size: 28px; font-weight: bold; letter-spacing: 4px;">{{ .Token }}</p>
   <p>This code expires soon. If you did not request it, ignore this email.</p>
   ```
   Also check **Authentication → Providers → Email** and confirm **Email OTP Length** is `6`.
3. **Production SMTP (Project Settings → Authentication → SMTP Settings):**
   - Built-in Supabase email is strictly rate-limited (intended only for low-volume testing).
   - Configure custom SMTP (Resend, SendGrid, AWS SES, or Brevo) before public launch.
4. **Rate Limits & Expiry (Authentication → Rate Limits / Providers):**
   - Default OTP expiry is typically `3600` seconds (recommended to reduce to `300`–`600` seconds for 6-digit OTPs) and minimum resend interval is `60` seconds (matches the frontend 60s resend cooldown).

---

## 3. Supabase Dashboard — Mobile SMS OTP Configuration

1. Open **Authentication → Providers → Phone**:
   - Toggle **Enable Phone provider** ON and ensure **SMS OTP** is enabled.
   - Configure a real SMS provider (**Twilio**, **MessageBird**, **Vonage**, or **Textlocal/MSG91** via custom SMS Hook). Supabase does not deliver SMS without an external provider.
2. **India (`+91`) Requirements:**
   - Indian telecom operators enforce **TRAI DLT registration** for transactional SMS.
   - Register your Principal Entity, Header (Sender ID), and OTP SMS template on a DLT portal (e.g., Airtel, Jio, Vodafone Idea, BSNL) and map your DLT Entity ID / Template ID in your SMS provider (e.g., MSG91/Textlocal or Twilio India regulatory bundle).
   - Without approved DLT templates or verified international SMS routing, `+91` messages will be dropped by Indian carriers.
3. **International Support:**
   - CodeSage AI normalizes phone inputs to strict **E.164** (`+<country_code><subscriber>`, defaulting to `+91`). Ensure target country codes are enabled in your SMS provider's geo-permissions.
4. **Debugging SMS Delivery:**
   - Open **Supabase Dashboard → Logs → Auth Logs** and filter by `/otp` or `sms` to inspect exact HTTP status codes and provider errors returned by Twilio/MessageBird/Vonage/MSG91.

---

## 4. Supabase URL & Redirect Configuration

Open **Authentication → URL Configuration**:
- **Site URL:**
  - Local testing only: `http://localhost:5173`
  - Production: `https://your-frontend-domain.vercel.app`
- **Additional Redirect URLs:**
  - `http://localhost:5173/**`
  - `https://your-frontend-domain.vercel.app/**`

---

## 5. Executing PostgreSQL Migration & Row-Level Security (RLS)

1. Start the backend once against your production `DATABASE_URL` (or let FastAPI lifespan run `init_db_schema()`) so base tables (`users`, `uploads`, `files`, `reviews`, `review_files`, `findings`, `llm_cache`) exist.
2. Open **Supabase Dashboard → SQL Editor** and execute [backend/migrations/supabase_rls_and_profiles.sql](backend/migrations/supabase_rls_and_profiles.sql).
3. Verify in **Authentication → Policies** (or **Database → Tables**) that RLS is enabled on `users`, `uploads`, `files`, `reviews`, `review_files`, `findings`, and `llm_cache` (with zero client policies on `llm_cache`).
4. Note: FastAPI's privileged Postgres connection bypasses RLS, so backend routes continue enforcing server-side `user_id == current_user.id` ownership filters.
