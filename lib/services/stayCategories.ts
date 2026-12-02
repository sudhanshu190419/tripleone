import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import {
  cleanupUnreferencedStayCategoryImages,
  extractManagedStoragePath,
  STAY_CATEGORY_IMAGES_BUCKET,
  type DeleteStorageObjectsResult,
} from "@/lib/services/storage";
import type { Database } from "@/lib/types/database";
import type {
  AppSupabaseClient,
  CreateStayCategoryInput,
  PropertyStayCategory,
  StayCategory,
  StayCategoryLocationOption,
  StayCategoryWithCounts,
  UpdateStayCategoryInput,
} from "@/lib/types/domain";

type StayCategoryRow = Database["public"]["Tables"]["stay_categories"]["Row"];
type StayCategoryInsert =
  Database["public"]["Tables"]["stay_categories"]["Insert"];
type StayCategoryUpdate =
  Database["public"]["Tables"]["stay_categories"]["Update"];
type PropertyStayCategoryRow =
  Database["public"]["Tables"]["property_stay_categories"]["Row"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const STAY_CATEGORY_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

export function normalizeStayCategorySlug(slug: string): string {
  return slug.trim().toLowerCase();
}

export function isValidStayCategorySlug(slug: string): boolean {
  return STAY_CATEGORY_SLUG_REGEX.test(normalizeStayCategorySlug(slug));
}

function normalizeUuid(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  return UUID_REGEX.test(normalized) ? normalized : null;
}

function mapStayCategoryRow(row: StayCategoryRow): StayCategory {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    coverImageUrl: row.cover_image_url,
    displayOrder: Number(row.display_order),
    isActive: Boolean(row.is_active),
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPropertyStayCategoryRow(
  row: PropertyStayCategoryRow
): PropertyStayCategory {
  return {
    id: row.id,
    propertyId: row.property_id,
    categoryId: row.category_id,
    createdAt: row.created_at,
  };
}

async function assertAdminAccess(
  supabase: AppSupabaseClient,
  context: string
): Promise<void> {
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    if (error.code === "42501") {
      throw new ServiceError({
        code: "FORBIDDEN",
        status: 403,
        userMessage: "Administrator privileges are required.",
        message: `${context}: ${error.message}`,
      });
    }
    throw mapSupabaseError(error, context, {
      FORBIDDEN: "Administrator privileges are required.",
    });
  }

  if (data !== true) {
    throw new ServiceError({
      code: "FORBIDDEN",
      status: 403,
      userMessage: "Administrator privileges are required.",
    });
  }
}

// ============================================================================
// Public Stay Category Discovery
// ============================================================================

/**
 * Returns active stay categories ordered by `display_order` alongside published
 * property counts and distinct canonical destination counts via database RPC.
 */
export async function getActiveStayCategoriesWithCounts(
  client?: AppSupabaseClient
): Promise<StayCategoryWithCounts[]> {
  const supabase = getClient(client);
  const { data, error } = await supabase.rpc(
    "get_active_stay_categories_with_counts"
  );

  if (error) {
    throw mapSupabaseError(error, "getActiveStayCategoriesWithCounts");
  }

  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    coverImageUrl: row.cover_image_url,
    displayOrder: Number(row.display_order),
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    propertyCount: Number(row.property_count),
    locationCount: Number(row.location_count),
  }));
}

/**
 * Retrieves an active stay category by URL slug. Returns null for inactive or
 * invalid slugs.
 */
export async function getStayCategoryBySlug(
  slug: string,
  client?: AppSupabaseClient
): Promise<StayCategory | null> {
  if (typeof slug !== "string") return null;
  const normalizedSlug = normalizeStayCategorySlug(slug);
  if (!isValidStayCategorySlug(normalizedSlug)) {
    return null;
  }

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("stay_categories")
    .select("*")
    .eq("slug", normalizedSlug)
    .eq("is_active", true)
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "getStayCategoryBySlug");
  }

  return data ? mapStayCategoryRow(data) : null;
}

/**
 * Returns distinct destinations and published property counts for an active stay
 * category slug via `get_stay_category_locations` RPC.
 */
export async function getStayCategoryLocations(
  slug: string,
  client?: AppSupabaseClient
): Promise<StayCategoryLocationOption[]> {
  if (typeof slug !== "string") return [];
  const normalizedSlug = normalizeStayCategorySlug(slug);
  if (!isValidStayCategorySlug(normalizedSlug)) {
    return [];
  }

  const supabase = getClient(client);
  const { data, error } = await supabase.rpc("get_stay_category_locations", {
    p_category_slug: normalizedSlug,
  });

  if (error) {
    throw mapSupabaseError(error, "getStayCategoryLocations");
  }

  return (data ?? []).map((row) => ({
    locationId: row.location_id,
    locationName: row.location_name,
    propertyCount: Number(row.property_count),
  }));
}

// ============================================================================
// Administrative Stay Category Management
// ============================================================================

/**
 * Lists all stay categories (active and inactive) for admin management.
 */
export async function getAdminStayCategories(
  client?: AppSupabaseClient
): Promise<StayCategory[]> {
  const supabase = getClient(client);
  await assertAdminAccess(supabase, "getAdminStayCategories");

  const { data, error } = await supabase
    .from("stay_categories")
    .select("*")
    .order("display_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw mapSupabaseError(error, "getAdminStayCategories", {
      FORBIDDEN: "Only administrators can manage stay categories.",
    });
  }

  return (data ?? []).map(mapStayCategoryRow);
}

/**
 * Retrieves a single stay category (active or inactive) by UUID for admins.
 */
export async function getAdminStayCategoryById(
  id: string,
  client?: AppSupabaseClient
): Promise<StayCategory | null> {
  const normalizedId = normalizeUuid(id);
  if (!normalizedId) return null;

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "getAdminStayCategoryById");

  const { data, error } = await supabase
    .from("stay_categories")
    .select("*")
    .eq("id", normalizedId)
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "getAdminStayCategoryById", {
      FORBIDDEN: "Only administrators can view inactive stay categories.",
    });
  }

  return data ? mapStayCategoryRow(data) : null;
}

export interface StayCategoryAdminStats {
  assignedPropertyCount: number;
  publishedPropertyCount: number;
  destinationCount: number;
}

/**
 * Fetches assigned property counts (including drafts) and distinct canonical
 * destination counts per stay category in a single query for admin views.
 */
export async function getAdminStayCategoryStatsMap(
  client?: AppSupabaseClient
): Promise<Record<string, StayCategoryAdminStats>> {
  const supabase = getClient(client);
  await assertAdminAccess(supabase, "getAdminStayCategoryStatsMap");

  const { data, error } = await supabase
    .from("property_stay_categories")
    .select("category_id, property_id, properties(location_id, is_published)");

  if (error) {
    throw mapSupabaseError(error, "getAdminStayCategoryStatsMap", {
      FORBIDDEN: "Only administrators can view stay category statistics.",
    });
  }

  const buckets = new Map<
    string,
    {
      assignedIds: Set<string>;
      publishedIds: Set<string>;
      locationIds: Set<string>;
    }
  >();

  for (const row of data ?? []) {
    const categoryId = row.category_id;
    let entry = buckets.get(categoryId);
    if (!entry) {
      entry = {
        assignedIds: new Set<string>(),
        publishedIds: new Set<string>(),
        locationIds: new Set<string>(),
      };
      buckets.set(categoryId, entry);
    }

    entry.assignedIds.add(row.property_id);
    const prop = (
      row as {
        properties?: { location_id: string | null; is_published: boolean } | null;
      }
    ).properties;
    if (prop?.is_published) {
      entry.publishedIds.add(row.property_id);
    }
    if (prop?.location_id) {
      entry.locationIds.add(prop.location_id);
    }
  }

  const result: Record<string, StayCategoryAdminStats> = {};
  for (const [categoryId, entry] of buckets.entries()) {
    result[categoryId] = {
      assignedPropertyCount: entry.assignedIds.size,
      publishedPropertyCount: entry.publishedIds.size,
      destinationCount: entry.locationIds.size,
    };
  }
  return result;
}

/**
 * Creates a new stay category (requires authenticated administrator via RLS).
 */
export async function createStayCategory(
  input: CreateStayCategoryInput,
  client?: AppSupabaseClient
): Promise<StayCategory> {
  const name = input.name.trim();
  const slug = normalizeStayCategorySlug(input.slug);

  if (!name) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Stay category name is required.",
    });
  }

  if (!isValidStayCategorySlug(slug)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage:
        "Slug must contain only lowercase letters, numbers, and single hyphens.",
    });
  }

  if (input.id !== undefined && !normalizeUuid(input.id)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Invalid stay category UUID provided.",
    });
  }

  const displayOrder =
    input.displayOrder !== undefined ? Math.trunc(input.displayOrder) : 100;
  if (!Number.isFinite(displayOrder) || displayOrder < 0) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Display order must be zero or a positive integer.",
    });
  }

  const payload: StayCategoryInsert = {
    ...(input.id !== undefined ? { id: input.id.trim().toLowerCase() } : {}),
    name,
    slug,
    description: input.description ?? "",
    cover_image_url: input.coverImageUrl?.trim() ?? "",
    display_order: displayOrder,
    is_active: input.isActive ?? true,
    seo_title: input.seoTitle ?? "",
    seo_description: input.seoDescription ?? "",
  };

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "createStayCategory");

  const { data, error } = await supabase
    .from("stay_categories")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    throw mapSupabaseError(error, "createStayCategory", {
      DUPLICATE: "A stay category with this name or slug already exists.",
      FORBIDDEN: "Only administrators can create stay categories.",
    });
  }

  return mapStayCategoryRow(data);
}

/**
 * Updates an existing stay category with partial-update semantics (admin-only).
 */
export async function updateStayCategory(
  id: string,
  input: UpdateStayCategoryInput,
  client?: AppSupabaseClient
): Promise<StayCategory> {
  const normalizedId = normalizeUuid(id);
  if (!normalizedId) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Stay category not found.",
    });
  }

  const payload: StayCategoryUpdate = {};

  if (input.name !== undefined) {
    const trimmedName = input.name.trim();
    if (!trimmedName) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Stay category name cannot be empty.",
      });
    }
    payload.name = trimmedName;
  }

  if (input.slug !== undefined) {
    const normalizedSlug = normalizeStayCategorySlug(input.slug);
    if (!isValidStayCategorySlug(normalizedSlug)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage:
          "Slug must contain only lowercase letters, numbers, and single hyphens.",
      });
    }
    payload.slug = normalizedSlug;
  }

  if (input.description !== undefined) payload.description = input.description;
  if (input.coverImageUrl !== undefined) {
    payload.cover_image_url = input.coverImageUrl.trim();
  }
  if (input.displayOrder !== undefined) {
    const displayOrder = Math.trunc(input.displayOrder);
    if (!Number.isFinite(displayOrder) || displayOrder < 0) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Display order must be zero or a positive integer.",
      });
    }
    payload.display_order = displayOrder;
  }
  if (input.isActive !== undefined) payload.is_active = Boolean(input.isActive);
  if (input.seoTitle !== undefined) payload.seo_title = input.seoTitle;
  if (input.seoDescription !== undefined) {
    payload.seo_description = input.seoDescription;
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "updateStayCategory");

  const { data, error } = await supabase
    .from("stay_categories")
    .update(payload)
    .eq("id", normalizedId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "updateStayCategory", {
      DUPLICATE: "A stay category with this name or slug already exists.",
      FORBIDDEN: "Only administrators can update stay categories.",
    });
  }

  if (!data) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Stay category not found.",
    });
  }

  return mapStayCategoryRow(data);
}

/**
 * Toggles whether a stay category is publicly active (admin-only).
 */
export async function setStayCategoryActive(
  id: string,
  isActive: boolean,
  client?: AppSupabaseClient
): Promise<StayCategory> {
  return updateStayCategory(id, { isActive }, client);
}

export interface DeleteStayCategoryResult {
  categoryDeleted: true;
  cleanupWarning: string | null;
  storageCleanup: DeleteStorageObjectsResult;
}

/**
 * Deletes a stay category by UUID (cascading only M:N property links, never
 * properties or property types), then safely removes unreferenced managed cover
 * images from `stay-category-images`.
 */
export async function deleteStayCategory(
  id: string,
  client?: AppSupabaseClient
): Promise<DeleteStayCategoryResult> {
  const normalizedId = normalizeUuid(id);
  if (!normalizedId) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Stay category not found.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "deleteStayCategory");

  const { data: existing, error: fetchError } = await supabase
    .from("stay_categories")
    .select("id, cover_image_url")
    .eq("id", normalizedId)
    .maybeSingle();

  if (fetchError) {
    throw mapSupabaseError(fetchError, "deleteStayCategory.fetch");
  }

  if (!existing) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Stay category not found.",
    });
  }

  const { error } = await supabase
    .from("stay_categories")
    .delete()
    .eq("id", normalizedId);

  if (error) {
    throw mapSupabaseError(error, "deleteStayCategory", {
      FORBIDDEN: "Only administrators can delete stay categories.",
    });
  }

  const coverUrl = existing.cover_image_url?.trim() ?? "";
  if (!coverUrl) {
    return {
      categoryDeleted: true,
      cleanupWarning: null,
      storageCleanup: { deleted: [], ignored: [], failed: [] },
    };
  }

  try {
    const cleanup = await cleanupUnreferencedStayCategoryImages([coverUrl], {
      excludeStayCategoryId: normalizedId,
      client: supabase,
    });
    return {
      categoryDeleted: true,
      cleanupWarning: cleanup.cleanupWarning,
      storageCleanup: cleanup.storageCleanup,
    };
  } catch (cleanupErr) {
    const msg =
      cleanupErr instanceof Error ? cleanupErr.message : "Unknown cleanup error";
    const parsedPath = extractManagedStoragePath(coverUrl)?.path;
    return {
      categoryDeleted: true,
      cleanupWarning:
        "Stay category was deleted, but cover image cleanup encountered an error.",
      storageCleanup: {
        deleted: [],
        ignored: parsedPath ? [] : [coverUrl],
        failed: parsedPath
          ? [
              {
                bucket: STAY_CATEGORY_IMAGES_BUCKET,
                paths: [parsedPath],
                error: msg,
              },
            ]
          : [],
      },
    };
  }
}

// ============================================================================
// Property <-> Stay Category M:N Assignments
// ============================================================================

/**
 * Returns Stay Categories assigned to a property UUID.
 * Public callers see only active categories on published properties (via filter + RLS).
 */
export async function getStayCategoriesForProperty(
  propertyId: string,
  client?: AppSupabaseClient,
  options: { includeInactive?: boolean } = {}
): Promise<StayCategory[]> {
  const normalizedPropertyId = normalizeUuid(propertyId);
  if (!normalizedPropertyId) return [];

  const supabase = getClient(client);
  const includeInactive = options.includeInactive === true;

  if (includeInactive) {
    await assertAdminAccess(
      supabase,
      "getStayCategoriesForProperty.includeInactive"
    );
  }

  let query = supabase
    .from("property_stay_categories")
    .select("category_id, stay_categories!inner(*)")
    .eq("property_id", normalizedPropertyId);

  if (!includeInactive) {
    query = query.eq("stay_categories.is_active", true);
  }

  const { data, error } = await query;

  if (error) {
    throw mapSupabaseError(error, "getStayCategoriesForProperty");
  }

  const categories = (data ?? [])
    .map((row) => {
      const cat = (row as { stay_categories?: StayCategoryRow | null })
        .stay_categories;
      return cat ? mapStayCategoryRow(cat) : null;
    })
    .filter((cat): cat is StayCategory => cat !== null);

  categories.sort((a, b) => a.displayOrder - b.displayOrder);
  return categories;
}

/**
 * Returns assigned Stay Category UUIDs for a property UUID.
 */
export async function getStayCategoryIdsForProperty(
  propertyId: string,
  client?: AppSupabaseClient
): Promise<string[]> {
  const normalizedPropertyId = normalizeUuid(propertyId);
  if (!normalizedPropertyId) return [];

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("property_stay_categories")
    .select("category_id")
    .eq("property_id", normalizedPropertyId);

  if (error) {
    throw mapSupabaseError(error, "getStayCategoryIdsForProperty");
  }

  return Array.from(new Set((data ?? []).map((row) => row.category_id)));
}

/**
 * Returns property UUIDs assigned to a Stay Category by category UUID.
 */
export async function getPropertyIdsForStayCategoryId(
  categoryId: string,
  client?: AppSupabaseClient
): Promise<string[]> {
  const normalizedCategoryId = normalizeUuid(categoryId);
  if (!normalizedCategoryId) return [];

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("property_stay_categories")
    .select("property_id")
    .eq("category_id", normalizedCategoryId);

  if (error) {
    throw mapSupabaseError(error, "getPropertyIdsForStayCategoryId");
  }

  return Array.from(new Set((data ?? []).map((row) => row.property_id)));
}

/**
 * Returns published property UUIDs assigned to an active Stay Category slug.
 */
export async function getPropertyIdsForStayCategorySlug(
  slug: string,
  client?: AppSupabaseClient
): Promise<string[]> {
  if (typeof slug !== "string") return [];
  const normalizedSlug = normalizeStayCategorySlug(slug);
  if (!isValidStayCategorySlug(normalizedSlug)) return [];

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("property_stay_categories")
    .select("property_id, stay_categories!inner(slug, is_active), properties!inner(is_published)")
    .eq("stay_categories.slug", normalizedSlug)
    .eq("stay_categories.is_active", true)
    .eq("properties.is_published", true);

  if (error) {
    throw mapSupabaseError(error, "getPropertyIdsForStayCategorySlug");
  }

  return Array.from(new Set((data ?? []).map((row) => row.property_id)));
}

/**
 * Assigns a property UUID to a Stay Category UUID (admin-only).
 * Rejects duplicates via database UNIQUE (property_id, category_id) constraint.
 */
export async function assignStayCategoryToProperty(
  propertyId: string,
  categoryId: string,
  client?: AppSupabaseClient
): Promise<PropertyStayCategory> {
  const normalizedPropertyId = normalizeUuid(propertyId);
  const normalizedCategoryId = normalizeUuid(categoryId);

  if (!normalizedPropertyId || !normalizedCategoryId) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Valid property and stay category UUIDs are required.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "assignStayCategoryToProperty");

  const { data, error } = await supabase
    .from("property_stay_categories")
    .insert({
      property_id: normalizedPropertyId,
      category_id: normalizedCategoryId,
    })
    .select("*")
    .single();

  if (error) {
    throw mapSupabaseError(error, "assignStayCategoryToProperty", {
      DUPLICATE: "This property is already assigned to the stay category.",
      FORBIDDEN: "Only administrators can assign stay categories.",
      VALIDATION: "Invalid property or stay category ID.",
    });
  }

  return mapPropertyStayCategoryRow(data);
}

/**
 * Removes a Stay Category assignment from a property by UUIDs (admin-only).
 */
export async function removeStayCategoryFromProperty(
  propertyId: string,
  categoryId: string,
  client?: AppSupabaseClient
): Promise<void> {
  const normalizedPropertyId = normalizeUuid(propertyId);
  const normalizedCategoryId = normalizeUuid(categoryId);

  if (!normalizedPropertyId || !normalizedCategoryId) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Valid property and stay category UUIDs are required.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "removeStayCategoryFromProperty");

  const { error } = await supabase
    .from("property_stay_categories")
    .delete()
    .eq("property_id", normalizedPropertyId)
    .eq("category_id", normalizedCategoryId);

  if (error) {
    throw mapSupabaseError(error, "removeStayCategoryFromProperty", {
      FORBIDDEN: "Only administrators can remove stay category assignments.",
    });
  }
}

/**
 * Atomically replaces all Stay Category assignments for a property UUID using
 * the transactional `replace_property_stay_categories` PostgreSQL RPC.
 * If validation or insertion fails, existing assignments remain untouched.
 */
export async function replacePropertyStayCategories(
  propertyId: string,
  categoryIds: readonly string[],
  client?: AppSupabaseClient
): Promise<PropertyStayCategory[]> {
  const normalizedPropertyId = normalizeUuid(propertyId);
  if (!normalizedPropertyId) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "A valid property UUID is required.",
    });
  }

  const normalizedCategoryIds: string[] = [];
  const seen = new Set<string>();

  for (const rawId of categoryIds) {
    const normalizedId = normalizeUuid(rawId);
    if (!normalizedId) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "All stay category IDs must be valid UUIDs.",
      });
    }
    if (!seen.has(normalizedId)) {
      seen.add(normalizedId);
      normalizedCategoryIds.push(normalizedId);
    }
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "replacePropertyStayCategories");

  const { data, error } = await supabase.rpc(
    "replace_property_stay_categories",
    {
      p_property_id: normalizedPropertyId,
      p_category_ids: normalizedCategoryIds,
    }
  );

  if (error) {
    throw mapSupabaseError(error, "replacePropertyStayCategories", {
      FORBIDDEN: "Only administrators can update stay category assignments.",
      VALIDATION: "Invalid property ID or one or more invalid stay category IDs.",
    });
  }

  return (data ?? []).map(mapPropertyStayCategoryRow);
}
