-- Stayfinder (TripleOne) — Phase 1 (Security, RLS, RPCs & Stay Category Storage)
-- Applies least-privilege grants and RLS on stay category tables, scopes public
-- property visibility to `is_published = TRUE`, updates availability RPC, adds
-- category discovery/location RPCs, and creates the `stay-category-images` bucket.

-- ============================================================================
-- 1. Least-Privilege Grants & RLS for public.stay_categories
-- ============================================================================
ALTER TABLE public.stay_categories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.stay_categories FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.stay_categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.stay_categories TO authenticated;

-- Keep anon policy free of `is_admin()` (since EXECUTE on is_admin() is
-- granted only to `authenticated`); admins get a separate `authenticated` policy.
DROP POLICY IF EXISTS stay_categories_public_select ON public.stay_categories;
CREATE POLICY stay_categories_public_select
  ON public.stay_categories
  FOR SELECT
  TO anon, authenticated
  USING (is_active = TRUE);

DROP POLICY IF EXISTS stay_categories_admin_select ON public.stay_categories;
CREATE POLICY stay_categories_admin_select
  ON public.stay_categories
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS stay_categories_admin_insert ON public.stay_categories;
CREATE POLICY stay_categories_admin_insert
  ON public.stay_categories
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS stay_categories_admin_update ON public.stay_categories;
CREATE POLICY stay_categories_admin_update
  ON public.stay_categories
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS stay_categories_admin_delete ON public.stay_categories;
CREATE POLICY stay_categories_admin_delete
  ON public.stay_categories
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 2. Least-Privilege Grants & RLS for public.property_stay_categories
-- ============================================================================
ALTER TABLE public.property_stay_categories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.property_stay_categories FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.property_stay_categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.property_stay_categories TO authenticated;

DROP POLICY IF EXISTS property_stay_categories_public_select ON public.property_stay_categories;
CREATE POLICY property_stay_categories_public_select
  ON public.property_stay_categories
  FOR SELECT
  TO anon, authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.stay_categories AS sc
      WHERE sc.id = category_id
        AND sc.is_active = TRUE
    )
    AND EXISTS (
      SELECT 1
      FROM public.properties AS p
      WHERE p.id = property_id
        AND p.is_published = TRUE
    )
  );

DROP POLICY IF EXISTS property_stay_categories_admin_select ON public.property_stay_categories;
CREATE POLICY property_stay_categories_admin_select
  ON public.property_stay_categories
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS property_stay_categories_admin_insert ON public.property_stay_categories;
CREATE POLICY property_stay_categories_admin_insert
  ON public.property_stay_categories
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_stay_categories_admin_update ON public.property_stay_categories;
CREATE POLICY property_stay_categories_admin_update
  ON public.property_stay_categories
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_stay_categories_admin_delete ON public.property_stay_categories;
CREATE POLICY property_stay_categories_admin_delete
  ON public.property_stay_categories
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 3. Scope public.properties SELECT RLS to Published Properties (+ Admin)
-- ============================================================================
DROP POLICY IF EXISTS properties_public_select ON public.properties;
CREATE POLICY properties_public_select
  ON public.properties
  FOR SELECT
  TO anon, authenticated
  USING (is_published = TRUE);

DROP POLICY IF EXISTS properties_admin_select ON public.properties;
CREATE POLICY properties_admin_select
  ON public.properties
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

-- ============================================================================
-- 4. Update public.get_public_property_blocked_dates to Respect `is_published`
-- ============================================================================
-- Preserves 0003 signature, return columns, date window bounds, and LIMIT 500
-- while excluding blocked dates belonging to unpublished properties for non-admins.
CREATE OR REPLACE FUNCTION public.get_public_property_blocked_dates(
  p_property_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  property_id UUID,
  blocked_date DATE
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_today DATE := CURRENT_DATE;
  v_effective_from DATE;
  v_effective_to DATE;
BEGIN
  IF p_property_id IS NULL THEN
    -- Public catalog date-search requires an explicit, bounded future/current window (max 90 days).
    IF p_from_date IS NULL OR p_to_date IS NULL THEN
      RAISE EXCEPTION 'p_property_id or both p_from_date and p_to_date are required'
        USING ERRCODE = '22023';
    END IF;

    IF p_to_date < p_from_date THEN
      RAISE EXCEPTION 'p_to_date must be on or after p_from_date'
        USING ERRCODE = '22023';
    END IF;

    IF p_from_date < v_today THEN
      RAISE EXCEPTION 'Historical availability queries before current date are not permitted'
        USING ERRCODE = '22023';
    END IF;

    IF (p_to_date - p_from_date) > 90 THEN
      RAISE EXCEPTION 'Public multi-property availability window cannot exceed 90 days'
        USING ERRCODE = '22023';
    END IF;

    v_effective_from := p_from_date;
    v_effective_to := p_to_date;
  ELSE
    -- Single-property calendar check: default to [today, today + 365 days], max 366-day span.
    v_effective_from := COALESCE(p_from_date, v_today);
    v_effective_to := COALESCE(p_to_date, v_effective_from + 365);

    IF v_effective_to < v_effective_from THEN
      RAISE EXCEPTION 'p_to_date must be on or after p_from_date'
        USING ERRCODE = '22023';
    END IF;

    IF v_effective_from < v_today THEN
      v_effective_from := v_today;
    END IF;

    IF (v_effective_to - v_effective_from) > 366 THEN
      RAISE EXCEPTION 'Public single-property availability window cannot exceed 366 days'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  RETURN QUERY
  SELECT
    d.property_id,
    d.blocked_date
  FROM public.property_unavailable_dates AS d
  INNER JOIN public.properties AS p
    ON p.id = d.property_id
  WHERE (p_property_id IS NULL OR d.property_id = p_property_id)
    AND d.blocked_date >= v_effective_from
    AND d.blocked_date <= v_effective_to
    AND (p.is_published = TRUE OR public.is_admin())
  ORDER BY d.blocked_date ASC
  LIMIT 500;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_property_blocked_dates(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_property_blocked_dates(UUID, DATE, DATE) TO anon, authenticated;

-- ============================================================================
-- 5. Stay Category Discovery & Location Filter RPCs (SECURITY INVOKER)
-- ============================================================================
-- Returns distinct destinations and published property counts for an active
-- stay category slug. Does NOT require `properties.availability = TRUE`.
CREATE OR REPLACE FUNCTION public.get_stay_category_locations(
  p_category_slug TEXT
)
RETURNS TABLE (
  location_id UUID,
  location_name TEXT,
  property_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    pl.id AS location_id,
    pl.name AS location_name,
    COUNT(DISTINCT p.id) AS property_count
  FROM public.stay_categories AS sc
  INNER JOIN public.property_stay_categories AS psc
    ON psc.category_id = sc.id
  INNER JOIN public.properties AS p
    ON p.id = psc.property_id
  INNER JOIN public.property_locations AS pl
    ON pl.id = p.location_id
  WHERE sc.is_active = TRUE
    AND LOWER(sc.slug) = LOWER(BTRIM(COALESCE(p_category_slug, '')))
    AND p.is_published = TRUE
  GROUP BY pl.id, pl.name
  ORDER BY pl.name ASC;
$$;

REVOKE ALL ON FUNCTION public.get_stay_category_locations(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_stay_category_locations(TEXT) TO anon, authenticated;

-- Single-query summary of active stay categories with published property and
-- distinct canonical destination counts (no N+1 queries).
CREATE OR REPLACE FUNCTION public.get_active_stay_categories_with_counts()
RETURNS TABLE (
  id UUID,
  name TEXT,
  slug TEXT,
  description TEXT,
  cover_image_url TEXT,
  display_order INTEGER,
  seo_title TEXT,
  seo_description TEXT,
  property_count BIGINT,
  location_count BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    sc.id,
    sc.name,
    sc.slug,
    sc.description,
    sc.cover_image_url,
    sc.display_order,
    sc.seo_title,
    sc.seo_description,
    COUNT(DISTINCT p.id) AS property_count,
    COUNT(DISTINCT p.location_id) AS location_count
  FROM public.stay_categories AS sc
  LEFT JOIN public.property_stay_categories AS psc
    ON psc.category_id = sc.id
  LEFT JOIN public.properties AS p
    ON p.id = psc.property_id
   AND p.is_published = TRUE
  WHERE sc.is_active = TRUE
  GROUP BY
    sc.id,
    sc.name,
    sc.slug,
    sc.description,
    sc.cover_image_url,
    sc.display_order,
    sc.seo_title,
    sc.seo_description
  ORDER BY sc.display_order ASC, sc.created_at ASC;
$$;

REVOKE ALL ON FUNCTION public.get_active_stay_categories_with_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_active_stay_categories_with_counts() TO anon, authenticated;

-- ============================================================================
-- 6. Storage Bucket & Admin RLS Policies for `stay-category-images`
-- ============================================================================
INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'stay-category-images',
  'stay-category-images',
  TRUE,
  5242880,
  ARRAY['image/webp', 'image/jpeg', 'image/png']::TEXT[]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS storage_stay_category_images_admin_select ON storage.objects;
CREATE POLICY storage_stay_category_images_admin_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'stay-category-images'
    AND public.is_admin()
    AND name ~* '^stay-categories/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
  );

DROP POLICY IF EXISTS storage_stay_category_images_admin_insert ON storage.objects;
CREATE POLICY storage_stay_category_images_admin_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'stay-category-images'
    AND public.is_admin()
    AND name ~* '^stay-categories/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
  );

DROP POLICY IF EXISTS storage_stay_category_images_admin_delete ON storage.objects;
CREATE POLICY storage_stay_category_images_admin_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'stay-category-images'
    AND public.is_admin()
    AND name ~* '^stay-categories/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$'
  );
