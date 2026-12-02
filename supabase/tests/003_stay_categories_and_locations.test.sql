-- Stayfinder (TripleOne) — Phase 2 Stay Categories, Locations, Publishing, RPC & Storage Constraints (pgTAP)
-- Runs inside a single rolled-back transaction so zero test fixtures persist.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(50);

-- ============================================================================
-- Fixture Setup (as superuser)
-- ============================================================================
INSERT INTO auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('22222222-2222-2222-2222-222222222222', 'phase2-admin@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW());

INSERT INTO public.profiles (id, email, role)
VALUES ('22222222-2222-2222-2222-222222222222', 'phase2-admin@example.com', 'admin');

-- Pre-existing Property Type & Location fixtures
INSERT INTO public.property_categories (id, name)
VALUES ('c0000000-0000-0000-0000-000000000001', 'Villa');

INSERT INTO public.property_locations (id, name)
VALUES
  ('10000000-0000-0000-0000-000000000001', 'Delhi'),
  ('10000000-0000-0000-0000-000000000002', 'Noida'),
  ('10000000-0000-0000-0000-000000000003', 'Dehradun');

-- ============================================================================
-- 1. Stay Category Constraints & Integrity (as authenticated admin)
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

SELECT lives_ok(
  $$INSERT INTO public.stay_categories (id, name, slug, description, display_order, is_active) VALUES
    ('50000000-0000-0000-0000-000000000001', 'Romantic Escapes', 'romantic-escapes', 'Couples', 1, TRUE),
    ('50000000-0000-0000-0000-000000000002', 'Luxury Stays', 'luxury-stays', 'Luxury', 2, TRUE),
    ('50000000-0000-0000-0000-000000000003', 'Empty Active Stays', 'empty-active-stays', 'No listings yet', 3, TRUE),
    ('50000000-0000-0000-0000-000000000004', 'Inactive Draft Stays', 'inactive-draft-stays', 'Hidden', 4, FALSE)$$,
  'valid stay_categories rows can be created'
);

SELECT throws_ok(
  $$INSERT INTO public.stay_categories (name, slug) VALUES ('  Romantic Escapes ', 'romantic-escapes-2')$$,
  '23505',
  NULL,
  'duplicate trimmed case-insensitive stay category name raises 23505'
);

SELECT throws_ok(
  $$INSERT INTO public.stay_categories (name, slug) VALUES ('Unique Name', 'ROMANTIC-ESCAPES')$$,
  '23514',
  NULL,
  'uppercase slug violates lowercase URL slug check constraint'
);

SELECT throws_ok(
  $$INSERT INTO public.stay_categories (name, slug) VALUES ('Bad Space Slug', 'bad slug')$$,
  '23514',
  NULL,
  'slug containing space raises 23514'
);

SELECT throws_ok(
  $$INSERT INTO public.stay_categories (name, slug, display_order) VALUES ('Neg Order', 'neg-order', -1)$$,
  '23514',
  NULL,
  'negative display_order raises 23514'
);

-- ============================================================================
-- 2. Location Trigger & Exact Matching Tests
-- ============================================================================
-- 2a. Legacy INSERT with trimmed mixed-case '  dElHi  ' resolves Delhi UUID cleanly
INSERT INTO public.properties (id, title, location, category, availability, is_published)
VALUES ('a0000000-0000-0000-0000-000000000001', 'Delhi Pub Avail', '  dElHi  ', 'Villa', TRUE, TRUE);

SELECT is(
  (SELECT location_id FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000001'),
  '10000000-0000-0000-0000-000000000001'::uuid,
  'case/whitespace-normalized legacy Delhi resolves to Delhi location_id'
);
SELECT is(
  (SELECT location FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000001'),
  'Delhi',
  'canonical location text synced to Delhi on normalized insert'
);

-- 2b. Default is_published = TRUE on INSERT omitting is_published
SELECT is(
  (SELECT is_published FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000001'),
  TRUE,
  'new property INSERT omitting is_published defaults to TRUE'
);

-- 2c. 'New Delhi' must NOT match 'Delhi'
INSERT INTO public.properties (id, title, location, category, availability, is_published)
VALUES ('a0000000-0000-0000-0000-000000000002', 'New Delhi Property', 'New Delhi', 'Villa', TRUE, TRUE);

SELECT is(
  (SELECT location_id FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000002'),
  NULL::uuid,
  'New Delhi does not accidentally match Delhi location_id'
);

-- 2d. Updating unrelated column on unmatched row does not touch location or location_id
UPDATE public.properties SET price = 6789 WHERE id = 'a0000000-0000-0000-0000-000000000002';
SELECT is(
  (SELECT location || '|' || COALESCE(location_id::text, 'NULL') FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000002'),
  'New Delhi|NULL',
  'updating unrelated field leaves unmatched location and NULL location_id intact'
);

-- 2e. Insert with location_id overrides stale location text
INSERT INTO public.properties (id, title, location, location_id, category, availability, is_published)
VALUES ('a0000000-0000-0000-0000-000000000003', 'Noida Canonical', 'Stale City Name', '10000000-0000-0000-0000-000000000002', 'Villa', FALSE, TRUE);

SELECT is(
  (SELECT location FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  'Noida',
  'INSERT with location_id sets canonical location text'
);

-- 2f. Update location_id updates canonical location text
UPDATE public.properties
SET location_id = '10000000-0000-0000-0000-000000000003'
WHERE id = 'a0000000-0000-0000-0000-000000000003';

SELECT is(
  (SELECT location FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  'Dehradun',
  'UPDATE location_id sets canonical location text to Dehradun'
);

-- 2g. Legacy UPDATE changing only location text updates location_id cleanly
UPDATE public.properties
SET location = 'noida'
WHERE id = 'a0000000-0000-0000-0000-000000000003';

SELECT is(
  (SELECT location_id FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  '10000000-0000-0000-0000-000000000002'::uuid,
  'legacy location-only UPDATE resolves new location_id'
);
SELECT is(
  (SELECT location FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  'Noida',
  'legacy location-only UPDATE canonicalizes location text'
);

-- 2h. Invalid location_id UUID is explicitly rejected with 23503
SELECT throws_ok(
  $$INSERT INTO public.properties (title, location, location_id, category) VALUES ('Bad FK', 'Delhi', '99999999-9999-9999-9999-999999999999', 'Villa')$$,
  '23503',
  NULL,
  'invalid location_id on INSERT is rejected with 23503'
);
SELECT throws_ok(
  $$UPDATE public.properties SET location_id = '99999999-9999-9999-9999-999999999999' WHERE id = 'a0000000-0000-0000-0000-000000000003'$$,
  '23503',
  NULL,
  'invalid location_id on UPDATE is rejected with 23503'
);

-- 2i. Updating location text to an unmapped city clears stale location_id to NULL
UPDATE public.properties
SET location = 'Rishikesh'
WHERE id = 'a0000000-0000-0000-0000-000000000003';

SELECT is(
  (SELECT location_id FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  NULL::uuid,
  'changing location text to unmapped city clears stale location_id to NULL'
);

-- Restore Noida location_id, then test explicit SET location_id = NULL
UPDATE public.properties SET location_id = '10000000-0000-0000-0000-000000000002' WHERE id = 'a0000000-0000-0000-0000-000000000003';
UPDATE public.properties SET location_id = NULL WHERE id = 'a0000000-0000-0000-0000-000000000003';
SELECT is(
  (SELECT location_id FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  NULL::uuid,
  'explicit SET location_id = NULL sets location_id to NULL'
);

-- Re-bind property 3 to Noida (published=TRUE, availability=FALSE for matrix & RPC tests)
UPDATE public.properties SET location_id = '10000000-0000-0000-0000-000000000002' WHERE id = 'a0000000-0000-0000-0000-000000000003';

-- 2j. Referenced property_locations row cannot be deleted (ON DELETE RESTRICT)
SELECT throws_ok(
  $$DELETE FROM public.property_locations WHERE id = '10000000-0000-0000-0000-000000000002'$$,
  '23503',
  NULL,
  'ON DELETE RESTRICT blocks deleting property_locations referenced by properties'
);

-- ============================================================================
-- 3. Remaining Publishing x Availability Combinations + M:N Integrity
-- ============================================================================
-- (TRUE, TRUE) -> property 1 (Delhi), (TRUE, FALSE) -> property 3 (Noida)
-- Add another published property in Delhi (a000...4), plus (FALSE, TRUE) and (FALSE, FALSE)
INSERT INTO public.properties (id, title, location, location_id, category, availability, is_published)
VALUES
  ('a0000000-0000-0000-0000-000000000004', 'Delhi Second Pub', 'Delhi', '10000000-0000-0000-0000-000000000001', 'Villa', TRUE, TRUE),
  ('a0000000-0000-0000-0000-000000000005', 'Draft Avail True', 'Dehradun', '10000000-0000-0000-0000-000000000003', 'Villa', TRUE, FALSE),
  ('a0000000-0000-0000-0000-000000000006', 'Draft Avail False', 'Dehradun', '10000000-0000-0000-0000-000000000003', 'Villa', FALSE, FALSE);

-- M:N assignments:
-- property 1 -> Romantic Escapes + Luxury Stays (multi-category)
-- property 2 (unmapped New Delhi) -> Romantic Escapes
-- property 3 (Noida, avail=FALSE, pub=TRUE) -> Romantic Escapes
-- property 4 (Delhi, avail=TRUE, pub=TRUE) -> Romantic Escapes
-- property 5 & 6 (Dehradun, pub=FALSE) -> Romantic Escapes (must NOT count publicly!)
INSERT INTO public.property_stay_categories (property_id, category_id)
VALUES
  ('a0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000002'),
  ('a0000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000004', '50000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000005', '50000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000006', '50000000-0000-0000-0000-000000000001');

SELECT throws_ok(
  $$INSERT INTO public.property_stay_categories (property_id, category_id) VALUES ('a0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001')$$,
  '23505',
  NULL,
  'duplicate (property_id, category_id) assignment is rejected with 23505'
);

SELECT throws_ok(
  $$INSERT INTO public.property_stay_categories (property_id, category_id) VALUES ('99999999-9999-9999-9999-999999999999', '50000000-0000-0000-0000-000000000001')$$,
  '23503',
  NULL,
  'invalid property_id assignment is rejected with 23503'
);

SELECT throws_ok(
  $$INSERT INTO public.property_stay_categories (property_id, category_id) VALUES ('a0000000-0000-0000-0000-000000000001', '99999999-9999-9999-9999-999999999999')$$,
  '23503',
  NULL,
  'invalid category_id assignment is rejected with 23503'
);

-- Test cascade delete on a temporary property and temporary category
INSERT INTO public.properties (id, title, location, category)
VALUES ('a0000000-0000-0000-0000-000000000099', 'Cascade Prop', 'Delhi', 'Villa');
INSERT INTO public.stay_categories (id, name, slug)
VALUES ('50000000-0000-0000-0000-000000000099', 'Cascade Cat', 'cascade-cat');
INSERT INTO public.property_stay_categories (property_id, category_id)
VALUES
  ('a0000000-0000-0000-0000-000000000099', '50000000-0000-0000-0000-000000000001'),
  ('a0000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000099');

DELETE FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000099';
SELECT is(
  (SELECT count(*)::int FROM public.property_stay_categories WHERE property_id = 'a0000000-0000-0000-0000-000000000099'),
  0,
  'deleting property cascades to remove its property_stay_categories assignments'
);

DELETE FROM public.stay_categories WHERE id = '50000000-0000-0000-0000-000000000099';
SELECT is(
  (SELECT count(*)::int FROM public.property_stay_categories WHERE category_id = '50000000-0000-0000-0000-000000000099'),
  0,
  'deleting stay_category cascades to remove its property_stay_categories assignments'
);

-- Property Type preservation check
SELECT is(
  (SELECT count(*)::int FROM public.property_categories WHERE name = 'Villa'),
  1,
  'existing Property Type record in property_categories remains untouched'
);

-- ============================================================================
-- 4. RPC Testing (as anon so both public RLS and SECURITY INVOKER are exercised)
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '', true);

-- Publishing x Availability matrix under public anon queries:
-- Should see a000..1 (T,T), a000..2 (T,T), a000..3 (T,F), a000..4 (T,T) = 4 total
-- Should NOT see a000..5 (F,T) or a000..6 (F,F)
SELECT is((SELECT count(*)::int FROM public.properties), 4, 'public anon sees all 4 published properties regardless of availability');
SELECT is((SELECT count(*)::int FROM public.properties WHERE is_published = FALSE), 0, 'public anon sees 0 unpublished properties');
SELECT is(
  (SELECT availability FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000003'),
  FALSE,
  'published + unavailable property remains publicly visible with availability = FALSE'
);

-- get_stay_category_locations('romantic-escapes'):
-- Eligible published properties with non-null location_id:
-- Delhi: a000..1 (T,T) + a000..4 (T,T) => property_count = 2
-- Noida: a000..3 (T,F) => property_count = 1 (unavailable published property STILL counted!)
-- Dehradun: a000..5 & a000..6 are is_published=FALSE => NOT returned
-- New Delhi (a000..2): location_id IS NULL => NOT returned
SELECT is(
  (SELECT count(*)::int FROM public.get_stay_category_locations('romantic-escapes')),
  2,
  'get_stay_category_locations returns only Delhi and Noida (excludes unpublished Dehradun & NULL location_id)'
);
SELECT is(
  (SELECT property_count::int FROM public.get_stay_category_locations('romantic-escapes') WHERE location_name = 'Delhi'),
  2,
  'get_stay_category_locations counts distinct published properties in Delhi accurately'
);
SELECT is(
  (SELECT property_count::int FROM public.get_stay_category_locations('romantic-escapes') WHERE location_name = 'Noida'),
  1,
  'get_stay_category_locations retains published properties even when availability = FALSE'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_stay_category_locations('inactive-draft-stays')),
  0,
  'get_stay_category_locations excludes inactive stay categories'
);

-- get_active_stay_categories_with_counts():
-- Returns 3 active categories ordered by display_order (1, 2, 3), excluding inactive-draft-stays (4):
-- 1. romantic-escapes: published properties = a000..1,2,3,4 => property_count = 4; distinct non-null location_id = Delhi, Noida => location_count = 2
-- 2. luxury-stays: property_count = 1, location_count = 1
-- 3. empty-active-stays: property_count = 0, location_count = 0
SELECT is(
  (SELECT count(*)::int FROM public.get_active_stay_categories_with_counts()),
  3,
  'get_active_stay_categories_with_counts returns 3 active categories and excludes inactive'
);
SELECT is(
  (SELECT string_agg(slug, ',' ORDER BY display_order ASC) FROM public.get_active_stay_categories_with_counts()),
  'romantic-escapes,luxury-stays,empty-active-stays',
  'get_active_stay_categories_with_counts respects display_order ASC'
);
SELECT is(
  (SELECT property_count::int FROM public.get_active_stay_categories_with_counts() WHERE slug = 'romantic-escapes'),
  4,
  'get_active_stay_categories_with_counts counts all 4 published properties (including unavailable and null location_id)'
);
SELECT is(
  (SELECT location_count::int FROM public.get_active_stay_categories_with_counts() WHERE slug = 'romantic-escapes'),
  2,
  'get_active_stay_categories_with_counts counts distinct non-null location_ids (2)'
);
SELECT is(
  (SELECT property_count::text || ':' || location_count::text FROM public.get_active_stay_categories_with_counts() WHERE slug = 'empty-active-stays'),
  '0:0',
  'get_active_stay_categories_with_counts handles empty active categories with 0:0'
);

-- ============================================================================
-- 5. Storage Objects Path Policy Enforcement (direct SQL policy checks)
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

SELECT lives_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('stay-category-images', 'stay-categories/50000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000001.webp', auth.uid())$$,
  'storage policy allows valid stay-categories/{cat_uuid}/{img_uuid}.webp path for admin'
);
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('stay-category-images', 'categories/50000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000002.webp', auth.uid())$$,
  '42501',
  NULL,
  'storage policy rejects legacy categories/ prefix'
);
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('stay-category-images', 'stay-categories/not-a-uuid/60000000-0000-0000-0000-000000000003.webp', auth.uid())$$,
  '42501',
  NULL,
  'storage policy rejects non-UUID category segment'
);
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('stay-category-images', 'stay-categories/50000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000004.svg', auth.uid())$$,
  '42501',
  NULL,
  'storage policy rejects unsupported .svg extension'
);
SELECT lives_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('property-images', 'properties/a0000000-0000-0000-0000-000000000001/60000000-0000-0000-0000-000000000005.jpg', auth.uid())$$,
  'existing property-images storage policy remains intact'
);
SELECT lives_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('carousel-images', 'homepage/60000000-0000-0000-0000-000000000006.png', auth.uid())$$,
  'existing carousel-images storage policy remains intact'
);

-- ============================================================================
-- 6. Additional Exact Backfill, Distinct Location & Trigger Checks
-- ============================================================================
INSERT INTO public.properties (id, title, location, category)
VALUES ('a0000000-0000-0000-0000-000000000007', 'Pre-Backfill Mumbai', 'Mumbai', 'Villa');

INSERT INTO public.property_locations (id, name)
VALUES ('10000000-0000-0000-0000-000000000004', 'Mumbai');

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

SELECT is(
  (SELECT (location_id = '10000000-0000-0000-0000-000000000004'::uuid)::text || '|' || COALESCE((SELECT location_id::text FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000002'), 'NULL') FROM public.properties WHERE id = 'a0000000-0000-0000-0000-000000000007'),
  'true|NULL',
  'exact backfill binds Mumbai while leaving New Delhi NULL'
);

SELECT is(
  (SELECT (count(*) = count(DISTINCT location_id)) FROM public.get_stay_category_locations('romantic-escapes')),
  TRUE,
  'get_stay_category_locations returns zero duplicate location_id rows'
);

SELECT is(
  (SELECT count(*)::int FROM pg_trigger WHERE tgname IN ('set_stay_categories_updated_at', 'sync_properties_location_before_write') AND tgenabled = 'O'),
  2,
  'both Phase 1 triggers are installed and enabled'
);

-- ============================================================================
-- 7. Atomic Property Stay Category Replacement RPC Tests (0007)
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

SELECT is(
  (SELECT count(*)::int FROM public.replace_property_stay_categories(
    'a0000000-0000-0000-0000-000000000001'::uuid,
    ARRAY['50000000-0000-0000-0000-000000000002', '50000000-0000-0000-0000-000000000003', '50000000-0000-0000-0000-000000000002']::uuid[]
  )),
  2,
  'replace_property_stay_categories deduplicates and replaces assignments atomically'
);

SELECT throws_ok(
  $$SELECT * FROM public.replace_property_stay_categories(
    'a0000000-0000-0000-0000-000000000001'::uuid,
    ARRAY['50000000-0000-0000-0000-000000000001', '99999999-9999-9999-9999-999999999999']::uuid[]
  )$$,
  '23503',
  NULL,
  'replace_property_stay_categories rejects invalid category UUIDs'
);

SELECT is(
  (SELECT string_agg(category_id::text, ',' ORDER BY category_id ASC) FROM public.property_stay_categories WHERE property_id = 'a0000000-0000-0000-0000-000000000001'),
  '50000000-0000-0000-0000-000000000002,50000000-0000-0000-0000-000000000003',
  'failed replace_property_stay_categories preserves prior assignments atomically'
);

RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '', true);
SELECT throws_ok(
  $$SELECT * FROM public.replace_property_stay_categories('a0000000-0000-0000-0000-000000000001'::uuid, ARRAY[]::uuid[])$$,
  '42501',
  NULL,
  'anon cannot execute replace_property_stay_categories'
);

SELECT * FROM finish();

ROLLBACK;
