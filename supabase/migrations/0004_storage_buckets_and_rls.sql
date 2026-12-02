-- Stayfinder (Haven / TripleOne) — Phase 10.1: Supabase Storage Buckets and RLS Policies
-- Creates two public image buckets (`property-images`, `carousel-images`) with
-- strict MIME type limits, 5 MB file size limits, immutable UUID path validation,
-- and admin-only upload/delete enforcement via public.is_admin().
-- Does not modify existing public schema tables or existing records.

-- ============================================================================
-- 1. Storage Buckets (5 MB limit; WebP, JPEG, PNG only; public URL downloads)
-- ============================================================================
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES
  (
    'property-images',
    'property-images',
    TRUE,
    5242880,
    ARRAY['image/webp', 'image/jpeg', 'image/png']::TEXT[]
  ),
  (
    'carousel-images',
    'carousel-images',
    TRUE,
    5242880,
    ARRAY['image/webp', 'image/jpeg', 'image/png']::TEXT[]
  )
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 2. Storage Object RLS Policies (Admin-only SELECT / INSERT / DELETE)
-- ============================================================================
-- Note:
-- - Public buckets (`public = true`) allow direct CDN/public URL image retrieval
--   (/storage/v1/object/public/...) without granting anonymous users SELECT/list
--   access on storage.objects.
-- - SELECT is restricted to authenticated admins (needed by PostgreSQL + Storage
--   API for admin file removal and object management within approved folders).
-- - INSERT enforces strict immutable UUID folder/filename structure.
-- - UPDATE is intentionally omitted so existing UUID objects cannot be overwritten.

DROP POLICY IF EXISTS storage_admin_select ON storage.objects;
CREATE POLICY storage_admin_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    public.is_admin()
    AND (
      (
        bucket_id = 'property-images'
        AND name ~* '^properties/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
      )
      OR (
        bucket_id = 'carousel-images'
        AND name ~* '^homepage/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
      )
    )
  );

DROP POLICY IF EXISTS storage_property_images_admin_insert ON storage.objects;
CREATE POLICY storage_property_images_admin_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'property-images'
    AND public.is_admin()
    AND name ~* '^properties/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
  );

DROP POLICY IF EXISTS storage_carousel_images_admin_insert ON storage.objects;
CREATE POLICY storage_carousel_images_admin_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'carousel-images'
    AND public.is_admin()
    AND name ~* '^homepage/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
  );

DROP POLICY IF EXISTS storage_admin_delete ON storage.objects;
CREATE POLICY storage_admin_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    AND (
      (
        bucket_id = 'property-images'
        AND name ~* '^properties/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
      )
      OR (
        bucket_id = 'carousel-images'
        AND name ~* '^homepage/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
      )
    )
  );
