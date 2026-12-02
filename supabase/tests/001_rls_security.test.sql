-- Stayfinder (Haven / TripleOne) — RLS & Privilege Security Test Suite (pgTAP)
-- Runs inside a rolled-back transaction so zero fixture data or admin users persist.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(57);

-- ============================================================================
-- Fixture Setup (as superuser, rolled back at end of test)
-- ============================================================================
INSERT INTO auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'user-test@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
  ('22222222-2222-2222-2222-222222222222', 'admin-test@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW());

INSERT INTO public.profiles (id, email, role)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'user-test@example.com', 'user'),
  ('22222222-2222-2222-2222-222222222222', 'admin-test@example.com', 'admin');

INSERT INTO public.property_locations (id, name)
VALUES ('aaaaaaaa-1111-1111-1111-aaaaaaaaaaa1', 'Security Audit City');

INSERT INTO public.property_categories (id, name)
VALUES ('bbbbbbbb-1111-1111-1111-bbbbbbbbbbb1', 'Security Audit Category');

INSERT INTO public.properties (id, title, location, category, price, rating, reviews, availability, is_published)
VALUES
  ('33333333-3333-3333-3333-333333333333', 'Security Audit Villa', 'Security Audit City', 'Security Audit Category', 5000, 4.9, 12, TRUE, TRUE),
  ('33333333-3333-3333-3333-333333333334', 'Unpublished Draft Villa', 'Security Audit City', 'Security Audit Category', 9000, 4.7, 3, TRUE, FALSE);

INSERT INTO public.carousel_images (src, alt, sort_order)
VALUES ('https://example.com/demo/sample.jpg', 'Audit image', 1);

INSERT INTO public.property_unavailable_dates (property_id, blocked_date, reason, guest_name, guest_phone, status)
VALUES
  ('33333333-3333-3333-3333-333333333333', CURRENT_DATE + 10, 'Booked', 'Private Guest Name', '9876543210', 'Confirmed'),
  ('33333333-3333-3333-3333-333333333334', CURRENT_DATE + 10, 'Draft Block', 'Hidden Draft Guest', '9999999999', 'Pending');

INSERT INTO public.stay_categories (id, name, slug, description, cover_image_url, display_order, is_active)
VALUES
  ('55555555-5555-5555-5555-555555555551', 'Romantic Escapes', 'romantic-escapes', 'Active mood', '', 1, TRUE),
  ('55555555-5555-5555-5555-555555555552', 'Hidden Mood', 'hidden-mood', 'Inactive mood', '', 2, FALSE);

INSERT INTO public.property_stay_categories (property_id, category_id)
VALUES
  ('33333333-3333-3333-3333-333333333333', '55555555-5555-5555-5555-555555555551'),
  ('33333333-3333-3333-3333-333333333333', '55555555-5555-5555-5555-555555555552'),
  ('33333333-3333-3333-3333-333333333334', '55555555-5555-5555-5555-555555555551');

-- Policy check: no broad USING (true) permissive policy remains on public.properties
SELECT is(
  (
    SELECT count(*)::int
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'properties'
      AND cmd = 'SELECT'
      AND btrim(COALESCE(qual, '')) = 'true'
  ),
  0,
  'old broad properties_public_select USING (true) policy is absent'
);

-- ============================================================================
-- 1. ANONYMOUS USER TESTS
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '', true);

SELECT is((SELECT count(*)::int FROM public.properties), 1, 'anon can read only published properties');
SELECT is(
  (SELECT count(*)::int FROM public.properties WHERE id = '33333333-3333-3333-3333-333333333334'),
  0,
  'anon cannot read unpublished properties'
);
SELECT is((SELECT count(*)::int FROM public.property_locations), 1, 'anon can read property_locations');
SELECT is((SELECT count(*)::int FROM public.property_categories), 1, 'anon can read property_categories');
SELECT is((SELECT count(*)::int FROM public.carousel_images), 1, 'anon can read carousel_images');
SELECT is((SELECT count(*)::int FROM public.stay_categories), 1, 'anon can read only active stay_categories');
SELECT is(
  (SELECT count(*)::int FROM public.stay_categories WHERE is_active = FALSE),
  0,
  'anon cannot read inactive stay_categories'
);
SELECT is(
  (SELECT count(*)::int FROM public.property_stay_categories),
  1,
  'anon sees only category links where both stay category is active and property is published'
);

SELECT throws_ok(
  $$INSERT INTO public.properties (title, location, category) VALUES ('Hack', 'Goa', 'Villa')$$,
  '42501',
  NULL,
  'anon cannot insert properties'
);
SELECT throws_ok(
  $$UPDATE public.properties SET price = 1 WHERE id = '33333333-3333-3333-3333-333333333333'$$,
  '42501',
  NULL,
  'anon cannot update properties'
);
SELECT throws_ok(
  $$DELETE FROM public.properties WHERE id = '33333333-3333-3333-3333-333333333333'$$,
  '42501',
  NULL,
  'anon cannot delete properties'
);
SELECT throws_ok(
  $$INSERT INTO public.stay_categories (name, slug) VALUES ('Hack Stay', 'hack-stay')$$,
  '42501',
  NULL,
  'anon cannot insert stay_categories'
);
SELECT throws_ok(
  $$UPDATE public.stay_categories SET is_active = FALSE WHERE id = '55555555-5555-5555-5555-555555555551'$$,
  '42501',
  NULL,
  'anon cannot update stay_categories'
);
SELECT throws_ok(
  $$DELETE FROM public.stay_categories WHERE id = '55555555-5555-5555-5555-555555555551'$$,
  '42501',
  NULL,
  'anon cannot delete stay_categories'
);
SELECT throws_ok(
  $$INSERT INTO public.property_stay_categories (property_id, category_id) VALUES ('33333333-3333-3333-3333-333333333333', '55555555-5555-5555-5555-555555555551')$$,
  '42501',
  NULL,
  'anon cannot insert property_stay_categories'
);
SELECT throws_ok(
  $$SELECT * FROM public.profiles$$,
  '42501',
  NULL,
  'anon cannot access profiles'
);
SELECT throws_ok(
  $$SELECT * FROM public.property_unavailable_dates$$,
  '42501',
  NULL,
  'anon cannot directly access property_unavailable_dates'
);
SELECT throws_ok(
  $$SELECT * FROM public.public_property_blocked_dates$$,
  '42501',
  NULL,
  'anon cannot access admin-only view directly'
);
SELECT throws_ok(
  $$SELECT public.is_admin()$$,
  '42501',
  NULL,
  'anon cannot execute is_admin()'
);
SELECT throws_ok(
  $$SELECT * FROM public.get_public_property_blocked_dates()$$,
  '22023',
  NULL,
  'anon cannot bulk-dump blocked dates without property_id or bounded date range'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_public_property_blocked_dates('33333333-3333-3333-3333-333333333333'::uuid, NULL, NULL)),
  1,
  'anon can retrieve public blocked dates for a published property via RPC'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_public_property_blocked_dates('33333333-3333-3333-3333-333333333334'::uuid, NULL, NULL)),
  0,
  'anon cannot retrieve blocked dates for an unpublished property via RPC'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_stay_category_locations('romantic-escapes')),
  1,
  'anon can call get_stay_category_locations RPC'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_active_stay_categories_with_counts()),
  1,
  'anon can call get_active_stay_categories_with_counts RPC'
);

-- ============================================================================
-- 2. AUTHENTICATED NON-ADMIN USER TESTS
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);

SELECT is(public.is_admin(), false, 'non-admin is_admin() returns false');
SELECT is((SELECT count(*)::int FROM public.properties), 1, 'authenticated non-admin sees only published properties');
SELECT is((SELECT count(*)::int FROM public.stay_categories), 1, 'authenticated non-admin sees only active stay_categories');
SELECT is((SELECT count(*)::int FROM public.property_stay_categories), 1, 'authenticated non-admin sees only active/published links');

SELECT throws_ok(
  $$INSERT INTO public.properties (title, location, category) VALUES ('Hack', 'Goa', 'Villa')$$,
  '42501',
  NULL,
  'authenticated non-admin cannot insert properties'
);
WITH updated_props AS (
  UPDATE public.properties SET price = 1 WHERE id = '33333333-3333-3333-3333-333333333333' RETURNING id
)
SELECT is(
  (SELECT count(*)::int FROM updated_props),
  0,
  'authenticated non-admin updates zero properties due to RLS USING check'
);
WITH deleted_props AS (
  DELETE FROM public.properties WHERE id = '33333333-3333-3333-3333-333333333333' RETURNING id
)
SELECT is(
  (SELECT count(*)::int FROM deleted_props),
  0,
  'authenticated non-admin deletes zero properties due to RLS USING check'
);
SELECT throws_ok(
  $$INSERT INTO public.stay_categories (name, slug) VALUES ('NonAdmin Stay', 'nonadmin-stay')$$,
  '42501',
  NULL,
  'authenticated non-admin cannot insert stay_categories'
);
WITH updated_cats AS (
  UPDATE public.stay_categories SET name = 'Tampered' RETURNING id
)
SELECT is(
  (SELECT count(*)::int FROM updated_cats),
  0,
  'authenticated non-admin updates zero stay_categories'
);
WITH deleted_cats AS (
  DELETE FROM public.stay_categories RETURNING id
)
SELECT is(
  (SELECT count(*)::int FROM deleted_cats),
  0,
  'authenticated non-admin deletes zero stay_categories'
);
SELECT throws_ok(
  $$INSERT INTO public.property_stay_categories (property_id, category_id) VALUES ('33333333-3333-3333-3333-333333333333', '55555555-5555-5555-5555-555555555552')$$,
  '42501',
  NULL,
  'authenticated non-admin cannot insert property_stay_categories'
);
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name, owner) VALUES ('stay-category-images', 'stay-categories/55555555-5555-5555-5555-555555555551/66666666-6666-6666-6666-666666666661.webp', auth.uid())$$,
  '42501',
  NULL,
  'authenticated non-admin cannot insert stay-category-images storage objects'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_public_property_blocked_dates('33333333-3333-3333-3333-333333333334'::uuid, NULL, NULL)),
  0,
  'authenticated non-admin cannot view blocked dates for unpublished properties via RPC'
);
SELECT is(
  (SELECT count(*)::int FROM public.property_unavailable_dates),
  0,
  'authenticated non-admin sees zero rows in property_unavailable_dates'
);
SELECT throws_ok(
  $$INSERT INTO public.property_unavailable_dates (property_id, blocked_date) VALUES ('33333333-3333-3333-3333-333333333333', DATE '2026-12-26')$$,
  '42501',
  NULL,
  'authenticated non-admin cannot insert private availability'
);
SELECT is(
  (SELECT count(*)::int FROM public.profiles),
  1,
  'authenticated non-admin can read only own profile'
);
SELECT throws_ok(
  $$UPDATE public.profiles SET role = 'admin' WHERE id = '11111111-1111-1111-1111-111111111111'$$,
  '42501',
  NULL,
  'authenticated non-admin cannot escalate role in profiles'
);

-- ============================================================================
-- 3. AUTHENTICATED ADMINISTRATOR TESTS
-- ============================================================================
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);

SELECT is(public.is_admin(), true, 'admin is_admin() returns true');

SELECT is(
  (SELECT count(*)::int FROM public.stay_categories),
  2,
  'admin can read both active and inactive stay_categories'
);
SELECT lives_ok(
  $$INSERT INTO public.stay_categories (id, name, slug, display_order, is_active) VALUES ('55555555-5555-5555-5555-555555555553', 'Scenic Stays', 'scenic-stays', 3, TRUE)$$,
  'admin can insert stay_categories'
);
SELECT lives_ok(
  $$UPDATE public.stay_categories SET description = 'Updated scenic stays' WHERE id = '55555555-5555-5555-5555-555555555553'$$,
  'admin can update stay_categories'
);
SELECT lives_ok(
  $$INSERT INTO public.property_stay_categories (property_id, category_id) VALUES ('33333333-3333-3333-3333-333333333333', '55555555-5555-5555-5555-555555555553')$$,
  'admin can assign multiple stay_categories to a property'
);
SELECT lives_ok(
  $$DELETE FROM public.stay_categories WHERE id = '55555555-5555-5555-5555-555555555553'$$,
  'admin can delete stay_categories'
);
SELECT lives_ok(
  $$UPDATE public.properties SET price = 9500 WHERE id = '33333333-3333-3333-3333-333333333334'$$,
  'admin can edit unpublished properties'
);
SELECT lives_ok(
  $$INSERT INTO public.properties (id, title, location, category, is_published) VALUES ('44444444-4444-4444-4444-444444444444', 'Admin Created', 'Delhi', 'Villa', TRUE)$$,
  'admin can insert properties'
);
SELECT lives_ok(
  $$UPDATE public.properties SET price = 7500 WHERE id = '44444444-4444-4444-4444-444444444444'$$,
  'admin can update properties'
);
SELECT lives_ok(
  $$DELETE FROM public.properties WHERE id = '44444444-4444-4444-4444-444444444444'$$,
  'admin can delete properties'
);
SELECT lives_ok(
  $$INSERT INTO public.property_locations (name) VALUES ('Admin Test City')$$,
  'admin can manage property_locations'
);
SELECT lives_ok(
  $$INSERT INTO public.property_categories (name) VALUES ('Admin Test Property Type')$$,
  'admin can manage property_categories (Property Types preserved)'
);
SELECT lives_ok(
  $$INSERT INTO public.carousel_images (src, alt, sort_order) VALUES ('https://example.com/demo/sample2.jpg', 'Admin slide', 2)$$,
  'admin can manage carousel_images'
);
SELECT is(
  (SELECT guest_name FROM public.property_unavailable_dates WHERE property_id = '33333333-3333-3333-3333-333333333333' AND blocked_date = CURRENT_DATE + 10),
  'Private Guest Name',
  'admin can read private availability guest details'
);
SELECT is(
  (SELECT count(*)::int FROM public.get_public_property_blocked_dates('33333333-3333-3333-3333-333333333334'::uuid, NULL, NULL)),
  1,
  'admin retains visibility of draft blocked dates via availability RPC'
);

SELECT * FROM finish();

ROLLBACK;
