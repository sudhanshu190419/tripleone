-- Stayfinder (TripleOne) — Phase 3: Atomic Property Stay Category Replacement RPC
-- Prevents non-atomic delete-all-then-insert partial failures by executing
-- validation, obsolete link removal, and new link insertion inside a single
-- PostgreSQL transaction scoped by SECURITY INVOKER and explicit admin check.

CREATE OR REPLACE FUNCTION public.replace_property_stay_categories(
  p_property_id UUID,
  p_category_ids UUID[]
)
RETURNS TABLE (
  id UUID,
  property_id UUID,
  category_id UUID,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_category_ids UUID[];
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only administrators can update property stay category assignments'
      USING ERRCODE = '42501';
  END IF;

  IF p_property_id IS NULL THEN
    RAISE EXCEPTION 'p_property_id is required'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.properties AS p
    WHERE p.id = p_property_id
  ) THEN
    RAISE EXCEPTION 'Property not found: %', p_property_id
      USING ERRCODE = '23503';
  END IF;

  SELECT COALESCE(ARRAY(
    SELECT DISTINCT cid
    FROM unnest(COALESCE(p_category_ids, ARRAY[]::UUID[])) AS cid
    WHERE cid IS NOT NULL
  ), ARRAY[]::UUID[])
  INTO v_category_ids;

  IF EXISTS (
    SELECT 1
    FROM unnest(v_category_ids) AS req(cid)
    LEFT JOIN public.stay_categories AS sc
      ON sc.id = req.cid
    WHERE sc.id IS NULL
  ) THEN
    RAISE EXCEPTION 'One or more stay category IDs do not exist'
      USING ERRCODE = '23503';
  END IF;

  -- Remove links no longer present, then insert missing links atomically.
  DELETE FROM public.property_stay_categories AS psc
  WHERE psc.property_id = p_property_id
    AND NOT (psc.category_id = ANY(v_category_ids));

  INSERT INTO public.property_stay_categories (property_id, category_id)
  SELECT p_property_id, req_cid
  FROM unnest(v_category_ids) AS req_cid
  ON CONFLICT ON CONSTRAINT property_stay_categories_property_category_unique DO NOTHING;

  RETURN QUERY
  SELECT
    psc.id,
    psc.property_id,
    psc.category_id,
    psc.created_at
  FROM public.property_stay_categories AS psc
  WHERE psc.property_id = p_property_id
  ORDER BY psc.created_at ASC, psc.id ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.replace_property_stay_categories(UUID, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replace_property_stay_categories(UUID, UUID[]) TO authenticated;
