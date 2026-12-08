-- ============================================================================
-- Traceback AI - Email Verification & Auth Channel Support
-- Allows Email OTP / Magic Link verification alongside Phone OTP
-- ============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email TEXT UNIQUE,
  ADD COLUMN IF NOT EXISTS auth_channel TEXT NOT NULL DEFAULT 'phone'
    CHECK (auth_channel IN ('phone', 'email'));

CREATE INDEX IF NOT EXISTS idx_profiles_email
  ON public.profiles(email) WHERE email IS NOT NULL;
