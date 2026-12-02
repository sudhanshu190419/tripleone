-- Stayfinder (TripleOne) — Phase 1: Structured Address & Coordinates Tests (pgTAP)
-- Tests migration 0008 inside a rolled-back transaction so zero test fixtures persist.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(20);

-- ============================================================================
-- Fixture Setup (as superuser, simulating pre-existing + new properties)
-- ============================================================================
INSERT INTO auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('22222222-2222-2222-2222-222222222222', 'addr-admin@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
  ('33333333-3333-3333-3333-333333333333', 'addr-user@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW());

INSERT INTO public.profiles (id, email, role)
VALUES
  ('22222222-2222-2222-2222-222222222222', 'addr-admin@example.com', 'admin'),
  ('33333333-3333-3333-3333-333333333333', 'addr-user@example.com', 'user');

INSERT INTO public.property_locations (id, name)
VALUES
  ('10000000-0000-0000-0000-000000000010', 'Delhi'),
  ('10000000-0000-0000-0000-000000000011', 'Noida')
ON CONFLICT (id) DO NOTHING;

-- Simulate legacy row created without structured fields
INSERT INTO public.properties (id, title, location, location_id, category, price, address, is_published)
VALUES (
  'b0000000-0000-0000-0000-000000000001',
  'Legacy Villa',
  'Delhi',
  '10000000-0000-0000-0000-000000000010',
  'Villa',
  4500,
  'C 319 street no 11',
  TRUE
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

-- 1. Verify legacy address & destination fields preserved + new defaults populated
SELECT is(
  (SELECT address FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000001'),
  'C 319 street no 11',
  'legacy free-text address remains intact'
);

SELECT is(
  (SELECT address_line_1 || '|' || locality || '|' || city || '|' || state || '|' || postal_code || '|' || country
   FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000001'),
  '|||||India',
  'new structured address fields receive expected defaults on existing rows'
);

SELECT ok(
  (SELECT latitude IS NULL AND longitude IS NULL FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000001'),
  'existing rows default latitude and longitude to NULL'
);

-- 2. Structured address + coordinates + distinct municipal city vs destination location
SELECT lives_ok(
  $$INSERT INTO public.properties (
      id, title, location_id, location, category, price,
      address, address_line_1, address_line_2, landmark, locality, city, state, postal_code, country,
      latitude, longitude, is_published
    ) VALUES (
      'b0000000-0000-0000-0000-000000000002',
      'Sector 44 Residence',
      '10000000-0000-0000-0000-000000000010',
      'Delhi',
      'Villa',
      6500,
      '',
      'Plot 12, Block B',
      'Floor 2',
      'Near Botanical Garden Metro',
      'Sector 44',
      'Noida',
      'Uttar Pradesh',
      '201301',
      'India',
      28.5562,
      77.3410,
      TRUE
    )$$,
  'structured address and valid coordinates insert cleanly'
);

SELECT is(
  (SELECT location || ' / ' || city || ' / ' || COALESCE(latitude::text, '') || ',' || COALESCE(longitude::text, '')
   FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000002'),
  'Delhi / Noida / 28.5562,77.341',
  'destination location remains independent of municipal city and coordinates persist'
);

-- 3. Boundary coordinate values (-90/-180 and 90/180)
SELECT lives_ok(
  $$INSERT INTO public.properties (id, title, location, category, latitude, longitude, is_published)
    VALUES ('b0000000-0000-0000-0000-000000000003', 'South Pole Bound', 'Delhi', 'Villa', -90, -180, FALSE)$$,
  'minimum valid bounds (-90, -180) succeed'
);

SELECT lives_ok(
  $$UPDATE public.properties SET latitude = 90, longitude = 180 WHERE id = 'b0000000-0000-0000-0000-000000000003'$$,
  'maximum valid bounds (90, 180) succeed'
);

-- 4. Reject invalid latitude / longitude / NaN
SELECT throws_ok(
  $$UPDATE public.properties SET latitude = -90.0001, longitude = 77.2 WHERE id = 'b0000000-0000-0000-0000-000000000002'$$,
  '23514',
  NULL,
  'latitude below -90 is rejected'
);

SELECT throws_ok(
  $$UPDATE public.properties SET latitude = 90.0001, longitude = 77.2 WHERE id = 'b0000000-0000-0000-0000-000000000002'$$,
  '23514',
  NULL,
  'latitude above 90 is rejected'
);

SELECT throws_ok(
  $$UPDATE public.properties SET latitude = 'NaN'::double precision, longitude = 77.2 WHERE id = 'b0000000-0000-0000-0000-000000000002'$$,
  '23514',
  NULL,
  'NaN latitude is rejected'
);

SELECT throws_ok(
  $$UPDATE public.properties SET latitude = 28.6, longitude = -180.0001 WHERE id = 'b0000000-0000-0000-0000-000000000002'$$,
  '23514',
  NULL,
  'longitude below -180 is rejected'
);

SELECT throws_ok(
  $$UPDATE public.properties SET latitude = 28.6, longitude = 180.0001 WHERE id = 'b0000000-0000-0000-0000-000000000002'$$,
  '23514',
  NULL,
  'longitude above 180 is rejected'
);

-- 5. Reject half-populated coordinate pairs
SELECT throws_ok(
  $$INSERT INTO public.properties (title, location, category, latitude, longitude)
    VALUES ('Lat Only', 'Delhi', 'Villa', 28.6, NULL)$$,
  '23514',
  NULL,
  'latitude set with NULL longitude is rejected'
);

SELECT throws_ok(
  $$INSERT INTO public.properties (title, location, category, latitude, longitude)
    VALUES ('Lng Only', 'Delhi', 'Villa', NULL, 77.2)$$,
  '23514',
  NULL,
  'NULL latitude with longitude set is rejected'
);

-- 6. Explicit coordinate clear preserves structured address & destination trigger keeps location intact
SELECT lives_ok(
  $$UPDATE public.properties SET latitude = NULL, longitude = NULL, price = 7200
    WHERE id = 'b0000000-0000-0000-0000-000000000002'$$,
  'clearing both coordinates simultaneously succeeds'
);

SELECT is(
  (SELECT address_line_1 || '|' || locality || '|' || city || '|' || postal_code
   FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000002'),
  'Plot 12, Block B|Sector 44|Noida|201301',
  'clearing coordinates preserves all structured address fields'
);

-- 7. Location synchronization trigger still works without affecting `city`
UPDATE public.properties
SET location_id = '10000000-0000-0000-0000-000000000011'
WHERE id = 'b0000000-0000-0000-0000-000000000002';

SELECT is(
  (SELECT location FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000002'),
  'Noida',
  'sync_property_location updates canonical destination location on location_id change'
);

-- 8. Security / RLS checks: anon reads published only; non-admin cannot write
RESET ROLE;
SET LOCAL ROLE anon;

SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE id IN ('b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002', 'b0000000-0000-0000-0000-000000000003')),
  2,
  'anon can read structured address columns for published rows only (draft hidden)'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"33333333-3333-3333-3333-333333333333","role":"authenticated"}', true);

SELECT throws_ok(
  $$INSERT INTO public.properties (title, location, category, address_line_1) VALUES ('Hijack', 'Delhi', 'Villa', 'Hijacked')$$,
  '42501',
  NULL,
  'non-admin authenticated user cannot insert structured address rows'
);

UPDATE public.properties
SET address_line_1 = 'Hijacked'
WHERE id = 'b0000000-0000-0000-0000-000000000002';

SELECT is(
  (SELECT address_line_1 FROM public.properties WHERE id = 'b0000000-0000-0000-0000-000000000002'),
  'Plot 12, Block B',
  'non-admin authenticated update cannot modify existing structured address fields'
);

SELECT * FROM finish();
ROLLBACK;
