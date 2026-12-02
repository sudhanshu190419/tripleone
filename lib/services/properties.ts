import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { assertAdminAccess } from "@/lib/services/auth";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import { getUnavailablePropertyIds } from "@/lib/services/reservations";
import {
  cleanupUnreferencedStorageImages,
  extractManagedStoragePath,
  PROPERTY_IMAGES_BUCKET,
  type DeleteStorageObjectsResult,
} from "@/lib/services/storage";
import {
  addDaysToYYYYMMDD,
  formatLocalDateYYYYMMDD,
  isValidYYYYMMDD,
} from "@/lib/utils/date";
import type { Database } from "@/lib/types/database";
import type {
  AppSupabaseClient,
  CreatePropertyInput,
  DashboardStats,
  PaginatedResult,
  Property,
  PropertyFilters,
  UpdatePropertyInput,
} from "@/lib/types/domain";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type PropertyInsert = Database["public"]["Tables"]["properties"]["Insert"];
type PropertyUpdate = Database["public"]["Tables"]["properties"]["Update"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const STAY_CATEGORY_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const DEFAULT_PAGE_SIZE = 24;
const MAX_PAGE_SIZE = 100;

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function emptyPaginatedResult(
  page: number,
  pageSize: number
): PaginatedResult<Property> {
  return {
    items: [],
    total: 0,
    page,
    pageSize,
    totalPages: 0,
  };
}

type AddressFieldPair = readonly [
  inputKey:
    | "address"
    | "addressLine1"
    | "addressLine2"
    | "landmark"
    | "locality"
    | "city"
    | "state"
    | "postalCode"
    | "country",
  columnKey:
    | "address"
    | "address_line_1"
    | "address_line_2"
    | "landmark"
    | "locality"
    | "city"
    | "state"
    | "postal_code"
    | "country",
];

const ADDRESS_FIELD_MAP: readonly AddressFieldPair[] = [
  ["address", "address"],
  ["addressLine1", "address_line_1"],
  ["addressLine2", "address_line_2"],
  ["landmark", "landmark"],
  ["locality", "locality"],
  ["city", "city"],
  ["state", "state"],
  ["postalCode", "postal_code"],
  ["country", "country"],
];

function applyAddressFieldsToCreatePayload(
  payload: PropertyInsert,
  input: CreatePropertyInput
): void {
  for (const [inputKey, columnKey] of ADDRESS_FIELD_MAP) {
    const raw = input[inputKey];
    if (columnKey === "country") {
      if (raw !== undefined) {
        payload.country = raw.trim();
      }
      continue;
    }
    payload[columnKey] = typeof raw === "string" ? raw.trim() : "";
  }
}

function applyAddressFieldsToUpdatePayload(
  payload: PropertyUpdate,
  input: UpdatePropertyInput
): void {
  for (const [inputKey, columnKey] of ADDRESS_FIELD_MAP) {
    const raw = input[inputKey];
    if (raw !== undefined) {
      payload[columnKey] = raw.trim();
    }
  }
}

function resolveCoordinateUpdate(
  latitudeInput: number | null | undefined,
  longitudeInput: number | null | undefined
):
  | { provided: false }
  | { provided: true; latitude: number | null; longitude: number | null } {
  if (latitudeInput === undefined && longitudeInput === undefined) {
    return { provided: false };
  }

  // Explicitly passing `null` for either coordinate without a numeric partner
  // clears both coordinates together so the DB pair constraint holds.
  if (
    (latitudeInput === null &&
      (longitudeInput === null || longitudeInput === undefined)) ||
    (longitudeInput === null &&
      (latitudeInput === null || latitudeInput === undefined))
  ) {
    return { provided: true, latitude: null, longitude: null };
  }

  if (
    latitudeInput === null ||
    latitudeInput === undefined ||
    longitudeInput === null ||
    longitudeInput === undefined
  ) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage:
        "Both latitude and longitude must be provided together or both cleared.",
    });
  }

  if (
    typeof latitudeInput !== "number" ||
    !Number.isFinite(latitudeInput) ||
    latitudeInput < -90 ||
    latitudeInput > 90
  ) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Latitude must be a finite number between -90 and 90.",
    });
  }

  if (
    typeof longitudeInput !== "number" ||
    !Number.isFinite(longitudeInput) ||
    longitudeInput < -180 ||
    longitudeInput > 180
  ) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Longitude must be a finite number between -180 and 180.",
    });
  }

  return {
    provided: true,
    latitude: latitudeInput,
    longitude: longitudeInput,
  };
}

export function mapPropertyRow(row: PropertyRow): Property {
  return {
    id: row.id,
    title: row.title,
    location: row.location,
    locationId: row.location_id ?? null,
    category: row.category,
    price: Number(row.price),
    rating: Number(row.rating),
    reviews: Number(row.reviews),
    description: row.description,
    images: Array.isArray(row.images) ? row.images : [],
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    phone: row.phone,
    email: row.email,
    address: row.address ?? "",
    addressLine1: row.address_line_1 ?? "",
    addressLine2: row.address_line_2 ?? "",
    landmark: row.landmark ?? "",
    locality: row.locality ?? "",
    city: row.city ?? "",
    state: row.state ?? "",
    postalCode: row.postal_code ?? "",
    country: row.country ?? "India",
    latitude:
      row.latitude !== null && row.latitude !== undefined
        ? Number(row.latitude)
        : null,
    longitude:
      row.longitude !== null && row.longitude !== undefined
        ? Number(row.longitude)
        : null,
    checkIn: row.check_in,
    checkOut: row.check_out,
    availability: Boolean(row.availability),
    isPublished: Boolean(row.is_published),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeFilterText(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === "null" ||
    trimmed.toLowerCase() === "undefined" ||
    trimmed.toLowerCase() === "any"
  ) {
    return null;
  }
  return trimmed;
}

function resolveBudgetBounds(filters: PropertyFilters): {
  minPrice: number | null;
  maxPrice: number | null;
  maxInclusive: boolean;
} {
  let minPrice = filters.minPrice ?? null;
  let maxPrice = filters.maxPrice ?? null;
  let maxInclusive = true;

  const budget = normalizeFilterText(filters.budget);
  if (budget) {
    switch (budget) {
      case "Under ₹2,000":
        maxPrice = 2000;
        maxInclusive = false;
        break;
      case "₹2,000–₹5,000":
        minPrice = 2000;
        maxPrice = 5000;
        maxInclusive = true;
        break;
      case "₹5,000–₹10,000":
        minPrice = 5000;
        maxPrice = 10000;
        maxInclusive = true;
        break;
      case "₹10,000+":
        minPrice = 10000;
        break;
      default:
        break;
    }
  }

  return { minPrice, maxPrice, maxInclusive };
}

/**
 * Fetches paginated, filtered, and sorted public properties using PostgreSQL queries.
 */
export async function getProperties(
  filters: PropertyFilters = {},
  client?: AppSupabaseClient
): Promise<PaginatedResult<Property>> {
  const supabase = getClient(client);

  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(filters.pageSize ?? DEFAULT_PAGE_SIZE))
  );
  const rangeFrom = (page - 1) * pageSize;
  const rangeTo = rangeFrom + pageSize - 1;

  const includeUnpublished = filters.includeUnpublished === true;
  if (includeUnpublished) {
    await assertAdminAccess(supabase, "getProperties.includeUnpublished");
  }

  const rawStayCategorySlug = normalizeFilterText(filters.stayCategorySlug);
  const stayCategorySlug = rawStayCategorySlug
    ? rawStayCategorySlug.toLowerCase()
    : null;
  if (stayCategorySlug && !STAY_CATEGORY_SLUG_REGEX.test(stayCategorySlug)) {
    return emptyPaginatedResult(page, pageSize);
  }

  const rawLocationId = normalizeFilterText(filters.locationId);
  const locationId = rawLocationId ? rawLocationId.toLowerCase() : null;
  if (locationId && !UUID_REGEX.test(locationId)) {
    return emptyPaginatedResult(page, pageSize);
  }

  // Optional availability exclusion:
  // - Explicit [checkIn, checkOut) range uses the combined PII-free RPC (`getUnavailablePropertyIds`)
  // - checkOut without checkIn is rejected explicitly
  // - Single `date` (or legacy `checkIn` without `checkOut`) preserves single-date compatibility
  let blockedPropertyIds: string[] = [];
  const requestedCheckIn = normalizeFilterText(filters.checkIn);
  const requestedCheckOut = normalizeFilterText(filters.checkOut);
  const requestedDate = normalizeFilterText(filters.date);

  if (requestedCheckOut && !requestedCheckIn) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage:
        "A check-in date is required when a check-out date is specified.",
    });
  }

  let hasDateAvailabilityFilter = false;

  if (requestedCheckIn && requestedCheckOut) {
    hasDateAvailabilityFilter = true;
    blockedPropertyIds = await getUnavailablePropertyIds(
      requestedCheckIn,
      requestedCheckOut,
      supabase
    );
  } else {
    const singleDate = requestedDate ?? requestedCheckIn;
    if (singleDate && isValidYYYYMMDD(singleDate)) {
      const today = formatLocalDateYYYYMMDD();
      if (singleDate >= today) {
        hasDateAvailabilityFilter = true;
        blockedPropertyIds = await getUnavailablePropertyIds(
          singleDate,
          addDaysToYYYYMMDD(singleDate, 1),
          supabase
        );
      }
    }
  }

  const location = normalizeFilterText(filters.location);
  const category = normalizeFilterText(filters.type);
  const search = normalizeFilterText(filters.search);
  const { minPrice, maxPrice, maxInclusive } = resolveBudgetBounds(filters);
  const sort = normalizeFilterText(filters.sort)?.toLowerCase() ?? "";

  const buildFilteredQuery = (selectCols: string, includeCount: boolean) => {
    let q = supabase
      .from("properties")
      .select(selectCols, includeCount ? { count: "exact" } : undefined);

    if (!includeUnpublished) {
      q = q.eq("is_published", true);
    } else if (typeof filters.isPublished === "boolean") {
      q = q.eq("is_published", filters.isPublished);
    }

    if (stayCategorySlug) {
      q = q
        .eq("property_stay_categories.stay_categories.slug", stayCategorySlug)
        .eq("property_stay_categories.stay_categories.is_active", true);
    }

    if (locationId) {
      q = q.eq("location_id", locationId);
    } else if (location) {
      // Exact case-insensitive location match prevents '%Delhi%' from matching 'New Delhi'.
      q = q.ilike("location", escapeLikePattern(location));
    }

    if (category) {
      q = q.ilike("category", `%${escapeLikePattern(category)}%`);
    }

    if (search) {
      const sanitized = escapeLikePattern(search.replace(/[(),]/g, " ").trim());
      if (sanitized) {
        q = q.or(`title.ilike.%${sanitized}%,location.ilike.%${sanitized}%`);
      }
    }

    if (
      filters.availability === true ||
      filters.availability === "Available now" ||
      (hasDateAvailabilityFilter && filters.availability !== false)
    ) {
      q = q.eq("availability", true);
    } else if (filters.availability === false) {
      q = q.eq("availability", false);
    }

    if (minPrice !== null) {
      q = q.gte("price", minPrice);
    }
    if (maxPrice !== null) {
      q = maxInclusive
        ? q.lte("price", maxPrice)
        : q.lt("price", maxPrice);
    }

    if (sort === "price: low to high" || sort === "price low to high") {
      q = q.order("price", { ascending: true });
    } else if (sort === "price: high to low" || sort === "price high to low") {
      q = q.order("price", { ascending: false });
    } else if (sort === "top rated") {
      q = q.order("rating", { ascending: false });
    } else {
      q = q.order("created_at", { ascending: false });
    }

    return q;
  };

  const selectColumns = stayCategorySlug
    ? "*, property_stay_categories!inner(stay_categories!inner(slug, is_active))"
    : "*";

  // When excluded IDs exceed safe URL query limits (>100 UUIDs), fetch ordered candidate IDs
  // and filter in memory to avoid HTTP 414 URI Too Long errors or silent truncation.
  if (blockedPropertyIds.length > 100) {
    const blockedSet = new Set(blockedPropertyIds);
    const idSelect = stayCategorySlug
      ? "id, property_stay_categories!inner(stay_categories!inner(slug, is_active))"
      : "id";
    const candidateIds: string[] = [];
    const batchSize = 1000;
    let offset = 0;

    while (true) {
      const { data: idRows, error: idErr } = await buildFilteredQuery(
        idSelect,
        false
      ).range(offset, offset + batchSize - 1);

      if (idErr) {
        if (idErr.code === "PGRST103") break;
        throw mapSupabaseError(idErr, "getProperties.candidateIds");
      }

      const batch = (idRows ?? []) as unknown as Array<{ id: string }>;
      for (const row of batch) {
        if (!blockedSet.has(row.id)) {
          candidateIds.push(row.id);
        }
      }

      if (batch.length < batchSize) break;
      offset += batchSize;
    }

    const total = candidateIds.length;
    const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
    const pageIds = candidateIds.slice(rangeFrom, rangeTo + 1);

    if (pageIds.length === 0) {
      return {
        items: [],
        total,
        page,
        pageSize,
        totalPages,
      };
    }

    const { data: pageRows, error: pageError } = await supabase
      .from("properties")
      .select("*")
      .in("id", pageIds);

    if (pageError) {
      throw mapSupabaseError(pageError, "getProperties.pageRows");
    }

    const byId = new Map(
      (pageRows ?? []).map((row) => [row.id, mapPropertyRow(row)])
    );
    const items = pageIds
      .map((id) => byId.get(id))
      .filter((item): item is Property => Boolean(item));

    return {
      items,
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  let query = buildFilteredQuery(selectColumns, true);

  if (blockedPropertyIds.length > 0) {
    query = query.not("id", "in", `(${blockedPropertyIds.join(",")})`);
  }

  const { data, count, error } = await query.range(rangeFrom, rangeTo);

  if (error) {
    // PostgREST returns PGRST103 (416 Requested range not satisfiable) when
    // `?page=N` exceeds available rows; return an empty page with accurate total.
    if (error.code === "PGRST103") {
      const detailsMatch = /there are only (\d+) rows?/i.exec(
        error.details ?? ""
      );
      const parsedTotal = detailsMatch ? Number(detailsMatch[1]) : 0;
      const safeTotal = Number.isFinite(parsedTotal) ? parsedTotal : 0;
      return {
        items: [],
        total: safeTotal,
        page,
        pageSize,
        totalPages: safeTotal === 0 ? 0 : Math.ceil(safeTotal / pageSize),
      };
    }
    throw mapSupabaseError(error, "getProperties");
  }

  const total = count ?? 0;

  return {
    items: (data ?? []).map((row) => mapPropertyRow(row as unknown as PropertyRow)),
    total,
    page,
    pageSize,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}

/**
 * Fetches a single property by UUID. Public calls return only published properties;
 * passing `includeUnpublished: true` requires authenticated administrator privileges.
 */
export async function getPropertyById(
  id: string,
  client?: AppSupabaseClient,
  options: { includeUnpublished?: boolean } = {}
): Promise<Property | null> {
  if (!UUID_REGEX.test(id)) {
    return null;
  }

  const supabase = getClient(client);
  const includeUnpublished = options.includeUnpublished === true;

  if (includeUnpublished) {
    await assertAdminAccess(supabase, "getPropertyById.includeUnpublished");
  }

  let query = supabase.from("properties").select("*").eq("id", id);
  if (!includeUnpublished) {
    query = query.eq("is_published", true);
  }

  const { data, error } = await query.maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "getPropertyById");
  }

  return data ? mapPropertyRow(data) : null;
}

/**
 * Fetches a single property by UUID for administrators, including drafts.
 */
export async function getAdminPropertyById(
  id: string,
  client?: AppSupabaseClient
): Promise<Property | null> {
  return getPropertyById(id, client, { includeUnpublished: true });
}

/**
 * Fetches paginated properties (including drafts) for administrator management views.
 */
export async function getAdminProperties(
  options: {
    page?: number;
    pageSize?: number;
    isPublished?: boolean | null;
    availability?: boolean | null;
    /** Matches title or location, case-insensitive. */
    search?: string | null;
  } = {},
  client?: AppSupabaseClient
): Promise<PaginatedResult<Property>> {
  return getProperties(
    {
      page: options.page ?? 1,
      pageSize: options.pageSize ?? 50,
      includeUnpublished: true,
      isPublished: options.isPublished ?? null,
      availability: options.availability ?? null,
      search: options.search ?? null,
    },
    client
  );
}

/**
 * Fetches top-rated published properties for homepage featured sections.
 */
export async function getFeaturedProperties(
  limit: number = 12,
  client?: AppSupabaseClient
): Promise<Property[]> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(limit)));
  const supabase = getClient(client);

  const { data, error } = await supabase
    .from("properties")
    .select("*")
    .eq("is_published", true)
    .order("rating", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    throw mapSupabaseError(error, "getFeaturedProperties");
  }

  return (data ?? []).map(mapPropertyRow);
}

/**
 * Creates a new property (requires authenticated administrator session via RLS).
 */
export async function createProperty(
  input: CreatePropertyInput,
  client?: AppSupabaseClient
): Promise<Property> {
  const title = input.title.trim();
  const location = input.location.trim();
  const category = input.category.trim();

  let normalizedLocationId: string | null | undefined;
  if (input.locationId === null) {
    normalizedLocationId = null;
  } else if (input.locationId !== undefined) {
    const trimmedLocationId = input.locationId.trim().toLowerCase();
    if (!UUID_REGEX.test(trimmedLocationId)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Invalid location UUID provided.",
      });
    }
    normalizedLocationId = trimmedLocationId;
  }

  if (!title || !category || (!location && !normalizedLocationId)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Title, location, and category are required.",
    });
  }

  if (input.id !== undefined) {
    const normalizedId = input.id.trim().toLowerCase();
    if (!UUID_REGEX.test(normalizedId)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Invalid property UUID provided.",
      });
    }
  }

  const coordinates = resolveCoordinateUpdate(
    input.latitude,
    input.longitude
  );

  const payload: PropertyInsert = {
    ...(input.id !== undefined ? { id: input.id.trim().toLowerCase() } : {}),
    title,
    location: location || "Pending",
    ...(normalizedLocationId !== undefined
      ? { location_id: normalizedLocationId }
      : {}),
    category,
    price: Number.isFinite(input.price) ? input.price : 0,
    rating: Number.isFinite(input.rating) ? (input.rating as number) : 0,
    reviews: Number.isFinite(input.reviews) ? Math.trunc(input.reviews as number) : 0,
    description: input.description ?? "",
    images: input.images ?? [],
    amenities: input.amenities ?? [],
    phone: input.phone ?? "",
    email: input.email ?? "",
    ...(coordinates.provided
      ? {
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
        }
      : {}),
    check_in: input.checkIn ?? "",
    check_out: input.checkOut ?? "",
    availability: input.availability ?? true,
    ...(input.isPublished !== undefined
      ? { is_published: Boolean(input.isPublished) }
      : {}),
  };

  applyAddressFieldsToCreatePayload(payload, input);

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("properties")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    throw mapSupabaseError(error, "createProperty", {
      FORBIDDEN: "Only administrators can create properties.",
    });
  }

  return mapPropertyRow(data);
}

/**
 * Updates an existing property (requires authenticated administrator session via RLS).
 */
export async function updateProperty(
  id: string,
  input: UpdatePropertyInput,
  client?: AppSupabaseClient
): Promise<Property> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Property not found.",
    });
  }

  const coordinates = resolveCoordinateUpdate(
    input.latitude,
    input.longitude
  );

  const payload: PropertyUpdate = {};
  if (input.title !== undefined) payload.title = input.title.trim();
  if (input.location !== undefined) payload.location = input.location.trim();
  if (input.locationId === null) {
    payload.location_id = null;
  } else if (input.locationId !== undefined) {
    const trimmedLocationId = input.locationId.trim().toLowerCase();
    if (!UUID_REGEX.test(trimmedLocationId)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Invalid location UUID provided.",
      });
    }
    payload.location_id = trimmedLocationId;
  }
  if (input.category !== undefined) payload.category = input.category.trim();
  if (input.price !== undefined) payload.price = input.price;
  if (input.rating !== undefined) payload.rating = input.rating;
  if (input.reviews !== undefined) payload.reviews = Math.trunc(input.reviews);
  if (input.description !== undefined) payload.description = input.description;
  if (input.images !== undefined) payload.images = input.images;
  if (input.amenities !== undefined) payload.amenities = input.amenities;
  if (input.phone !== undefined) payload.phone = input.phone;
  if (input.email !== undefined) payload.email = input.email;
  applyAddressFieldsToUpdatePayload(payload, input);
  if (coordinates.provided) {
    payload.latitude = coordinates.latitude;
    payload.longitude = coordinates.longitude;
  }
  if (input.checkIn !== undefined) payload.check_in = input.checkIn;
  if (input.checkOut !== undefined) payload.check_out = input.checkOut;
  if (input.availability !== undefined) payload.availability = input.availability;
  if (input.isPublished !== undefined) {
    payload.is_published = Boolean(input.isPublished);
  }

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("properties")
    .update(payload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "updateProperty", {
      FORBIDDEN: "Only administrators can update properties.",
    });
  }

  if (!data) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Property not found.",
    });
  }

  return mapPropertyRow(data);
}

export interface DeletePropertyResult {
  propertyDeleted: true;
  cleanupWarning: string | null;
  storageCleanup: DeleteStorageObjectsResult;
}

/**
 * Checks `properties.images` and `carousel_images.src` for remaining references
 * and deletes only unreferenced managed URLs belonging to `property-images`.
 * Never deletes external URLs or `carousel-images` objects.
 */
export async function cleanupUnreferencedPropertyImages(
  candidateUrls: readonly string[],
  options: {
    excludePropertyId?: string;
    client?: AppSupabaseClient;
  } = {}
): Promise<{
  cleanupWarning: string | null;
  storageCleanup: DeleteStorageObjectsResult;
}> {
  return cleanupUnreferencedStorageImages(candidateUrls, {
    bucket: PROPERTY_IMAGES_BUCKET,
    excludePropertyId: options.excludePropertyId,
    client: options.client,
  });
}

/**
 * Deletes a property by UUID (requires authenticated administrator session via RLS),
 * then safely removes unreferenced managed `property-images` objects from Storage.
 */
export async function deleteProperty(
  id: string,
  client?: AppSupabaseClient
): Promise<DeletePropertyResult> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Property not found.",
    });
  }

  const supabase = getClient(client);

  const { data: existing, error: fetchError } = await supabase
    .from("properties")
    .select("id, images")
    .eq("id", id)
    .maybeSingle();

  if (fetchError) {
    throw mapSupabaseError(fetchError, "deleteProperty.fetch");
  }

  if (!existing) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Property not found.",
    });
  }

  const { error } = await supabase.from("properties").delete().eq("id", id);

  if (error) {
    throw mapSupabaseError(error, "deleteProperty", {
      FORBIDDEN: "Only administrators can delete properties.",
    });
  }

  const existingImages = Array.isArray(existing.images) ? existing.images : [];

  try {
    const cleanup = await cleanupUnreferencedPropertyImages(existingImages, {
      excludePropertyId: id,
      client: supabase,
    });
    return {
      propertyDeleted: true,
      cleanupWarning: cleanup.cleanupWarning,
      storageCleanup: cleanup.storageCleanup,
    };
  } catch (cleanupErr) {
    const msg =
      cleanupErr instanceof Error ? cleanupErr.message : "Unknown cleanup error";
    console.error("[deleteProperty] Storage cleanup threw unexpectedly:", {
      propertyId: id,
      existingImages,
      error: msg,
    });
    return {
      propertyDeleted: true,
      cleanupWarning:
        "Property was deleted, but image cleanup encountered an error.",
      storageCleanup: {
        deleted: [],
        ignored: [],
        failed: [
          {
            bucket: PROPERTY_IMAGES_BUCKET,
            paths: existingImages
              .map((u) => extractManagedStoragePath(u)?.path)
              .filter((p): p is string => Boolean(p)),
            error: msg,
          },
        ],
      },
    };
  }
}

/**
 * Fetches aggregate property counts and recent properties without transferring the full table.
 */
export async function getDashboardStats(
  recentLimit: number = 5,
  client?: AppSupabaseClient
): Promise<DashboardStats> {
  const safeLimit = Math.min(20, Math.max(1, Math.floor(recentLimit)));
  const supabase = getClient(client);

  const [totalRes, publishedRes, availableRes, recentRes] = await Promise.all([
    supabase.from("properties").select("*", { count: "exact", head: true }),
    supabase
      .from("properties")
      .select("*", { count: "exact", head: true })
      .eq("is_published", true),
    supabase
      .from("properties")
      .select("*", { count: "exact", head: true })
      .eq("availability", true),
    supabase
      .from("properties")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(safeLimit),
  ]);

  if (totalRes.error) {
    throw mapSupabaseError(totalRes.error, "getDashboardStats.total");
  }
  if (publishedRes.error) {
    throw mapSupabaseError(publishedRes.error, "getDashboardStats.published");
  }
  if (availableRes.error) {
    throw mapSupabaseError(availableRes.error, "getDashboardStats.available");
  }
  if (recentRes.error) {
    throw mapSupabaseError(recentRes.error, "getDashboardStats.recent");
  }

  const totalProperties = totalRes.count ?? 0;
  const publishedProperties = publishedRes.count ?? 0;
  const draftProperties = Math.max(0, totalProperties - publishedProperties);
  const availableProperties = availableRes.count ?? 0;
  const bookedProperties = Math.max(0, totalProperties - availableProperties);

  return {
    totalProperties,
    publishedProperties,
    draftProperties,
    availableProperties,
    bookedProperties,
    recentProperties: (recentRes.data ?? []).map(mapPropertyRow),
  };
}
