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
} from "@/lib/services/availability";
import {
  createProperty,
  deleteProperty,
  getProperties,
} from "@/lib/services/properties";
import {
  cancelReservation,
  createReservation,
  getAdminReservationById,
  getAdminReservations,
  getUnavailablePropertyIds,
  updateReservation,
} from "@/lib/services/reservations";
import { addDaysToYYYYMMDD, formatLocalDateYYYYMMDD } from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  doBookingIntervalsOverlap,
  formatTimestampInTimeZone,
  getOccupiedNights,
  inspectLocalDateTime,
  isValidTimeZone,
  localDateTimeToIso,
  validateCheckInDateTime,
  validateCheckOutDateTime,
} from "@/lib/utils/reservation-date";
import {
  parseSearchQueryParams,
  serializeSearchQueryParams,
} from "@/lib/utils/search-filters";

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
// Pure Unit Tests: Timezone & Date Utilities + Search Filter Serialization
// ============================================================================

test("Reservation date/time utilities handle IST, UTC boundaries, invalid zones, and DST", () => {
  assert.equal(isValidTimeZone(DEFAULT_RESERVATION_TIMEZONE), true);
  assert.equal(isValidTimeZone("America/New_York"), true);
  assert.equal(isValidTimeZone("UTC"), true);
  assert.equal(isValidTimeZone("IST"), false);
  assert.equal(isValidTimeZone("Mars/Olympus_Mons"), false);

  // Normal Asia/Kolkata (+05:30) conversion
  const checkInIso = localDateTimeToIso({
    date: "2026-12-10",
    time: "14:00",
    timeZone: "Asia/Kolkata",
  });
  const checkOutIso = localDateTimeToIso({
    date: "2026-12-13",
    time: "11:00",
    timeZone: "Asia/Kolkata",
  });
  assert.equal(checkInIso, "2026-12-10T08:30:00.000Z");
  assert.equal(checkOutIso, "2026-12-13T05:30:00.000Z");

  // Midnight boundary & UTC date change (00:00 and 01:30 IST -> previous UTC calendar date)
  const istMidnightIso = localDateTimeToIso({
    date: "2026-12-10",
    time: "00:00",
    timeZone: "Asia/Kolkata",
  });
  assert.equal(istMidnightIso, "2026-12-09T18:30:00.000Z");
  const formattedMidnight = formatTimestampInTimeZone(
    istMidnightIso,
    "Asia/Kolkata"
  );
  assert.equal(formattedMidnight.date, "2026-12-10");
  assert.equal(formattedMidnight.time, "00:00");

  // Format back in property timezone
  const formattedIn = formatTimestampInTimeZone(checkInIso, "Asia/Kolkata");
  assert.equal(formattedIn.date, "2026-12-10");
  assert.equal(formattedIn.time, "14:00");

  // Occupied nights under [check-in, check-out) semantics exclude checkout date
  assert.deepEqual(
    getOccupiedNights(checkInIso, checkOutIso, "Asia/Kolkata"),
    ["2026-12-10", "2026-12-11", "2026-12-12"]
  );
  assert.deepEqual(getOccupiedNights("2026-12-10", "2026-12-13"), [
    "2026-12-10",
    "2026-12-11",
    "2026-12-12",
  ]);

  // Same-day block occupies its single calendar date
  const sameDayStart = localDateTimeToIso({
    date: "2026-12-10",
    time: "10:00",
    timeZone: "Asia/Kolkata",
  });
  const sameDayEnd = localDateTimeToIso({
    date: "2026-12-10",
    time: "18:00",
    timeZone: "Asia/Kolkata",
  });
  assert.deepEqual(
    getOccupiedNights(sameDayStart, sameDayEnd, "Asia/Kolkata"),
    ["2026-12-10"]
  );

  // Invalid date / invalid time / invalid timezone never silently succeed
  assert.equal(
    validateCheckInDateTime("2026-02-30", "14:00", "Asia/Kolkata").status,
    "invalid"
  );
  assert.equal(
    validateCheckOutDateTime("2026-12-10", "25:00", "Asia/Kolkata").status,
    "invalid"
  );
  assert.throws(() =>
    localDateTimeToIso({
      date: "2026-12-10",
      time: "14:00",
      timeZone: "Not/ATimezone",
    })
  );

  // DST spring-forward nonexistent gap (2026-03-08 02:30 in America/New_York)
  const dstGap = inspectLocalDateTime(
    "2026-03-08",
    "02:30",
    "America/New_York"
  );
  assert.equal(dstGap.status, "nonexistent");
  assert.throws(() =>
    localDateTimeToIso({
      date: "2026-03-08",
      time: "02:30",
      timeZone: "America/New_York",
    })
  );

  // DST fall-back ambiguous fold (2026-11-01 01:30 in America/New_York occurs twice)
  const dstFold = inspectLocalDateTime(
    "2026-11-01",
    "01:30",
    "America/New_York"
  );
  assert.equal(dstFold.status, "ambiguous");
  assert.equal(dstFold.candidates?.length, 2);
  assert.equal(
    localDateTimeToIso({
      date: "2026-11-01",
      time: "01:30",
      timeZone: "America/New_York",
      disambiguate: "earlier",
    }),
    "2026-11-01T05:30:00.000Z"
  );
  assert.equal(
    localDateTimeToIso({
      date: "2026-11-01",
      time: "01:30",
      timeZone: "America/New_York",
      disambiguate: "later",
    }),
    "2026-11-01T06:30:00.000Z"
  );
  assert.throws(() =>
    localDateTimeToIso({
      date: "2026-11-01",
      time: "01:30",
      timeZone: "America/New_York",
      rejectAmbiguous: true,
    })
  );

  // Interval overlap [start, end)
  assert.equal(
    doBookingIntervalsOverlap(
      "2026-12-10T08:30:00.000Z",
      "2026-12-13T05:30:00.000Z",
      "2026-12-13T05:30:00.000Z",
      "2026-12-15T05:30:00.000Z"
    ),
    false
  );
  assert.equal(
    doBookingIntervalsOverlap(
      "2026-12-10T08:30:00.000Z",
      "2026-12-13T05:30:00.000Z",
      "2026-12-12T10:30:00.000Z",
      "2026-12-15T05:30:00.000Z"
    ),
    true
  );
});

test("Search URL parsing & serialization preserves checkIn + checkOut across filters and rejects invalid ranges", () => {
  const parsedRange = parseSearchQueryParams(
    new URLSearchParams(
      "location=Goa&type=Villa&checkIn=2026-12-10&checkOut=2026-12-14&budget=₹2,000–₹5,000&sort=Top rated&page=2"
    )
  );
  assert.equal(parsedRange.validationError, null);
  assert.equal(parsedRange.filters.checkIn, "2026-12-10");
  assert.equal(parsedRange.filters.checkOut, "2026-12-14");
  assert.equal(parsedRange.filters.date, null);
  assert.equal(parsedRange.page, 2);

  // Updating budget/sort/page preserves checkIn + checkOut
  const updatedQuery = serializeSearchQueryParams(
    {
      ...parsedRange.filters,
      sort: "Price: low to high",
      budget: "₹5,000–₹10,000",
    },
    3
  );
  const reparsed = parseSearchQueryParams(new URLSearchParams(updatedQuery));
  assert.equal(reparsed.filters.checkIn, "2026-12-10");
  assert.equal(reparsed.filters.checkOut, "2026-12-14");
  assert.equal(reparsed.filters.sort, "Price: low to high");
  assert.equal(reparsed.page, 3);

  // Legacy single-date search compatibility
  const legacyDateParsed = parseSearchQueryParams(
    new URLSearchParams("location=Delhi&date=2026-12-20")
  );
  assert.equal(legacyDateParsed.validationError, null);
  assert.equal(legacyDateParsed.filters.date, "2026-12-20");
  assert.equal(legacyDateParsed.filters.checkIn, null);
  assert.equal(legacyDateParsed.filters.checkOut, null);

  // checkOut without checkIn is rejected explicitly
  const orphanCheckout = parseSearchQueryParams(
    new URLSearchParams("location=Goa&checkOut=2026-12-14")
  );
  assert.ok(orphanCheckout.validationError);

  // checkOut <= checkIn is rejected explicitly
  const invertedDates = parseSearchQueryParams(
    new URLSearchParams("checkIn=2026-12-14&checkOut=2026-12-12")
  );
  assert.ok(invertedDates.validationError);
});

// ============================================================================
// Integration Tests against Isolated PostgreSQL + PostgREST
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

test("Phase 2 reservation service, cross-table locks, search date ranges & security", async (t) => {
  const today = formatLocalDateYYYYMMDD();
  const d1 = addDaysToYYYYMMDD(today, 1);
  const d2 = addDaysToYYYYMMDD(today, 2);
  const d9 = addDaysToYYYYMMDD(today, 9);
  const d10 = addDaysToYYYYMMDD(today, 10);
  const d11 = addDaysToYYYYMMDD(today, 11);
  const d12 = addDaysToYYYYMMDD(today, 12);
  const d13 = addDaysToYYYYMMDD(today, 13);
  const d14 = addDaysToYYYYMMDD(today, 14);
  const d15 = addDaysToYYYYMMDD(today, 15);
  const d20 = addDaysToYYYYMMDD(today, 20);
  const d21 = addDaysToYYYYMMDD(today, 21);
  const d22 = addDaysToYYYYMMDD(today, 22);
  const d30 = addDaysToYYYYMMDD(today, 30);
  const d32 = addDaysToYYYYMMDD(today, 32);
  const d35 = addDaysToYYYYMMDD(today, 35);

  const propMain = await createProperty(
    {
      title: "Phase2 Main Villa",
      location: "Udaipur",
      category: "Villa",
      price: 5500,
      availability: true,
      isPublished: true,
    },
    adminClient
  );
  const propFree = await createProperty(
    {
      title: "Phase2 Free Villa",
      location: "Udaipur",
      category: "Villa",
      price: 4500,
      availability: true,
      isPublished: true,
    },
    adminClient
  );
  const propLegacy = await createProperty(
    {
      title: "Phase2 Legacy Cottage",
      location: "Udaipur",
      category: "Cottage",
      price: 3800,
      availability: true,
      isPublished: true,
    },
    adminClient
  );
  const propDraft = await createProperty(
    {
      title: "Phase2 Draft Sanctuary",
      location: "Udaipur",
      category: "Villa",
      price: 9200,
      availability: true,
      isPublished: false,
    },
    adminClient
  );

  const legacyBlock = await addBlockedDate(
    {
      propertyId: propLegacy.id,
      date: d21,
      reason: "Booked",
      guestName: "Legacy Guest",
      guestPhone: "9811111111",
      status: "Confirmed",
    },
    adminClient
  );

  try {
    let manualId = "";
    let blockId = "";

    await t.test("Reservation CRUD, validation, partial updates & cancellation history", async () => {
      // Invalid manual booking without guest name rejected
      await assert.rejects(
        () =>
          createReservation(
            {
              propertyId: propMain.id,
              source: "manual_booking",
              checkInAt: localDateTimeToIso({ date: d10, time: "14:00" }),
              checkOutAt: localDateTimeToIso({ date: d13, time: "11:00" }),
              guestName: "   ",
            },
            adminClient
          ),
        (err) => isServiceError(err) && err.code === "VALIDATION"
      );

      // Invalid check-out <= check-in rejected
      await assert.rejects(
        () =>
          createReservation(
            {
              propertyId: propMain.id,
              source: "admin_block",
              checkInAt: localDateTimeToIso({ date: d13, time: "14:00" }),
              checkOutAt: localDateTimeToIso({ date: d10, time: "11:00" }),
            },
            adminClient
          ),
        (err) => isServiceError(err) && err.code === "VALIDATION"
      );

      // Create manual_booking
      const createdManual = await createReservation(
        {
          propertyId: propMain.id,
          source: "manual_booking",
          status: "Pending",
          checkInAt: localDateTimeToIso({ date: d10, time: "14:00" }),
          checkOutAt: localDateTimeToIso({ date: d13, time: "11:00" }),
          timezone: "Asia/Kolkata",
          guestName: "Neha Kapoor",
          guestPhone: "+919822222222",
          guestEmail: "neha@example.com",
          reason: "Booked",
          notes: "Early check-in requested",
        },
        adminClient
      );
      manualId = createdManual.id;
      assert.equal(createdManual.source, "manual_booking");
      assert.equal(createdManual.status, "Pending");
      assert.equal(createdManual.notes, "Early check-in requested");

      // Create admin_block without guest details
      const createdBlock = await createReservation(
        {
          propertyId: propMain.id,
          source: "admin_block",
          status: "Confirmed",
          checkInAt: localDateTimeToIso({ date: d30, time: "14:00" }),
          checkOutAt: localDateTimeToIso({ date: d32, time: "11:00" }),
          reason: "Maintenance",
          notes: "Pool servicing",
        },
        adminClient
      );
      blockId = createdBlock.id;
      assert.equal(createdBlock.guestName, null);
      assert.equal(createdBlock.reason, "Maintenance");

      // Retrieve single + paginated filtered list
      const fetched = await getAdminReservationById(manualId, adminClient);
      assert.equal(fetched?.guestName, "Neha Kapoor");
      assert.equal(fetched?.guestEmail, "neha@example.com");

      const listPage = await getAdminReservations(
        {
          propertyId: propMain.id,
          status: "Pending",
          fromDate: d9,
          toDate: d14,
          page: 1,
          pageSize: 10,
        },
        adminClient
      );
      assert.equal(listPage.total, 1);
      assert.equal(listPage.items[0].id, manualId);

      // Partial update of notes & status preserves guest details
      const updatedNotes = await updateReservation(
        manualId,
        { status: "Confirmed", notes: "Confirmed airport transfer" },
        adminClient
      );
      assert.equal(updatedNotes.status, "Confirmed");
      assert.equal(updatedNotes.guestName, "Neha Kapoor");
      assert.equal(updatedNotes.guestPhone, "+919822222222");
      assert.equal(updatedNotes.notes, "Confirmed airport transfer");

      // Partial update of guest phone and date range
      const updatedDates = await updateReservation(
        manualId,
        {
          guestPhone: "+919833333333",
          checkOutAt: localDateTimeToIso({ date: d14, time: "11:00" }),
        },
        adminClient
      );
      assert.equal(updatedDates.guestPhone, "+919833333333");
      assert.equal(
        formatTimestampInTimeZone(updatedDates.checkOutAt, "Asia/Kolkata").date,
        d14
      );

      // Cancel preserves record and guest history
      const cancelled = await cancelReservation(blockId, adminClient);
      assert.equal(cancelled.status, "Cancelled");
      assert.equal(cancelled.notes, "Pool servicing");

      // Reactivate cancelled block cleanly when slot is free
      const reactivated = await updateReservation(
        blockId,
        { status: "Confirmed" },
        adminClient
      );
      assert.equal(reactivated.status, "Confirmed");
    });

    await t.test("Cross-table conflicts, concurrency & property transfer checks", async () => {
      // New reservation overlapping legacy block on propLegacy (d21) -> rejected with CONFLICT
      await assert.rejects(
        () =>
          createReservation(
            {
              propertyId: propLegacy.id,
              source: "manual_booking",
              checkInAt: localDateTimeToIso({ date: d20, time: "14:00" }),
              checkOutAt: localDateTimeToIso({ date: d22, time: "11:00" }),
              guestName: "Conflict Over Legacy",
            },
            adminClient
          ),
        (err) => isServiceError(err) && err.code === "CONFLICT"
      );

      // Legacy block overlapping active reservation on propMain (d10..d14) -> rejected with CONFLICT
      await assert.rejects(
        () =>
          addBlockedDate(
            {
              propertyId: propMain.id,
              date: d12,
              reason: "Booked",
              guestName: "Conflict Over Reservation",
            },
            adminClient
          ),
        (err) => isServiceError(err) && err.code === "CONFLICT"
      );

      // Adjacent checkout morning on legacy block (d14 is checkout date of manualId) succeeds
      const adjLegacy = await addBlockedDate(
        {
          propertyId: propMain.id,
          date: d14,
          reason: "Owner blocked",
          guestName: "Owner",
        },
        adminClient
      );
      assert.equal(adjLegacy.date, d14);
      await deleteBlockedDate(adjLegacy.id, adminClient);

      // Property ID update onto propLegacy overlapping d21 -> rejected with CONFLICT
      await assert.rejects(
        () =>
          updateReservation(
            blockId,
            {
              propertyId: propLegacy.id,
              checkInAt: localDateTimeToIso({ date: d20, time: "14:00" }),
              checkOutAt: localDateTimeToIso({ date: d22, time: "11:00" }),
            },
            adminClient
          ),
        (err) => isServiceError(err) && err.code === "CONFLICT"
      );

      // Concurrent conflicting write across property_reservations + property_unavailable_dates on propFree at d35
      const [rRes, dRes] = await Promise.allSettled([
        createReservation(
          {
            propertyId: propFree.id,
            source: "manual_booking",
            checkInAt: localDateTimeToIso({ date: d35, time: "14:00" }),
            checkOutAt: localDateTimeToIso({
              date: addDaysToYYYYMMDD(today, 37),
              time: "11:00",
            }),
            guestName: "Race Reservation",
          },
          adminClient
        ),
        addBlockedDate(
          {
            propertyId: propFree.id,
            date: d35,
            reason: "Booked",
            guestName: "Race Legacy",
          },
          adminClient
        ),
      ]);

      const settledOk = [rRes, dRes].filter((x) => x.status === "fulfilled");
      const settledErr = [rRes, dRes].filter((x) => x.status === "rejected");
      assert.equal(settledOk.length, 1);
      assert.equal(settledErr.length, 1);
      assert.ok(
        isServiceError((settledErr[0] as PromiseRejectedResult).reason) &&
          ((settledErr[0] as PromiseRejectedResult).reason as { code: string })
            .code === "CONFLICT"
      );

      // Cleanup race winner so propFree stays free for search tests
      if (rRes.status === "fulfilled") {
        await cancelReservation(rRes.value.id, adminClient);
      }
      if (dRes.status === "fulfilled") {
        await deleteBlockedDate(dRes.value.id, adminClient);
      }
    });

    await t.test("Date-range search engine, BookingCard availability & security guarantees", async () => {
      // Reserve draft property at d10..d13 (must never leak in anon search/RPC)
      await createReservation(
        {
          propertyId: propDraft.id,
          source: "manual_booking",
          checkInAt: localDateTimeToIso({ date: d10, time: "14:00" }),
          checkOutAt: localDateTimeToIso({ date: d13, time: "11:00" }),
          guestName: "Draft Secret Guest",
          notes: "Confidential",
        },
        adminClient
      );

      // Range covering intermediate night d12 (d11 -> d13) excludes propMain, keeps propFree & propLegacy
      const resMid = await getProperties(
        { location: "Udaipur", checkIn: d11, checkOut: d13 },
        anonClient
      );
      const idsMid = resMid.items.map((p) => p.id);
      assert.ok(!idsMid.includes(propMain.id));
      assert.ok(!idsMid.includes(propDraft.id));
      assert.ok(idsMid.includes(propFree.id));
      assert.ok(idsMid.includes(propLegacy.id));

      // Range starting at check-out date d14 (d14 -> d15) INCLUDES propMain under [check-in, check-out)
      const resAdj = await getProperties(
        { location: "Udaipur", checkIn: d14, checkOut: d15 },
        anonClient
      );
      assert.ok(resAdj.items.some((p) => p.id === propMain.id));

      // Range ending on legacy blocked date d21 (d20 -> d21) INCLUDES propLegacy (checkout morning)
      const resLegacyCheckout = await getProperties(
        { location: "Udaipur", checkIn: d20, checkOut: d21 },
        anonClient
      );
      assert.ok(resLegacyCheckout.items.some((p) => p.id === propLegacy.id));

      // Range spanning legacy blocked date d21 (d20 -> d22) EXCLUDES propLegacy
      const resLegacyBlocked = await getProperties(
        { location: "Udaipur", checkIn: d20, checkOut: d22 },
        anonClient
      );
      assert.ok(!resLegacyBlocked.items.some((p) => p.id === propLegacy.id));

      // Cancelling manualId restores propMain availability for d11 -> d13
      await cancelReservation(manualId, adminClient);
      const resAfterCancel = await getProperties(
        { location: "Udaipur", checkIn: d11, checkOut: d13 },
        anonClient
      );
      assert.ok(resAfterCancel.items.some((p) => p.id === propMain.id));

      // Checked-out status also does not block search
      await updateReservation(
        blockId,
        { status: "Checked-out" },
        adminClient
      );
      const resAfterCheckout = await getProperties(
        { location: "Udaipur", checkIn: d30, checkOut: d32 },
        anonClient
      );
      assert.ok(resAfterCheckout.items.some((p) => p.id === propMain.id));

      // Legacy single-date search compatibility (?date=d21)
      const legacySingle = await getProperties(
        { location: "Udaipur", date: d21 },
        anonClient
      );
      assert.ok(!legacySingle.items.some((p) => p.id === propLegacy.id));

      // checkOut without checkIn rejects cleanly
      await assert.rejects(
        () => getProperties({ location: "Udaipur", checkOut: d15 }, anonClient),
        (err) => isServiceError(err) && err.code === "VALIDATION"
      );

      // BookingCard availability helper reflects active today reservation
      const avBefore = await getPropertyAvailability(propFree.id, anonClient);
      assert.equal(avBefore.availabilityState, "available");

      const todayRes = await createReservation(
        {
          propertyId: propFree.id,
          source: "manual_booking",
          status: "Checked-in",
          checkInAt: localDateTimeToIso({ date: today, time: "12:00" }),
          checkOutAt: localDateTimeToIso({ date: d2, time: "11:00" }),
          guestName: "Current Guest",
        },
        adminClient
      );
      const avBooked = await getPropertyAvailability(propFree.id, anonClient);
      assert.equal(avBooked.availabilityState, "booked");
      assert.equal(avBooked.isAvailable, false);
      await cancelReservation(todayRes.id, adminClient);

      // Tomorrow-only reservation leaves today available
      const tmrwRes = await createReservation(
        {
          propertyId: propFree.id,
          source: "manual_booking",
          status: "Confirmed",
          checkInAt: localDateTimeToIso({ date: d1, time: "14:00" }),
          checkOutAt: localDateTimeToIso({ date: d2, time: "11:00" }),
          guestName: "Tomorrow Guest",
        },
        adminClient
      );
      const avTodayFree = await getPropertyAvailability(propFree.id, anonClient);
      assert.equal(avTodayFree.availabilityState, "available");
      await cancelReservation(tmrwRes.id, adminClient);

      // Security checks: anon & non-admin denied on private reservation endpoints
      await assert.rejects(
        () => getAdminReservations({}, anonClient),
        (err) => isServiceError(err) && err.code === "FORBIDDEN"
      );
      await assert.rejects(
        () => getAdminReservationById(manualId, anonClient),
        (err) => isServiceError(err) && err.code === "FORBIDDEN"
      );
      await assert.rejects(
        () => getAdminReservations({}, userClient),
        (err) => isServiceError(err) && err.code === "FORBIDDEN"
      );
      await assert.rejects(
        () => getAdminReservationById(manualId, userClient),
        (err) => isServiceError(err) && err.code === "FORBIDDEN"
      );

      const rpcIds = await getUnavailablePropertyIds(d10, d13, anonClient);
      assert.ok(!rpcIds.includes(propDraft.id));
    });
  } finally {
    await deleteBlockedDate(legacyBlock.id, adminClient).catch(() => {});
    await deleteProperty(propDraft.id, adminClient).catch(() => {});
    await deleteProperty(propLegacy.id, adminClient).catch(() => {});
    await deleteProperty(propFree.id, adminClient).catch(() => {});
    await deleteProperty(propMain.id, adminClient).catch(() => {});
  }
});
