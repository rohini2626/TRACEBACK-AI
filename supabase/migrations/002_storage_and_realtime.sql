-- ============================================================================
-- Traceback AI - Storage Bucket & Realtime Publication Setup
-- ============================================================================

-- Create public bucket for civic issue photos and videos (50MB max per file)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'civic-media',
  'civic-media',
  TRUE,
  52428800,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/heic',
    'video/mp4',
    'video/webm',
    'video/quicktime'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- Storage RLS Policies (idempotent)
DROP POLICY IF EXISTS "Civic media is publicly viewable" ON storage.objects;
CREATE POLICY "Civic media is publicly viewable"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'civic-media');

DROP POLICY IF EXISTS "Authenticated users can upload civic media" ON storage.objects;
CREATE POLICY "Authenticated users can upload civic media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'civic-media'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "Users can delete own civic media" ON storage.objects;
CREATE POLICY "Users can delete own civic media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'civic-media'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- Enable Supabase Realtime on live civic tables safely (idempotent)
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY['civic_issues', 'reports', 'issue_updates', 'comments', 'notifications'];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION
      WHEN duplicate_object THEN NULL;
      WHEN undefined_object THEN NULL;
    END;
  END LOOP;
END;
$$;
