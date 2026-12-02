-- Stayfinder (TripleOne) — Manual Reservations Phase 2: Cross-Table Availability Guards
-- Prevents overlapping active occupancy across BOTH:
--   1) public.property_reservations  ([check_in_at, check_out_at) half-open in stored IANA timezone)
--   2) public.property_unavailable_dates (full-night [blocked_date, blocked_date + 1) blocks)
-- Uses a deterministic property-scoped 64-bit transaction advisory lock so concurrent
-- writes to either table serialize per property (and in sorted UUID order on property transfer)
-- without deadlocks or race conditions. Strictly additive; preserves all legacy records.

-- ============================================================================
-- 1. Deterministic Property-Scoped Transaction Advisory Lock Helper
-- ============================================================================
CREATE OR REPLACE FUNCTION public.acquire_property_availability_lock(
  p_property_id UUID,
  p_secondary_property_id UUID DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_first UUID;
  v_second UUID;
BEGIN
  IF p_property_id IS NULL AND p_secondary_property_id IS NULL THEN
    RETURN;
  END IF;

  IF p_secondary_property_id IS NULL OR p_property_id = p_secondary_property_id THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      ('x' || left(pg_catalog.md5('stayfinder_avail:' || p_property_id::TEXT), 16))::bit(64)::bigint
    );
    RETURN;
  END IF;

  IF p_property_id IS NULL THEN
    PERFORM pg_catalog.pg_advisory_xact_lock(
      ('x' || left(pg_catalog.md5('stayfinder_avail:' || p_secondary_property_id::TEXT), 16))::bit(64)::bigint
    );
    RETURN;
  END IF;

  -- Acquire in deterministic UUID order to prevent deadlocks when property_id changes on UPDATE.
  IF p_property_id::TEXT < p_secondary_property_id::TEXT THEN
    v_first := p_property_id;
    v_second := p_secondary_property_id;
  ELSE
    v_first := p_secondary_property_id;
    v_second := p_property_id;
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    ('x' || left(pg_catalog.md5('stayfinder_avail:' || v_first::TEXT), 16))::bit(64)::bigint
  );
  PERFORM pg_catalog.pg_advisory_xact_lock(
    ('x' || left(pg_catalog.md5('stayfinder_avail:' || v_second::TEXT), 16))::bit(64)::bigint
  );
END;
$$;

REVOKE ALL ON FUNCTION public.acquire_property_availability_lock(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_property_availability_lock(UUID, UUID) TO authenticated;

-- ============================================================================
-- 2. Guard: New/Updated Reservation vs Legacy property_unavailable_dates
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_property_reservation_cross_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_old_property_id UUID := CASE WHEN TG_OP = 'UPDATE' THEN OLD.property_id ELSE NULL END;
  v_res_in_date DATE;
  v_res_out_date DATE;
  v_effective_end DATE;
BEGIN
  PERFORM public.acquire_property_availability_lock(NEW.property_id, v_old_property_id);

  IF NOT public.is_blocking_reservation_status(NEW.status) THEN
    RETURN NEW;
  END IF;

  v_res_in_date := (NEW.check_in_at AT TIME ZONE NEW.timezone)::DATE;
  v_res_out_date := (NEW.check_out_at AT TIME ZONE NEW.timezone)::DATE;
  -- Same-day blocks still occupy their calendar date; multi-day stays exclude check-out date.
  v_effective_end := GREATEST(v_res_out_date, (v_res_in_date + 1));

  IF EXISTS (
    SELECT 1
    FROM public.property_unavailable_dates AS d
    WHERE d.property_id = NEW.property_id
      AND d.blocked_date >= v_res_in_date
      AND d.blocked_date < v_effective_end
  ) THEN
    RAISE EXCEPTION 'Requested reservation dates conflict with an existing blocked date for this property'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_property_reservation_cross_overlap() FROM PUBLIC, anon, authenticated;

-- Fires AFTER `prepare_property_reservation_trg` (timezone already validated) and BEFORE `set_property_reservations_updated_at`.
DROP TRIGGER IF EXISTS q_guard_property_reservation_cross_overlap_trg ON public.property_reservations;
CREATE TRIGGER q_guard_property_reservation_cross_overlap_trg
  BEFORE INSERT OR UPDATE ON public.property_reservations
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_property_reservation_cross_overlap();

-- ============================================================================
-- 3. Guard: Legacy Blocked Date vs Active property_reservations
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_unavailable_date_cross_overlap()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_old_property_id UUID := CASE WHEN TG_OP = 'UPDATE' THEN OLD.property_id ELSE NULL END;
BEGIN
  PERFORM public.acquire_property_availability_lock(NEW.property_id, v_old_property_id);

  IF EXISTS (
    SELECT 1
    FROM public.property_reservations AS r
    WHERE r.property_id = NEW.property_id
      AND public.is_blocking_reservation_status(r.status)
      AND NEW.blocked_date >= (r.check_in_at AT TIME ZONE r.timezone)::DATE
      AND NEW.blocked_date < GREATEST(
        (r.check_out_at AT TIME ZONE r.timezone)::DATE,
        ((r.check_in_at AT TIME ZONE r.timezone)::DATE + 1)
      )
  ) THEN
    RAISE EXCEPTION 'Requested blocked date overlaps an active reservation for this property'
      USING ERRCODE = '23P01';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_unavailable_date_cross_overlap() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS guard_unavailable_date_cross_overlap_trg ON public.property_unavailable_dates;
CREATE TRIGGER guard_unavailable_date_cross_overlap_trg
  BEFORE INSERT OR UPDATE ON public.property_unavailable_dates
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_unavailable_date_cross_overlap();
