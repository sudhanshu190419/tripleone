/**
 * Pure TypeScript address & coordinate formatting helpers shared across
 * admin forms, services, and public views without any UI dependencies.
 *
 * Keeps physical address `city` strictly independent from TripleOne's
 * destination taxonomy (`location` / `locationId`).
 */

export interface PropertyAddressInput {
  address?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  landmark?: string | null;
  locality?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
}

export interface ComposeAddressOptions {
  /** Include `country` even when all other structured fields are empty. */
  includeCountryOnly?: boolean;
  /** Separator used when joining parts into one line. Defaults to `", "`. */
  separator?: string;
}

function cleanSegment(value: string | null | undefined): string {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .replace(/^[\s,]+|[\s,]+$/g, "")
    .replace(/\s{2,}/g, " ");
}

function pushUniqueSegment(target: string[], raw: string | null | undefined): void {
  const cleaned = cleanSegment(raw);
  if (!cleaned) return;
  const normalized = cleaned.toLowerCase();
  if (target.some((existing) => existing.toLowerCase() === normalized)) {
    return;
  }
  target.push(cleaned);
}

/**
 * Normalizes a free-text legacy address without inventing missing components.
 */
export function normalizeLegacyAddress(address: string | null | undefined): string {
  if (typeof address !== "string") return "";
  return address
    .split(",")
    .map((part) => cleanSegment(part))
    .filter(Boolean)
    .join(", ");
}

/**
 * Returns true if at least one non-country structured address component is set.
 * Avoids mistaking DB default `country = 'India'` on legacy rows for a full
 * structured address.
 */
export function hasStructuredAddress(input: PropertyAddressInput): boolean {
  return Boolean(
    cleanSegment(input.addressLine1) ||
      cleanSegment(input.addressLine2) ||
      cleanSegment(input.landmark) ||
      cleanSegment(input.locality) ||
      cleanSegment(input.city) ||
      cleanSegment(input.state) ||
      cleanSegment(input.postalCode)
  );
}

/**
 * Composes a single formatted string from structured address fields:
 * `Address Line 1, Address Line 2, Landmark, Locality, City, State, PIN Code, Country`.
 * Ignores empty parts and avoids duplicate commas or repeated values.
 */
export function composeStructuredAddress(
  input: PropertyAddressInput,
  options: ComposeAddressOptions = {}
): string {
  const { includeCountryOnly = false, separator = ", " } = options;

  if (!hasStructuredAddress(input) && !includeCountryOnly) {
    return "";
  }

  const parts: string[] = [];
  pushUniqueSegment(parts, input.addressLine1);
  pushUniqueSegment(parts, input.addressLine2);
  pushUniqueSegment(parts, input.landmark);
  pushUniqueSegment(parts, input.locality);
  pushUniqueSegment(parts, input.city);
  pushUniqueSegment(parts, input.state);
  pushUniqueSegment(parts, input.postalCode);
  pushUniqueSegment(parts, input.country);

  return parts.join(separator);
}

/**
 * Formats a property's physical address, preferring structured components when
 * available and falling back gracefully to legacy `address` without altering
 * or fabricating missing fields.
 */
export function formatPropertyAddress(input: PropertyAddressInput): string {
  const structured = composeStructuredAddress(input);
  if (structured) {
    return structured;
  }
  return normalizeLegacyAddress(input.address);
}

/**
 * Formats a concise area/city summary (`Locality, City, State`) or falls back
 * to normalized legacy `address`. Never uses destination `location`.
 */
export function formatShortPropertyAddress(input: PropertyAddressInput): string {
  const parts: string[] = [];
  pushUniqueSegment(parts, input.locality);
  pushUniqueSegment(parts, input.city);
  pushUniqueSegment(parts, input.state);

  if (parts.length > 0) {
    return parts.join(", ");
  }

  return normalizeLegacyAddress(input.address);
}

/**
 * Returns true if the property has either structured address fields or a
 * non-empty legacy `address`.
 */
export function hasPhysicalAddress(input: PropertyAddressInput): boolean {
  return (
    hasStructuredAddress(input) || Boolean(normalizeLegacyAddress(input.address))
  );
}

/**
 * Splits a property's address into display-ready lines for multi-line location
 * cards:
 *   Address Line 1
 *   Address Line 2
 *   Landmark
 *   Locality / Area
 *   City, State – PIN Code
 *   Country
 * Legacy rows without structured fields preserve normalized legacy `address`
 * as a single line.
 */
export function formatPropertyAddressLines(input: PropertyAddressInput): string[] {
  if (!hasStructuredAddress(input)) {
    const legacy = normalizeLegacyAddress(input.address);
    return legacy ? [legacy] : [];
  }

  const lines: string[] = [];

  const line1 = cleanSegment(input.addressLine1);
  if (line1) lines.push(line1);

  const line2 = cleanSegment(input.addressLine2);
  if (line2 && line2.toLowerCase() !== line1.toLowerCase()) {
    lines.push(line2);
  }

  const landmark = cleanSegment(input.landmark);
  if (
    landmark &&
    !lines.some((existing) => existing.toLowerCase() === landmark.toLowerCase())
  ) {
    lines.push(landmark);
  }

  const locality = cleanSegment(input.locality);
  const city = cleanSegment(input.city);
  const state = cleanSegment(input.state);
  const postal = cleanSegment(input.postalCode);
  const country = cleanSegment(input.country);

  if (
    locality &&
    locality.toLowerCase() !== city.toLowerCase() &&
    !lines.some((existing) => existing.toLowerCase() === locality.toLowerCase())
  ) {
    lines.push(locality);
  }

  const cityStateParts: string[] = [];
  pushUniqueSegment(cityStateParts, city);
  pushUniqueSegment(cityStateParts, state);
  const cityStateText = cityStateParts.join(", ");

  if (cityStateText && postal) {
    lines.push(`${cityStateText} – ${postal}`);
  } else if (cityStateText) {
    lines.push(cityStateText);
  } else if (postal) {
    lines.push(postal);
  }

  if (
    country &&
    country.toLowerCase() !== city.toLowerCase() &&
    country.toLowerCase() !== state.toLowerCase()
  ) {
    lines.push(country);
  }

  return lines;
}

/**
 * Validates that both latitude and longitude are finite numbers within WGS84 bounds.
 */
export function hasValidCoordinates(
  latitude: number | null | undefined,
  longitude: number | null | undefined
): boolean {
  return (
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export interface PropertyAddressFormFields {
  address: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export type StructuredAddressKey =
  | "addressLine1"
  | "addressLine2"
  | "landmark"
  | "locality"
  | "city"
  | "state"
  | "postalCode"
  | "country";

export function createEmptyAddressFormState(): PropertyAddressFormFields {
  return {
    address: "",
    addressLine1: "",
    addressLine2: "",
    landmark: "",
    locality: "",
    city: "",
    state: "",
    postalCode: "",
    country: "India",
  };
}

export function propertyToAddressFormState(property?: {
  address?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  landmark?: string | null;
  locality?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
}): PropertyAddressFormFields {
  if (!property) {
    return createEmptyAddressFormState();
  }

  return {
    address: property.address ?? "",
    addressLine1: property.addressLine1 ?? "",
    addressLine2: property.addressLine2 ?? "",
    landmark: property.landmark ?? "",
    locality: property.locality ?? "",
    city: property.city ?? "",
    state: property.state ?? "",
    postalCode: property.postalCode ?? "",
    country: property.country?.trim() ? property.country : "India",
  };
}

const INDIAN_PIN_REGEX = /^[1-9][0-9]{5}$/;
const INTL_POSTAL_REGEX = /^[A-Za-z0-9][A-Za-z0-9\s-]{1,10}[A-Za-z0-9]$/;

export function validatePostalCode(
  postalCode: string,
  country: string
): string | null {
  const trimmedCode = postalCode.trim();
  if (!trimmedCode) {
    return null;
  }

  const normalizedCountry = country.trim().toLowerCase();
  const isIndia =
    !normalizedCountry ||
    normalizedCountry === "india" ||
    normalizedCountry === "in";

  if (isIndia) {
    return INDIAN_PIN_REGEX.test(trimmedCode)
      ? null
      : "Enter a valid 6-digit PIN code (e.g. 201301).";
  }

  return INTL_POSTAL_REGEX.test(trimmedCode)
    ? null
    : "Enter a valid postal code (3–12 letters/digits).";
}

export interface AddressValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}

/**
 * Shared validation for structured property address across Add and Edit forms.
 * - Always validates postal code syntax when provided.
 * - Requires core physical address fields when `requireCompleteForPublish` is
 *   true (newly published listings or Draft -> Published transitions), while
 *   allowing legacy already-published edits and drafts to save partial details.
 * - Coordinates are never required for saving or publishing.
 */
export function validatePropertyAddressForm(
  fields: PropertyAddressFormFields,
  options: { requireCompleteForPublish: boolean }
): AddressValidationResult {
  const errors: Record<string, string> = {};

  const postalError = validatePostalCode(fields.postalCode, fields.country);
  if (postalError) {
    errors.postalCode = postalError;
  }

  if (options.requireCompleteForPublish) {
    if (!fields.addressLine1.trim()) {
      errors.addressLine1 = "Address Line 1 is required to publish.";
    }
    if (!fields.locality.trim()) {
      errors.locality = "Locality / Area is required to publish.";
    }
    if (!fields.city.trim()) {
      errors.city = "City / Town is required to publish.";
    }
    if (!fields.state.trim()) {
      errors.state = "State is required to publish.";
    }
    if (!fields.postalCode.trim()) {
      errors.postalCode = "PIN Code is required to publish.";
    }
    if (!fields.country.trim()) {
      errors.country = "Country is required to publish.";
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

/**
 * Composes a legacy `address` string when meaningful structured address fields
 * have been supplied; otherwise preserves any existing non-empty legacy address
 * without overwriting it with an empty string.
 */
export function resolveLegacyCompatibleAddress(
  fields: PropertyAddressInput,
  existingLegacyAddress?: string | null
): string {
  if (hasStructuredAddress(fields)) {
    return composeStructuredAddress(fields);
  }
  return normalizeLegacyAddress(existingLegacyAddress ?? fields.address);
}

export interface PropertyMapsUrlInput extends PropertyAddressInput {
  location?: string | null;
}

/**
 * Builds the destination query string used for external Google Maps URLs.
 * Uses the complete structured address (falling back to destination `location`
 * only if municipal `city` is missing), or combines legacy `address` with
 * destination `location` so street addresses never lose city context.
 * Returns `null` when no meaningful address or location exists.
 */
export function buildGoogleMapsQuery(
  property: PropertyMapsUrlInput
): string | null {
  if (hasStructuredAddress(property)) {
    const parts: string[] = [];
    pushUniqueSegment(parts, property.addressLine1);
    pushUniqueSegment(parts, property.addressLine2);
    pushUniqueSegment(parts, property.landmark);
    pushUniqueSegment(parts, property.locality);
    pushUniqueSegment(parts, property.city || property.location);
    pushUniqueSegment(parts, property.state);
    pushUniqueSegment(parts, property.postalCode);
    pushUniqueSegment(parts, property.country);

    return parts.length > 0 ? parts.join(", ") : null;
  }

  const fallbackParts: string[] = [];
  const legacy = normalizeLegacyAddress(property.address);
  if (legacy) {
    for (const seg of legacy.split(",")) {
      pushUniqueSegment(fallbackParts, seg);
    }
  }
  pushUniqueSegment(fallbackParts, property.location);

  if (fallbackParts.length === 0) {
    return null;
  }

  return fallbackParts.join(", ");
}

/**
 * Builds a standard external Google Maps Search URL without requiring any API key.
 */
export function buildGoogleMapsSearchUrl(
  property: PropertyMapsUrlInput
): string | null {
  const query = buildGoogleMapsQuery(property);
  if (!query) return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Builds a standard external Google Maps Directions URL without requiring any API key.
 */
export function buildGoogleMapsDirectionsUrl(
  property: PropertyMapsUrlInput
): string | null {
  const destination = buildGoogleMapsQuery(property);
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
