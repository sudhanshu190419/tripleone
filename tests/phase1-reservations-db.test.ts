import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/types/database";
import type { AppSupabaseClient } from "@/lib/types/domain";
import { createProperty, deleteProperty } from "@/lib/services/properties";
import {
  addBlockedDate,
  deleteBlockedDate,
  getPublicBlockedDates,
} from "@/lib/services/availability";
import { addDaysToYYYYMMDD, formatLocalDateYYYYMMDD } from "@/lib/utils/date";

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

function makeIstIso(dateYyyyMmDd: string, hhmmss: string): string {
  return `${dateYyyyMmDd}T${hhmmss}+05:30`;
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

test("Manual reservations DB, concurrency, legacy compatibility & public range RPC", async (t) => {
  const today = formatLocalDateYYYYMMDD();
  const d10 = addDaysToYYYYMMDD(today, 10);
  const d12 = addDaysToYYYYMMDD(today, 12);
  const d13 = addDaysToYYYYMMDD(today, 13);
  const d15 = addDaysToYYYYMMDD(today, 15);
  const d20 = addDaysToYYYYMMDD(today, 20);
  const d21 = addDaysToYYYYMMDD(today, 21);
  const d22 = addDaysToYYYYMMDD(today, 22);
  const d30 = addDaysToYYYYMMDD(today, 30);
  const d33 = addDaysToYYYYMMDD(today, 33);

  const propMain = await createProperty(
    {
      title: "Phase1 Res Main Villa",
      location: "Delhi",
      category: "Villa",
      price: 5500,
      availability: true,
      isPublished: true,
    },
    adminClient
  );
  const propLegacy = await createProperty(
    {
      title: "Phase1 Legacy Cottage",
      location: "Goa",
      category: "Cottage",
      price: 4200,
      availability: true,
      isPublished: true,
    },
    adminClient
  );
  const propDraft = await createProperty(
    {
      title: "Phase1 Draft Estate",
      location: "Noida",
      category: "Villa",
      price: 8900,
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
    await t.test("Concurrent overlapping reservation inserts cannot both succeed", async () => {
      const [resA, resB] = await Promise.all([
        adminClient
          .from("property_reservations")
          .insert({
            property_id: propMain.id,
            source: "manual_booking",
            status: "Confirmed",
            check_in_at: makeIstIso(d10, "14:00:00"),
            check_out_at: makeIstIso(d13, "11:00:00"),
            timezone: "Asia/Kolkata",
            guest_name: "Concurrent Guest A",
            guest_phone: "+919800000001",
            guest_email: "guesta@example.com",
            reason: "Booked",
            notes: "Private note A",
          })
          .select("*")
          .single(),
        adminClient
          .from("property_reservations")
          .insert({
            property_id: propMain.id,
            source: "manual_booking",
            status: "Pending",
            check_in_at: makeIstIso(d12, "16:00:00"),
            check_out_at: makeIstIso(d15, "11:00:00"),
            timezone: "Asia/Kolkata",
            guest_name: "Concurrent Guest B",
            reason: "Booked",
            notes: "Private note B",
          })
          .select("*")
          .single(),
      ]);

      const successes = [resA, resB].filter((r) => !r.error && r.data);
      const failures = [resA, resB].filter((r) => Boolean(r.error));

      assert.equal(successes.length, 1);
      assert.equal(failures.length, 1);
      assert.equal(failures[0].error?.code, "23P01");
    });

    await t.test("Adjacent turnover succeeds, draft reservation stays hidden from anon, and RPC returns zero PII", async () => {
      // Cancel any existing block on d13..d15 doesn't exist if d10..d13 won; ensure clean adjacent test at d30..d33
      const adj1 = await adminClient
        .from("property_reservations")
        .insert({
          property_id: propMain.id,
          source: "admin_block",
          status: "Confirmed",
          check_in_at: makeIstIso(d30, "14:00:00"),
          check_out_at: makeIstIso(d33, "11:00:00"),
          timezone: "Asia/Kolkata",
          reason: "Maintenance",
          notes: "Deep clean",
        })
        .select("*")
        .single();
      assert.equal(adj1.error, null);

      const d35 = addDaysToYYYYMMDD(today, 35);
      const adj2 = await adminClient
        .from("property_reservations")
        .insert({
          property_id: propMain.id,
          source: "manual_booking",
          status: "Confirmed",
          check_in_at: makeIstIso(d33, "11:00:00"),
          check_out_at: makeIstIso(d35, "11:00:00"),
          timezone: "Asia/Kolkata",
          guest_name: "Turnaround Guest",
        })
        .select("*")
        .single();
      assert.equal(adj2.error, null);

      // Reserve draft property at d30..d33
      const draftRes = await adminClient
        .from("property_reservations")
        .insert({
          property_id: propDraft.id,
          source: "manual_booking",
          status: "Confirmed",
          check_in_at: makeIstIso(d30, "14:00:00"),
          check_out_at: makeIstIso(d33, "11:00:00"),
          timezone: "Asia/Kolkata",
          guest_name: "Draft Hidden Guest",
          notes: "Secret",
        })
        .select("*")
        .single();
      assert.equal(draftRes.error, null);

      // Anon public range query for d30..d33 includes propMain, excludes propDraft, returns ONLY property_id
      const rpcRes = await anonClient.rpc("get_unavailable_property_ids", {
        p_check_in: d30,
        p_check_out: d33,
      });
      assert.equal(rpcRes.error, null);
      const rows = rpcRes.data ?? [];
      assert.ok(rows.some((r) => r.property_id === propMain.id));
      assert.ok(!rows.some((r) => r.property_id === propDraft.id));
      for (const row of rows) {
        assert.deepEqual(Object.keys(row), ["property_id"]);
      }

      // Cancel adj1; now d30..d33 is free for propMain!
      const cancelRes = await adminClient
        .from("property_reservations")
        .update({ status: "Cancelled" })
        .eq("id", adj1.data!.id);
      assert.equal(cancelRes.error, null);

      const rpcAfterCancel = await anonClient.rpc(
        "get_unavailable_property_ids",
        {
          p_check_in: d30,
          p_check_out: d33,
        }
      );
      assert.equal(rpcAfterCancel.error, null);
      assert.ok(
        !(rpcAfterCancel.data ?? []).some((r) => r.property_id === propMain.id)
      );
    });

    await t.test("Legacy property_unavailable_dates & existing RPC preserved", async () => {
      const legacyBlocked = await getPublicBlockedDates(
        { propertyId: propLegacy.id },
        anonClient
      );
      assert.ok(legacyBlocked.some((b) => b.date === d21));

      // Night of d21 is occupied: [d20, d22) -> unavailable; [d20, d21) checkout morning -> available
      const overlapLegacy = await anonClient.rpc(
        "get_unavailable_property_ids",
        {
          p_check_in: d20,
          p_check_out: d22,
        }
      );
      assert.equal(overlapLegacy.error, null);
      assert.ok(
        (overlapLegacy.data ?? []).some((r) => r.property_id === propLegacy.id)
      );

      const checkoutLegacy = await anonClient.rpc(
        "get_unavailable_property_ids",
        {
          p_check_in: d20,
          p_check_out: d21,
        }
      );
      assert.equal(checkoutLegacy.error, null);
      assert.ok(
        !(checkoutLegacy.data ?? []).some((r) => r.property_id === propLegacy.id)
      );
    });

    await t.test("Anon and non-admin authenticated callers cannot read or mutate property_reservations", async () => {
      const anonRead = await anonClient
        .from("property_reservations")
        .select("*");
      assert.ok(anonRead.error);

      const userRead = await userClient
        .from("property_reservations")
        .select("*");
      assert.equal(userRead.error, null);
      assert.deepEqual(userRead.data, []);

      const userInsert = await userClient
        .from("property_reservations")
        .insert({
          property_id: propMain.id,
          source: "admin_block",
          check_in_at: makeIstIso(d20, "14:00:00"),
          check_out_at: makeIstIso(d21, "11:00:00"),
        });
      assert.ok(userInsert.error);
    });
  } finally {
    await deleteBlockedDate(legacyBlock.id, adminClient).catch(() => {});
    await deleteProperty(propDraft.id, adminClient).catch(() => {});
    await deleteProperty(propLegacy.id, adminClient).catch(() => {});
    await deleteProperty(propMain.id, adminClient).catch(() => {});
  }
});
