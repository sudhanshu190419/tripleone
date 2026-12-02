/**
 * Stable per-property 360° equirectangular panorama configuration.
 *
 * Future properties can be enabled by adding their stable database property ID
 * and panorama asset URL here without modifying any viewer components.
 */
export interface PropertyPanoramaConfig {
  /** Stable Supabase property UUID */
  propertyId: string;
  /** Public or remote URL to the 2:1 equirectangular panorama image */
  panoramaUrl: string;
  /** Optional room label displayed alongside the property title */
  roomLabel?: string;
  /** Initial horizontal camera angle (radians or Photo Sphere Viewer angle string) */
  initialYaw?: number | string;
  /** Initial vertical camera angle (radians or Photo Sphere Viewer angle string) */
  initialPitch?: number | string;
  /** Initial zoom level (0 = widest view, 100 = closest zoom) */
  initialZoom?: number;
}

export const GOLF_RETREAT_PROPERTY_ID = "2d9e4d88-8ef0-46af-afaf-1c7447b6d4ba";

export const PROPERTY_PANORAMAS: Readonly<
  Record<string, PropertyPanoramaConfig>
> = Object.freeze({
  [GOLF_RETREAT_PROPERTY_ID]: {
    propertyId: GOLF_RETREAT_PROPERTY_ID,
    panoramaUrl: "/panoramas/Elegant.webp",
    roomLabel: "Main Suite",
    initialYaw: 0,
    initialPitch: 0,
    initialZoom: 45,
  },
});

/**
 * Resolves panorama configuration strictly by stable property ID.
 * Never infers panoramas from mutable titles or slugs.
 */
export function getPropertyPanorama(
  propertyId?: string | null
): PropertyPanoramaConfig | null {
  if (!propertyId) return null;
  const normalizedId = propertyId.trim().toLowerCase();
  if (!normalizedId) return null;
  return PROPERTY_PANORAMAS[normalizedId] ?? null;
}
