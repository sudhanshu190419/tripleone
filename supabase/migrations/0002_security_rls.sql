-- Stayfinder (Haven / TripleOne) — Phase 3: Security, Grants, RLS Policies & Public Availability RPC
-- Does not drop/recreate tables, insert demo data, or create permanent admin accounts.

-- 1. Harden existing trigger function from 0001_initial_schema.sql
ALTER FUNCTION public.set_updated_at() SET search_path = '';
REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;

-- 2. Admin role verification helper
-- SECURITY DEFINER with fixed empty search_path prevents recursive RLS evaluation
-- when querying public.profiles while enforcing strict role = 'admin' check.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  current_uid UUID;
BEGIN
  current_uid := auth.uid();

  IF current_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE p.id = current_uid
      AND p.role = 'admin'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- 3. Narrowly scoped public availability RPC (never exposes guest PII, reason, or status)
CREATE OR REPLACE FUNCTION public.get_public_property_blocked_dates(
  p_property_id UUID DEFAULT NULL,
  p_from_date DATE DEFAULT NULL,
  p_to_date DATE DEFAULT NULL
)
RETURNS TABLE (
  property_id UUID,
  blocked_date DATE
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    d.property_id,
    d.blocked_date
  FROM public.property_unavailable_dates AS d
  WHERE (p_property_id IS NULL OR d.property_id = p_property_id)
    AND (p_from_date IS NULL OR d.blocked_date >= p_from_date)
    AND (p_to_date IS NULL OR d.blocked_date <= p_to_date)
  ORDER BY d.blocked_date ASC;
$$;

REVOKE ALL ON FUNCTION public.get_public_property_blocked_dates(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_property_blocked_dates(UUID, DATE, DATE) TO anon, authenticated;

-- 4. Explicit PostgreSQL Privileges (Least-Privilege Layer)
-- First revoke all client-role privileges across all schema objects.
REVOKE ALL ON TABLE public.properties FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.property_locations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.property_categories FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.carousel_images FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.property_unavailable_dates FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.public_property_blocked_dates FROM PUBLIC, anon, authenticated;

-- Public catalog tables: anon & authenticated may SELECT; authenticated admins may INSERT/UPDATE/DELETE (enforced by RLS).
GRANT SELECT ON TABLE public.properties TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.properties TO authenticated;

GRANT SELECT ON TABLE public.property_locations TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.property_locations TO authenticated;

GRANT SELECT ON TABLE public.property_categories TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.property_categories TO authenticated;

GRANT SELECT ON TABLE public.carousel_images TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.carousel_images TO authenticated;

-- Private availability table & admin-only view: anon has ZERO direct access.
-- authenticated access is strictly restricted to admins via RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.property_unavailable_dates TO authenticated;
GRANT SELECT ON public.public_property_blocked_dates TO authenticated;

-- Profiles: authenticated users may only SELECT their own profile row;
-- no INSERT, UPDATE, DELETE grants for client roles (prevents self-promotion).
GRANT SELECT ON TABLE public.profiles TO authenticated;

-- Prevent future tables, functions, or sequences created by postgres in public schema from auto-granting to client roles.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;

-- 5. Row Level Security Policies (Ensure RLS enabled + separate policy per operation)
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carousel_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_unavailable_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- 5a. properties
DROP POLICY IF EXISTS properties_public_select ON public.properties;
CREATE POLICY properties_public_select
  ON public.properties
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS properties_admin_insert ON public.properties;
CREATE POLICY properties_admin_insert
  ON public.properties
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS properties_admin_update ON public.properties;
CREATE POLICY properties_admin_update
  ON public.properties
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS properties_admin_delete ON public.properties;
CREATE POLICY properties_admin_delete
  ON public.properties
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5b. property_locations
DROP POLICY IF EXISTS property_locations_public_select ON public.property_locations;
CREATE POLICY property_locations_public_select
  ON public.property_locations
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS property_locations_admin_insert ON public.property_locations;
CREATE POLICY property_locations_admin_insert
  ON public.property_locations
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_locations_admin_update ON public.property_locations;
CREATE POLICY property_locations_admin_update
  ON public.property_locations
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_locations_admin_delete ON public.property_locations;
CREATE POLICY property_locations_admin_delete
  ON public.property_locations
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5c. property_categories
DROP POLICY IF EXISTS property_categories_public_select ON public.property_categories;
CREATE POLICY property_categories_public_select
  ON public.property_categories
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS property_categories_admin_insert ON public.property_categories;
CREATE POLICY property_categories_admin_insert
  ON public.property_categories
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_categories_admin_update ON public.property_categories;
CREATE POLICY property_categories_admin_update
  ON public.property_categories
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_categories_admin_delete ON public.property_categories;
CREATE POLICY property_categories_admin_delete
  ON public.property_categories
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5d. carousel_images
DROP POLICY IF EXISTS carousel_images_public_select ON public.carousel_images;
CREATE POLICY carousel_images_public_select
  ON public.carousel_images
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS carousel_images_admin_insert ON public.carousel_images;
CREATE POLICY carousel_images_admin_insert
  ON public.carousel_images
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS carousel_images_admin_update ON public.carousel_images;
CREATE POLICY carousel_images_admin_update
  ON public.carousel_images
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS carousel_images_admin_delete ON public.carousel_images;
CREATE POLICY carousel_images_admin_delete
  ON public.carousel_images
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5e. property_unavailable_dates (admin-only direct access)
DROP POLICY IF EXISTS property_unavailable_dates_admin_select ON public.property_unavailable_dates;
CREATE POLICY property_unavailable_dates_admin_select
  ON public.property_unavailable_dates
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS property_unavailable_dates_admin_insert ON public.property_unavailable_dates;
CREATE POLICY property_unavailable_dates_admin_insert
  ON public.property_unavailable_dates
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_unavailable_dates_admin_update ON public.property_unavailable_dates;
CREATE POLICY property_unavailable_dates_admin_update
  ON public.property_unavailable_dates
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_unavailable_dates_admin_delete ON public.property_unavailable_dates;
CREATE POLICY property_unavailable_dates_admin_delete
  ON public.property_unavailable_dates
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5f. profiles (own SELECT only; no client INSERT/UPDATE/DELETE)
DROP POLICY IF EXISTS profiles_own_select ON public.profiles;
CREATE POLICY profiles_own_select
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = id);
