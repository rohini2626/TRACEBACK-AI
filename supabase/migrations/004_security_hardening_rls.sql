-- ============================================================================
-- Traceback AI - Security Hardening for Row Level Security (RLS)
-- Fixes:
--   1. Prevents non-moderators from modifying profiles.role or is_suspended
--   2. Restricts direct SELECT on profiles (PII protection) and exposes public_profiles view
--   3. Restricts civic_issues UPDATE strictly to moderators/admins
-- ============================================================================

-- 1. Prevent role/suspension self-escalation on profiles
CREATE OR REPLACE FUNCTION public.prevent_profile_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (NEW.role IS DISTINCT FROM OLD.role OR NEW.is_suspended IS DISTINCT FROM OLD.is_suspended) THEN
    IF NOT public.is_moderator(auth.uid()) AND current_setting('role', true) <> 'service_role' THEN
      RAISE EXCEPTION 'Forbidden: cannot modify role or suspension status';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_profile_privilege_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_profile_privilege_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_profile_privilege_escalation();

-- 2. Restrict direct SELECT on profiles (protects phone, email, preferred_lat/lng)
DROP POLICY IF EXISTS "Profiles readable by everyone" ON public.profiles;
DROP POLICY IF EXISTS "Users and moderators read own or moderated profiles" ON public.profiles;
CREATE POLICY "Users and moderators read own or moderated profiles"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id OR public.is_moderator(auth.uid()));

-- Safe public projection view (no phone, email, or home coordinates)
CREATE OR REPLACE VIEW public.public_profiles
WITH (security_barrier = true) AS
SELECT
  id,
  display_name,
  avatar_url,
  home_city,
  role,
  created_at
FROM public.profiles
WHERE is_suspended = FALSE;

GRANT SELECT ON public.public_profiles TO anon, authenticated;

-- 3. Only moderators may update civic_issues directly (prevents status spoofing)
DROP POLICY IF EXISTS "Moderators update civic issues" ON public.civic_issues;
DROP POLICY IF EXISTS "Only moderators update civic issues" ON public.civic_issues;
CREATE POLICY "Only moderators update civic issues"
  ON public.civic_issues FOR UPDATE
  USING (public.is_moderator(auth.uid()));
