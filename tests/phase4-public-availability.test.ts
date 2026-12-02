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
  getPropertyAvailability,
  getPublicBlockedDates,
} from "@/lib/services/availability";
import {
  createProperty,
  deleteProperty,
  getProperties,
} from "@/lib/services/properties";
import {
  cancelReservation,
  createReservation,
  getUnavailablePropertyIds,
} from "@/lib/services/reservations";
import { addDaysToYYYYMMDD, formatLocalDateYYYYMMDD } from "@/lib/utils/date";
import { localDateTimeToIso } from "@/lib/utils/reservation-date";
import {
  buildPropertyDetailHref,
  buildWhatsAppInquiryMessage,
  parseSearchQueryParams,
  serializeSearchQueryParams,
} from "@/lib/utils/search-filters";

const JWT_SECRET =
  process.env.TEST_SUPABASE_JWT_SECRET ??
  "super-secret-jwt-token-with-at-least-32-characters-long";
const REST_TARGET = process.env.TEST_POSTGREST_URL ?? "http://127.0.0.1:55434";

const ADMIN_UID = "a1111111-1111-1111-1111-111111111111";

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
// Pure Unit Tests: URL Preservation, WhatsApp Inquiry Formatting & Validation
// ============================================================================

test("buildPropertyDetailHref preserves checkIn/checkOut and single date cleanly", () => {
  const id = "11111111-1111-1111-1111-111111111111";

  assert.equal(buildPropertyDetailHref(id), `/property/${id}`);
  assert.equal(buildPropertyDetailHref(id, {}), `/property/${id}`);
  assert.equal(
    buildPropertyDetailHref(id, { checkIn: "2027-03-10", checkOut: "2027-03-14" }),
    `/property/${id}?checkIn=2027-03-10&checkOut=2027-03-14`
  );
  assert.equal(
    buildPropertyDetailHref(id, { date: "2027-03-10" }),
    `/property/${id}?date=2027-03-10`
  );
});

test("buildWhatsAppInquiryMessage includes property name, dates, and derived nights without PII", () => {
  const rangeMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Pinewood Ridge Villa",
    checkIn: "2027-04-10",
    checkOut: "2027-04-13",
  });
  assert.match(rangeMsg, /Pinewood Ridge Villa/);
  assert.match(rangeMsg, /2027-04-10/);
  assert.match(rangeMsg, /2027-04-13/);
  assert.match(rangeMsg, /3 nights/);

  const singleNightMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Lakeside Cottage",
    checkIn: "2027-04-10",
    checkOut: "2027-04-11",
  });
  assert.match(singleNightMsg, /1 night\b/);

  const singleDateMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Lakeside Cottage",
    date: "2027-04-10",
  });
  assert.match(singleDateMsg, /2027-04-10/);

  const generalMsg = buildWhatsAppInquiryMessage({
    propertyTitle: "Lakeside Cottage",
  });
  assert.equal(
    generalMsg,
    "Hi, I would like to inquire about availability for Lakeside Cottage."
  );
});

test("Search URL round-trip retains selected dates and catches invalid ranges", () => {
  const parsed = parseSearchQueryParams(
    new URLSearchParams(
      "location=Rishikesh&type=Villa&checkIn=2027-05-01&checkOut=2027-05-05"
    )
  );
  assert.equal(parsed.validationError, null);
  const serialized = serializeSearchQueryParams(parsed.filters, 2);
  const reparsed = parseSearchQueryParams(new URLSearchParams(serialized));
  assert.equal(reparsed.filters.checkIn, "2027-05-01");
  assert.equal(reparsed.filters.checkOut, "2027-05-05");
  assert.equal(reparsed.filters.location, "Rishikesh");
  assert.equal(reparsed.page, 2);

  const inverted = parseSearchQueryParams(
    new URLSearchParams("checkIn=2027-05-05&checkOut=2027-05-05")
  );
  assert.ok(inverted.validationError);

  const orphanOut = parseSearchQueryParams(
    new URLSearchParams("checkOut=2027-05-05")
  );
  assert.ok(orphanOut.validationError);
});

// ============================================================================
// Integration Tests: Search + Property Detail Public Date-Range Availability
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
  const adminJwt = signJwt({
    iss: "supabase-demo",
    role: "authenticated",
    sub: ADMIN_UID,
    email: "admin@tripleone.test",
    exp: now + 3600,
  });

  anonClient = makeClient(anonKey, anonKey);
  adminClient = makeClient(adminJwt, anonKey);
});

after(async () => {
  if (proxyServer) {
    await new Promise<void>((resolve) => proxyServer!.close(() => resolve()));
  }
});

test("Public search and Property Detail consistently reflect manual reservations, admin blocks, legacy blocks, cancellations, and checkout exclusivity", async () => {
  const uniqueTag = `p4-${Date.now()}`;
  const locationLabel = `Phase4Valley-${uniqueTag}`;

  const today = formatLocalDateYYYYMMDD();
  const resInDate = addDaysToYYYYMMDD(today, 20);
  const resOutDate = addDaysToYYYYMMDD(today, 23); // 3 nights: +20, +21, +22
  const blockInDate = addDaysToYYYYMMDD(today, 30);
  const blockOutDate = addDaysToYYYYMMDD(today, 32); // 2 nights: +30, +31
  const legacyDate = addDaysToYYYYMMDD(today, 40);
  const legacyNextDate = addDaysToYYYYMMDD(today, 41);
  const cancelledInDate = addDaysToYYYYMMDD(today, 50);
  const cancelledOutDate = addDaysToYYYYMMDD(today, 52);
  const checkedOutInDate = addDaysToYYYYMMDD(today, 60);
  const checkedOutOutDate = addDaysToYYYYMMDD(today, 62);

  const createdPropIds: string[] = [];
  const legacyBlockIds: string[] = [];

  try {
    const activeProp = await createProperty(
      {
        title: `Phase4 Active Stay ${uniqueTag}`,
        location: locationLabel,
        category: "Villa",
        price: 7500,
        availability: true,
        isPublished: true,
        phone: "+919876543210",
      },
      adminClient
    );
    createdPropIds.push(activeProp.id);

    const closedProp = await createProperty(
      {
        title: `Phase4 Closed Stay ${uniqueTag}`,
        location: locationLabel,
        category: "Villa",
        price: 7500,
        availability: false,
        isPublished: true,
        phone: "+919876543210",
      },
      adminClient
    );
    createdPropIds.push(closedProp.id);

    const draftProp = await createProperty(
      {
        title: `Phase4 Draft Stay ${uniqueTag}`,
        location: locationLabel,
        category: "Villa",
        price: 7500,
        availability: true,
        isPublished: false,
        phone: "+919876543210",
      },
      adminClient
    );
    createdPropIds.push(draftProp.id);

    // 1. Seed manual Confirmed reservation [resInDate, resOutDate) with PII
    await createReservation(
      {
        propertyId: activeProp.id,
        source: "manual_booking",
        status: "Confirmed",
        checkInAt: localDateTimeToIso({
          date: resInDate,
          time: "14:00",
          timeZone: "Asia/Kolkata",
        }),
        checkOutAt: localDateTimeToIso({
          date: resOutDate,
          time: "11:00",
          timeZone: "Asia/Kolkata",
        }),
        timezone: "Asia/Kolkata",
        guestName: "CONFIDENTIAL_PHASE4_GUEST",
        guestPhone: "+919999888877",
        guestEmail: "secret.phase4@example.com",
        reason: "Offline family stay",
        notes: "INTERNAL_NOTE_VIP_DO_NOT_EXPOSE",
      },
      adminClient
    );

    // 2. Seed Admin block [blockInDate, blockOutDate)
    await createReservation(
      {
        propertyId: activeProp.id,
        source: "admin_block",
        status: "Confirmed",
        checkInAt: localDateTimeToIso({
          date: blockInDate,
          time: "12:00",
          timeZone: "Asia/Kolkata",
        }),
        checkOutAt: localDateTimeToIso({
          date: blockOutDate,
          time: "11:00",
          timeZone: "Asia/Kolkata",
        }),
        timezone: "Asia/Kolkata",
        reason: "Scheduled pool upgrade",
        notes: "INTERNAL_CONTRACTOR_SECRET",
      },
      adminClient
    );

    // 3. Seed legacy blocked single date
    const legacyBlock = await addBlockedDate(
      {
        propertyId: activeProp.id,
        date: legacyDate,
        guestName: "LEGACY_SECRET_NAME",
        guestPhone: "9811122233",
        reason: "Legacy reservation",
        status: "Confirmed",
      },
      adminClient
    );
    legacyBlockIds.push(legacyBlock.id);

    // 4. Seed Cancelled reservation + Checked-out reservation (must NOT block)
    const cancelledRes = await createReservation(
      {
        propertyId: activeProp.id,
        source: "manual_booking",
        status: "Confirmed",
        checkInAt: localDateTimeToIso({
          date: cancelledInDate,
          time: "14:00",
          timeZone: "Asia/Kolkata",
        }),
        checkOutAt: localDateTimeToIso({
          date: cancelledOutDate,
          time: "11:00",
          timeZone: "Asia/Kolkata",
        }),
        timezone: "Asia/Kolkata",
        guestName: "Cancelled Guest",
      },
      adminClient
    );
    await cancelReservation(cancelledRes.id, adminClient);

    await createReservation(
      {
        propertyId: activeProp.id,
        source: "manual_booking",
        status: "Checked-out",
        checkInAt: localDateTimeToIso({
          date: checkedOutInDate,
          time: "14:00",
          timeZone: "Asia/Kolkata",
        }),
        checkOutAt: localDateTimeToIso({
          date: checkedOutOutDate,
          time: "11:00",
          timeZone: "Asia/Kolkata",
        }),
        timezone: "Asia/Kolkata",
        guestName: "Completed Guest",
      },
      adminClient
    );

    // A) Unspecified dates with requireDates must NOT claim available
    const unspecifiedActive = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      { requireDates: true }
    );
    assert.equal(unspecifiedActive.availabilityState, "unspecified");
    assert.equal(unspecifiedActive.isAvailable, false);
    assert.equal(unspecifiedActive.checkedCheckIn, null);
    assert.equal(unspecifiedActive.checkedCheckOut, null);

    // B) Property-wide unavailable returns currently_unavailable even without dates & with free dates
    const unspecifiedClosed = await getPropertyAvailability(
      closedProp.id,
      anonClient,
      { requireDates: true }
    );
    assert.equal(unspecifiedClosed.availabilityState, "currently_unavailable");
    assert.equal(unspecifiedClosed.isAvailable, false);

    const freeDatesForClosed = await getPropertyAvailability(
      closedProp.id,
      anonClient,
      { checkIn: cancelledInDate, checkOut: cancelledOutDate }
    );
    assert.equal(freeDatesForClosed.availabilityState, "currently_unavailable");
    assert.equal(freeDatesForClosed.isAvailable, false);

    // C) Draft property returns unpublished
    const draftAvail = await getPropertyAvailability(draftProp.id, anonClient, {
      checkIn: cancelledInDate,
      checkOut: cancelledOutDate,
    });
    assert.equal(draftAvail.availabilityState, "unpublished");
    assert.equal(draftAvail.isAvailable, false);

    // D) Overlapping manual reservation -> excluded in search AND booked on detail
    const overlapResSearch = await getProperties(
      { location: locationLabel, checkIn: resInDate, checkOut: resOutDate },
      anonClient
    );
    assert.equal(overlapResSearch.total, 0);

    const overlapResDetail = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      {
        checkIn: addDaysToYYYYMMDD(resInDate, 1),
        checkOut: addDaysToYYYYMMDD(resOutDate, 1),
      }
    );
    assert.equal(overlapResDetail.availabilityState, "booked");
    assert.equal(overlapResDetail.isAvailable, false);

    // E) Check-out exclusivity: arriving ON resOutDate succeeds in search AND detail!
    const checkoutArrivalOut = addDaysToYYYYMMDD(resOutDate, 2);
    const checkoutSearch = await getProperties(
      {
        location: locationLabel,
        checkIn: resOutDate,
        checkOut: checkoutArrivalOut,
      },
      anonClient
    );
    assert.deepEqual(
      checkoutSearch.items.map((item) => item.id),
      [activeProp.id]
    );

    const checkoutDetail = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      {
        checkIn: resOutDate,
        checkOut: checkoutArrivalOut,
      }
    );
    assert.equal(checkoutDetail.availabilityState, "available");
    assert.equal(checkoutDetail.isAvailable, true);
    assert.equal(checkoutDetail.checkedNights, 2);

    // Arriving before and checking out ON resInDate also succeeds!
    const preCheckIn = addDaysToYYYYMMDD(resInDate, -2);
    const beforeDetail = await getPropertyAvailability(activeProp.id, anonClient, {
      checkIn: preCheckIn,
      checkOut: resInDate,
    });
    assert.equal(beforeDetail.availabilityState, "available");
    assert.equal(beforeDetail.isAvailable, true);

    // F) Overlapping admin block -> excluded in search AND booked on detail
    const adminBlockSearch = await getProperties(
      {
        location: locationLabel,
        checkIn: blockInDate,
        checkOut: blockOutDate,
      },
      anonClient
    );
    assert.equal(adminBlockSearch.total, 0);

    const adminBlockDetail = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      {
        checkIn: blockInDate,
        checkOut: blockOutDate,
      }
    );
    assert.equal(adminBlockDetail.availabilityState, "booked");
    assert.equal(adminBlockDetail.isAvailable, false);

    // G) Legacy single-day block -> excluded across range containing legacyDate
    const legacyRangeSearch = await getProperties(
      {
        location: locationLabel,
        checkIn: legacyDate,
        checkOut: legacyNextDate,
      },
      anonClient
    );
    assert.equal(legacyRangeSearch.total, 0);

    const legacyRangeDetail = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      {
        checkIn: legacyDate,
        checkOut: legacyNextDate,
      }
    );
    assert.equal(legacyRangeDetail.availabilityState, "booked");
    assert.equal(legacyRangeDetail.isAvailable, false);

    // H) Cancelled & Checked-out stays do NOT block search or detail
    const cancelledSearch = await getProperties(
      {
        location: locationLabel,
        checkIn: cancelledInDate,
        checkOut: cancelledOutDate,
      },
      anonClient
    );
    assert.deepEqual(
      cancelledSearch.items.map((item) => item.id),
      [activeProp.id]
    );

    const cancelledDetail = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      {
        checkIn: cancelledInDate,
        checkOut: cancelledOutDate,
      }
    );
    assert.equal(cancelledDetail.availabilityState, "available");
    assert.equal(cancelledDetail.isAvailable, true);

    const checkedOutDetail = await getPropertyAvailability(
      activeProp.id,
      anonClient,
      {
        checkIn: checkedOutInDate,
        checkOut: checkedOutOutDate,
      }
    );
    assert.equal(checkedOutDetail.availabilityState, "available");
    assert.equal(checkedOutDetail.isAvailable, true);

    // I) Invalid date range throws explicit ServiceError VALIDATION (fails closed)
    await assert.rejects(
      () =>
        getPropertyAvailability(activeProp.id, anonClient, {
          checkIn: resOutDate,
          checkOut: resInDate,
        }),
      (err: unknown) => isServiceError(err) && err.code === "VALIDATION"
    );

    await assert.rejects(
      () =>
        getPropertyAvailability(activeProp.id, anonClient, {
          checkOut: resOutDate,
        }),
      (err: unknown) => isServiceError(err) && err.code === "VALIDATION"
    );

    // J) Public PII non-exposure verification across all public APIs/RPCs
    const publicBlocked = await getPublicBlockedDates(
      { propertyId: activeProp.id },
      anonClient
    );
    const unavailableRpcIds = await getUnavailablePropertyIds(
      resInDate,
      resOutDate,
      anonClient
    );
    const rawAnonRes = await anonClient
      .from("property_reservations")
      .select("*");

    assert.equal(rawAnonRes.data?.length ?? 0, 0);
    assert.ok(unavailableRpcIds.includes(activeProp.id));

    const publicPayload = JSON.stringify({
      overlapResDetail,
      publicBlocked,
      unavailableRpcIds,
      searchItems: cancelledSearch.items,
    });
    assert.ok(!publicPayload.includes("CONFIDENTIAL_PHASE4_GUEST"));
    assert.ok(!publicPayload.includes("+919999888877"));
    assert.ok(!publicPayload.includes("secret.phase4@example.com"));
    assert.ok(!publicPayload.includes("INTERNAL_NOTE_VIP_DO_NOT_EXPOSE"));
    assert.ok(!publicPayload.includes("INTERNAL_CONTRACTOR_SECRET"));
    assert.ok(!publicPayload.includes("LEGACY_SECRET_NAME"));
    assert.ok(!publicPayload.includes("9811122233"));
  } finally {
    for (const blockId of legacyBlockIds) {
      await deleteBlockedDate(blockId, adminClient).catch(() => {});
    }
    for (const propId of createdPropIds) {
      await deleteProperty(propId, adminClient).catch(() => {});
    }
  }
});
