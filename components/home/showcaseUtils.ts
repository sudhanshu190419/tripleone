import type { Property } from "@/lib/types/domain";

export interface ShowcasePhotoItem {
  id: string;
  propertyId: string;
  propertyTitle: string;
  location: string;
  category: string;
  imageUrl: string;
  isCover: boolean;
}

const MAX_SHOWCASE_PHOTOS = 8;

const PLACEHOLDER_PATHS = new Set([
  "/fallback-property.jpg",
  "/property-placeholder.jpg",
]);

const ALLOWED_IMAGE_HOSTS = new Set([
  "images.unsplash.com",
  "drive.google.com",
  "lh3.googleusercontent.com",
]);

function getConfiguredSupabaseHost(): string | null {
  const raw = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!raw) return null;
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Validates that a property photo URL is non-placeholder, non-empty,
 * and safe to pass through Next.js Image optimization without runtime host errors.
 */
export function isValidShowcaseImageUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  if (trimmed.startsWith("/")) {
    return !PLACEHOLDER_PATHS.has(trimmed);
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return false;
    }

    const host = parsed.hostname.toLowerCase();
    const configuredSupabaseHost = getConfiguredSupabaseHost();

    if (configuredSupabaseHost && host === configuredSupabaseHost) {
      return parsed.pathname.includes("/storage/v1/object/public/");
    }

    if (host.endsWith(".supabase.co")) {
      return parsed.pathname.includes("/storage/v1/object/public/");
    }

    return ALLOWED_IMAGE_HOSTS.has(host);
  } catch {
    return false;
  }
}

/**
 * Builds an ordered, deduplicated list of real photographs from publicly
 * visible properties (`is_published = true`). Prefers cover photos first,
 * then fills up to `maxItems` (6-8) using secondary gallery photographs if needed.
 */
export function buildShowcasePhotos(
  properties: Property[],
  maxItems: number = MAX_SHOWCASE_PHOTOS
): ShowcasePhotoItem[] {
  const publicProperties = properties.filter((p) => p.isPublished !== false);
  const seenUrls = new Set<string>();
  const items: ShowcasePhotoItem[] = [];

  // Pass 1: Prefer cover photographs (index 0) from distinct top-rated properties.
  for (const property of publicProperties) {
    if (items.length >= maxItems) break;
    const coverUrl = property.images?.[0]?.trim();
    if (!coverUrl || !isValidShowcaseImageUrl(coverUrl) || seenUrls.has(coverUrl)) {
      continue;
    }

    seenUrls.add(coverUrl);
    items.push({
      id: `${property.id}-0`,
      propertyId: property.id,
      propertyTitle: property.title.trim() || "TripleOne Stay",
      location: property.location.trim() || "India",
      category: property.category.trim() || "Stay",
      imageUrl: coverUrl,
      isCover: true,
    });
  }

  // Pass 2: If fewer than 6 unique covers exist, supplement with additional
  // unique photographs uploaded on those published properties.
  if (items.length < 6) {
    for (const property of publicProperties) {
      if (items.length >= maxItems) break;
      const gallery = property.images ?? [];
      for (let imgIdx = 1; imgIdx < gallery.length; imgIdx++) {
        if (items.length >= maxItems) break;
        const candidateUrl = gallery[imgIdx]?.trim();
        if (
          !candidateUrl ||
          !isValidShowcaseImageUrl(candidateUrl) ||
          seenUrls.has(candidateUrl)
        ) {
          continue;
        }

        seenUrls.add(candidateUrl);
        items.push({
          id: `${property.id}-${imgIdx}`,
          propertyId: property.id,
          propertyTitle: property.title.trim() || "TripleOne Stay",
          location: property.location.trim() || "India",
          category: property.category.trim() || "Stay",
          imageUrl: candidateUrl,
          isCover: false,
        });
      }
    }
  }

  return items;
}

export type CollageSlotKey =
  | "arch-tall"
  | "wide-top"
  | "med-bottom"
  | "compact-bottom"
  | "wide-bottom"
  | "tall-col2"
  | "tall-col4"
  | "med-col4-top"
  | "med-col4-bottom"
  | "med-col5-top"
  | "wide-col45-bottom"
  | "tall-col6"
  | "solo-tall";

export interface CollageSlotMeta {
  slot: CollageSlotKey;
  sizes: string;
}

/**
 * Assigns an explicit editorial mosaic slot so every real photograph count (1..8)
 * fills its horizontal collage track without empty gaps or overlapping cells.
 */
export function getCollageSlotMeta(index: number, totalCount: number): CollageSlotMeta {
  if (totalCount === 1) {
    return {
      slot: "solo-tall",
      sizes: "(max-width: 639px) 260px, 320px",
    };
  }

  if (totalCount === 2) {
    return index === 0
      ? { slot: "arch-tall", sizes: "(max-width: 639px) 220px, 240px" }
      : { slot: "tall-col2", sizes: "(max-width: 639px) 250px, 300px" };
  }

  if (totalCount === 3) {
    if (index === 0) return { slot: "arch-tall", sizes: "(max-width: 639px) 220px, 230px" };
    if (index === 1) return { slot: "wide-top", sizes: "(max-width: 639px) 260px, 430px" };
    return { slot: "wide-bottom", sizes: "(max-width: 639px) 240px, 430px" };
  }

  if (totalCount === 4) {
    if (index === 0) return { slot: "arch-tall", sizes: "(max-width: 639px) 220px, 230px" };
    if (index === 1) return { slot: "wide-top", sizes: "(max-width: 639px) 260px, 430px" };
    if (index === 2) return { slot: "med-bottom", sizes: "(max-width: 639px) 230px, 260px" };
    return { slot: "compact-bottom", sizes: "(max-width: 639px) 210px, 200px" };
  }

  if (totalCount === 5) {
    if (index === 0) return { slot: "arch-tall", sizes: "(max-width: 639px) 220px, 230px" };
    if (index === 1) return { slot: "wide-top", sizes: "(max-width: 639px) 260px, 430px" };
    if (index === 2) return { slot: "med-bottom", sizes: "(max-width: 639px) 230px, 260px" };
    if (index === 3) return { slot: "compact-bottom", sizes: "(max-width: 639px) 210px, 200px" };
    return { slot: "tall-col4", sizes: "(max-width: 639px) 240px, 260px" };
  }

  if (totalCount === 6) {
    if (index === 0) return { slot: "arch-tall", sizes: "(max-width: 639px) 220px, 230px" };
    if (index === 1) return { slot: "wide-top", sizes: "(max-width: 639px) 260px, 430px" };
    if (index === 2) return { slot: "med-bottom", sizes: "(max-width: 639px) 230px, 260px" };
    if (index === 3) return { slot: "compact-bottom", sizes: "(max-width: 639px) 210px, 200px" };
    if (index === 4) return { slot: "med-col4-top", sizes: "(max-width: 639px) 230px, 250px" };
    return { slot: "med-col4-bottom", sizes: "(max-width: 639px) 230px, 250px" };
  }

  // 7 or 8 photographs
  switch (index) {
    case 0:
      return { slot: "arch-tall", sizes: "(max-width: 639px) 220px, 230px" };
    case 1:
      return { slot: "wide-top", sizes: "(max-width: 639px) 260px, 430px" };
    case 2:
      return { slot: "med-bottom", sizes: "(max-width: 639px) 230px, 260px" };
    case 3:
      return { slot: "compact-bottom", sizes: "(max-width: 639px) 210px, 200px" };
    case 4:
      return { slot: "med-col4-top", sizes: "(max-width: 639px) 230px, 230px" };
    case 5:
      return { slot: "med-col5-top", sizes: "(max-width: 639px) 230px, 230px" };
    case 6:
      return { slot: "wide-col45-bottom", sizes: "(max-width: 639px) 260px, 430px" };
    default:
      return { slot: "tall-col6", sizes: "(max-width: 639px) 220px, 240px" };
  }
}

export type ShowcaseIconKey =
  | "mountain"
  | "bed"
  | "living"
  | "essentials"
  | "pool"
  | "spa"
  | "dining"
  | "retreat";

export interface ShowcaseCaptionMeta {
  label: string;
  icon: ShowcaseIconKey;
}

const SHOWCASE_CAPTIONS: ShowcaseCaptionMeta[] = [
  { label: "Mountain View Balcony", icon: "mountain" },
  { label: "Premium Bedroom", icon: "bed" },
  { label: "Living Space", icon: "living" },
  { label: "Stay Essentials", icon: "essentials" },
  { label: "Infinity Pool", icon: "pool" },
  { label: "Spa Bathroom", icon: "spa" },
  { label: "Dining Experience", icon: "dining" },
  { label: "Curated Retreat", icon: "retreat" },
];

export function getShowcaseCaption(index: number): ShowcaseCaptionMeta {
  return SHOWCASE_CAPTIONS[index % SHOWCASE_CAPTIONS.length];
}

