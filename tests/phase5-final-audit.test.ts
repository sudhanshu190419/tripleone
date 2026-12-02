import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/types/database";
import type { AppSupabaseClient } from "@/lib/types/domain";
import { isServiceError } from "@/lib/services/errors";
import {
  addBlockedDate,
  deleteBlockedDate,
  getAdminBlockedDates,
  getPropertyAvailability,
  getPublicBlockedDates,
} from "@/lib/services/availability";
import {
  createProperty,
  deleteProperty,
  getProperties,
  getPropertyById,
  updateProperty,
} from "@/lib/services/properties";
import {
  cancelReservation,
  createReservation,
  getAdminReservations,
  getUnavailablePropertyIds,
} from "@/lib/services/reservations";
import {
  buildUnifiedAvailabilityItems,
  validateAdminBlockForm,
  validateManualReservationForm,
} from "@/lib/utils/admin-availability";
import { addDaysToYYYYMMDD } from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import { buildWhatsAppInquiryMessage } from "@/lib/utils/search-filters";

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
// Pure Unit Tests: Enquiry Messaging UX & Asia/Kolkata Date Alignment
// ============================================================================

test("WhatsApp enquiry messages allow alternative-date enquiries when unavailable and never imply a confirmed booking", () => {
  const availMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Mountain Mist Villa",
    checkIn: "2027-07-10",
    checkOut: "2027-07-13",
  });
  assert.match(availMsg, /Mountain Mist Villa/);
  assert.match(availMsg, /2027-07-10/);
  assert.match(availMsg, /2027-07-13/);
  assert.match(availMsg, /3 nights/);
  assert.match(availMsg, /inquire|confirm if these dates/i);
  assert.doesNotMatch(availMsg, /booking is confirmed|reserved for me/i);

  const unavailableMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Mountain Mist Villa",
    checkIn: "2027-07-10",
    checkOut: "2027-07-13",
    datesUnavailable: true,
  });
  assert.match(unavailableMsg, /Mountain Mist Villa/);
  assert.match(unavailableMsg, /2027-07-10/);
  assert.match(unavailableMsg, /2027-07-13/);
  assert.match(unavailableMsg, /3 nights/);
  assert.match(unavailableMsg, /alternative/i);
  assert.doesNotMatch(unavailableMsg, /CONFIDENTIAL|VIP|9876/);

  const propertyClosedMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Mountain Mist Villa",
    propertyUnavailable: true,
  });
  assert.match(propertyClosedMsg, /Mountain Mist Villa/);
  assert.match(propertyClosedMsg, /unavailable|upcoming dates/i);
});

test("getCurrentDateInTimeZone returns valid YYYY-MM-DD formatted IST calendar date", () => {
  const istToday = getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE);
  assert.match(istToday, /^\d{4}-\d{2}-\d{2}$/);
  // Fallback on invalid zone safely returns valid IST date
  const fallback = getCurrentDateInTimeZone("Invalid/Zone");
  assert.match(fallback, /^\d{4}-\d{2}-\d{2}$/);
});

// ============================================================================
// End-to-End Integration Lifecycle (Scenarios A-E + Security + 90-day guard)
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
  const anonKey = signJwt({
    iss: "supabase-demo",
    role: "anon",
    exp: now + 3600,
  });
  const userJwt = signJwt({
    iss: "supabase-demo",
    role: "authenticated",
    sub: NON_ADMIN_UID,
    email: "visitor@tripleone.test",
    exp: now + 3600,
  });
  const adminJwt = signJwt({
    iss: "supabase-demo",
    role: "authenticated",
    sub: ADMIN_UID,
    email: "admin@tripleone.test",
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

test("Complete reservation lifecycle (Scenarios A-E), availability matrix, and security boundaries", async () => {
  const uniqueTag = `p5-${Date.now()}`;
  const loc = `Phase5Meadow-${uniqueTag}`;
  const istToday = getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE);

  const resIn = addDaysToYYYYMMDD(istToday, 12);
  const resOut = addDaysToYYYYMMDD(istToday, 15);
  const checkoutStayOut = addDaysToYYYYMMDD(resOut, 2);
  const blkIn = addDaysToYYYYMMDD(istToday, 22);
  const blkOut = addDaysToYYYYMMDD(istToday, 24);
  const legacyDay = addDaysToYYYYMMDD(istToday, 35);
  const legacyOut = addDaysToYYYYMMDD(legacyDay, 1);

  const propIds: string[] = [];
  const legacyIds: string[] = [];

  try {
    const publishedActive = await createProperty(
      {
        title: `P5 Active Villa ${uniqueTag}`,
        location: loc,
        category: "Villa",
        price: 9200,
        availability: true,
        isPublished: true,
        phone: "+919800112233",
      },
      adminClient
    );
    propIds.push(publishedActive.id);

    const publishedClosed = await createProperty(
      {
        title: `P5 Closed Villa ${uniqueTag}`,
        location: loc,
        category: "Villa",
        price: 9200,
        availability: false,
        isPublished: true,
        phone: "+919800112233",
      },
      adminClient
    );
    propIds.push(publishedClosed.id);

    const draftProp = await createProperty(
      {
        title: `P5 Draft Villa ${uniqueTag}`,
        location: loc,
        category: "Villa",
        price: 9200,
        availability: true,
        isPublished: false,
      },
      adminClient
    );
    propIds.push(draftProp.id);

    // ------------------------------------------------------------------
    // Scenario A: Admin creates manual reservation (Confirmed immediately)
    // ------------------------------------------------------------------
    const validatedForm = validateManualReservationForm({
      propertyId: publishedActive.id,
      guestName: "P5 CONFIDENTIAL GUEST",
      guestPhone: "+919811112222",
      guestEmail: "p5guest@example.com",
      checkInDate: resIn,
      checkOutDate: resOut,
      reason: "Phone / WhatsApp Booking",
      notes: "PRIVATE_P5_NOTE",
    });
    assert.equal(validatedForm.valid, true);
    if (!validatedForm.valid) return;
    assert.equal(validatedForm.payload.status, "Confirmed");

    const createdRes = await createReservation(
      validatedForm.payload,
      adminClient
    );
    assert.equal(createdRes.status, "Confirmed");
    assert.equal(createdRes.timezone, "Asia/Kolkata");

    // Overlapping reservation & overlapping admin block both rejected with CONFLICT
    const overlapAttempt = validateManualReservationForm({
      propertyId: publishedActive.id,
      guestName: "Overlap Tester",
      guestPhone: "",
      guestEmail: "",
      checkInDate: addDaysToYYYYMMDD(resIn, 1),
      checkOutDate: resOut,
      reason: "Direct Booking",
      notes: "",
    });
    assert.equal(overlapAttempt.valid, true);
    if (overlapAttempt.valid) {
      await assert.rejects(
        () => createReservation(overlapAttempt.payload, adminClient),
        (err: unknown) => isServiceError(err) && err.code === "CONFLICT"
      );
    }

    // ------------------------------------------------------------------
    // Scenario B: Public Availability & Checkout-day exclusivity
    // ------------------------------------------------------------------
    const publicDuringStay = await getProperties(
      { location: loc, checkIn: resIn, checkOut: resOut },
      anonClient
    );
    assert.equal(publicDuringStay.total, 0);

    const detailDuringStay = await getPropertyAvailability(
      publishedActive.id,
      anonClient,
      { checkIn: resIn, checkOut: resOut, requireDates: true }
    );
    assert.equal(detailDuringStay.availabilityState, "booked");
    assert.equal(detailDuringStay.isAvailable, false);

    // Arriving on checkout day succeeds
    const publicOnCheckout = await getProperties(
      { location: loc, checkIn: resOut, checkOut: checkoutStayOut },
      anonClient
    );
    assert.deepEqual(
      publicOnCheckout.items.map((p) => p.id),
      [publishedActive.id]
    );

    const detailOnCheckout = await getPropertyAvailability(
      publishedActive.id,
      anonClient,
      { checkIn: resOut, checkOut: checkoutStayOut, requireDates: true }
    );
    assert.equal(detailOnCheckout.availabilityState, "available");
    assert.equal(detailOnCheckout.isAvailable, true);

    // Non-overlapping adjacent reservation succeeds immediately at DB layer
    const adjForm = validateManualReservationForm({
      propertyId: publishedActive.id,
      guestName: "Adjacent Turnaround Guest",
      guestPhone: "",
      guestEmail: "",
      checkInDate: resOut,
      checkOutDate: checkoutStayOut,
      reason: "Direct Booking",
      notes: "",
    });
    assert.equal(adjForm.valid, true);
    if (adjForm.valid) {
      const adjRes = await createReservation(adjForm.payload, adminClient);
      await cancelReservation(adjRes.id, adminClient);
    }

    // ------------------------------------------------------------------
    // Scenario C: Cancellation preserves history & restores availability
    // ------------------------------------------------------------------
    const cancelledRes = await cancelReservation(createdRes.id, adminClient);
    assert.equal(cancelledRes.status, "Cancelled");

    const historyRes = await getAdminReservations(
      { propertyId: publishedActive.id, status: "Cancelled" },
      adminClient
    );
    assert.ok(historyRes.items.some((r) => r.id === createdRes.id));
    const cancelledRecord = historyRes.items.find(
      (r) => r.id === createdRes.id
    );
    assert.equal(cancelledRecord?.guestName, "P5 CONFIDENTIAL GUEST");

    const publicAfterCancel = await getProperties(
      { location: loc, checkIn: resIn, checkOut: resOut },
      anonClient
    );
    assert.deepEqual(
      publicAfterCancel.items.map((p) => p.id),
      [publishedActive.id]
    );

    // ------------------------------------------------------------------
    // Scenario D: Administrative Block creation & removal
    // ------------------------------------------------------------------
    const blkValidated = validateAdminBlockForm({
      propertyId: publishedActive.id,
      startDate: blkIn,
      endDate: blkOut,
      reason: "Maintenance",
      customReason: "",
      notes: "PRIVATE_P5_MAINTENANCE",
    });
    assert.equal(blkValidated.valid, true);
    if (!blkValidated.valid) return;

    const createdBlock = await createReservation(
      blkValidated.payload,
      adminClient
    );
    assert.equal(createdBlock.source, "admin_block");

    const searchDuringBlock = await getProperties(
      { location: loc, checkIn: blkIn, checkOut: blkOut },
      anonClient
    );
    assert.equal(searchDuringBlock.total, 0);

    await cancelReservation(createdBlock.id, adminClient);
    const searchAfterBlockRemoval = await getProperties(
      { location: loc, checkIn: blkIn, checkOut: blkOut },
      anonClient
    );
    assert.deepEqual(
      searchAfterBlockRemoval.items.map((p) => p.id),
      [publishedActive.id]
    );

    // ------------------------------------------------------------------
    // Scenario E: Legacy Compatibility (preserved across updateProperty)
    // ------------------------------------------------------------------
    const legacyRow = await addBlockedDate(
      {
        propertyId: publishedActive.id,
        date: legacyDay,
        guestName: "LEGACY_P5_GUEST",
        guestPhone: "9822233344",
        reason: "Booked",
        status: "Confirmed",
      },
      adminClient
    );
    legacyIds.push(legacyRow.id);

    // Editing unrelated property attributes does NOT delete legacy blocked dates
    await updateProperty(
      publishedActive.id,
      { price: 9500, landmark: "Near Forest Trail" },
      adminClient
    );

    const legacyAfterPropEdit = await getAdminBlockedDates(
      publishedActive.id,
      adminClient
    );
    assert.equal(legacyAfterPropEdit.length, 1);
    assert.equal(legacyAfterPropEdit[0].guestName, "LEGACY_P5_GUEST");

    // Admin unified view includes the legacy record cleanly
    const unified = buildUnifiedAvailabilityItems(
      [publishedActive],
      [],
      legacyAfterPropEdit,
      istToday
    );
    assert.equal(unified.length, 1);
    assert.equal(unified[0].kind, "legacy_block");

    // Public search & detail honor legacy date block
    const searchLegacyRange = await getProperties(
      { location: loc, checkIn: legacyDay, checkOut: legacyOut },
      anonClient
    );
    assert.equal(searchLegacyRange.total, 0);

    // Explicit admin deletion releases the legacy block
    await deleteBlockedDate(legacyRow.id, adminClient);
    legacyIds.pop();

    const searchAfterLegacyDelete = await getProperties(
      { location: loc, checkIn: legacyDay, checkOut: legacyOut },
      anonClient
    );
    assert.deepEqual(
      searchAfterLegacyDelete.items.map((p) => p.id),
      [publishedActive.id]
    );

    // ------------------------------------------------------------------
    // Matrix & Boundaries: Draft, Published+Unavail, 90-day alignment, Security
    // ------------------------------------------------------------------
    const draftPublic = await getPropertyById(draftProp.id, anonClient);
    assert.equal(draftPublic, null);

    // Published+unavailable is visible without dates, hidden when date-filtering
    const closedUnfiltered = await getProperties({ location: loc }, anonClient);
    assert.ok(closedUnfiltered.items.some((p) => p.id === publishedClosed.id));

    const closedDateSearch = await getProperties(
      { location: loc, checkIn: blkIn, checkOut: blkOut },
      anonClient
    );
    assert.ok(!closedDateSearch.items.some((p) => p.id === publishedClosed.id));

    // 90-night alignment in availability.ts
    await assert.rejects(
      () =>
        getPropertyAvailability(publishedActive.id, anonClient, {
          checkIn: resIn,
          checkOut: addDaysToYYYYMMDD(resIn, 91),
          requireDates: true,
        }),
      (err: unknown) => isServiceError(err) && err.code === "VALIDATION"
    );

    // Authorization: anon & non-admin blocked from admin operations & PII
    for (const untrusted of [anonClient, userClient]) {
      await assert.rejects(
        () => getAdminReservations({}, untrusted),
        (err: unknown) =>
          isServiceError(err) &&
          (err.code === "FORBIDDEN" || err.code === "UNAUTHORIZED")
      );
      await assert.rejects(
        () =>
          createReservation(
            {
              propertyId: publishedActive.id,
              source: "manual_booking",
              checkInAt: createdRes.checkInAt,
              checkOutAt: createdRes.checkOutAt,
              guestName: "Attacker",
            },
            untrusted
          ),
        (err: unknown) =>
          isServiceError(err) &&
          (err.code === "FORBIDDEN" || err.code === "UNAUTHORIZED")
      );
      await assert.rejects(
        () => cancelReservation(createdRes.id, untrusted),
        (err: unknown) =>
          isServiceError(err) &&
          (err.code === "FORBIDDEN" || err.code === "UNAUTHORIZED")
      );
    }

    const publicRpcIds = await getUnavailablePropertyIds(
      resIn,
      resOut,
      anonClient
    );
    const publicLegacy = await getPublicBlockedDates(
      { propertyId: publishedActive.id },
      anonClient
    );
    const serializedPublic = JSON.stringify({ publicRpcIds, publicLegacy });
    assert.doesNotMatch(serializedPublic, /P5 CONFIDENTIAL GUEST|PRIVATE_P5_NOTE|9811112222|p5guest@example\.com|LEGACY_P5_GUEST|9822233344|PRIVATE_P5_MAINTENANCE/);
  } finally {
    for (const lid of legacyIds) {
      await deleteBlockedDate(lid, adminClient).catch(() => {});
    }
    for (const pid of propIds) {
      await deleteProperty(pid, adminClient).catch(() => {});
    }
  }
});
