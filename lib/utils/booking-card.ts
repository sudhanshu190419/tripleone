import type {
  PropertyAvailabilityState,
  PropertyAvailabilitySummary,
} from "@/lib/types/domain";

export type BookingCardUiState = PropertyAvailabilityState | "error";

export interface DerivedBookingCardState {
  sanitizedPhone: string;
  hasValidHostPhone: boolean;
  currentState: BookingCardUiState;
  isDateVerifiedAvailable: boolean;
  isBookedOrUnavailable: boolean;
  canContactHost: boolean;
  availabilityLabel: string;
}

/**
 * Normalizes a host phone string (`tel:` / `wa.me` compatible characters) and verifies
 * that at least 7 digits exist so punctuation-only or empty values fail safely.
 */
export function sanitizeHostPhone(rawPhone: string | null | undefined): string {
  const cleaned = (rawPhone || "").replace(/[^\d+]/g, "");
  const digitsOnly = cleaned.replace(/\D/g, "");
  return digitsOnly.length >= 7 ? cleaned : "";
}

/**
 * Pure derivation of BookingCard availability state and WhatsApp / Call Host button enablement.
 * Both buttons strictly share `canContactHost` and are enabled ONLY when:
 * - A valid host phone exists
 * - Availability is not loading
 * - No input validation or service error is active
 * - The property is published & globally available
 * - `currentState === "available"` for the selected dates
 */
export function deriveBookingCardState(params: {
  phone?: string | null;
  propertyAvailability: boolean;
  loading: boolean;
  hasSelectedDates: boolean;
  inputValidationError: string | null;
  availabilityError: string | null;
  availability: PropertyAvailabilitySummary | null;
}): DerivedBookingCardState {
  const sanitizedPhone = sanitizeHostPhone(params.phone);
  const hasValidHostPhone = sanitizedPhone.length > 0;
  const hasError = Boolean(
    params.inputValidationError || params.availabilityError
  );

  const currentState: BookingCardUiState =
    params.availability?.availabilityState === "unpublished"
      ? "unpublished"
      : !params.propertyAvailability
        ? "currently_unavailable"
        : hasError
          ? "error"
          : params.availability?.availabilityState ??
            (params.hasSelectedDates ? "booked" : "unspecified");

  const isDateVerifiedAvailable =
    currentState === "available" &&
    !hasError &&
    params.availability?.isPublished !== false;

  const isBookedOrUnavailable =
    currentState === "currently_unavailable" ||
    currentState === "booked" ||
    currentState === "unpublished" ||
    currentState === "error";

  const canContactHost =
    hasValidHostPhone &&
    !params.loading &&
    !hasError &&
    params.propertyAvailability === true &&
    params.availability?.isPublished !== false &&
    currentState === "available";

  const availabilityLabel =
    currentState === "currently_unavailable"
      ? "Currently Unavailable"
      : currentState === "error"
        ? "Availability Unavailable"
        : currentState === "booked" || currentState === "unpublished"
          ? "Unavailable for Dates"
          : currentState === "available"
            ? "Available for Dates"
            : "Select Dates";

  return {
    sanitizedPhone,
    hasValidHostPhone,
    currentState,
    isDateVerifiedAvailable,
    isBookedOrUnavailable,
    canContactHost,
    availabilityLabel,
  };
}
