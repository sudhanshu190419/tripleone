-- Stayfinder (TripleOne) — Manual Reservations Phase 1: Database & Security Foundation
-- Introduces public.property_reservations for range/time-based manual bookings and
-- administrative blocks with concurrency-safe overlap protection, admin-only RLS,
-- and PII-free public date-range availability RPC `public.get_unavailable_property_ids`.
-- Strictly preserves public.property_unavailable_dates and public.get_public_property_blocked_dates.

-- ============================================================================
-- 1. Extensions & Reusable Active-Status Helper
-- ============================================================================
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Explicit, reusable definition of statuses that actively occupy/block a property.
-- Non-blocking statuses ('Checked-out', 'Cancelled') preserve history without blocking availability.
CREATE OR REPLACE FUNCTION public.is_blocking_reservation_status(p_status TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = ''
AS $$
  SELECT p_status IN ('Pending', 'Confirmed', 'Checked-in');
$$;

REVOKE ALL ON FUNCTION public.is_blocking_reservation_status(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_blocking_reservation_status(TEXT) TO authenticated;

-- ============================================================================
-- 2. public.property_reservations
-- ============================================================================
-- Note on timezone conversion for future Admin UI / Service Layer:
--   When administrators submit local property date/time inputs (e.g. '2026-12-10' + '14:00'
--   in 'Asia/Kolkata'), convert the local wall-clock timestamp into an unambiguous UTC/offset
--   TIMESTAMPTZ using the stored property/reservation IANA timezone before writing `check_in_at`
--   and `check_out_at` (never rely on database session timezone or host local offset).
CREATE TABLE IF NOT EXISTS public.property_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id UUID NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  source TEXT NOT NULL
    CONSTRAINT property_reservations_source_check
    CHECK (source IN ('manual_booking', 'admin_block', 'online_booking')),
  status TEXT NOT NULL DEFAULT 'Confirmed'
    CONSTRAINT property_reservations_status_check
    CHECK (status IN ('Pending', 'Confirmed', 'Checked-in', 'Checked-out', 'Cancelled')),
  check_in_at TIMESTAMPTZ NOT NULL,
  check_out_at TIMESTAMPTZ NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata'
    CONSTRAINT property_reservations_timezone_nonempty_check
    CHECK (length(btrim(timezone)) > 0),
  guest_name TEXT,
  guest_phone TEXT,
  guest_email TEXT,
  reason TEXT,
  notes TEXT,
  created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT property_reservations_check_out_after_check_in
    CHECK (check_out_at > check_in_at),

  -- Guest name is required for manual_booking; guest fields remain optional for admin_block.
  CONSTRAINT property_reservations_manual_booking_guest_name_check
    CHECK (
      source <> 'manual_booking'
      OR (guest_name IS NOT NULL AND length(btrim(guest_name)) > 0)
    ),

  -- Concurrency-safe database-level exclusion constraint using [check_in_at, check_out_at)
  -- half-open intervals so adjacent turnovers (e.g. checkout 11:00 AM -> check-in 11:00 AM)
  -- succeed while concurrent or overlapping active reservations raise SQLSTATE 23P01.
  CONSTRAINT property_reservations_no_active_overlap
    EXCLUDE USING gist (
      property_id WITH =,
      tstzrange(check_in_at, check_out_at, '[)') WITH &&
    )
    WHERE (public.is_blocking_reservation_status(status))
);

-- ============================================================================
-- 3. Indexes (avoiding duplication of the partial GiST exclusion index)
-- ============================================================================
CREATE INDEX IF NOT EXISTS property_reservations_property_check_in_idx
  ON public.property_reservations (property_id, check_in_at ASC);

CREATE INDEX IF NOT EXISTS property_reservations_status_idx
  ON public.property_reservations (status);

CREATE INDEX IF NOT EXISTS property_reservations_source_idx
  ON public.property_reservations (source);

CREATE INDEX IF NOT EXISTS property_reservations_check_in_out_idx
  ON public.property_reservations (check_in_at, check_out_at);

-- ============================================================================
-- 4. Validation & Audit Triggers
-- ============================================================================
CREATE OR REPLACE FUNCTION public.prepare_property_reservation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_actor UUID;
BEGIN
  NEW.timezone := btrim(COALESCE(NEW.timezone, ''));
  IF NEW.timezone = '' OR NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_timezone_names AS tz
    WHERE tz.name = NEW.timezone
  ) THEN
    RAISE EXCEPTION 'Invalid reservation timezone: %', NEW.timezone
      USING ERRCODE = '22023';
  END IF;

  v_actor := auth.uid();

  IF TG_OP = 'INSERT' THEN
    IF v_actor IS NOT NULL THEN
      NEW.created_by := v_actor;
      NEW.updated_by := v_actor;
    ELSE
      NEW.updated_by := COALESCE(NEW.updated_by, NEW.created_by);
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    IF v_actor IS NOT NULL THEN
      NEW.updated_by := v_actor;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prepare_property_reservation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS prepare_property_reservation_trg ON public.property_reservations;
CREATE TRIGGER prepare_property_reservation_trg
  BEFORE INSERT OR UPDATE ON public.property_reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.prepare_property_reservation();

-- Reuse existing hardened updated_at trigger function from 0001/0002.
DROP TRIGGER IF EXISTS set_property_reservations_updated_at ON public.property_reservations;
CREATE TRIGGER set_property_reservations_updated_at
  BEFORE UPDATE ON public.property_reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- 5. Admin-Only Grants & Row Level Security
-- ============================================================================
-- Cancellations are performed via UPDATE (setting status = 'Cancelled') rather
-- than deleting reservation history; therefore DELETE is intentionally not granted.
ALTER TABLE public.property_reservations ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.property_reservations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.property_reservations TO authenticated;

DROP POLICY IF EXISTS property_reservations_admin_select ON public.property_reservations;
CREATE POLICY property_reservations_admin_select
  ON public.property_reservations
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS property_reservations_admin_insert ON public.property_reservations;
CREATE POLICY property_reservations_admin_insert
  ON public.property_reservations
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS property_reservations_admin_update ON public.property_reservations;
CREATE POLICY property_reservations_admin_update
  ON public.property_reservations
  FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ============================================================================
-- 6. PII-Free Public Date-Range Availability RPC
-- ============================================================================
-- Returns DISTINCT unavailable `property_id` values for a requested stay [p_check_in, p_check_out).
-- Combines:
--   1) Active `public.property_reservations` using half-open [check_in, check_out) hotel semantics
--      evaluated in each reservation's stored IANA `timezone` (with same-day blocks spanning >=1 day
--      so same-day maintenance/day-use blocks still block stays starting on that calendar date).
--   2) Legacy `public.property_unavailable_dates` rows using full-night [blocked_date, blocked_date + 1)
--      semantics (`d.blocked_date >= p_check_in AND d.blocked_date < p_check_out`).
--      Checkout-date edge case: if a legacy block exists on Dec 12 and a visitor searches Dec 10 -> Dec 12
--      (checking out morning of Dec 12, occupying nights Dec 10 & Dec 11), `d.blocked_date < p_check_out`
--      does NOT falsely block the Dec 10-12 stay; any stay occupying night Dec 12 (e.g. Dec 12-14 or
--      Dec 10-13) IS blocked.
CREATE OR REPLACE FUNCTION public.get_unavailable_property_ids(
  p_check_in DATE,
  p_check_out DATE
)
RETURNS TABLE (
  property_id UUID
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_min_date DATE := LEAST(CURRENT_DATE, (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE);
  v_envelope_start TIMESTAMPTZ;
  v_envelope_end TIMESTAMPTZ;
BEGIN
  IF p_check_in IS NULL OR p_check_out IS NULL THEN
    RAISE EXCEPTION 'Both p_check_in and p_check_out are required'
      USING ERRCODE = '22023';
  END IF;

  IF p_check_out <= p_check_in THEN
    RAISE EXCEPTION 'p_check_out must be after p_check_in'
      USING ERRCODE = '22023';
  END IF;

  IF p_check_in < v_min_date THEN
    RAISE EXCEPTION 'Historical availability queries before current date are not permitted'
      USING ERRCODE = '22023';
  END IF;

  IF (p_check_out - p_check_in) > 90 THEN
    RAISE EXCEPTION 'Public multi-property availability window cannot exceed 90 days'
      USING ERRCODE = '22023';
  END IF;

  -- Wide +/-1 day UTC envelope allows the partial GiST exclusion index to prune
  -- distant reservations regardless of each reservation's IANA timezone offset.
  v_envelope_start := ((p_check_in - 1)::TIMESTAMP AT TIME ZONE 'UTC');
  v_envelope_end := ((p_check_out + 1)::TIMESTAMP AT TIME ZONE 'UTC');

  RETURN QUERY
  SELECT DISTINCT combined.property_id
  FROM (
    SELECT r.property_id
    FROM public.property_reservations AS r
    INNER JOIN public.properties AS p
      ON p.id = r.property_id
    WHERE public.is_blocking_reservation_status(r.status)
      AND (p.is_published = TRUE OR public.is_admin())
      AND tstzrange(r.check_in_at, r.check_out_at, '[)') && tstzrange(v_envelope_start, v_envelope_end, '[)')
      AND daterange(p_check_in, p_check_out, '[)') && daterange(
        (r.check_in_at AT TIME ZONE r.timezone)::DATE,
        GREATEST(
          (r.check_out_at AT TIME ZONE r.timezone)::DATE,
          ((r.check_in_at AT TIME ZONE r.timezone)::DATE + 1)
        ),
        '[)'
      )

    UNION

    SELECT d.property_id
    FROM public.property_unavailable_dates AS d
    INNER JOIN public.properties AS p
      ON p.id = d.property_id
    WHERE (p.is_published = TRUE OR public.is_admin())
      AND d.blocked_date >= p_check_in
      AND d.blocked_date < p_check_out
  ) AS combined
  ORDER BY combined.property_id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_unavailable_property_ids(DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_unavailable_property_ids(DATE, DATE) TO anon, authenticated;
