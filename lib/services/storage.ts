import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { ServiceError } from "@/lib/services/errors";
import {
  optimizeImage,
  type OptimizeImageOptions,
  type SupportedOutputMimeType,
} from "@/lib/utils/imageOptimize";
import type { AppSupabaseClient } from "@/lib/types/domain";

export const PROPERTY_IMAGES_BUCKET = "property-images" as const;
export const CAROUSEL_IMAGES_BUCKET = "carousel-images" as const;
export const STAY_CATEGORY_IMAGES_BUCKET = "stay-category-images" as const;
export const STORAGE_CACHE_CONTROL_SECONDS = "31536000";

export type StorageBucketName =
  | typeof PROPERTY_IMAGES_BUCKET
  | typeof CAROUSEL_IMAGES_BUCKET
  | typeof STAY_CATEGORY_IMAGES_BUCKET;

export interface UploadedImageMetadata {
  bucket: StorageBucketName;
  path: string;
  publicUrl: string;
  contentType: SupportedOutputMimeType;
  width: number;
  height: number;
  originalSize: number;
  optimizedSize: number;
}

export interface ManagedStorageObjectRef {
  bucket: StorageBucketName;
  path: string;
}

export interface StorageDeleteFailure {
  bucket: StorageBucketName;
  paths: string[];
  error: string;
}

export interface DeleteStorageObjectsResult {
  deleted: ManagedStorageObjectRef[];
  ignored: string[];
  failed: StorageDeleteFailure[];
}

export interface CleanupUnreferencedStorageResult {
  cleanupWarning: string | null;
  storageCleanup: DeleteStorageObjectsResult;
}

const REFERENCE_CHECK_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PROPERTY_OBJECT_PATH_REGEX =
  /^properties\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$/i;

const CAROUSEL_OBJECT_PATH_REGEX =
  /^homepage\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$/i;

const STAY_CATEGORY_OBJECT_PATH_REGEX =
  /^stay-categories\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(webp|jpg|jpeg|png)$/i;

const PUBLIC_OBJECT_PREFIX = "/storage/v1/object/public/";

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

function generateImageUuid(): string {
  if (
    typeof crypto === "undefined" ||
    typeof crypto.randomUUID !== "function"
  ) {
    throw new ServiceError({
      code: "UNKNOWN",
      status: 500,
      userMessage: "Secure UUID generation is unavailable in this environment.",
    });
  }
  return crypto.randomUUID();
}

function getConfiguredSupabaseOrigin(supabaseUrlOverride?: string): string | null {
  const candidate =
    supabaseUrlOverride ?? process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  if (!candidate.trim()) return null;

  try {
    return new URL(candidate).origin;
  } catch {
    return null;
  }
}

function mapStorageError(
  error: unknown,
  context: string,
  fallbackMessage: string
): ServiceError {
  if (error instanceof ServiceError) return error;

  const errObj = error as {
    message?: string;
    statusCode?: string | number;
    status?: number;
  } | null;

  const rawMessage = errObj?.message ?? "Unexpected storage error";
  const statusCode = Number(errObj?.statusCode ?? errObj?.status ?? 0);
  const lower = rawMessage.toLowerCase();

  if (process.env.NODE_ENV !== "production") {
    console.error(`[${context}] Storage error (${statusCode || "unknown"}):`, rawMessage);
  }

  if (statusCode === 401 || lower.includes("jwt") || lower.includes("unauthorized")) {
    return new ServiceError({
      code: "UNAUTHORIZED",
      status: 401,
      userMessage: "Please sign in as an administrator to manage images.",
      message: `${context}: ${rawMessage}`,
    });
  }

  if (
    statusCode === 403 ||
    lower.includes("row-level security") ||
    lower.includes("permission") ||
    lower.includes("forbidden")
  ) {
    return new ServiceError({
      code: "FORBIDDEN",
      status: 403,
      userMessage: "Only administrators can upload or delete images.",
      message: `${context}: ${rawMessage}`,
    });
  }

  if (
    statusCode === 400 ||
    statusCode === 413 ||
    statusCode === 415 ||
    lower.includes("mime") ||
    lower.includes("maximum allowed size")
  ) {
    return new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Image upload rejected due to file type, size, or path limits.",
      message: `${context}: ${rawMessage}`,
    });
  }

  return new ServiceError({
    code: "DATABASE_ERROR",
    status: 500,
    userMessage: fallbackMessage,
    message: `${context}: ${rawMessage}`,
  });
}

function isValidManagedPath(bucket: StorageBucketName, objectPath: string): boolean {
  if (
    !objectPath ||
    objectPath.includes("..") ||
    objectPath.includes("\\") ||
    objectPath.startsWith("/")
  ) {
    return false;
  }

  if (bucket === PROPERTY_IMAGES_BUCKET) {
    return PROPERTY_OBJECT_PATH_REGEX.test(objectPath);
  }

  if (bucket === CAROUSEL_IMAGES_BUCKET) {
    return CAROUSEL_OBJECT_PATH_REGEX.test(objectPath);
  }

  if (bucket === STAY_CATEGORY_IMAGES_BUCKET) {
    return STAY_CATEGORY_OBJECT_PATH_REGEX.test(objectPath);
  }

  return false;
}

/**
 * Optimizes a property image in the browser and uploads it to `property-images`
 * under an immutable UUID path (`properties/{propertyId}/{imageUuid}.{ext}`).
 * Enforces Storage RLS via the authenticated browser Supabase client.
 */
export async function uploadPropertyImage(
  propertyId: string,
  file: Blob,
  options?: {
    client?: AppSupabaseClient;
    optimize?: OptimizeImageOptions;
  }
): Promise<UploadedImageMetadata> {
  const normalizedPropertyId = (propertyId || "").trim().toLowerCase();
  if (!UUID_REGEX.test(normalizedPropertyId)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "A valid property UUID is required before uploading images.",
    });
  }

  const optimized = await optimizeImage(file, options?.optimize);
  const imageUuid = generateImageUuid().toLowerCase();
  const objectPath = `properties/${normalizedPropertyId}/${imageUuid}.${optimized.extension}`;

  const supabase = getClient(options?.client);
  const { error: uploadError } = await supabase.storage
    .from(PROPERTY_IMAGES_BUCKET)
    .upload(objectPath, optimized.blob, {
      contentType: optimized.contentType,
      cacheControl: STORAGE_CACHE_CONTROL_SECONDS,
      upsert: false,
    });

  if (uploadError) {
    throw mapStorageError(
      uploadError,
      "uploadPropertyImage",
      "Failed to upload property image. Please try again."
    );
  }

  const { data: publicUrlData } = supabase.storage
    .from(PROPERTY_IMAGES_BUCKET)
    .getPublicUrl(objectPath);

  if (!publicUrlData?.publicUrl) {
    throw new ServiceError({
      code: "UNKNOWN",
      status: 500,
      userMessage: "Image uploaded, but public URL generation failed.",
    });
  }

  return {
    bucket: PROPERTY_IMAGES_BUCKET,
    path: objectPath,
    publicUrl: publicUrlData.publicUrl,
    contentType: optimized.contentType,
    width: optimized.width,
    height: optimized.height,
    originalSize: optimized.originalSize,
    optimizedSize: optimized.optimizedSize,
  };
}

/**
 * Optimizes a carousel image in the browser and uploads it to `carousel-images`
 * under an immutable UUID path (`homepage/{imageUuid}.{ext}`).
 */
export async function uploadCarouselImage(
  file: Blob,
  options?: {
    client?: AppSupabaseClient;
    optimize?: OptimizeImageOptions;
  }
): Promise<UploadedImageMetadata> {
  const optimized = await optimizeImage(file, options?.optimize);
  const imageUuid = generateImageUuid().toLowerCase();
  const objectPath = `homepage/${imageUuid}.${optimized.extension}`;

  const supabase = getClient(options?.client);
  const { error: uploadError } = await supabase.storage
    .from(CAROUSEL_IMAGES_BUCKET)
    .upload(objectPath, optimized.blob, {
      contentType: optimized.contentType,
      cacheControl: STORAGE_CACHE_CONTROL_SECONDS,
      upsert: false,
    });

  if (uploadError) {
    throw mapStorageError(
      uploadError,
      "uploadCarouselImage",
      "Failed to upload carousel image. Please try again."
    );
  }

  const { data: publicUrlData } = supabase.storage
    .from(CAROUSEL_IMAGES_BUCKET)
    .getPublicUrl(objectPath);

  if (!publicUrlData?.publicUrl) {
    throw new ServiceError({
      code: "UNKNOWN",
      status: 500,
      userMessage: "Image uploaded, but public URL generation failed.",
    });
  }

  return {
    bucket: CAROUSEL_IMAGES_BUCKET,
    path: objectPath,
    publicUrl: publicUrlData.publicUrl,
    contentType: optimized.contentType,
    width: optimized.width,
    height: optimized.height,
    originalSize: optimized.originalSize,
    optimizedSize: optimized.optimizedSize,
  };
}

/**
 * Optimizes a stay category cover image in the browser and uploads it to
 * `stay-category-images` under `stay-categories/{categoryUuid}/{imageUuid}.{ext}`.
 * Enforces Storage RLS via the authenticated administrator Supabase client.
 */
export async function uploadStayCategoryImage(
  categoryId: string,
  file: Blob,
  options?: {
    client?: AppSupabaseClient;
    optimize?: OptimizeImageOptions;
  }
): Promise<UploadedImageMetadata> {
  const normalizedCategoryId = (categoryId || "").trim().toLowerCase();
  if (!UUID_REGEX.test(normalizedCategoryId)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "A valid stay category UUID is required before uploading images.",
    });
  }

  const optimized = await optimizeImage(file, options?.optimize);
  const imageUuid = generateImageUuid().toLowerCase();
  const objectPath = `stay-categories/${normalizedCategoryId}/${imageUuid}.${optimized.extension}`;

  const supabase = getClient(options?.client);
  const { error: uploadError } = await supabase.storage
    .from(STAY_CATEGORY_IMAGES_BUCKET)
    .upload(objectPath, optimized.blob, {
      contentType: optimized.contentType,
      cacheControl: STORAGE_CACHE_CONTROL_SECONDS,
      upsert: false,
    });

  if (uploadError) {
    throw mapStorageError(
      uploadError,
      "uploadStayCategoryImage",
      "Failed to upload stay category cover image. Please try again."
    );
  }

  const { data: publicUrlData } = supabase.storage
    .from(STAY_CATEGORY_IMAGES_BUCKET)
    .getPublicUrl(objectPath);

  if (!publicUrlData?.publicUrl) {
    throw new ServiceError({
      code: "UNKNOWN",
      status: 500,
      userMessage: "Image uploaded, but public URL generation failed.",
    });
  }

  return {
    bucket: STAY_CATEGORY_IMAGES_BUCKET,
    path: objectPath,
    publicUrl: publicUrlData.publicUrl,
    contentType: optimized.contentType,
    width: optimized.width,
    height: optimized.height,
    originalSize: optimized.originalSize,
    optimizedSize: optimized.optimizedSize,
  };
}

/**
 * Strictly parses a managed public Supabase Storage URL belonging to the active
 * project and one of the two approved buckets (`property-images`, `carousel-images`).
 * Returns `null` for external URLs (Google Drive, Unsplash) or
 * malformed/unexpected URL structures so they are never forwarded to Storage deletion.
 */
export function extractManagedStoragePath(
  rawUrl: string,
  supabaseUrlOverride?: string
): ManagedStorageObjectRef | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const expectedOrigin = getConfiguredSupabaseOrigin(supabaseUrlOverride);
  if (!expectedOrigin) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (
    parsed.origin !== expectedOrigin ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    return null;
  }

  if (!parsed.pathname.startsWith(PUBLIC_OBJECT_PREFIX)) {
    return null;
  }

  const remainder = parsed.pathname.slice(PUBLIC_OBJECT_PREFIX.length);
  const firstSlash = remainder.indexOf("/");
  if (firstSlash <= 0) return null;

  const bucketCandidate = remainder.slice(0, firstSlash);
  const rawObjectPath = remainder.slice(firstSlash + 1);

  if (
    bucketCandidate !== PROPERTY_IMAGES_BUCKET &&
    bucketCandidate !== CAROUSEL_IMAGES_BUCKET &&
    bucketCandidate !== STAY_CATEGORY_IMAGES_BUCKET
  ) {
    return null;
  }

  let decodedObjectPath: string;
  try {
    decodedObjectPath = decodeURIComponent(rawObjectPath);
  } catch {
    return null;
  }

  // Reject any percent-encoded characters or path tricks
  if (decodedObjectPath !== rawObjectPath) {
    return null;
  }

  if (!isValidManagedPath(bucketCandidate, decodedObjectPath)) {
    return null;
  }

  return {
    bucket: bucketCandidate,
    path: decodedObjectPath,
  };
}

/**
 * Safely deletes only verified managed Supabase Storage objects from `property-images`
 * and `carousel-images` grouped by bucket. External URLs (Unsplash, Drive)
 * are ignored without throwing, while Storage API failures are never silently swallowed.
 */
export async function deleteStorageObjectsByUrls(
  urls: readonly string[],
  options?: {
    client?: AppSupabaseClient;
    supabaseUrl?: string;
    throwOnError?: boolean;
  }
): Promise<DeleteStorageObjectsResult> {
  const throwOnError = options?.throwOnError ?? true;
  const grouped = new Map<StorageBucketName, Set<string>>();
  const ignored: string[] = [];

  for (const url of urls) {
    const parsed = extractManagedStoragePath(url, options?.supabaseUrl);
    if (!parsed) {
      if (typeof url === "string" && url.trim()) {
        ignored.push(url.trim());
      }
      continue;
    }

    let bucketSet = grouped.get(parsed.bucket);
    if (!bucketSet) {
      bucketSet = new Set<string>();
      grouped.set(parsed.bucket, bucketSet);
    }
    bucketSet.add(parsed.path);
  }

  if (grouped.size === 0) {
    return { deleted: [], ignored, failed: [] };
  }

  const supabase = getClient(options?.client);
  const deleted: ManagedStorageObjectRef[] = [];
  const failed: StorageDeleteFailure[] = [];

  for (const [bucket, pathSet] of grouped.entries()) {
    const paths = Array.from(pathSet);
    const { data, error } = await supabase.storage.from(bucket).remove(paths);

    if (error) {
      const mapped = mapStorageError(
        error,
        `deleteStorageObjectsByUrls(${bucket})`,
        `Failed to delete objects from ${bucket}.`
      );
      failed.push({ bucket, paths, error: mapped.message });
      if (throwOnError) {
        throw mapped;
      }
      continue;
    }

    const removedNames = new Set(
      (data ?? [])
        .map((item) => item?.name)
        .filter((name): name is string => typeof name === "string")
    );

    const notRemoved = paths.filter((p) => !removedNames.has(p));
    for (const p of paths) {
      if (removedNames.has(p)) {
        deleted.push({ bucket, path: p });
      }
    }

    if (notRemoved.length > 0) {
      const msg = `Storage did not confirm removal of ${notRemoved.length} object(s) in ${bucket}.`;
      if (process.env.NODE_ENV !== "production") {
        console.error(`[deleteStorageObjectsByUrls(${bucket})]`, msg, notRemoved);
      }
      failed.push({ bucket, paths: notRemoved, error: msg });
      if (throwOnError) {
        throw new ServiceError({
          code: "FORBIDDEN",
          status: 403,
          userMessage:
            "Some images could not be deleted from storage due to permissions or missing records.",
          message: msg,
        });
      }
    }
  }

  return { deleted, ignored, failed };
}

/**
 * Shared reference-aware Storage cleanup across `public.properties.images` and
 * `public.carousel_images.src`, strictly scoped to a single target bucket.
 * Fails safely without deleting any Storage object if reference lookup fails,
 * ignores external URLs and other buckets, and never deletes still-referenced URLs.
 */
export async function cleanupUnreferencedStorageImages(
  candidateUrls: readonly string[],
  options: {
    bucket: StorageBucketName;
    excludePropertyId?: string;
    excludeCarouselId?: string;
    excludeStayCategoryId?: string;
    client?: AppSupabaseClient;
    supabaseUrl?: string;
  }
): Promise<CleanupUnreferencedStorageResult> {
  const uniqueUrls = Array.from(
    new Set(
      candidateUrls
        .map((u) => (typeof u === "string" ? u.trim() : ""))
        .filter(Boolean)
    )
  );

  const managedBucketUrls: string[] = [];
  const ignoredUrls: string[] = [];

  for (const url of uniqueUrls) {
    const parsed = extractManagedStoragePath(url, options.supabaseUrl);
    if (parsed && parsed.bucket === options.bucket) {
      managedBucketUrls.push(url);
    } else {
      ignoredUrls.push(url);
    }
  }

  if (managedBucketUrls.length === 0) {
    return {
      cleanupWarning: null,
      storageCleanup: { deleted: [], ignored: ignoredUrls, failed: [] },
    };
  }

  const supabase = getClient(options.client);

  let propRefQuery = supabase
    .from("properties")
    .select("id, images")
    .overlaps("images", managedBucketUrls);

  if (
    options.excludePropertyId &&
    REFERENCE_CHECK_UUID_REGEX.test(options.excludePropertyId)
  ) {
    propRefQuery = propRefQuery.neq("id", options.excludePropertyId);
  }

  let carouselRefQuery = supabase
    .from("carousel_images")
    .select("id, src")
    .in("src", managedBucketUrls);

  if (
    options.excludeCarouselId &&
    REFERENCE_CHECK_UUID_REGEX.test(options.excludeCarouselId)
  ) {
    carouselRefQuery = carouselRefQuery.neq("id", options.excludeCarouselId);
  }

  let stayCategoryRefQuery = supabase
    .from("stay_categories")
    .select("id, cover_image_url")
    .in("cover_image_url", managedBucketUrls);

  if (
    options.excludeStayCategoryId &&
    REFERENCE_CHECK_UUID_REGEX.test(options.excludeStayCategoryId)
  ) {
    stayCategoryRefQuery = stayCategoryRefQuery.neq(
      "id",
      options.excludeStayCategoryId
    );
  }

  const [propRefRes, carouselRefRes, stayCategoryRefRes] = await Promise.all([
    propRefQuery,
    carouselRefQuery,
    stayCategoryRefQuery,
  ]);

  if (propRefRes.error || carouselRefRes.error || stayCategoryRefRes.error) {
    const refErr =
      propRefRes.error?.message ||
      carouselRefRes.error?.message ||
      stayCategoryRefRes.error?.message ||
      "Reference lookup failed";
    console.error(`[cleanupUnreferencedStorageImages(${options.bucket})] Reference check failed:`, {
      excludePropertyId: options.excludePropertyId ?? null,
      excludeCarouselId: options.excludeCarouselId ?? null,
      excludeStayCategoryId: options.excludeStayCategoryId ?? null,
      candidateCount: managedBucketUrls.length,
      error: refErr,
    });
    return {
      cleanupWarning:
        "Changes were saved, but old storage images were skipped because reference verification failed.",
      storageCleanup: {
        deleted: [],
        ignored: ignoredUrls,
        failed: [
          {
            bucket: options.bucket,
            paths: managedBucketUrls
              .map((u) => extractManagedStoragePath(u, options.supabaseUrl)?.path)
              .filter((p): p is string => Boolean(p)),
            error: refErr,
          },
        ],
      },
    };
  }

  const stillReferenced = new Set<string>();
  for (const row of propRefRes.data ?? []) {
    if (Array.isArray(row.images)) {
      for (const imgUrl of row.images) {
        if (typeof imgUrl === "string" && imgUrl.trim()) {
          stillReferenced.add(imgUrl.trim());
        }
      }
    }
  }
  for (const row of carouselRefRes.data ?? []) {
    if (typeof row.src === "string" && row.src.trim()) {
      stillReferenced.add(row.src.trim());
    }
  }
  for (const row of stayCategoryRefRes.data ?? []) {
    if (typeof row.cover_image_url === "string" && row.cover_image_url.trim()) {
      stillReferenced.add(row.cover_image_url.trim());
    }
  }

  const unreferencedUrls = managedBucketUrls.filter((u) => {
    if (stillReferenced.has(u)) {
      ignoredUrls.push(u);
      return false;
    }
    return true;
  });

  if (unreferencedUrls.length === 0) {
    return {
      cleanupWarning: null,
      storageCleanup: { deleted: [], ignored: ignoredUrls, failed: [] },
    };
  }

  const deleteResult = await deleteStorageObjectsByUrls(unreferencedUrls, {
    client: supabase,
    supabaseUrl: options.supabaseUrl,
    throwOnError: false,
  });

  const combinedCleanup: DeleteStorageObjectsResult = {
    deleted: deleteResult.deleted,
    ignored: [...ignoredUrls, ...deleteResult.ignored],
    failed: deleteResult.failed,
  };

  if (deleteResult.failed.length > 0) {
    console.warn(
      `[cleanupUnreferencedStorageImages(${options.bucket})] Partial storage cleanup failure:`,
      {
        excludePropertyId: options.excludePropertyId ?? null,
        excludeCarouselId: options.excludeCarouselId ?? null,
        failed: deleteResult.failed,
      }
    );
    return {
      cleanupWarning:
        "Database record was updated, but one or more old storage files could not be deleted automatically.",
      storageCleanup: combinedCleanup,
    };
  }

  return {
    cleanupWarning: null,
    storageCleanup: combinedCleanup,
  };
}

/**
 * Removes unreferenced managed `stay-category-images` objects after verifying
 * they are no longer referenced by any stay category cover, property, or carousel row.
 */
export async function cleanupUnreferencedStayCategoryImages(
  candidateUrls: readonly string[],
  options: {
    excludeStayCategoryId?: string;
    client?: AppSupabaseClient;
    supabaseUrl?: string;
  } = {}
): Promise<CleanupUnreferencedStorageResult> {
  return cleanupUnreferencedStorageImages(candidateUrls, {
    bucket: STAY_CATEGORY_IMAGES_BUCKET,
    excludeStayCategoryId: options.excludeStayCategoryId,
    client: options.client,
    supabaseUrl: options.supabaseUrl,
  });
}

/**
 * Safely deletes a single unused or orphaned stay category image URL if it is
 * managed in `stay-category-images` and not referenced in the database.
 */
export async function removeUnusedStayCategoryImage(
  imageUrl: string,
  options: {
    excludeStayCategoryId?: string;
    client?: AppSupabaseClient;
    supabaseUrl?: string;
  } = {}
): Promise<CleanupUnreferencedStorageResult> {
  if (!imageUrl || !imageUrl.trim()) {
    return {
      cleanupWarning: null,
      storageCleanup: { deleted: [], ignored: [], failed: [] },
    };
  }
  return cleanupUnreferencedStayCategoryImages([imageUrl], options);
}

/**
 * Rolls back a newly uploaded orphaned cover image if saving the stay category fails.
 */
export async function cleanupOrphanedStayCategoryImage(
  uploadedImageUrl: string,
  options: {
    client?: AppSupabaseClient;
    supabaseUrl?: string;
  } = {}
): Promise<CleanupUnreferencedStorageResult | null> {
  try {
    return await removeUnusedStayCategoryImage(uploadedImageUrl, options);
  } catch (err) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[cleanupOrphanedStayCategoryImage] Cleanup failed:", err);
    }
    return null;
  }
}

/**
 * Replaces a stay category cover image atomically around persistence:
 * 1. Uploads the new image under `stay-categories/{categoryUuid}/{imageUuid}.{ext}`
 * 2. Runs `onPersist(newPublicUrl)`; if persistence fails, deletes the newly uploaded orphan
 * 3. After persistence succeeds, safely removes the replaced previous cover image if unreferenced
 */
export async function replaceStayCategoryCoverImage<T>(params: {
  categoryId: string;
  file: Blob;
  previousImageUrl?: string | null;
  onPersist: (newCoverUrl: string) => Promise<T>;
  client?: AppSupabaseClient;
  optimize?: OptimizeImageOptions;
  supabaseUrl?: string;
}): Promise<{
  result: T;
  uploaded: UploadedImageMetadata;
  cleanupWarning: string | null;
}> {
  const uploaded = await uploadStayCategoryImage(params.categoryId, params.file, {
    client: params.client,
    optimize: params.optimize,
  });

  let result: T;
  try {
    result = await params.onPersist(uploaded.publicUrl);
  } catch (persistError) {
    await cleanupOrphanedStayCategoryImage(uploaded.publicUrl, {
      client: params.client,
      supabaseUrl: params.supabaseUrl,
    });
    throw persistError;
  }

  let cleanupWarning: string | null = null;
  const previousUrl = params.previousImageUrl?.trim() ?? "";
  if (previousUrl && previousUrl !== uploaded.publicUrl) {
    const cleanup = await cleanupUnreferencedStayCategoryImages([previousUrl], {
      excludeStayCategoryId: params.categoryId,
      client: params.client,
      supabaseUrl: params.supabaseUrl,
    });
    cleanupWarning = cleanup.cleanupWarning;
  }

  return {
    result,
    uploaded,
    cleanupWarning,
  };
}
