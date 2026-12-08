-- ============================================================================
-- Traceback AI - Auth User -> Profile Sync Trigger & OTP Email Template Readiness
-- Ensures every authenticated Supabase user (Email OTP, Magic Link, or Phone OTP)
-- automatically receives a corresponding public.profiles record.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  default_name TEXT;
  channel TEXT;
BEGIN
  default_name := COALESCE(
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'display_name'), ''),
    NULLIF(SPLIT_PART(COALESCE(NEW.email, ''), '@', 1), ''),
    'Community Member'
  );
  IF CHAR_LENGTH(default_name) < 2 THEN
    default_name := 'Community Member';
  END IF;
  default_name := LEFT(default_name, 80);

  channel := CASE WHEN NEW.email IS NOT NULL AND NEW.phone IS NULL THEN 'email' ELSE 'phone' END;

  INSERT INTO public.profiles (
    id,
    phone,
    email,
    auth_channel,
    display_name,
    home_city,
    preferred_area
  )
  VALUES (
    NEW.id,
    NEW.phone,
    NEW.email,
    channel,
    default_name,
    COALESCE(NEW.raw_user_meta_data ->> 'home_city', ''),
    COALESCE(NEW.raw_user_meta_data ->> 'preferred_area', '')
  )
  ON CONFLICT (id) DO UPDATE
    SET
      phone = COALESCE(EXCLUDED.phone, public.profiles.phone),
      email = COALESCE(EXCLUDED.email, public.profiles.email),
      updated_at = NOW();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();
