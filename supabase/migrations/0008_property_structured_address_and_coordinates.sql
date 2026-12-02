-- Stayfinder (TripleOne) — Phase 1: Structured Property Address & Coordinates
-- Additive migration on public.properties introducing structured address fields
-- and nullable WGS84 coordinates while preserving legacy `address`, destination
-- `location` / `location_id`, `sync_property_location()`, and all RLS policies.

ALTER TABLE public.properties
  ADD COLUMN IF NOT EXISTS address_line_1 TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS address_line_2 TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS landmark TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS locality TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS city TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS postal_code TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS country TEXT NOT NULL DEFAULT 'India',
  ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION NULL,
  ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION NULL;

ALTER TABLE public.properties
  DROP CONSTRAINT IF EXISTS properties_latitude_range_check,
  DROP CONSTRAINT IF EXISTS properties_longitude_range_check,
  DROP CONSTRAINT IF EXISTS properties_coordinates_pair_check;

ALTER TABLE public.properties
  ADD CONSTRAINT properties_latitude_range_check
    CHECK (
      latitude IS NULL
      OR (
        latitude <> 'NaN'::double precision
        AND latitude >= -90
        AND latitude <= 90
      )
    ),
  ADD CONSTRAINT properties_longitude_range_check
    CHECK (
      longitude IS NULL
      OR (
        longitude <> 'NaN'::double precision
        AND longitude >= -180
        AND longitude <= 180
      )
    ),
  ADD CONSTRAINT properties_coordinates_pair_check
    CHECK (
      (latitude IS NULL AND longitude IS NULL)
      OR (latitude IS NOT NULL AND longitude IS NOT NULL)
    );
