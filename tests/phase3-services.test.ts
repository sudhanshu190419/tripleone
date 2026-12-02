import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/types/database";
import type { AppSupabaseClient } from "@/lib/types/domain";
import {
  assignStayCategoryToProperty,
  createStayCategory,
  deleteStayCategory,
  getActiveStayCategoriesWithCounts,
  getAdminStayCategories,
  getAdminStayCategoryById,
  getPropertyIdsForStayCategoryId,
  getPropertyIdsForStayCategorySlug,
  getStayCategoriesForProperty,
  getStayCategoryBySlug,
  getStayCategoryIdsForProperty,
  getStayCategoryLocations,
  removeStayCategoryFromProperty,
  replacePropertyStayCategories,
  setStayCategoryActive,
  updateStayCategory,
} from "@/lib/services/stayCategories";
import {
  createProperty,
  getAdminProperties,
  getAdminPropertyById,
  getFeaturedProperties,
  getProperties,
  getPropertyById,
  updateProperty,
} from "@/lib/services/properties";
import {
  cleanupOrphanedStayCategoryImage,
  cleanupUnreferencedStayCategoryImages,
  extractManagedStoragePath,
  removeUnusedStayCategoryImage,
  replaceStayCategoryCoverImage,
  STAY_CATEGORY_IMAGES_BUCKET,
} from "@/lib/services/storage";
import { getPropertyAvailability } from "@/lib/services/availability";
import { addLocation, addCategory } from "@/lib/services/taxonomy";
import { ServiceError } from "@/lib/services/errors";

const JWT_SECRET =
  process.env.TEST_SUPABASE_JWT_SECRET ??
  "super-secret-jwt-token-with-at-least-32-characters-long";
const REST_TARGET = process.env.TEST_POSTGREST_URL ?? "http://127.0.0.1:55434";
const STORAGE_TARGET =
  process.env.TEST_STORAGE_URL ?? "http://127.0.0.1:55435";

const ADMIN_UID = "a1111111-1111-1111-1111-111111111111";
const NON_ADMIN_UID = "a2222222-2222-2222-2222-222222222222";

const SAMPLE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64"
);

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

before(async () => {
  proxyServer = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      let upstreamBase = REST_TARGET;
      let upstreamPath = reqUrl.pathname + reqUrl.search;

      if (reqUrl.pathname.startsWith("/rest/v1")) {
        upstreamBase = REST_TARGET;
        upstreamPath =
          (reqUrl.pathname.slice("/rest/v1".length) || "/") + reqUrl.search;
      } else if (reqUrl.pathname.startsWith("/storage/v1")) {
        upstreamBase = STORAGE_TARGET;
        upstreamPath =
          (reqUrl.pathname.slice("/storage/v1".length) || "/") + reqUrl.search;
      }

      const chunks: Buffer[] = [];
      for await (const chunk of req) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      const bodyBuffer = chunks.length > 0 ? Buffer.concat(chunks) : undefined;

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (!v || k === "host" || k === "connection" || k === "content-length") {
          continue;
        }
        headers.set(k, Array.isArray(v) ? v.join(",") : v);
      }

      const upstreamRes = await fetch(upstreamBase + upstreamPath, {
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
      const outBuf = Buffer.from(await upstreamRes.arrayBuffer());
      res.end(outBuf);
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
  process.env.NEXT_PUBLIC_SUPABASE_URL = gatewayUrl;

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

test("Phase 3 end-to-end backend service integration", async (t) => {
  const delhi = await addLocation("Delhi", adminClient);
  const newDelhi = await addLocation("New Delhi", adminClient);
  const dehradun = await addLocation("Dehradun", adminClient);
  await addCategory("Villa", adminClient);

  let romanticId = "";
  let luxuryId = "";
  let emptyCatId = "";
  let inactiveCatId = "";

  let propDelhiId = "";
  let propNewDelhiId = "";
  let propDehradunUnavailId = "";
  let propDehradunDraftId = "";
  let propLegacyId = "";

  await t.test("Stay Category CRUD & public retrieval", async () => {
    const romantic = await createStayCategory(
      {
        name: "Romantic Escapes",
        slug: "romantic-escapes",
        description: "Intimate villas",
        displayOrder: 1,
        isActive: true,
      },
      adminClient
    );
    const luxury = await createStayCategory(
      {
        name: "Luxury Stays",
        slug: "luxury-stays",
        displayOrder: 2,
        isActive: true,
      },
      adminClient
    );
    const emptyCat = await createStayCategory(
      {
        name: "Poolside Stays",
        slug: "poolside-stays",
        displayOrder: 3,
        isActive: true,
      },
      adminClient
    );
    const inactiveCat = await createStayCategory(
      {
        name: "Secret Preview",
        slug: "secret-preview",
        displayOrder: 4,
        isActive: false,
      },
      adminClient
    );

    romanticId = romantic.id;
    luxuryId = luxury.id;
    emptyCatId = emptyCat.id;
    inactiveCatId = inactiveCat.id;

    // Non-admin cannot create or view admin categories
    await assert.rejects(
      () =>
        createStayCategory(
          { name: "Hack", slug: "hack" },
          userClient
        ),
      (err: unknown) => err instanceof ServiceError && err.status === 403
    );
    await assert.rejects(
      () => getAdminStayCategories(anonClient),
      (err: unknown) => err instanceof ServiceError && err.status === 403
    );

    // Public slug lookups
    const fetchedActive = await getStayCategoryBySlug(
      "  Romantic-Escapes ",
      anonClient
    );
    assert.equal(fetchedActive?.id, romanticId);

    const fetchedInactive = await getStayCategoryBySlug(
      "secret-preview",
      anonClient
    );
    assert.equal(fetchedInactive, null);

    const fetchedInvalidSlug = await getStayCategoryBySlug(
      "bad slug!!",
      anonClient
    );
    assert.equal(fetchedInvalidSlug, null);

    const adminList = await getAdminStayCategories(adminClient);
    assert.equal(adminList.length, 4);

    const adminSingle = await getAdminStayCategoryById(
      inactiveCatId,
      adminClient
    );
    assert.equal(adminSingle?.slug, "secret-preview");

    const toggled = await setStayCategoryActive(emptyCatId, false, adminClient);
    assert.equal(toggled.isActive, false);
    await setStayCategoryActive(emptyCatId, true, adminClient);
  });

  await t.test("Property creation, location updates, and publishing", async () => {
    // 1. Canonical locationId save (omits isPublished -> DB default TRUE)
    const p1 = await createProperty(
      {
        title: "Delhi Heritage Suite",
        location: "Wrong Placeholder",
        locationId: delhi.id,
        category: "Villa",
        price: 5000,
        rating: 4.9,
        availability: true,
      },
      adminClient
    );
    assert.equal(p1.locationId, delhi.id);
    assert.equal(p1.location, "Delhi");
    assert.equal(p1.isPublished, true);
    propDelhiId = p1.id;

    // 2. Separate New Delhi property (must NOT merge with Delhi)
    const p2 = await createProperty(
      {
        title: "New Delhi Loft",
        location: "New Delhi",
        locationId: newDelhi.id,
        category: "Villa",
        price: 7000,
        rating: 4.8,
        availability: true,
        isPublished: true,
      },
      adminClient
    );
    propNewDelhiId = p2.id;

    // 3. Published but availability = false
    const p3 = await createProperty(
      {
        title: "Dehradun Retreat",
        location: "Dehradun",
        locationId: dehradun.id,
        category: "Villa",
        price: 4000,
        rating: 4.7,
        availability: false,
        isPublished: true,
      },
      adminClient
    );
    propDehradunUnavailId = p3.id;

    // 4. Draft (isPublished = false)
    const p4 = await createProperty(
      {
        title: "Dehradun Unpublished Draft",
        location: "Dehradun",
        locationId: dehradun.id,
        category: "Villa",
        price: 9000,
        rating: 5.0,
        availability: true,
        isPublished: false,
      },
      adminClient
    );
    propDehradunDraftId = p4.id;

    // 5. Legacy location-only create -> trigger maps exact Dehradun
    const p5 = await createProperty(
      {
        title: "Legacy Dehradun Cottage",
        location: "  dehradun ",
        category: "Villa",
        price: 3500,
        rating: 4.5,
      },
      adminClient
    );
    assert.equal(p5.locationId, dehradun.id);
    assert.equal(p5.location, "Dehradun");
    propLegacyId = p5.id;

    // Omitting locationId on partial update must preserve location_id!
    const updatedUnrelated = await updateProperty(
      propDelhiId,
      { price: 5200 },
      adminClient
    );
    assert.equal(updatedUnrelated.locationId, delhi.id);
    assert.equal(updatedUnrelated.location, "Delhi");
    assert.equal(updatedUnrelated.price, 5200);

    // Invalid locationId must be rejected
    await assert.rejects(
      () =>
        updateProperty(
          propDelhiId,
          { locationId: "99999999-9999-9999-9999-999999999999" },
          adminClient
        ),
      (err: unknown) => err instanceof ServiceError && err.code === "VALIDATION"
    );

    // Explicit NULL clears location_id, then re-bind back to Delhi
    const cleared = await updateProperty(
      propLegacyId,
      { locationId: null },
      adminClient
    );
    assert.equal(cleared.locationId, null);
    await updateProperty(propLegacyId, { locationId: delhi.id }, adminClient);
  });

  await t.test("Property <-> Stay Category assignments & atomic replacement", async () => {
    await assignStayCategoryToProperty(propDelhiId, romanticId, adminClient);
    await assignStayCategoryToProperty(propDelhiId, luxuryId, adminClient);
    await assignStayCategoryToProperty(propNewDelhiId, romanticId, adminClient);
    await assignStayCategoryToProperty(
      propDehradunUnavailId,
      romanticId,
      adminClient
    );
    await assignStayCategoryToProperty(
      propDehradunDraftId,
      romanticId,
      adminClient
    );

    // Duplicate assignment rejected
    await assert.rejects(
      () => assignStayCategoryToProperty(propDelhiId, romanticId, adminClient),
      (err: unknown) => err instanceof ServiceError && err.code === "DUPLICATE"
    );

    const catsForDelhi = await getStayCategoriesForProperty(
      propDelhiId,
      anonClient
    );
    assert.equal(catsForDelhi.length, 2);

    const catIdsForDelhi = await getStayCategoryIdsForProperty(
      propDelhiId,
      anonClient
    );
    assert.equal(catIdsForDelhi.length, 2);

    // Public caller only sees published property IDs for romantic slug
    const pubPropIds = await getPropertyIdsForStayCategorySlug(
      "romantic-escapes",
      anonClient
    );
    assert.ok(!pubPropIds.includes(propDehradunDraftId));
    assert.ok(pubPropIds.includes(propDelhiId));
    assert.ok(pubPropIds.includes(propDehradunUnavailId));

    // Remove & restore one assignment
    await removeStayCategoryFromProperty(propDelhiId, luxuryId, adminClient);
    assert.equal(
      (await getStayCategoryIdsForProperty(propDelhiId, adminClient)).length,
      1
    );

    // Atomic replacement succeeds
    const replaced = await replacePropertyStayCategories(
      propDelhiId,
      [romanticId, luxuryId, romanticId],
      adminClient
    );
    assert.equal(replaced.length, 2);

    // Atomic replacement failure with invalid category leaves prior links intact!
    await assert.rejects(
      () =>
        replacePropertyStayCategories(
          propDelhiId,
          [emptyCatId, "99999999-9999-9999-9999-999999999999"],
          adminClient
        ),
      (err: unknown) => err instanceof ServiceError && err.code === "VALIDATION"
    );
    const afterFailedReplace = await getStayCategoryIdsForProperty(
      propDelhiId,
      adminClient
    );
    assert.deepEqual(
      afterFailedReplace.sort(),
      [romanticId, luxuryId].sort()
    );

    const byCatId = await getPropertyIdsForStayCategoryId(
      romanticId,
      anonClient
    );
    assert.equal(byCatId.length, 3);
  });

  await t.test("RPC counts, filtering, pagination, publishing & availability", async () => {
    const withCounts = await getActiveStayCategoriesWithCounts(anonClient);
    assert.equal(withCounts.length, 3);
    assert.equal(withCounts[0].slug, "romantic-escapes");
    assert.equal(withCounts[0].propertyCount, 3); // Draft excluded! Unavailable included!
    assert.equal(withCounts[0].locationCount, 3); // Delhi, New Delhi, Dehradun

    const emptySummary = withCounts.find((c) => c.slug === "poolside-stays");
    assert.equal(emptySummary?.propertyCount, 0);
    assert.equal(emptySummary?.locationCount, 0);

    const locOptions = await getStayCategoryLocations(
      "romantic-escapes",
      anonClient
    );
    assert.equal(locOptions.length, 3);
    assert.equal(
      locOptions.find((l) => l.locationId === dehradun.id)?.propertyCount,
      1
    );

    // Category-only filter
    const catOnly = await getProperties(
      { stayCategorySlug: "romantic-escapes", sort: "Price: Low to High" },
      anonClient
    );
    assert.equal(catOnly.total, 3);
    assert.deepEqual(
      catOnly.items.map((p) => p.id),
      [propDehradunUnavailId, propDelhiId, propNewDelhiId]
    );

    // Category + canonical locationId filter (Delhi only, does NOT return New Delhi)
    const catPlusDelhi = await getProperties(
      { stayCategorySlug: "romantic-escapes", locationId: delhi.id },
      anonClient
    );
    assert.equal(catPlusDelhi.total, 1);
    assert.equal(catPlusDelhi.items[0].id, propDelhiId);

    // Location-only canonical filter
    const delhiOnly = await getProperties({ locationId: delhi.id }, anonClient);
    assert.equal(delhiOnly.total, 2); // propDelhiId + propLegacyId (re-bound to Delhi)

    // Legacy location exact string filter does NOT combine Delhi & New Delhi
    const legacyDelhiText = await getProperties(
      { location: "Delhi" },
      anonClient
    );
    assert.equal(legacyDelhiText.total, 2);
    assert.ok(!legacyDelhiText.items.some((p) => p.id === propNewDelhiId));

    // Client-supplied includeUnpublished rejected for non-admin & anon
    await assert.rejects(
      () => getProperties({ includeUnpublished: true }, userClient),
      (err: unknown) => err instanceof ServiceError && err.status === 403
    );
    await assert.rejects(
      () => getProperties({ includeUnpublished: true }, anonClient),
      (err: unknown) => err instanceof ServiceError && err.status === 403
    );

    // Public detail & featured exclude drafts; admin retrieves drafts
    assert.equal(await getPropertyById(propDehradunDraftId, anonClient), null);
    assert.equal(await getPropertyById(propDehradunDraftId, adminClient), null);
    const adminDraft = await getAdminPropertyById(
      propDehradunDraftId,
      adminClient
    );
    assert.equal(adminDraft?.id, propDehradunDraftId);

    const featured = await getFeaturedProperties(10, adminClient);
    assert.ok(!featured.some((p) => p.id === propDehradunDraftId));

    const adminAll = await getAdminProperties({ page: 1, pageSize: 20 }, adminClient);
    assert.equal(adminAll.total, 5);

    // Availability distinction
    const avPubAvail = await getPropertyAvailability(propDelhiId, anonClient);
    assert.equal(avPubAvail.availabilityState, "available");
    const avPubUnavail = await getPropertyAvailability(
      propDehradunUnavailId,
      anonClient
    );
    assert.equal(avPubUnavail.availabilityState, "currently_unavailable");
    assert.equal(avPubUnavail.isAvailable, false);
    const avDraft = await getPropertyAvailability(
      propDehradunDraftId,
      anonClient
    );
    assert.equal(avDraft.availabilityState, "unpublished");
  });

  await t.test("Storage cover path validation, replacement, reference protection & orphan rollback", async () => {
    const imgUuid1 = "10000000-0000-4000-8000-000000000001";
    const imgUuid2 = "10000000-0000-4000-8000-000000000002";
    const imgUuid3 = "10000000-0000-4000-8000-000000000003";

    const path1 = `stay-categories/${romanticId}/${imgUuid1}.webp`;
    const path2 = `stay-categories/${romanticId}/${imgUuid2}.png`;
    const path3 = `stay-categories/${romanticId}/${imgUuid3}.jpg`;

    // Upload valid object via Supabase Storage client
    const up1 = await adminClient.storage
      .from(STAY_CATEGORY_IMAGES_BUCKET)
      .upload(path1, SAMPLE_PNG, { contentType: "image/webp" });
    assert.equal(up1.error, null);

    const url1 = adminClient.storage
      .from(STAY_CATEGORY_IMAGES_BUCKET)
      .getPublicUrl(path1).data.publicUrl;

    // Validate extractManagedStoragePath rules
    assert.deepEqual(extractManagedStoragePath(url1, gatewayUrl), {
      bucket: STAY_CATEGORY_IMAGES_BUCKET,
      path: path1,
    });
    assert.equal(
      extractManagedStoragePath(
        `${gatewayUrl}/storage/v1/object/public/stay-category-images/categories/${romanticId}/${imgUuid1}.webp`,
        gatewayUrl
      ),
      null
    );

    // Attach url1 to romantic category & verify cleanup does NOT delete referenced cover
    await updateStayCategory(romanticId, { coverImageUrl: url1 }, adminClient);
    const keepResult = await cleanupUnreferencedStayCategoryImages([url1], {
      client: adminClient,
      supabaseUrl: gatewayUrl,
    });
    assert.equal(keepResult.storageCleanup.deleted.length, 0);
    assert.ok(keepResult.storageCleanup.ignored.includes(url1));

    // Upload url2 & replace cover on DB row, then remove unused url1 safely
    const up2 = await adminClient.storage
      .from(STAY_CATEGORY_IMAGES_BUCKET)
      .upload(path2, SAMPLE_PNG, { contentType: "image/png" });
    assert.equal(up2.error, null);
    const url2 = adminClient.storage
      .from(STAY_CATEGORY_IMAGES_BUCKET)
      .getPublicUrl(path2).data.publicUrl;

    await updateStayCategory(romanticId, { coverImageUrl: url2 }, adminClient);
    const removedOld = await removeUnusedStayCategoryImage(url1, {
      client: adminClient,
      supabaseUrl: gatewayUrl,
    });
    assert.equal(removedOld.storageCleanup.deleted.length, 1);
    assert.equal(removedOld.storageCleanup.deleted[0].path, path1);

    // Upload url3, simulate failed persist callback -> orphan rollback deletes url3 without harming url2!
    const up3 = await adminClient.storage
      .from(STAY_CATEGORY_IMAGES_BUCKET)
      .upload(path3, SAMPLE_PNG, { contentType: "image/jpeg" });
    assert.equal(up3.error, null);
    const url3 = adminClient.storage
      .from(STAY_CATEGORY_IMAGES_BUCKET)
      .getPublicUrl(path3).data.publicUrl;

    const orphanCleanup = await cleanupOrphanedStayCategoryImage(url3, {
      client: adminClient,
      supabaseUrl: gatewayUrl,
    });
    assert.equal(orphanCleanup?.storageCleanup.deleted.length, 1);

    // Deleting stay category cascades M:N links & removes its cover image url2 safely
    assert.equal(typeof replaceStayCategoryCoverImage, "function");
    const delRes = await deleteStayCategory(romanticId, adminClient);
    assert.equal(delRes.categoryDeleted, true);
    assert.equal(delRes.storageCleanup.deleted.length, 1);
    assert.equal(delRes.storageCleanup.deleted[0].path, path2);

    // Property still exists even after stay category was deleted!
    const stillExists = await getPropertyById(propDelhiId, anonClient);
    assert.equal(stillExists?.id, propDelhiId);
  });
});
