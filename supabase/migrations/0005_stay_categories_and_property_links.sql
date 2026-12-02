-- Stayfinder (TripleOne) — Phase 1 (Stay Categories & Location Filtering)
-- Introduces independent Stay Categories (`stay_categories`), M:N links
-- (`property_stay_categories`), canonical `properties.location_id`, and separate
-- publishing state (`properties.is_published`) while preserving legacy Property
-- Types (`property_categories`, `properties.category`) and `properties.availability`.

-- ============================================================================
-- 1. public.stay_categories
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.stay_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description TEXT NOT NULL DEFAULT '',
  cover_image_url TEXT NOT NULL DEFAULT '',
  display_order INTEGER NOT NULL DEFAULT 100 CHECK (display_order >= 0),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  seo_title TEXT NOT NULL DEFAULT '',
  seo_description TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce case-insensitive uniqueness on trimmed name and slug
CREATE UNIQUE INDEX IF NOT EXISTS stay_categories_name_lower_uidx
  ON public.stay_categories (LOWER(BTRIM(name)));

CREATE UNIQUE INDEX IF NOT EXISTS stay_categories_slug_lower_uidx
  ON public.stay_categories (LOWER(slug));

-- Retrieval & display ordering indexes
CREATE INDEX IF NOT EXISTS stay_categories_active_order_idx
  ON public.stay_categories (display_order ASC, created_at ASC)
  WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS stay_categories_display_order_idx
  ON public.stay_categories (display_order ASC, created_at ASC);

-- Reuse hardened timestamp trigger function from 0001/0002
DROP TRIGGER IF EXISTS set_stay_categories_updated_at ON public.stay_categories;
CREATE TRIGGER set_stay_categories_updated_at
  BEFORE UPDATE ON public.stay_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 2. public.property_stay_categories (M:N Junction Table)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.property_stay_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES public.stay_categories(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT property_stay_categories_property_category_unique UNIQUE (property_id, category_id)
);

-- Reverse-lookup index for filtering properties within a category
CREATE INDEX IF NOT EXISTS property_stay_categories_category_property_idx
  ON public.property_stay_categories (category_id, property_id);

-- ============================================================================
-- 3. Extend public.properties (`location_id` & `is_published`)
-- ============================================================================
-- Nullable FK to existing property_locations master; ON DELETE RESTRICT prevents
-- accidental deletion of locations referenced by existing properties.
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS location_id UUID NULL REFERENCES public.property_locations(id) ON DELETE RESTRICT;

-- Add is_published with DEFAULT TRUE for backward compatibility so existing
-- properties remain published and legacy creation flows (without an explicit
-- publishing UI yet) stay visible. Future admin draft workflows must explicitly
-- send `is_published = FALSE` when creating drafts.
ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS is_published BOOLEAN NOT NULL DEFAULT TRUE;

-- Required location & publishing indexes (without duplicating 0001 indexes)
CREATE INDEX IF NOT EXISTS properties_location_id_idx
  ON public.properties (location_id);

CREATE INDEX IF NOT EXISTS properties_published_location_created_idx
  ON public.properties (is_published, location_id, created_at DESC);

CREATE INDEX IF NOT EXISTS properties_published_created_desc_idx
  ON public.properties (created_at DESC)
  WHERE is_published = TRUE;

-- ============================================================================
-- 4. Safe Location Backfill (`properties.location` -> `properties.location_id`)
-- ============================================================================
-- Strictly uses exact normalized equality (`LOWER(TRIM(...))`, matching
-- `property_locations_name_lower_uidx`) and only updates rows with
-- `location_id IS NULL` that match exactly one `property_locations` row.
-- Unmatched or ambiguous strings remain NULL and no new cities are created.
WITH exact_location_matches AS (
  SELECT
    p.id AS property_id,
    MIN(pl.id::TEXT)::UUID AS matched_location_id,
    MIN(pl.name) AS canonical_location_name
  FROM public.properties AS p
  JOIN public.property_locations AS pl
    ON LOWER(TRIM(p.location)) = LOWER(TRIM(pl.name))
  WHERE p.location_id IS NULL
  GROUP BY p.id
  HAVING COUNT(*) = 1
)
UPDATE public.properties AS p
SET
  location_id = m.matched_location_id,
  location = m.canonical_location_name
FROM exact_location_matches AS m
WHERE p.id = m.property_id
  AND p.location_id IS NULL;

-- ============================================================================
-- 5. Location Synchronization Trigger on public.properties
-- ============================================================================
-- Keeps `location_id` and legacy `location` text consistent without guessing:
-- - When `location_id` is provided/changed, it must reference an existing
--   `property_locations` row (invalid non-null `location_id` is rejected with
--   SQLSTATE 23503) and sets canonical `location` to `property_locations.name`.
-- - On INSERT with `location_id IS NULL`, or UPDATE changing `location` without
--   changing `location_id`, an exact normalized lookup binds `location_id` only
--   when a unique `property_locations` row matches; unmatched strings do not
--   guess a city and clear any stale `location_id` to NULL on UPDATE.
-- - Updating unrelated columns on existing unmatched rows (`location_id IS NULL`)
--   leaves `location` and `location_id` untouched.
CREATE OR REPLACE FUNCTION public.sync_property_location()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_matched_id UUID;
  v_matched_name TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.location_id IS NOT NULL THEN
      SELECT pl.name
      INTO v_matched_name
      FROM public.property_locations AS pl
      WHERE pl.id = NEW.location_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid location_id: % does not exist in public.property_locations', NEW.location_id
          USING ERRCODE = '23503';
      END IF;

      NEW.location := v_matched_name;
    ELSE
      SELECT pl.id, pl.name
      INTO v_matched_id, v_matched_name
      FROM public.property_locations AS pl
      WHERE LOWER(TRIM(pl.name)) = LOWER(TRIM(COALESCE(NEW.location, '')))
      LIMIT 1;

      IF FOUND THEN
        NEW.location_id := v_matched_id;
        NEW.location := v_matched_name;
      END IF;
    END IF;

    RETURN NEW;
  END IF;

  -- TG_OP = 'UPDATE'
  IF NEW.location_id IS DISTINCT FROM OLD.location_id THEN
    IF NEW.location_id IS NOT NULL THEN
      SELECT pl.name
      INTO v_matched_name
      FROM public.property_locations AS pl
      WHERE pl.id = NEW.location_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Invalid location_id: % does not exist in public.property_locations', NEW.location_id
          USING ERRCODE = '23503';
      END IF;

      NEW.location := v_matched_name;
    END IF;
  ELSIF NEW.location IS DISTINCT FROM OLD.location THEN
    SELECT pl.id, pl.name
    INTO v_matched_id, v_matched_name
    FROM public.property_locations AS pl
    WHERE LOWER(TRIM(pl.name)) = LOWER(TRIM(COALESCE(NEW.location, '')))
    LIMIT 1;

    IF FOUND THEN
      NEW.location_id := v_matched_id;
      NEW.location := v_matched_name;
    ELSE
      -- Clear stale location_id if text was explicitly changed to an unmapped city
      NEW.location_id := NULL;
    END IF;
  ELSIF NEW.location_id IS NOT NULL THEN
    SELECT pl.name
    INTO v_matched_name
    FROM public.property_locations AS pl
    WHERE pl.id = NEW.location_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid location_id: % does not exist in public.property_locations', NEW.location_id
        USING ERRCODE = '23503';
    END IF;

    NEW.location := v_matched_name;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_property_location() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS sync_properties_location_before_write ON public.properties;
CREATE TRIGGER sync_properties_location_before_write
  BEFORE INSERT OR UPDATE ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_property_location();
