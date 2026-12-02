import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import {
  CAROUSEL_IMAGES_BUCKET,
  cleanupUnreferencedStorageImages,
  extractManagedStoragePath,
  type CleanupUnreferencedStorageResult,
  type DeleteStorageObjectsResult,
} from "@/lib/services/storage";
import type { Database } from "@/lib/types/database";
import type {
  AppSupabaseClient,
  CarouselImage,
  CreateCarouselImageInput,
  UpdateCarouselImageInput,
} from "@/lib/types/domain";

type CarouselRow = Database["public"]["Tables"]["carousel_images"]["Row"];

export interface UpdateCarouselImageResult extends CarouselImage {
  cleanupWarning: string | null;
}

export interface DeleteCarouselImageResult {
  deleted: true;
  cleanupWarning: string | null;
  storageCleanup: DeleteStorageObjectsResult;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

function mapCarouselRow(row: CarouselRow): CarouselImage {
  return {
    id: row.id,
    src: row.src,
    alt: row.alt,
    order: row.sort_order,
    createdAt: row.created_at,
  };
}

/**
 * Validates that a carousel image URL is a valid http(s) URL or root-relative
 * local asset path and never a temporary `blob:` or `data:` preview URL.
 */
export function validateCarouselImageSrc(rawSrc: string): string {
  const trimmed = (rawSrc || "").trim();
  if (!trimmed) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Please enter an image URL or upload an image file.",
    });
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("blob:") || lower.startsWith("data:")) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Temporary local preview URLs cannot be saved.",
    });
  }

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Please enter a valid http(s) image URL.",
    });
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Only http(s) image URLs are supported.",
    });
  }

  return trimmed;
}

/**
 * Checks `carousel_images.src` and `properties.images` for remaining references
 * and deletes only unreferenced managed URLs belonging to `carousel-images`.
 */
export async function cleanupUnreferencedCarouselImages(
  candidateUrls: readonly string[],
  options: {
    excludeCarouselId?: string;
    client?: AppSupabaseClient;
  } = {}
): Promise<CleanupUnreferencedStorageResult> {
  return cleanupUnreferencedStorageImages(candidateUrls, {
    bucket: CAROUSEL_IMAGES_BUCKET,
    excludeCarouselId: options.excludeCarouselId,
    client: options.client,
  });
}

/**
 * Public homepage query: newest images ordered by created_at DESC (default 4).
 */
export async function getLatestCarouselImages(
  limit: number = 4,
  client?: AppSupabaseClient
): Promise<CarouselImage[]> {
  const safeLimit = Math.min(24, Math.max(1, Math.floor(limit)));
  const supabase = getClient(client);

  const { data, error } = await supabase
    .from("carousel_images")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(safeLimit);

  if (error) {
    throw mapSupabaseError(error, "getLatestCarouselImages");
  }

  return (data ?? [])
    .filter((row) => row.src.trim().length > 0)
    .map(mapCarouselRow);
}

/**
 * Admin manager query: ordered by sort_order ASC, created_at ASC.
 */
export async function getAdminCarouselImages(
  client?: AppSupabaseClient
): Promise<CarouselImage[]> {
  const supabase = getClient(client);

  const { data, error } = await supabase
    .from("carousel_images")
    .select("*")
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw mapSupabaseError(error, "getAdminCarouselImages");
  }

  return (data ?? [])
    .filter((row) => row.src.trim().length > 0)
    .map(mapCarouselRow);
}

/**
 * Adds a carousel image URL (admin-only via RLS).
 */
export async function addCarouselImage(
  input: CreateCarouselImageInput,
  client?: AppSupabaseClient
): Promise<CarouselImage> {
  const src = validateCarouselImageSrc(input.src);

  const order =
    typeof input.order === "number" && Number.isFinite(input.order)
      ? Math.trunc(input.order)
      : 9999;

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from("carousel_images")
    .insert({
      src,
      alt: input.alt?.trim() ?? "",
      sort_order: order,
    })
    .select("*")
    .single();

  if (error) {
    throw mapSupabaseError(error, "addCarouselImage", {
      FORBIDDEN: "Only administrators can add carousel images.",
    });
  }

  return mapCarouselRow(data);
}

/**
 * Updates a carousel image record (admin-only via RLS).
 * When `src` changes, cleans up the replaced `carousel-images` object only after
 * the database update succeeds and no remaining references exist.
 */
export async function updateCarouselImage(
  id: string,
  input: UpdateCarouselImageInput,
  client?: AppSupabaseClient
): Promise<UpdateCarouselImageResult> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Carousel image not found.",
    });
  }

  const payload: Database["public"]["Tables"]["carousel_images"]["Update"] = {};
  if (input.src !== undefined) {
    payload.src = validateCarouselImageSrc(input.src);
  }
  if (input.alt !== undefined) payload.alt = input.alt.trim();
  if (input.order !== undefined && Number.isFinite(input.order)) {
    payload.sort_order = Math.trunc(input.order);
  }

  const supabase = getClient(client);

  let previousSrc: string | null = null;
  if (payload.src !== undefined) {
    const { data: existing, error: fetchError } = await supabase
      .from("carousel_images")
      .select("id, src")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      throw mapSupabaseError(fetchError, "updateCarouselImage.fetch");
    }

    if (!existing) {
      throw new ServiceError({
        code: "NOT_FOUND",
        status: 404,
        userMessage: "Carousel image not found.",
      });
    }

    previousSrc = existing.src;
  }

  const { data, error } = await supabase
    .from("carousel_images")
    .update(payload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "updateCarouselImage", {
      FORBIDDEN: "Only administrators can update carousel images.",
    });
  }

  if (!data) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Carousel image not found.",
    });
  }

  let cleanupWarning: string | null = null;
  if (previousSrc && payload.src !== undefined && previousSrc !== data.src) {
    try {
      const cleanup = await cleanupUnreferencedCarouselImages([previousSrc], {
        excludeCarouselId: id,
        client: supabase,
      });
      cleanupWarning = cleanup.cleanupWarning;
    } catch (cleanupErr) {
      const msg =
        cleanupErr instanceof Error ? cleanupErr.message : "Unknown cleanup error";
      console.error("[updateCarouselImage] Old image cleanup threw unexpectedly:", {
        carouselId: id,
        previousSrc,
        error: msg,
      });
      cleanupWarning =
        "Carousel image was updated, but the old stored image could not be cleaned up automatically.";
    }
  }

  return {
    ...mapCarouselRow(data),
    cleanupWarning,
  };
}

/**
 * Deletes a carousel image by UUID (admin-only via RLS),
 * then safely deletes its managed `carousel-images` Storage object if unreferenced.
 */
export async function deleteCarouselImage(
  id: string,
  client?: AppSupabaseClient
): Promise<DeleteCarouselImageResult> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Carousel image not found.",
    });
  }

  const supabase = getClient(client);

  const { data: existing, error: fetchError } = await supabase
    .from("carousel_images")
    .select("id, src")
    .eq("id", id)
    .maybeSingle();

  if (fetchError) {
    throw mapSupabaseError(fetchError, "deleteCarouselImage.fetch");
  }

  if (!existing) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Carousel image not found.",
    });
  }

  const { error } = await supabase.from("carousel_images").delete().eq("id", id);

  if (error) {
    throw mapSupabaseError(error, "deleteCarouselImage", {
      FORBIDDEN: "Only administrators can delete carousel images.",
    });
  }

  try {
    const cleanup = await cleanupUnreferencedCarouselImages([existing.src], {
      excludeCarouselId: id,
      client: supabase,
    });
    return {
      deleted: true,
      cleanupWarning: cleanup.cleanupWarning,
      storageCleanup: cleanup.storageCleanup,
    };
  } catch (cleanupErr) {
    const msg =
      cleanupErr instanceof Error ? cleanupErr.message : "Unknown cleanup error";
    console.error("[deleteCarouselImage] Storage cleanup threw unexpectedly:", {
      carouselId: id,
      src: existing.src,
      error: msg,
    });
    return {
      deleted: true,
      cleanupWarning:
        "Carousel image was deleted, but storage cleanup encountered an error.",
      storageCleanup: {
        deleted: [],
        ignored: [],
        failed: [
          {
            bucket: CAROUSEL_IMAGES_BUCKET,
            paths: [extractManagedStoragePath(existing.src)?.path].filter(
              (p): p is string => Boolean(p)
            ),
            error: msg,
          },
        ],
      },
    };
  }
}
