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

-- Storage RLS Policies
CREATE POLICY "Civic media is publicly viewable"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'civic-media');

CREATE POLICY "Authenticated users can upload civic media"
  ON storage.objects FOR INSERT
  WITH CHECK (
    bucket_id = 'civic-media'
    AND auth.role() = 'authenticated'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "Users can delete own civic media"
  ON storage.objects FOR DELETE
  USING (
    bucket_id = 'civic-media'
    AND auth.uid()::text = (storage.foldername(name))[1]
  );

-- Enable Supabase Realtime on live civic tables
ALTER PUBLICATION supabase_realtime ADD TABLE public.civic_issues;
ALTER PUBLICATION supabase_realtime ADD TABLE public.reports;
ALTER PUBLICATION supabase_realtime ADD TABLE public.issue_updates;
ALTER PUBLICATION supabase_realtime ADD TABLE public.comments;
ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
