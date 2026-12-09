-- ============================================================================
-- Traceback AI - Authority Case Management, Workflow, Location Metadata & Audit
-- Safe, additive, non-destructive migration preserving all existing user data.
-- ============================================================================

-- 1. Support 'authority' role cleanly alongside 'citizen', 'moderator', 'admin'
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('citizen', 'authority', 'moderator', 'admin'));

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS department_id UUID;

CREATE OR REPLACE FUNCTION public.is_authority(uid UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = uid AND role IN ('authority', 'moderator', 'admin') AND is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.is_moderator(uid UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.is_authority(uid);
$$;

-- 2. Civic Departments (configurable operational units)
CREATE TABLE IF NOT EXISTS public.departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Departments readable by authenticated users" ON public.departments;
CREATE POLICY "Departments readable by authenticated users"
  ON public.departments FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "Only authorities manage departments" ON public.departments;
CREATE POLICY "Only authorities manage departments"
  ON public.departments FOR ALL
  USING (public.is_authority(auth.uid()))
  WITH CHECK (public.is_authority(auth.uid()));

-- 3. Extend civic_issues with workflow statuses, priority, assignments & resolution
ALTER TABLE public.civic_issues DROP CONSTRAINT IF EXISTS civic_issues_status_check;
ALTER TABLE public.civic_issues
  ADD CONSTRAINT civic_issues_status_check
  CHECK (status IN (
    'reported',
    'under_review',
    'acknowledged',
    'approved',
    'assigned',
    'in_progress',
    'verification_pending',
    'resolved',
    'reopened',
    'rejected',
    'duplicate'
  ));

ALTER TABLE public.civic_issues
  ADD COLUMN IF NOT EXISTS priority_level TEXT NOT NULL DEFAULT 'medium'
    CHECK (priority_level IN ('low', 'medium', 'high', 'urgent')),
  ADD COLUMN IF NOT EXISTS department_id UUID REFERENCES public.departments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS department_name TEXT,
  ADD COLUMN IF NOT EXISTS assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS expected_completion_date DATE,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS duplicate_of_issue_id UUID REFERENCES public.civic_issues(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolution_summary TEXT,
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_civic_issues_priority_level ON public.civic_issues(priority_level);
CREATE INDEX IF NOT EXISTS idx_civic_issues_assigned_to ON public.civic_issues(assigned_to) WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_civic_issues_department_id ON public.civic_issues(department_id) WHERE department_id IS NOT NULL;

-- 4. Preserve accurate location metadata & original coordinates on reports
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS location_source TEXT NOT NULL DEFAULT 'manual_text'
    CHECK (location_source IN ('gps', 'manual_pin', 'address_search', 'profile_default', 'manual_text')),
  ADD COLUMN IF NOT EXISTS location_accuracy_meters DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS formatted_address TEXT,
  ADD COLUMN IF NOT EXISTS original_lat DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS original_lng DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS original_area TEXT;

UPDATE public.reports
SET
  original_lat = COALESCE(original_lat, lat),
  original_lng = COALESCE(original_lng, lng),
  original_area = COALESCE(original_area, approximate_area)
WHERE original_area IS NULL;

-- 5. Protect internal authority notes inside issue_updates
ALTER TABLE public.issue_updates
  ADD COLUMN IF NOT EXISTS is_internal BOOLEAN NOT NULL DEFAULT FALSE;

DROP POLICY IF EXISTS "Issue updates readable by everyone" ON public.issue_updates;
DROP POLICY IF EXISTS "Public issue updates readable; internal notes authority-only" ON public.issue_updates;
CREATE POLICY "Public issue updates readable; internal notes authority-only"
  ON public.issue_updates FOR SELECT
  USING (is_internal = FALSE OR public.is_authority(auth.uid()));

-- 6. Dedicated Issue Audit History Table
CREATE TABLE IF NOT EXISTS public.issue_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES public.civic_issues(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL DEFAULT 'System',
  actor_role TEXT NOT NULL DEFAULT 'citizen',
  action TEXT NOT NULL,
  previous_value TEXT,
  new_value TEXT,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issue_audit_logs_issue_id
  ON public.issue_audit_logs(issue_id, created_at DESC);

ALTER TABLE public.issue_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Audit logs readable on public issues (excluding internal notes)" ON public.issue_audit_logs;
CREATE POLICY "Audit logs readable on public issues (excluding internal notes)"
  ON public.issue_audit_logs FOR SELECT
  USING (action <> 'internal_note' OR public.is_authority(auth.uid()));

DROP POLICY IF EXISTS "Only authorities insert audit logs directly" ON public.issue_audit_logs;
CREATE POLICY "Only authorities insert audit logs directly"
  ON public.issue_audit_logs FOR INSERT
  WITH CHECK (public.is_authority(auth.uid()));

-- 7. Ensure notification types support authority assignment/verification updates
ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN (
    'comment',
    'reply',
    'linked_report',
    'status_change',
    'community_update'
  ));
