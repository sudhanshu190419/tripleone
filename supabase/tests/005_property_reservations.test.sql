-- Stayfinder (TripleOne) — Manual Reservations Phase 1 Tests (pgTAP)
-- Tests migration 0009 (schema, constraints, indexes, overlap exclusion,
-- status transitions, legacy compatibility, public range RPC, and RLS/PII).
-- Runs inside a rolled-back transaction so zero test fixtures persist.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(70);

-- ============================================================================
-- Fixture Setup (superuser; rolled back at end of test)
-- ============================================================================
INSERT INTO auth.users (id, email, aud, role, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'res-user@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW()),
  ('22222222-2222-2222-2222-222222222222', 'res-admin@example.com', 'authenticated', 'authenticated', '{}'::jsonb, '{}'::jsonb, NOW(), NOW());

INSERT INTO public.profiles (id, email, role)
VALUES
  ('11111111-1111-1111-1111-111111111111', 'res-user@example.com', 'user'),
  ('22222222-2222-2222-2222-222222222222', 'res-admin@example.com', 'admin');

INSERT INTO public.properties (id, title, location, category, price, availability, is_published)
VALUES
  ('90000000-0000-0000-0000-000000000001', 'Reservation Villa One', 'Delhi', 'Villa', 6000, TRUE, TRUE),
  ('90000000-0000-0000-0000-000000000002', 'Reservation Villa Two', 'Goa', 'Villa', 7500, TRUE, TRUE),
  ('90000000-0000-0000-0000-000000000003', 'Legacy Blocked Cottage', 'Rishikesh', 'Cottage', 4000, TRUE, TRUE),
  ('90000000-0000-0000-0000-000000000004', 'Unpublished Draft Stay', 'Dehradun', 'Villa', 9000, TRUE, FALSE);

-- Seed pre-existing legacy blocked date BEFORE testing RPC (must remain intact)
INSERT INTO public.property_unavailable_dates (property_id, blocked_date, reason, guest_name, guest_phone, status)
VALUES (
  '90000000-0000-0000-0000-000000000003',
  CURRENT_DATE + 20,
  'Booked',
  'Legacy Guest',
  '9811111111',
  'Confirmed'
);

-- ============================================================================
-- 1. Schema, Columns, Types, Constraints & Indexes (13 assertions)
-- ============================================================================
SELECT has_table('public', 'property_reservations', 'property_reservations table exists');

SELECT columns_are(
  'public',
  'property_reservations',
  ARRAY[
    'id',
    'property_id',
    'source',
    'status',
    'check_in_at',
    'check_out_at',
    'timezone',
    'guest_name',
    'guest_phone',
    'guest_email',
    'reason',
    'notes',
    'created_by',
    'updated_by',
    'created_at',
    'updated_at'
  ],
  'property_reservations has all expected columns'
);

SELECT col_type_is('public', 'property_reservations', 'check_in_at', 'timestamp with time zone', 'check_in_at is TIMESTAMPTZ');
SELECT col_type_is('public', 'property_reservations', 'check_out_at', 'timestamp with time zone', 'check_out_at is TIMESTAMPTZ');
SELECT col_default_is('public', 'property_reservations', 'timezone', 'Asia/Kolkata', 'timezone defaults to Asia/Kolkata');
SELECT col_default_is('public', 'property_reservations', 'status', 'Confirmed', 'status defaults to Confirmed');

SELECT is(
  (
    SELECT count(*)::int
    FROM pg_catalog.pg_constraint AS c
    JOIN pg_catalog.pg_class AS t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace AS n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'property_reservations'
      AND c.conname IN (
        'property_reservations_source_check',
        'property_reservations_status_check',
        'property_reservations_timezone_nonempty_check',
        'property_reservations_check_out_after_check_in',
        'property_reservations_manual_booking_guest_name_check',
        'property_reservations_no_active_overlap'
      )
  ),
  6,
  'all 6 table integrity & exclusion constraints exist on property_reservations'
);

SELECT has_index('public', 'property_reservations', 'property_reservations_no_active_overlap', 'GiST exclusion index exists');
SELECT has_index('public', 'property_reservations', 'property_reservations_property_check_in_idx', 'property + check_in_at index exists');
SELECT has_index('public', 'property_reservations', 'property_reservations_status_idx', 'status index exists');
SELECT has_index('public', 'property_reservations', 'property_reservations_source_idx', 'source index exists');
SELECT has_index('public', 'property_reservations', 'property_reservations_check_in_out_idx', 'check_in_at + check_out_at index exists');

SELECT is(
  pg_catalog.pg_get_function_result('public.get_unavailable_property_ids(date, date)'::regprocedure),
  'TABLE(property_id uuid)',
  'public range RPC returns only TABLE(property_id uuid) with zero PII columns'
);

-- ============================================================================
-- 2. Admin Creation, Validation & updated_at Behavior (12 assertions)
-- ============================================================================
-- Seed an older reservation as superuser first so we can deterministically verify updated_at advances
INSERT INTO public.property_reservations (
  id, property_id, source, status, check_in_at, check_out_at, timezone,
  guest_name, reason, notes, created_by, updated_by, created_at, updated_at
) VALUES (
  'e0000000-0000-0000-0000-000000000099'::uuid,
  '90000000-0000-0000-0000-000000000002'::uuid,
  'admin_block',
  'Confirmed',
  ((CURRENT_DATE + 40)::timestamp + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
  ((CURRENT_DATE + 42)::timestamp + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
  'Asia/Kolkata',
  NULL,
  'Maintenance',
  'Initial plumbing note',
  '22222222-2222-2222-2222-222222222222'::uuid,
  '22222222-2222-2222-2222-222222222222'::uuid,
  NOW() - INTERVAL '1 hour',
  NOW() - INTERVAL '1 hour'
);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

-- Manual booking creation with guest details & separate private notes
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, timezone,
        guest_name, guest_phone, guest_email, reason, notes
      ) VALUES (
        'e0000000-0000-0000-0000-000000000001'::uuid,
        '90000000-0000-0000-0000-000000000001'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Asia/Kolkata',
        'Aarav Mehta',
        '+919876543210',
        'aarav@example.com',
        'Booked',
        'VIP airport pickup requested'
      )$$,
    CURRENT_DATE + 10,
    CURRENT_DATE + 13
  ),
  'admin can create manual_booking with guest details and private notes'
);

SELECT is(
  (SELECT created_by::text || '|' || updated_by::text || '|' || COALESCE(notes, '')
   FROM public.property_reservations
   WHERE id = 'e0000000-0000-0000-0000-000000000001'::uuid),
  '22222222-2222-2222-2222-222222222222|22222222-2222-2222-2222-222222222222|VIP airport pickup requested',
  'created_by, updated_by, and notes persist accurately for admin insert'
);

-- Admin block creation without any guest details
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, reason, notes
      ) VALUES (
        'e0000000-0000-0000-0000-000000000002'::uuid,
        '90000000-0000-0000-0000-000000000001'::uuid,
        'admin_block',
        'Pending',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Owner Block',
        'Owner family visiting'
      )$$,
    CURRENT_DATE + 25,
    CURRENT_DATE + 27
  ),
  'admin_block succeeds without guest_name, guest_phone, or guest_email'
);

-- Update advances updated_at while preserving created_at
SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET notes = 'Updated maintenance note'
    WHERE id = 'e0000000-0000-0000-0000-000000000099'::uuid$$,
  'admin can update existing reservation'
);

SELECT ok(
  (SELECT updated_at > created_at FROM public.property_reservations WHERE id = 'e0000000-0000-0000-0000-000000000099'::uuid),
  'updated_at advances strictly past created_at on update'
);

-- Manual booking requires non-empty guest_name
SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        NULL
      )$$,
    CURRENT_DATE + 30,
    CURRENT_DATE + 32
  ),
  '23514',
  NULL,
  'manual_booking with NULL guest_name is rejected'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        '   '
      )$$,
    CURRENT_DATE + 30,
    CURRENT_DATE + 32
  ),
  '23514',
  NULL,
  'manual_booking with whitespace-only guest_name is rejected'
);

-- Check-out ordering checks (equal and earlier)
SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'admin_block',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata'
      )$$,
    CURRENT_DATE + 30,
    CURRENT_DATE + 30
  ),
  '23514',
  NULL,
  'check_out_at equal to check_in_at is rejected'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'admin_block',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata'
      )$$,
    CURRENT_DATE + 31,
    CURRENT_DATE + 30
  ),
  '23514',
  NULL,
  'check_out_at earlier than check_in_at is rejected'
);

-- Invalid source, status, and timezone rejected
SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'ota_sync',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata'
      )$$,
    CURRENT_DATE + 30,
    CURRENT_DATE + 31
  ),
  '23514',
  NULL,
  'invalid source is rejected'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'admin_block',
        'Expired',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata'
      )$$,
    CURRENT_DATE + 30,
    CURRENT_DATE + 31
  ),
  '23514',
  NULL,
  'invalid status is rejected'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at, timezone
      ) VALUES (
        '90000000-0000-0000-0000-000000000002'::uuid,
        'admin_block',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Mars/Olympus_Mons'
      )$$,
    CURRENT_DATE + 30,
    CURRENT_DATE + 31
  ),
  '22023',
  NULL,
  'invalid IANA timezone is rejected'
);

-- ============================================================================
-- 3. Overlap Exclusion & Status Transitions (14 assertions)
-- ============================================================================
-- Overlapping active reservation on Property 1 rejected (23P01)
SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        '90000000-0000-0000-0000-000000000001'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '16:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Overlap Guest'
      )$$,
    CURRENT_DATE + 12,
    CURRENT_DATE + 15
  ),
  '23P01',
  NULL,
  'overlapping active reservation on same property is rejected'
);

-- Adjacent turnover on Property 1 (+13 11:00 AM -> +15 11:00 AM) succeeds under [start, end)
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000003'::uuid,
        '90000000-0000-0000-0000-000000000001'::uuid,
        'manual_booking',
        'Pending',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Adjacent Guest'
      )$$,
    CURRENT_DATE + 13,
    CURRENT_DATE + 15
  ),
  'adjacent reservation starting at exact prior check_out_at succeeds'
);

-- Overlapping interval on a different property (Property 2) succeeds
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000004'::uuid,
        '90000000-0000-0000-0000-000000000002'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Other Property Guest'
      )$$,
    CURRENT_DATE + 10,
    CURRENT_DATE + 13
  ),
  'different property can have overlapping reservations'
);

-- Pending -> Confirmed continues blocking
SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET status = 'Confirmed'
    WHERE id = 'e0000000-0000-0000-0000-000000000003'::uuid$$,
  'Pending -> Confirmed transition succeeds'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        '90000000-0000-0000-0000-000000000001'::uuid,
        'manual_booking',
        'Pending',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Conflict After Confirm'
      )$$,
    CURRENT_DATE + 13,
    CURRENT_DATE + 14
  ),
  '23P01',
  NULL,
  'Confirmed reservation continues blocking overlapping inserts'
);

-- Confirmed -> Checked-in continues blocking
SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET status = 'Checked-in'
    WHERE id = 'e0000000-0000-0000-0000-000000000003'::uuid$$,
  'Confirmed -> Checked-in transition succeeds'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at
      ) VALUES (
        '90000000-0000-0000-0000-000000000001'::uuid,
        'admin_block',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata'
      )$$,
    CURRENT_DATE + 13,
    CURRENT_DATE + 14
  ),
  '23P01',
  NULL,
  'Checked-in reservation continues blocking overlapping inserts'
);

-- Updating existing active reservation excludes its own ID cleanly
SELECT lives_ok(
  format(
    $$UPDATE public.property_reservations
      SET check_out_at = (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata'
      WHERE id = 'e0000000-0000-0000-0000-000000000003'::uuid$$,
    CURRENT_DATE + 16
  ),
  'updating active reservation excludes its own ID from overlap check'
);

-- Updating an active reservation to collide with another active reservation fails
SELECT throws_ok(
  format(
    $$UPDATE public.property_reservations
      SET check_in_at = (%L::date + TIME '12:00:00') AT TIME ZONE 'Asia/Kolkata'
      WHERE id = 'e0000000-0000-0000-0000-000000000003'::uuid$$,
    CURRENT_DATE + 12
  ),
  '23P01',
  NULL,
  'updating active reservation into another active reservation is rejected'
);

-- Confirmed -> Checked-out stops blocking
SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET status = 'Checked-out'
    WHERE id = 'e0000000-0000-0000-0000-000000000003'::uuid$$,
  'Checked-in -> Checked-out transition succeeds'
);

SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000005'::uuid,
        '90000000-0000-0000-0000-000000000001'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Post Checkout Guest'
      )$$,
    CURRENT_DATE + 13,
    CURRENT_DATE + 16
  ),
  'Checked-out reservation no longer blocks interval'
);

-- Confirmed -> Cancelled stops blocking, and Cancelled -> Confirmed validates overlap
SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET status = 'Cancelled'
    WHERE id = 'e0000000-0000-0000-0000-000000000005'::uuid$$,
  'Confirmed -> Cancelled transition succeeds'
);

SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET status = 'Confirmed'
    WHERE id = 'e0000000-0000-0000-0000-000000000005'::uuid$$,
  'Cancelled -> Confirmed succeeds when slot is free'
);

-- Admin block -> Cancelled restores availability; Cancelled -> Confirmed collides if re-booked
SELECT lives_ok(
  $$UPDATE public.property_reservations
    SET status = 'Cancelled'
    WHERE id = 'e0000000-0000-0000-0000-000000000002'::uuid$$,
  'admin_block -> Cancelled transition succeeds'
);

SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000006'::uuid,
        '90000000-0000-0000-0000-000000000001'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Replaced Admin Block'
      )$$,
    CURRENT_DATE + 25,
    CURRENT_DATE + 27
  ),
  'cancelling admin_block restores interval for new reservation'
);

-- ============================================================================
-- 4. Legacy Compatibility & Public Range RPC (12 assertions)
-- ============================================================================
-- Re-activating the cancelled admin_block now conflicts with the replacement booking
SELECT throws_ok(
  $$UPDATE public.property_reservations
    SET status = 'Confirmed'
    WHERE id = 'e0000000-0000-0000-0000-000000000002'::uuid$$,
  '23P01',
  NULL,
  'Cancelled -> Confirmed is rejected if another active booking occupied the slot'
);

-- Legacy record untouched
SELECT is(
  (SELECT guest_name || '|' || reason FROM public.property_unavailable_dates
   WHERE property_id = '90000000-0000-0000-0000-000000000003'::uuid
     AND blocked_date = CURRENT_DATE + 20),
  'Legacy Guest|Booked',
  'pre-existing property_unavailable_dates record remains completely untouched'
);

-- Existing public blocked-dates RPC preserved
SELECT is(
  (SELECT count(*)::int FROM public.get_public_property_blocked_dates('90000000-0000-0000-0000-000000000003'::uuid, NULL, NULL)),
  1,
  'existing get_public_property_blocked_dates RPC contract still returns legacy blocked date'
);

-- Admin also sees unpublished draft blocks if reserved, plus Cancelled & same-day test fixtures on Property 2
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000007'::uuid,
        '90000000-0000-0000-0000-000000000004'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Draft Secret Guest'
      )$$,
    CURRENT_DATE + 10,
    CURRENT_DATE + 12
  ),
  'admin can reserve draft property'
);

INSERT INTO public.property_reservations (
  id, property_id, source, status, check_in_at, check_out_at, guest_name
) VALUES (
  'e0000000-0000-0000-0000-000000000008'::uuid,
  '90000000-0000-0000-0000-000000000002'::uuid,
  'manual_booking',
  'Cancelled',
  ((CURRENT_DATE + 50)::timestamp + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
  ((CURRENT_DATE + 52)::timestamp + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
  'Cancelled Should Not Block'
);

INSERT INTO public.property_reservations (
  id, property_id, source, status, check_in_at, check_out_at, reason
) VALUES (
  'e0000000-0000-0000-0000-000000000009'::uuid,
  '90000000-0000-0000-0000-000000000002'::uuid,
  'admin_block',
  'Confirmed',
  ((CURRENT_DATE + 55)::timestamp + TIME '10:00:00') AT TIME ZONE 'Asia/Kolkata',
  ((CURRENT_DATE + 55)::timestamp + TIME '18:00:00') AT TIME ZONE 'Asia/Kolkata',
  'Same-day maintenance'
);

-- Switch to anonymous caller to test public range RPC
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '', true);
SELECT set_config('request.jwt.claim.sub', '', true);

-- Query [CURRENT_DATE+10, CURRENT_DATE+12): Properties 1 and 2 are blocked; Draft Property 4 is hidden!
SELECT is(
  (SELECT array_agg(property_id ORDER BY property_id)::text
   FROM public.get_unavailable_property_ids(CURRENT_DATE + 10, CURRENT_DATE + 12)),
  '{90000000-0000-0000-0000-000000000001,90000000-0000-0000-0000-000000000002}',
  'anon public range RPC returns active overlapping published properties and hides unpublished drafts'
);

-- Cancelled reservation does not mark property unavailable
SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 50, CURRENT_DATE + 52)
   WHERE property_id = '90000000-0000-0000-0000-000000000002'::uuid),
  0,
  'cancelled reservation does not mark property unavailable in public range RPC'
);

-- Same-day reservation/block blocks a stay starting on that date
SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 55, CURRENT_DATE + 56)
   WHERE property_id = '90000000-0000-0000-0000-000000000002'::uuid),
  1,
  'same-day block/reservation marks stay starting on that date unavailable'
);

-- Checkout-date exclusive check: reservation 0001 ends on CURRENT_DATE + 13 (11 AM);
-- search [CURRENT_DATE+16, CURRENT_DATE+18) starts right at check_out_at of 0005 (+16 11 AM) -> free!
SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 16, CURRENT_DATE + 18)
   WHERE property_id = '90000000-0000-0000-0000-000000000001'::uuid),
  0,
  'stay starting on prior reservation check-out date is not marked unavailable'
);

-- Cancelled reservation interval does not mark property unavailable once cancelled;
-- verify checked-out reservation 0003 does not block on +17 if no active booking covers +17
SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 20, CURRENT_DATE + 22)
   WHERE property_id = '90000000-0000-0000-0000-000000000003'::uuid),
  1,
  'legacy blocked_date on CURRENT_DATE+20 blocks search checking in on CURRENT_DATE+20'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 18, CURRENT_DATE + 21)
   WHERE property_id = '90000000-0000-0000-0000-000000000003'::uuid),
  1,
  'legacy blocked_date on CURRENT_DATE+20 blocks search spanning CURRENT_DATE+18..21'
);

-- Checkout-date edge case for legacy full-day block: checking out ON CURRENT_DATE+20 (nights +18, +19) is NOT blocked
SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 18, CURRENT_DATE + 20)
   WHERE property_id = '90000000-0000-0000-0000-000000000003'::uuid),
  0,
  'legacy blocked_date on CURRENT_DATE+20 does not block checkout on CURRENT_DATE+20 morning'
);

-- Input validation on public range RPC
SELECT throws_ok(
  format($$SELECT * FROM public.get_unavailable_property_ids(%L::date, %L::date)$$, CURRENT_DATE + 10, CURRENT_DATE + 10),
  '22023',
  NULL,
  'public range RPC rejects check_out equal to check_in'
);

SELECT throws_ok(
  format($$SELECT * FROM public.get_unavailable_property_ids(%L::date, %L::date)$$, CURRENT_DATE - 5, CURRENT_DATE + 2),
  '22023',
  NULL,
  'public range RPC rejects historical check_in date'
);

SELECT throws_ok(
  format($$SELECT * FROM public.get_unavailable_property_ids(%L::date, %L::date)$$, CURRENT_DATE + 1, CURRENT_DATE + 95),
  '22023',
  NULL,
  'public range RPC rejects span exceeding 90 days'
);

-- ============================================================================
-- 5. RLS, Privileges & PII Protection (9 assertions)
-- ============================================================================
-- Anon has zero direct access to property_reservations
SELECT throws_ok(
  $$SELECT * FROM public.property_reservations$$,
  '42501',
  NULL,
  'anon cannot SELECT property_reservations'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (property_id, source, check_in_at, check_out_at)
      VALUES ('90000000-0000-0000-0000-000000000001'::uuid, 'admin_block', (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata', (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata')$$,
    CURRENT_DATE + 60,
    CURRENT_DATE + 61
  ),
  '42501',
  NULL,
  'anon cannot INSERT property_reservations'
);

-- Non-admin authenticated user cannot read, insert, update, or delete
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","role":"authenticated"}', true);
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

SELECT is(
  (SELECT count(*)::int FROM public.property_reservations),
  0,
  'non-admin authenticated user sees zero rows in property_reservations'
);

SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (property_id, source, check_in_at, check_out_at)
      VALUES ('90000000-0000-0000-0000-000000000001'::uuid, 'admin_block', (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata', (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata')$$,
    CURRENT_DATE + 60,
    CURRENT_DATE + 61
  ),
  '42501',
  NULL,
  'non-admin authenticated user cannot INSERT property_reservations'
);

WITH updated_res AS (
  UPDATE public.property_reservations SET notes = 'Tampered' RETURNING id
)
SELECT is(
  (SELECT count(*)::int FROM updated_res),
  0,
  'non-admin authenticated user updates zero rows in property_reservations'
);

SELECT throws_ok(
  $$DELETE FROM public.property_reservations WHERE id = 'e0000000-0000-0000-0000-000000000001'::uuid$$,
  '42501',
  NULL,
  'non-admin authenticated user cannot DELETE property_reservations'
);

SELECT is(
  (SELECT count(*)::int FROM public.get_unavailable_property_ids(CURRENT_DATE + 10, CURRENT_DATE + 12)
   WHERE property_id = '90000000-0000-0000-0000-000000000004'::uuid),
  0,
  'non-admin authenticated caller cannot infer unpublished draft availability via public range RPC'
);

-- Admin can read PII & notes, and DELETE is disabled even for admins (cancel via status update)
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}', true);
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

SELECT is(
  (SELECT guest_name || '|' || guest_email || '|' || notes
   FROM public.property_reservations
   WHERE id = 'e0000000-0000-0000-0000-000000000001'::uuid),
  'Aarav Mehta|aarav@example.com|VIP airport pickup requested',
  'admin can read full guest details and private notes'
);

SELECT throws_ok(
  $$DELETE FROM public.property_reservations WHERE id = 'e0000000-0000-0000-0000-000000000001'::uuid$$,
  '42501',
  NULL,
  'direct DELETE on property_reservations is disabled to preserve cancellation history'
);

-- ============================================================================
-- 6. Cross-Table Overlap Protection (Migration 0010: 7 assertions)
-- ============================================================================
-- Scenario A: New reservation overlapping legacy blocked date (Property 3 at CURRENT_DATE+20) rejected
SELECT throws_ok(
  format(
    $$INSERT INTO public.property_reservations (
        property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        '90000000-0000-0000-0000-000000000003'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Cross Conflict Guest'
      )$$,
    CURRENT_DATE + 19,
    CURRENT_DATE + 22
  ),
  '23P01',
  NULL,
  'new active reservation overlapping legacy property_unavailable_dates is rejected'
);

-- Scenario B: Legacy blocked date overlapping active reservation (Property 1 at CURRENT_DATE+10..13) rejected
SELECT throws_ok(
  format(
    $$INSERT INTO public.property_unavailable_dates (property_id, blocked_date, reason)
      VALUES ('90000000-0000-0000-0000-000000000001'::uuid, %L::date, 'Booked')$$,
    CURRENT_DATE + 11
  ),
  '23P01',
  NULL,
  'legacy blocked date inside active reservation interval is rejected'
);

-- Scenario C1: Adjacent checkout-date reservation ending ON legacy blocked date (+18 -> +20) succeeds
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000010'::uuid,
        '90000000-0000-0000-0000-000000000003'::uuid,
        'manual_booking',
        'Confirmed',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Pre-Legacy Adjacent Guest'
      )$$,
    CURRENT_DATE + 18,
    CURRENT_DATE + 20
  ),
  'reservation checking out ON legacy blocked date succeeds under [check-in, check-out)'
);

-- Scenario C2: Legacy block placed on checkout morning (+27) of an active reservation (+25..+27) succeeds
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_unavailable_dates (property_id, blocked_date, reason)
      VALUES ('90000000-0000-0000-0000-000000000001'::uuid, %L::date, 'Maintenance')$$,
    CURRENT_DATE + 27
  ),
  'legacy block starting on active reservation check-out date succeeds'
);

-- Non-blocking (Cancelled) reservation overlapping a legacy blocked date does not conflict
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_reservations (
        id, property_id, source, status, check_in_at, check_out_at, guest_name
      ) VALUES (
        'e0000000-0000-0000-0000-000000000011'::uuid,
        '90000000-0000-0000-0000-000000000003'::uuid,
        'manual_booking',
        'Cancelled',
        (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
        (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata',
        'Cancelled Over Legacy'
      )$$,
    CURRENT_DATE + 20,
    CURRENT_DATE + 21
  ),
  'cancelled reservation overlapping legacy blocked date is permitted'
);

-- Legacy block on a cancelled reservation window (+50..+52 on Property 2) succeeds
SELECT lives_ok(
  format(
    $$INSERT INTO public.property_unavailable_dates (property_id, blocked_date, reason)
      VALUES ('90000000-0000-0000-0000-000000000002'::uuid, %L::date, 'Owner blocked')$$,
    CURRENT_DATE + 51
  ),
  'legacy block on cancelled reservation dates succeeds'
);

-- Updating property_id of an active reservation onto a property with a conflicting legacy date is rejected
SELECT throws_ok(
  format(
    $$UPDATE public.property_reservations
      SET property_id = '90000000-0000-0000-0000-000000000003'::uuid,
          check_in_at = (%L::date + TIME '14:00:00') AT TIME ZONE 'Asia/Kolkata',
          check_out_at = (%L::date + TIME '11:00:00') AT TIME ZONE 'Asia/Kolkata'
      WHERE id = 'e0000000-0000-0000-0000-000000000006'::uuid$$,
    CURRENT_DATE + 19,
    CURRENT_DATE + 22
  ),
  '23P01',
  NULL,
  'transferring active reservation to property with conflicting legacy blocked date is rejected'
);

SELECT * FROM finish();

ROLLBACK;
