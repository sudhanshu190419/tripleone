-- Stayfinder (Haven / TripleOne) — Phase 2 Fresh PostgreSQL Schema
-- Fresh database setup only: no demo or legacy Firestore data imported.

-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- 1. properties
CREATE TABLE IF NOT EXISTS public.properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  location TEXT NOT NULL,
  category TEXT NOT NULL,
  price NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  rating NUMERIC(3, 2) NOT NULL DEFAULT 0 CHECK (rating >= 0 AND rating <= 5),
  reviews INTEGER NOT NULL DEFAULT 0 CHECK (reviews >= 0),
  description TEXT NOT NULL DEFAULT '',
  images TEXT[] NOT NULL DEFAULT '{}',
  amenities TEXT[] NOT NULL DEFAULT '{}',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  check_in TEXT NOT NULL DEFAULT '',
  check_out TEXT NOT NULL DEFAULT '',
  availability BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS set_properties_updated_at ON public.properties;
CREATE TRIGGER set_properties_updated_at
  BEFORE UPDATE ON public.properties
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- 2. property_unavailable_dates (admin-managed blocks + guest booking details)
CREATE TABLE IF NOT EXISTS public.property_unavailable_dates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  blocked_date DATE NOT NULL,
  reason TEXT NOT NULL DEFAULT 'Booked',
  guest_name TEXT NOT NULL DEFAULT '',
  guest_phone TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Confirmed' CHECK (status IN ('Confirmed', 'Pending', 'Checked-in')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT property_unavailable_dates_property_date_unique UNIQUE (property_id, blocked_date)
);

-- 3. property_locations
CREATE TABLE IF NOT EXISTS public.property_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS property_locations_name_lower_uidx
  ON public.property_locations (LOWER(TRIM(name)));

-- 4. property_categories
CREATE TABLE IF NOT EXISTS public.property_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS property_categories_name_lower_uidx
  ON public.property_categories (LOWER(TRIM(name)));

-- 5. carousel_images
CREATE TABLE IF NOT EXISTS public.carousel_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  src TEXT NOT NULL CHECK (length(trim(src)) > 0),
  alt TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 9999,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. profiles (admin role check; never auto-grant admin)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS properties_availability_idx
  ON public.properties (availability);

CREATE INDEX IF NOT EXISTS properties_price_idx
  ON public.properties (price);

CREATE INDEX IF NOT EXISTS properties_rating_desc_idx
  ON public.properties (rating DESC);

CREATE INDEX IF NOT EXISTS properties_created_at_desc_idx
  ON public.properties (created_at DESC);

CREATE INDEX IF NOT EXISTS properties_location_lower_idx
  ON public.properties (LOWER(location));

CREATE INDEX IF NOT EXISTS properties_category_lower_idx
  ON public.properties (LOWER(category));

CREATE INDEX IF NOT EXISTS properties_location_trgm_idx
  ON public.properties USING GIN (location gin_trgm_ops);

CREATE INDEX IF NOT EXISTS properties_category_trgm_idx
  ON public.properties USING GIN (category gin_trgm_ops);

CREATE INDEX IF NOT EXISTS property_unavailable_dates_date_property_idx
  ON public.property_unavailable_dates (blocked_date, property_id);

CREATE INDEX IF NOT EXISTS carousel_images_sort_created_idx
  ON public.carousel_images (sort_order ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS carousel_images_created_desc_idx
  ON public.carousel_images (created_at DESC);

-- Public availability projection (never exposes guest_name, guest_phone, reason, or status)
-- security_invoker = true ensures the view respects caller RLS policies rather than bypassing them.
CREATE OR REPLACE VIEW public.public_property_blocked_dates
WITH (security_invoker = true) AS
SELECT
  property_id,
  blocked_date
FROM public.property_unavailable_dates;

-- Phase 2 Security Preparation:
-- Enable RLS on all tables with zero permissive policies and revoke API-role access
-- until Phase 3 implements and tests the full RLS policy set.
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_unavailable_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.property_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.carousel_images ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.properties FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.property_unavailable_dates FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.property_locations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.property_categories FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.carousel_images FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.profiles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.public_property_blocked_dates FROM PUBLIC, anon, authenticated;
