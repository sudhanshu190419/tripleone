-- Stayfinder (Haven / TripleOne) — Phase 4 (Step 9): Harden Public Availability RPC
-- Prevents anonymous bulk scraping of all property_unavailable_dates by requiring
-- either a specific property_id or a tightly bounded upcoming date range.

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
  WHERE (p_property_id IS NULL OR d.property_id = p_property_id)
    AND d.blocked_date >= v_effective_from
    AND d.blocked_date <= v_effective_to
  ORDER BY d.blocked_date ASC
  LIMIT 500;
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_property_blocked_dates(UUID, DATE, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_public_property_blocked_dates(UUID, DATE, DATE) TO anon, authenticated;
