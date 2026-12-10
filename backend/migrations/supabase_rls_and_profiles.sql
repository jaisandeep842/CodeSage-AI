-- ==============================================================================
-- CodeSage AI - Supabase PostgreSQL Profile Schema & Row-Level Security (RLS)
-- Run in Supabase SQL Editor AFTER FastAPI creates base tables (init_db_schema).
-- Safe & idempotent: re-running preserves existing data and policies.
-- IMPORTANT: Privileged backend DB connections (postgres / service_role) bypass
-- RLS; therefore FastAPI ALWAYS enforces explicit user_id ownership filters.
-- ==============================================================================

-- 1. Ensure public.users supports passwordless Email OTP & Mobile SMS OTP profiles
ALTER TABLE IF EXISTS public.users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE IF EXISTS public.users ADD COLUMN IF NOT EXISTS full_name VARCHAR(255);
ALTER TABLE IF EXISTS public.users ADD COLUMN IF NOT EXISTS phone VARCHAR(32);
ALTER TABLE IF EXISTS public.users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE IF EXISTS public.users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE IF EXISTS public.users ADD COLUMN IF NOT EXISTS phone_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE IF EXISTS public.users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
    IF to_regclass('public.users') IS NOT NULL THEN
        UPDATE public.users SET full_name = name WHERE full_name IS NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS ix_users_email ON public.users (email);
        CREATE UNIQUE INDEX IF NOT EXISTS ix_users_phone ON public.users (phone);
    END IF;
END $$;

-- 2. Enable RLS on all user-owned and internal tables
ALTER TABLE IF EXISTS public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.uploads ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.review_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.findings ENABLE ROW LEVEL SECURITY;
-- Internal LLM cache: RLS enabled with NO client policies blocks direct Supabase client access
ALTER TABLE IF EXISTS public.llm_cache ENABLE ROW LEVEL SECURITY;

-- 3. Users table policies (SELECT, INSERT, UPDATE, DELETE strictly on own profile)
DO $$
BEGIN
    IF to_regclass('public.users') IS NOT NULL THEN
        DROP POLICY IF EXISTS "users_select_own" ON public.users;
        CREATE POLICY "users_select_own" ON public.users
            FOR SELECT USING ((select auth.uid())::text = id);

        DROP POLICY IF EXISTS "users_insert_own" ON public.users;
        CREATE POLICY "users_insert_own" ON public.users
            FOR INSERT WITH CHECK ((select auth.uid())::text = id);

        DROP POLICY IF EXISTS "users_update_own" ON public.users;
        CREATE POLICY "users_update_own" ON public.users
            FOR UPDATE USING ((select auth.uid())::text = id)
            WITH CHECK ((select auth.uid())::text = id);

        DROP POLICY IF EXISTS "users_delete_own" ON public.users;
        CREATE POLICY "users_delete_own" ON public.users
            FOR DELETE USING ((select auth.uid())::text = id);
    END IF;
END $$;

-- 4. Uploads table policies (SELECT, INSERT, UPDATE, DELETE)
DO $$
BEGIN
    IF to_regclass('public.uploads') IS NOT NULL THEN
        DROP POLICY IF EXISTS "uploads_all_own" ON public.uploads;
        DROP POLICY IF EXISTS "uploads_select_own" ON public.uploads;
        DROP POLICY IF EXISTS "uploads_insert_own" ON public.uploads;
        DROP POLICY IF EXISTS "uploads_update_own" ON public.uploads;
        DROP POLICY IF EXISTS "uploads_delete_own" ON public.uploads;

        CREATE POLICY "uploads_select_own" ON public.uploads
            FOR SELECT USING ((select auth.uid())::text = user_id);
        CREATE POLICY "uploads_insert_own" ON public.uploads
            FOR INSERT WITH CHECK ((select auth.uid())::text = user_id);
        CREATE POLICY "uploads_update_own" ON public.uploads
            FOR UPDATE USING ((select auth.uid())::text = user_id)
            WITH CHECK ((select auth.uid())::text = user_id);
        CREATE POLICY "uploads_delete_own" ON public.uploads
            FOR DELETE USING ((select auth.uid())::text = user_id);
    END IF;
END $$;

-- 5. Files table policies (SELECT, INSERT, UPDATE, DELETE)
DO $$
BEGIN
    IF to_regclass('public.files') IS NOT NULL THEN
        DROP POLICY IF EXISTS "files_all_own" ON public.files;
        DROP POLICY IF EXISTS "files_select_own" ON public.files;
        DROP POLICY IF EXISTS "files_insert_own" ON public.files;
        DROP POLICY IF EXISTS "files_update_own" ON public.files;
        DROP POLICY IF EXISTS "files_delete_own" ON public.files;

        CREATE POLICY "files_select_own" ON public.files
            FOR SELECT USING ((select auth.uid())::text = user_id);
        CREATE POLICY "files_insert_own" ON public.files
            FOR INSERT WITH CHECK ((select auth.uid())::text = user_id);
        CREATE POLICY "files_update_own" ON public.files
            FOR UPDATE USING ((select auth.uid())::text = user_id)
            WITH CHECK ((select auth.uid())::text = user_id);
        CREATE POLICY "files_delete_own" ON public.files
            FOR DELETE USING ((select auth.uid())::text = user_id);
    END IF;
END $$;

-- 6. Reviews table policies (SELECT, INSERT, UPDATE, DELETE)
DO $$
BEGIN
    IF to_regclass('public.reviews') IS NOT NULL THEN
        DROP POLICY IF EXISTS "reviews_all_own" ON public.reviews;
        DROP POLICY IF EXISTS "reviews_select_own" ON public.reviews;
        DROP POLICY IF EXISTS "reviews_insert_own" ON public.reviews;
        DROP POLICY IF EXISTS "reviews_update_own" ON public.reviews;
        DROP POLICY IF EXISTS "reviews_delete_own" ON public.reviews;

        CREATE POLICY "reviews_select_own" ON public.reviews
            FOR SELECT USING ((select auth.uid())::text = user_id);
        CREATE POLICY "reviews_insert_own" ON public.reviews
            FOR INSERT WITH CHECK ((select auth.uid())::text = user_id);
        CREATE POLICY "reviews_update_own" ON public.reviews
            FOR UPDATE USING ((select auth.uid())::text = user_id)
            WITH CHECK ((select auth.uid())::text = user_id);
        CREATE POLICY "reviews_delete_own" ON public.reviews
            FOR DELETE USING ((select auth.uid())::text = user_id);
    END IF;
END $$;

-- 7. Review files table policies (nested ownership via parent reviews & files)
DO $$
BEGIN
    IF to_regclass('public.review_files') IS NOT NULL THEN
        DROP POLICY IF EXISTS "review_files_select_own" ON public.review_files;
        DROP POLICY IF EXISTS "review_files_insert_own" ON public.review_files;
        DROP POLICY IF EXISTS "review_files_update_own" ON public.review_files;
        DROP POLICY IF EXISTS "review_files_delete_own" ON public.review_files;

        CREATE POLICY "review_files_select_own" ON public.review_files
            FOR SELECT USING (
                EXISTS (
                    SELECT 1 FROM public.reviews r
                    WHERE r.id = review_files.review_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
        CREATE POLICY "review_files_insert_own" ON public.review_files
            FOR INSERT WITH CHECK (
                EXISTS (
                    SELECT 1 FROM public.reviews r
                    WHERE r.id = review_files.review_id
                      AND r.user_id = (select auth.uid())::text
                )
                AND EXISTS (
                    SELECT 1 FROM public.files f
                    WHERE f.id = review_files.file_id
                      AND f.user_id = (select auth.uid())::text
                )
            );
        CREATE POLICY "review_files_update_own" ON public.review_files
            FOR UPDATE USING (
                EXISTS (
                    SELECT 1 FROM public.reviews r
                    WHERE r.id = review_files.review_id
                      AND r.user_id = (select auth.uid())::text
                )
            )
            WITH CHECK (
                EXISTS (
                    SELECT 1 FROM public.reviews r
                    WHERE r.id = review_files.review_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
        CREATE POLICY "review_files_delete_own" ON public.review_files
            FOR DELETE USING (
                EXISTS (
                    SELECT 1 FROM public.reviews r
                    WHERE r.id = review_files.review_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
    END IF;
END $$;

-- 8. Findings table policies (nested ownership via review_files -> reviews)
DO $$
BEGIN
    IF to_regclass('public.findings') IS NOT NULL THEN
        DROP POLICY IF EXISTS "findings_select_own" ON public.findings;
        DROP POLICY IF EXISTS "findings_insert_own" ON public.findings;
        DROP POLICY IF EXISTS "findings_update_own" ON public.findings;
        DROP POLICY IF EXISTS "findings_delete_own" ON public.findings;

        CREATE POLICY "findings_select_own" ON public.findings
            FOR SELECT USING (
                EXISTS (
                    SELECT 1 FROM public.review_files rf
                    JOIN public.reviews r ON r.id = rf.review_id
                    WHERE rf.id = findings.review_file_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
        CREATE POLICY "findings_insert_own" ON public.findings
            FOR INSERT WITH CHECK (
                EXISTS (
                    SELECT 1 FROM public.review_files rf
                    JOIN public.reviews r ON r.id = rf.review_id
                    WHERE rf.id = findings.review_file_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
        CREATE POLICY "findings_update_own" ON public.findings
            FOR UPDATE USING (
                EXISTS (
                    SELECT 1 FROM public.review_files rf
                    JOIN public.reviews r ON r.id = rf.review_id
                    WHERE rf.id = findings.review_file_id
                      AND r.user_id = (select auth.uid())::text
                )
            )
            WITH CHECK (
                EXISTS (
                    SELECT 1 FROM public.review_files rf
                    JOIN public.reviews r ON r.id = rf.review_id
                    WHERE rf.id = findings.review_file_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
        CREATE POLICY "findings_delete_own" ON public.findings
            FOR DELETE USING (
                EXISTS (
                    SELECT 1 FROM public.review_files rf
                    JOIN public.reviews r ON r.id = rf.review_id
                    WHERE rf.id = findings.review_file_id
                      AND r.user_id = (select auth.uid())::text
                )
            );
    END IF;
END $$;
