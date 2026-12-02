import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/types/database";
import type { AppSupabaseClient, Property, PropertyReservation, UnavailableDate } from "@/lib/types/domain";
import { isServiceError } from "@/lib/services/errors";
import {
  addBlockedDate,
  deleteBlockedDate,
  getAdminBlockedDates,
} from "@/lib/services/availability";
import {
  createProperty,
  deleteProperty,
  getProperties,
} from "@/lib/services/properties";
import {
  cancelReservation,
  createReservation,
  getAdminReservations,
  getUnavailablePropertyIds,
  updateReservation,
} from "@/lib/services/reservations";
import { addDaysToYYYYMMDD, formatLocalDateYYYYMMDD } from "@/lib/utils/date";
import {
  buildUnifiedAvailabilityItems,
  computeAvailabilitySummary,
  filterAvailabilityItems,
  validateAdminBlockForm,
  validateEditReservationForm,
  validateManualReservationForm,
} from "@/lib/utils/admin-availability";

const JWT_SECRET =
  process.env.TEST_SUPABASE_JWT_SECRET ??
  "super-secret-jwt-token-with-at-least-32-characters-long";
const REST_TARGET = process.env.TEST_POSTGREST_URL ?? "http://127.0.0.1:55434";

const ADMIN_UID = "a1111111-1111-1111-1111-111111111111";
const NON_ADMIN_UID = "a2222222-2222-2222-2222-222222222222";

function signJwt(payload: Record<string, unknown>): string {
  const b64 = (v: unknown) =>
    Buffer.from(JSON.stringify(v)).toString("base64url");
  const head = b64({ alg: "HS256", typ: "JWT" });
  const body = b64(payload);
  const sig = crypto
    .createHmac("sha256", JWT_SECRET)
    .update(`${head}.${body}`)
    .digest("base64url");
  return `${head}.${body}.${sig}`;
}

let proxyServer: http.Server | null = null;
let gatewayUrl = "";
let anonClient: AppSupabaseClient;
let userClient: AppSupabaseClient;
let adminClient: AppSupabaseClient;

function makeClient(jwt: string, anonKey: string): AppSupabaseClient {
  return createClient<Database>(gatewayUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: {
        Authorization: `Bearer ${jwt}`,
      },
    },
  });
}

// ============================================================================
// Pure Unit Tests: Admin Availability Form Validators, Calendar & Summary
// ============================================================================

test("Admin manual reservation validation defaults status to Confirmed & enforces required fields", () => {
  const missingGuest = validateManualReservationForm({
    propertyId: "prop-1",
    guestName: "   ",
    guestPhone: "",
    guestEmail: "",
    checkInDate: "2026-12-10",
    checkOutDate: "2026-12-12",
    reason: "Direct Booking",
    notes: "",
  });
  assert.equal(missingGuest.valid, false);

  const missingProp = validateManualReservationForm({
    propertyId: "",
    guestName: "Aarav",
    guestPhone: "",
    guestEmail: "",
    checkInDate: "2026-12-10",
    checkOutDate: "2026-12-12",
    reason: "Direct Booking",
    notes: "",
  });
  assert.equal(missingProp.valid, false);

  const badDates = validateManualReservationForm({
    propertyId: "prop-1",
    guestName: "Aarav",
    guestPhone: "",
    guestEmail: "",
    checkInDate: "2026-12-12",
    checkOutDate: "2026-12-12",
    reason: "Direct Booking",
    notes: "",
  });
  assert.equal(badDates.valid, false);

  const badEmail = validateManualReservationForm({
    propertyId: "prop-1",
    guestName: "Aarav",
    guestPhone: "",
    guestEmail: "not-an-email",
    checkInDate: "2026-12-10",
    checkOutDate: "2026-12-12",
    reason: "Direct Booking",
    notes: "",
  });
  assert.equal(badEmail.valid, false);

  const ok = validateManualReservationForm({
    propertyId: "prop-1",
    guestName: "Aarav Mehta",
    guestPhone: "+919876543210",
    guestEmail: "aarav@example.com",
    checkInDate: "2026-12-10",
    checkOutDate: "2026-12-12",
    reason: "Direct Booking",
    notes: "VIP airport pickup",
  });
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.payload.source, "manual_booking");
    assert.equal(ok.payload.status, "Confirmed");
    assert.equal(ok.payload.timezone, "Asia/Kolkata");
    assert.equal(ok.payload.checkInAt, "2026-12-10T08:30:00.000Z");
    assert.equal(ok.payload.checkOutAt, "2026-12-12T05:30:00.000Z");
    assert.equal(ok.payload.notes, "VIP airport pickup");
  }
});

test("Admin block validation omits guest fields and enforces reason & dates", () => {
  const missingReason = validateAdminBlockForm({
    propertyId: "prop-1",
    startDate: "2026-12-15",
    endDate: "2026-12-18",
    reason: "Custom",
    customReason: "  ",
    notes: "",
  });
  assert.equal(missingReason.valid, false);

  const ok = validateAdminBlockForm({
    propertyId: "prop-1",
    startDate: "2026-12-15",
    endDate: "2026-12-18",
    reason: "Maintenance",
    customReason: "",
    notes: "AC servicing",
  });
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.payload.source, "admin_block");
    assert.equal(ok.payload.status, "Confirmed");
    assert.equal(ok.payload.guestName, null);
    assert.equal(ok.payload.guestPhone, null);
    assert.equal(ok.payload.guestEmail, null);
    assert.equal(ok.payload.reason, "Maintenance");
  }
});

test("Edit validation preserves Confirmed status & existing fields; calendar/summary respect [check-in, check-out)", () => {
  const existing: PropertyReservation = {
    id: "res-1",
    propertyId: "prop-1",
    source: "manual_booking",
    status: "Confirmed",
    checkInAt: "2026-12-10T08:30:00.000Z",
    checkOutAt: "2026-12-12T05:30:00.000Z",
    timezone: "Asia/Kolkata",
    guestName: "Riya Verma",
    guestPhone: "9811112222",
    guestEmail: "riya@example.com",
    reason: "Direct Booking",
    notes: "Original note",
    createdBy: ADMIN_UID,
    updatedBy: ADMIN_UID,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z",
  };

  const edited = validateEditReservationForm(existing, {
    propertyId: "prop-1",
    guestName: "Riya Verma",
    guestPhone: "9811112222",
    guestEmail: "riya@example.com",
    checkInDate: "2026-12-10",
    checkOutDate: "2026-12-12",
    reason: "Direct Booking",
    notes: "Updated note",
  });
  assert.equal(edited.valid, true);
  if (edited.valid) {
    assert.equal(edited.payload.status, "Confirmed");
    assert.equal(edited.payload.checkInAt, existing.checkInAt);
    assert.equal(edited.payload.checkOutAt, existing.checkOutAt);
    assert.equal(edited.payload.notes, "Updated note");
  }

  const properties: Property[] = [
    {
      id: "prop-1",
      title: "Pine Villa",
      location: "Dehradun",
      category: "Villa",
      price: 5000,
      rating: 4.8,
      reviews: 10,
      description: "",
      images: [],
      amenities: [],
      phone: "",
      email: "",
      address: "",
      addressLine1: "",
      addressLine2: "",
      landmark: "",
      locality: "",
      city: "",
      state: "",
      postalCode: "",
      country: "India",
      latitude: null,
      longitude: null,
      checkIn: "",
      checkOut: "",
      availability: true,
      isPublished: true,
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
  ];

  const cancelledRes: PropertyReservation = {
    ...existing,
    id: "res-cancelled",
    status: "Cancelled",
    checkInAt: "2026-12-15T08:30:00.000Z",
    checkOutAt: "2026-12-17T05:30:00.000Z",
  };
  const blockRes: PropertyReservation = {
    ...existing,
    id: "blk-1",
    source: "admin_block",
    guestName: null,
    guestPhone: null,
    guestEmail: null,
    reason: "Renovation",
    checkInAt: "2026-12-20T08:30:00.000Z",
    checkOutAt: "2026-12-22T05:30:00.000Z",
  };
  const legacy: UnavailableDate[] = [
    {
      id: "leg-1",
      propertyId: "prop-1",
      date: "2026-12-25",
      reason: "Booked",
      guestName: "Old Guest",
      guestPhone: "9800000000",
      status: "Confirmed",
      createdAt: "2026-11-20T00:00:00.000Z",
    },
  ];

  const unified = buildUnifiedAvailabilityItems(
    properties,
    [existing, cancelledRes, blockRes],
    legacy,
    "2026-12-10"
  );

  const resItem = unified.find((i) => i.id === "res-1")!;
  // Dec 10..12 => occupied nights Dec 10 and Dec 11 ONLY (Dec 12 checkout is NOT occupied)
  assert.deepEqual(resItem.occupiedDates, ["2026-12-10", "2026-12-11"]);
  assert.equal(resItem.nights, 2);

  const summary = computeAvailabilitySummary(properties, unified, "2026-12-10");
  assert.equal(summary.upcomingConfirmedReservations, 1); // cancelled excluded
  assert.equal(summary.activeDateBlocks, 1);
  assert.equal(summary.legacyBlockedDatesCount, 1);
  assert.equal(summary.currentlyUnavailableProperties, 1); // prop-1 occupied on Dec 10

  const activeOnly = filterAvailabilityItems(unified, {
    propertyId: "all",
    type: "all",
    visibility: "active",
    fromDate: "",
    toDate: "",
    search: "",
  });
  assert.equal(activeOnly.some((i) => i.id === "res-cancelled"), false);

  const cancelledOnly = filterAvailabilityItems(unified, {
    propertyId: "all",
    type: "all",
    visibility: "cancelled",
    fromDate: "",
    toDate: "",
    search: "",
  });
  assert.equal(cancelledOnly.length, 1);
  assert.equal(cancelledOnly[0].id, "res-cancelled");
});

// ============================================================================
// End-to-End Service Integration Tests (PostgREST + PostgreSQL 0001..0010)
// ============================================================================

before(async () => {
  proxyServer = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const upstreamPath =
        (reqUrl.pathname.startsWith("/rest/v1")
          ? reqUrl.pathname.slice("/rest/v1".length) || "/"
          : reqUrl.pathname) + reqUrl.search;

      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const bodyBuffer = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (
          !v ||
          k === "host" ||
          k === "connection" ||
          k === "content-length"
        ) {
          continue;
        }
        headers.set(k, Array.isArray(v) ? v.join(",") : v);
      }

      const upstreamRes = await fetch(REST_TARGET + upstreamPath, {
        method: req.method,
        headers,
        body:
          req.method !== "GET" && req.method !== "HEAD" ? bodyBuffer : undefined,
      });

      res.statusCode = upstreamRes.status;
      upstreamRes.headers.forEach((value, key) => {
        if (
          key.toLowerCase() === "transfer-encoding" ||
          key.toLowerCase() === "content-encoding"
        ) {
          return;
        }
        res.setHeader(key, value);
      });
      res.end(Buffer.from(await upstreamRes.arrayBuffer()));
    } catch (err) {
      res.statusCode = 502;
      res.end(String(err));
    }
  });

  await new Promise<void>((resolve) => {
    proxyServer!.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = proxyServer.address();
  assert.ok(addr && typeof addr !== "string");
  gatewayUrl = `http://127.0.0.1:${addr.port}`;

  const now = Math.floor(Date.now() / 1000);
  const anonKey = signJwt({ iss: "supabase-demo", role: "anon", exp: now + 3600 });
  const userJwt = signJwt({
    iss: "supabase-demo",
    role: "authenticated",
    sub: NON_ADMIN_UID,
    exp: now + 3600,
  });
  const adminJwt = signJwt({
    iss: "supabase-demo",
    role: "authenticated",
    sub: ADMIN_UID,
    exp: now + 3600,
  });

  anonClient = makeClient(anonKey, anonKey);
  userClient = makeClient(userJwt, anonKey);
  adminClient = makeClient(adminJwt, anonKey);
});

after(async () => {
  if (proxyServer) {
    await new Promise<void>((resolve) => proxyServer!.close(() => resolve()));
  }
});

test("Phase 3 admin reservation & block lifecycle + legacy preservation + authorization", async () => {
  const today = formatLocalDateYYYYMMDD();
  const d10 = addDaysToYYYYMMDD(today, 10);
  const d12 = addDaysToYYYYMMDD(today, 12);
  const d14 = addDaysToYYYYMMDD(today, 14);
  const d20 = addDaysToYYYYMMDD(today, 20);
  const d22 = addDaysToYYYYMMDD(today, 22);
  const d25 = addDaysToYYYYMMDD(today, 25);

  const prop = await createProperty(
    {
      title: "Phase3 Admin Test Villa",
      location: "Manali",
      category: "Villa",
      price: 6200,
      availability: true,
      isPublished: true,
    },
    adminClient
  );

  const legacyBlock = await addBlockedDate(
    {
      propertyId: prop.id,
      date: d25,
      reason: "Owner blocked",
      guestName: "Legacy Preserved Guest",
      guestPhone: "9810101010",
      status: "Confirmed",
    },
    adminClient
  );

  try {
    // 1. Create reservation via Admin form helper -> immediately Confirmed & blocks d10..d12
    const validatedRes = validateManualReservationForm({
      propertyId: prop.id,
      guestName: "Kabir Sharma",
      guestPhone: "+919898989898",
      guestEmail: "kabir@example.com",
      checkInDate: d10,
      checkOutDate: d12,
      reason: "Direct Booking",
      notes: "Late arrival",
    });
    assert.equal(validatedRes.valid, true);
    if (!validatedRes.valid) return;

    const createdRes = await createReservation(validatedRes.payload, adminClient);
    assert.equal(createdRes.status, "Confirmed");

    // Checkout-date exclusivity: d12..d14 is available, while d10..d12 is blocked
    assert.ok((await getUnavailablePropertyIds(d10, d12, anonClient)).includes(prop.id));
    assert.ok(!(await getUnavailablePropertyIds(d12, d14, anonClient)).includes(prop.id));

    // Overlap with confirmed reservation rejected cleanly
    await assert.rejects(
      () =>
        createReservation(
          {
            propertyId: prop.id,
            source: "admin_block",
            status: "Confirmed",
            checkInAt: validatedRes.payload.checkInAt,
            checkOutAt: validatedRes.payload.checkOutAt,
            reason: "Maintenance",
          },
          adminClient
        ),
      (err) => isServiceError(err) && err.code === "CONFLICT"
    );

    // 2. Edit preserves guest details & Confirmed status
    const editCheck = validateEditReservationForm(createdRes, {
      propertyId: prop.id,
      guestName: "Kabir Sharma",
      guestPhone: "+919898989898",
      guestEmail: "kabir@example.com",
      checkInDate: d10,
      checkOutDate: d12,
      reason: "Phone / WhatsApp Booking",
      notes: "Confirmed parking",
    });
    assert.equal(editCheck.valid, true);
    if (!editCheck.valid) return;

    const updated = await updateReservation(
      createdRes.id,
      editCheck.payload,
      adminClient
    );
    assert.equal(updated.status, "Confirmed");
    assert.equal(updated.guestName, "Kabir Sharma");
    assert.equal(updated.notes, "Confirmed parking");

    // 3. Cancel releases dates while keeping record + guest info intact
    const cancelled = await cancelReservation(createdRes.id, adminClient);
    assert.equal(cancelled.status, "Cancelled");
    assert.equal(cancelled.guestName, "Kabir Sharma");
    assert.ok(!(await getUnavailablePropertyIds(d10, d12, anonClient)).includes(prop.id));

    // 4. Create admin block (no guest record) & remove block
    const blockForm = validateAdminBlockForm({
      propertyId: prop.id,
      startDate: d20,
      endDate: d22,
      reason: "Renovation",
      customReason: "",
      notes: "Bathroom tiling",
    });
    assert.equal(blockForm.valid, true);
    if (!blockForm.valid) return;

    const createdBlock = await createReservation(blockForm.payload, adminClient);
    assert.equal(createdBlock.source, "admin_block");
    assert.equal(createdBlock.guestName, null);
    assert.ok((await getUnavailablePropertyIds(d20, d22, anonClient)).includes(prop.id));

    await cancelReservation(createdBlock.id, adminClient);
    assert.ok(!(await getUnavailablePropertyIds(d20, d22, anonClient)).includes(prop.id));

    // 5. Legacy record preserved intact and still returned by getAdminBlockedDates
    const legacyList = await getAdminBlockedDates(prop.id, adminClient);
    assert.equal(legacyList.length, 1);
    assert.equal(legacyList[0].guestName, "Legacy Preserved Guest");

    // 6. Service-layer & RLS authorization enforcement for non-admin & anon
    await assert.rejects(
      () => getAdminReservations({}, anonClient),
      (err) => isServiceError(err) && err.code === "FORBIDDEN"
    );
    await assert.rejects(
      () => getAdminReservations({}, userClient),
      (err) => isServiceError(err) && err.code === "FORBIDDEN"
    );
    await assert.rejects(
      () => getAdminBlockedDates(prop.id, userClient),
      (err) => isServiceError(err) && err.code === "FORBIDDEN"
    );

    // Public property search hides draft/PII and never returns guest info
    const publicSearch = await getProperties({ location: "Manali" }, anonClient);
    const serialized = JSON.stringify(publicSearch);
    assert.equal(serialized.includes("Kabir Sharma"), false);
    assert.equal(serialized.includes("Legacy Preserved Guest"), false);
    assert.equal(serialized.includes("Confirmed parking"), false);
  } finally {
    await deleteBlockedDate(legacyBlock.id, adminClient).catch(() => {});
    await deleteProperty(prop.id, adminClient).catch(() => {});
  }
});
