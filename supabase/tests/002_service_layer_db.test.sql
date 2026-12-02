-- Stayfinder (Haven / TripleOne) — Phase 5 Database & Service-Layer Contract Tests (pgTAP)
-- Runs inside a rolled-back transaction so zero fixture rows persist.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(10);

-- Fixture admin profile
INSERT INTO auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES ('22222222-2222-2222-2222-222222222222', 'svc-admin@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW());

INSERT INTO public.profiles (id, email, role)
VALUES ('22222222-2222-2222-2222-222222222222', 'svc-admin@example.com', 'admin');

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

-- 1. Case-insensitive taxonomy uniqueness
INSERT INTO public.property_locations (name) VALUES ('New Delhi');
SELECT throws_ok(
  $$INSERT INTO public.property_locations (name) VALUES ('new delhi')$$,
  '23505',
  NULL,
  'duplicate case-insensitive location raises 23505'
);

INSERT INTO public.property_categories (name) VALUES ('Luxury Villa');
SELECT throws_ok(
  $$INSERT INTO public.property_categories (name) VALUES ('luxury villa')$$,
  '23505',
  NULL,
  'duplicate case-insensitive category raises 23505'
);

-- 2. Property CRUD + Filtering + Sorting + Pagination
INSERT INTO public.properties (id, title, location, category, price, rating, availability)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1', 'Budget Room', 'Goa', 'Studio', 1500, 4.2, true),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', 'Mid Villa', 'Goa', 'Villa', 4500, 4.8, true),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa3', 'Premium Estate', 'Delhi', 'Villa', 12000, 4.95, false);

SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE location ILIKE '%goa%' AND price BETWEEN 2000 AND 5000),
  1,
  'location + budget SQL filtering matches Mid Villa'
);

SELECT is(
  (SELECT title FROM public.properties ORDER BY rating DESC LIMIT 1 OFFSET 0),
  'Premium Estate',
  'sorting by rating DESC returns highest-rated property first'
);

SELECT is(
  (SELECT title FROM public.properties ORDER BY price ASC LIMIT 1 OFFSET 1),
  'Mid Villa',
  'pagination offset/limit ordered by price ASC works'
);

-- 3. Duplicate blocked date constraint
INSERT INTO public.property_unavailable_dates (property_id, blocked_date, reason, guest_name, guest_phone, status)
VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', CURRENT_DATE + 5, 'Booked', 'Rahul', '9876543210', 'Confirmed');

SELECT throws_ok(
  $$INSERT INTO public.property_unavailable_dates (property_id, blocked_date) VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2', CURRENT_DATE + 5)$$,
  '23505',
  NULL,
  'duplicate (property_id, blocked_date) raises 23505'
);

-- 4. Public availability RPC returns blocked property for that date without PII
SELECT is(
  (SELECT count(*)::int FROM public.get_public_property_blocked_dates(NULL, CURRENT_DATE + 5, CURRENT_DATE + 5)),
  1,
  'public availability RPC returns blocked property for bounded date'
);

-- 5. Carousel ordering
INSERT INTO public.carousel_images (src, alt, sort_order)
VALUES
  ('https://example.com/demo/c1.jpg', 'First', 1),
  ('https://example.com/demo/c2.jpg', 'Second', 2);

SELECT is(
  (SELECT alt FROM public.carousel_images ORDER BY sort_order ASC, created_at ASC LIMIT 1),
  'First',
  'carousel admin ordering respects sort_order ASC'
);

-- 6. Dashboard aggregate counts
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE availability = true),
  2,
  'available properties count equals 2'
);
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE availability = false),
  1,
  'booked/unavailable properties count equals 1'
);

SELECT * FROM finish();

ROLLBACK;
