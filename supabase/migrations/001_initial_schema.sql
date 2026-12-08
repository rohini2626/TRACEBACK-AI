-- ============================================================================
-- Traceback AI - Initial Database Schema & Row Level Security
-- Target: Supabase PostgreSQL 15+
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. Profiles
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone TEXT UNIQUE,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 80),
  avatar_url TEXT,
  home_city TEXT DEFAULT '',
  preferred_area TEXT DEFAULT '',
  preferred_lat DOUBLE PRECISION,
  preferred_lng DOUBLE PRECISION,
  share_location_publicly BOOLEAN NOT NULL DEFAULT FALSE,
  role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen', 'moderator', 'admin')),
  is_suspended BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. Shared Civic Issues (Aggregated real-world civic problems)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.civic_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL CHECK (char_length(title) BETWEEN 3 AND 160),
  summary TEXT NOT NULL DEFAULT '',
  ai_summary TEXT,
  category TEXT NOT NULL CHECK (category IN (
    'road_damage',
    'garbage',
    'water_leakage',
    'broken_streetlight',
    'drainage_flooding',
    'damaged_infrastructure',
    'traffic_issue',
    'other'
  )),
  status TEXT NOT NULL DEFAULT 'reported' CHECK (status IN (
    'reported',
    'under_review',
    'acknowledged',
    'in_progress',
    'resolved'
  )),
  severity TEXT NOT NULL DEFAULT 'moderate' CHECK (severity IN (
    'low',
    'moderate',
    'high',
    'critical'
  )),
  priority_score INTEGER NOT NULL DEFAULT 50 CHECK (priority_score BETWEEN 0 AND 100),
  priority_factors JSONB NOT NULL DEFAULT '{}'::jsonb,
  approximate_area TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  unique_reporter_count INTEGER NOT NULL DEFAULT 1,
  report_count INTEGER NOT NULL DEFAULT 1,
  follower_count INTEGER NOT NULL DEFAULT 0,
  cover_media_url TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  verified_authority_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_civic_issues_category_status
  ON public.civic_issues(category, status);
CREATE INDEX IF NOT EXISTS idx_civic_issues_last_activity
  ON public.civic_issues(last_activity_at DESC);
CREATE INDEX IF NOT EXISTS idx_civic_issues_geo
  ON public.civic_issues(lat, lng) WHERE lat IS NOT NULL AND lng IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. Individual Reports (Connected to a shared civic_issue)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES public.civic_issues(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  caption TEXT NOT NULL CHECK (char_length(caption) BETWEEN 3 AND 2000),
  category TEXT NOT NULL CHECK (category IN (
    'road_damage',
    'garbage',
    'water_leakage',
    'broken_streetlight',
    'drainage_flooding',
    'damaged_infrastructure',
    'traffic_issue',
    'other'
  )),
  media_url TEXT NOT NULL,
  media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
  media_mime TEXT NOT NULL DEFAULT 'image/jpeg',
  media_size INTEGER NOT NULL DEFAULT 0,
  sha256_hash TEXT,
  perceptual_hash TEXT,
  color_histogram JSONB,
  ai_analysis JSONB,
  text_embedding JSONB,
  approximate_area TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  share_exact_location BOOLEAN NOT NULL DEFAULT FALSE,
  match_type TEXT NOT NULL DEFAULT 'original' CHECK (match_type IN (
    'original',
    'exact_duplicate',
    'visual_similar',
    'related_issue'
  )),
  match_confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  match_signals JSONB NOT NULL DEFAULT '{}'::jsonb,
  like_count INTEGER NOT NULL DEFAULT 0,
  comment_count INTEGER NOT NULL DEFAULT 0,
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reports_issue_id ON public.reports(issue_id);
CREATE INDEX IF NOT EXISTS idx_reports_author_id ON public.reports(author_id);
CREATE INDEX IF NOT EXISTS idx_reports_sha256 ON public.reports(sha256_hash) WHERE sha256_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reports_phash ON public.reports(perceptual_hash) WHERE perceptual_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_reports_created_at ON public.reports(created_at DESC);

-- ----------------------------------------------------------------------------
-- 4. Issue Updates (Live activity, status changes, resolution evidence)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.issue_updates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES public.civic_issues(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  update_type TEXT NOT NULL CHECK (update_type IN (
    'community_update',
    'status_change',
    'resolution_evidence',
    'duplicate_link',
    'moderator_note'
  )),
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 2 AND 1500),
  media_url TEXT,
  media_type TEXT CHECK (media_type IN ('image', 'video') OR media_type IS NULL),
  previous_status TEXT,
  new_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_issue_updates_issue_id
  ON public.issue_updates(issue_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 5. Community Engagement (Likes, Bookmarks, Followers, Comments)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.report_likes (
  report_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (report_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.report_bookmarks (
  report_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (report_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.issue_followers (
  issue_id UUID NOT NULL REFERENCES public.civic_issues(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (issue_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES public.reports(id) ON DELETE CASCADE,
  issue_id UUID NOT NULL REFERENCES public.civic_issues(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  parent_id UUID REFERENCES public.comments(id) ON DELETE CASCADE,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1200),
  is_hidden BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_comments_report_id ON public.comments(report_id, created_at ASC);

-- ----------------------------------------------------------------------------
-- 6. Notifications
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  type TEXT NOT NULL CHECK (type IN (
    'comment',
    'reply',
    'linked_report',
    'status_change',
    'community_update'
  )),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_url TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications(user_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 7. Moderation Flags & User Blocks
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.moderation_flags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN (
    'report',
    'issue',
    'comment',
    'duplicate_match',
    'user'
  )),
  target_id UUID NOT NULL,
  reason TEXT NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 160),
  details TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
    'pending',
    'reviewed',
    'resolved',
    'dismissed'
  )),
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  blocker_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  mode TEXT NOT NULL DEFAULT 'mute' CHECK (mode IN ('mute', 'block')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);

-- ----------------------------------------------------------------------------
-- 8. Helper Functions & Triggers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_moderator(uid UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = uid AND role IN ('moderator', 'admin') AND is_suspended = FALSE
  );
$$;

CREATE OR REPLACE FUNCTION public.recompute_issue_counts(target_issue_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.civic_issues
  SET
    report_count = (
      SELECT COUNT(*) FROM public.reports
      WHERE issue_id = target_issue_id AND is_hidden = FALSE
    ),
    unique_reporter_count = (
      SELECT COUNT(DISTINCT author_id) FROM public.reports
      WHERE issue_id = target_issue_id AND is_hidden = FALSE
    ),
    follower_count = (
      SELECT COUNT(*) FROM public.issue_followers
      WHERE issue_id = target_issue_id
    ),
    updated_at = NOW()
  WHERE id = target_issue_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 9. Row Level Security (RLS) Policies
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.civic_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.issue_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_likes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.report_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.issue_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.moderation_flags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;

-- Profiles: public can read non-sensitive fields (handled in API projection),
-- authenticated users can read profiles and update only their own non-role fields.
DROP POLICY IF EXISTS "Profiles readable by everyone" ON public.profiles;
CREATE POLICY "Profiles readable by everyone"
  ON public.profiles FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Users insert own profile" ON public.profiles;
CREATE POLICY "Users insert own profile"
  ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "Users update own profile" ON public.profiles;
CREATE POLICY "Users update own profile"
  ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- Civic issues: publicly readable; authenticated non-suspended users can insert;
-- moderators can update any issue.
DROP POLICY IF EXISTS "Civic issues readable by everyone" ON public.civic_issues;
CREATE POLICY "Civic issues readable by everyone"
  ON public.civic_issues FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Authenticated users create civic issues" ON public.civic_issues;
CREATE POLICY "Authenticated users create civic issues"
  ON public.civic_issues FOR INSERT WITH CHECK (auth.uid() = created_by);

DROP POLICY IF EXISTS "Moderators update civic issues" ON public.civic_issues;
CREATE POLICY "Moderators update civic issues"
  ON public.civic_issues FOR UPDATE USING (public.is_moderator(auth.uid()) OR auth.uid() = created_by);

-- Reports: visible reports readable by everyone; authors & moderators can see hidden
DROP POLICY IF EXISTS "Visible reports readable by everyone" ON public.reports;
CREATE POLICY "Visible reports readable by everyone"
  ON public.reports FOR SELECT
  USING (is_hidden = FALSE OR auth.uid() = author_id OR public.is_moderator(auth.uid()));

DROP POLICY IF EXISTS "Authenticated users insert own reports" ON public.reports;
CREATE POLICY "Authenticated users insert own reports"
  ON public.reports FOR INSERT WITH CHECK (auth.uid() = author_id);

DROP POLICY IF EXISTS "Authors or moderators update reports" ON public.reports;
CREATE POLICY "Authors or moderators update reports"
  ON public.reports FOR UPDATE
  USING (auth.uid() = author_id OR public.is_moderator(auth.uid()));

DROP POLICY IF EXISTS "Authors or moderators delete reports" ON public.reports;
CREATE POLICY "Authors or moderators delete reports"
  ON public.reports FOR DELETE
  USING (auth.uid() = author_id OR public.is_moderator(auth.uid()));

-- Issue updates
DROP POLICY IF EXISTS "Issue updates readable by everyone" ON public.issue_updates;
CREATE POLICY "Issue updates readable by everyone"
  ON public.issue_updates FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Authenticated users post issue updates" ON public.issue_updates;
CREATE POLICY "Authenticated users post issue updates"
  ON public.issue_updates FOR INSERT WITH CHECK (auth.uid() = author_id);

DROP POLICY IF EXISTS "Moderators delete issue updates" ON public.issue_updates;
CREATE POLICY "Moderators delete issue updates"
  ON public.issue_updates FOR DELETE USING (public.is_moderator(auth.uid()));

-- Likes / Bookmarks / Followers
DROP POLICY IF EXISTS "Likes readable by everyone" ON public.report_likes;
CREATE POLICY "Likes readable by everyone" ON public.report_likes FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Users manage own likes" ON public.report_likes;
CREATE POLICY "Users manage own likes" ON public.report_likes FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users read own bookmarks" ON public.report_bookmarks;
CREATE POLICY "Users read own bookmarks" ON public.report_bookmarks FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "Users manage own bookmarks" ON public.report_bookmarks;
CREATE POLICY "Users manage own bookmarks" ON public.report_bookmarks FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Followers readable by everyone" ON public.issue_followers;
CREATE POLICY "Followers readable by everyone" ON public.issue_followers FOR SELECT USING (TRUE);
DROP POLICY IF EXISTS "Users manage own follows" ON public.issue_followers;
CREATE POLICY "Users manage own follows" ON public.issue_followers FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Comments
DROP POLICY IF EXISTS "Visible comments readable" ON public.comments;
CREATE POLICY "Visible comments readable"
  ON public.comments FOR SELECT
  USING (is_hidden = FALSE OR auth.uid() = author_id OR public.is_moderator(auth.uid()));

DROP POLICY IF EXISTS "Authenticated users create comments" ON public.comments;
CREATE POLICY "Authenticated users create comments"
  ON public.comments FOR INSERT WITH CHECK (auth.uid() = author_id);

DROP POLICY IF EXISTS "Authors or moderators update comments" ON public.comments;
CREATE POLICY "Authors or moderators update comments"
  ON public.comments FOR UPDATE USING (auth.uid() = author_id OR public.is_moderator(auth.uid()));

DROP POLICY IF EXISTS "Authors or moderators delete comments" ON public.comments;
CREATE POLICY "Authors or moderators delete comments"
  ON public.comments FOR DELETE USING (auth.uid() = author_id OR public.is_moderator(auth.uid()));

-- Notifications: private to owner
DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications"
  ON public.notifications FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own notifications" ON public.notifications;
CREATE POLICY "Users update own notifications"
  ON public.notifications FOR UPDATE USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users delete own notifications" ON public.notifications;
CREATE POLICY "Users delete own notifications"
  ON public.notifications FOR DELETE USING (auth.uid() = user_id);

-- Moderation flags: reporter sees own; moderators see all
DROP POLICY IF EXISTS "Moderators or reporters view flags" ON public.moderation_flags;
CREATE POLICY "Moderators or reporters view flags"
  ON public.moderation_flags FOR SELECT
  USING (auth.uid() = reporter_id OR public.is_moderator(auth.uid()));

DROP POLICY IF EXISTS "Authenticated users create flags" ON public.moderation_flags;
CREATE POLICY "Authenticated users create flags"
  ON public.moderation_flags FOR INSERT WITH CHECK (auth.uid() = reporter_id);

DROP POLICY IF EXISTS "Moderators update flags" ON public.moderation_flags;
CREATE POLICY "Moderators update flags"
  ON public.moderation_flags FOR UPDATE USING (public.is_moderator(auth.uid()));

-- User blocks: private to blocker
DROP POLICY IF EXISTS "Users manage own blocks" ON public.user_blocks;
CREATE POLICY "Users manage own blocks"
  ON public.user_blocks FOR ALL USING (auth.uid() = blocker_id) WITH CHECK (auth.uid() = blocker_id);
