import { addDaysToYYYYMMDD, diffCalendarDays, isValidYYYYMMDD } from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  formatTimestampInTimeZone,
  getOccupiedNights,
  localDateTimeToIso,
} from "@/lib/utils/reservation-date";
import type {
  CreateReservationInput,
  Property,
  PropertyReservation,
  UnavailableDate,
  UpdateReservationInput,
} from "@/lib/types/domain";

export const RESERVATION_DEFAULT_CHECK_IN_TIME = "14:00";
export const RESERVATION_DEFAULT_CHECK_OUT_TIME = "11:00";

export const ADMIN_BLOCK_REASONS = [
  "Maintenance",
  "Renovation",
  "Owner using the property",
  "Temporary closure",
  "Custom",
] as const;

export const MANUAL_RESERVATION_REASONS = [
  "Direct Booking",
  "Phone / WhatsApp Booking",
  "Walk-in Booking",
  "Corporate Stay",
  "Custom",
] as const;

export type AvailabilityEntryKind =
  | "reservation"
  | "admin_block"
  | "legacy_block";

export type UnifiedAvailabilityItem =
  | {
      kind: "reservation" | "admin_block";
      id: string;
      propertyId: string;
      propertyTitle: string;
      propertyLocation: string;
      checkInDate: string;
      checkOutDate: string;
      nights: number;
      occupiedDates: string[];
      reservation: PropertyReservation;
      isCancelled: boolean;
      isPast: boolean;
      isActiveUpcoming: boolean;
    }
  | {
      kind: "legacy_block";
      id: string;
      propertyId: string;
      propertyTitle: string;
      propertyLocation: string;
      checkInDate: string;
      checkOutDate: string;
      nights: number;
      occupiedDates: string[];
      legacyRecord: UnavailableDate;
      isCancelled: false;
      isPast: boolean;
      isActiveUpcoming: boolean;
    };

export interface ManualReservationFormState {
  propertyId: string;
  guestName: string;
  guestPhone: string;
  guestEmail: string;
  checkInDate: string;
  checkOutDate: string;
  reason: string;
  notes: string;
}

export interface AdminBlockFormState {
  propertyId: string;
  startDate: string;
  endDate: string;
  reason: string;
  customReason: string;
  notes: string;
}

export interface AvailabilityListFilters {
  propertyId: string;
  type: "all" | AvailabilityEntryKind;
  visibility: "active" | "cancelled" | "past" | "all";
  fromDate: string;
  toDate: string;
  search: string;
}

export interface AvailabilitySummaryCounts {
  upcomingConfirmedReservations: number;
  activeDateBlocks: number;
  legacyBlockedDatesCount: number;
  currentlyUnavailableProperties: number;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isBlockingStatus(status: PropertyReservation["status"]): boolean {
  return (
    status === "Pending" || status === "Confirmed" || status === "Checked-in"
  );
}

/**
 * Validates and converts the Admin Manual Reservation form into a `CreateReservationInput`
 * with status forced to `'Confirmed'` and `Asia/Kolkata` timezone semantics.
 */
export function validateManualReservationForm(
  form: ManualReservationFormState
):
  | { valid: true; payload: CreateReservationInput }
  | { valid: false; error: string } {
  if (!form.propertyId.trim()) {
    return { valid: false, error: "Please select a property." };
  }

  const guestName = form.guestName.trim();
  if (!guestName) {
    return { valid: false, error: "Guest name is required." };
  }

  if (!isValidYYYYMMDD(form.checkInDate) || !isValidYYYYMMDD(form.checkOutDate)) {
    return {
      valid: false,
      error: "Please select valid check-in and check-out dates.",
    };
  }

  if (form.checkOutDate <= form.checkInDate) {
    return {
      valid: false,
      error: "Check-out date must be after the check-in date.",
    };
  }

  const guestEmail = form.guestEmail.trim();
  if (guestEmail && !EMAIL_REGEX.test(guestEmail)) {
    return { valid: false, error: "Please enter a valid guest email address." };
  }

  const checkInAt = localDateTimeToIso({
    date: form.checkInDate,
    time: RESERVATION_DEFAULT_CHECK_IN_TIME,
    timeZone: DEFAULT_RESERVATION_TIMEZONE,
  });
  const checkOutAt = localDateTimeToIso({
    date: form.checkOutDate,
    time: RESERVATION_DEFAULT_CHECK_OUT_TIME,
    timeZone: DEFAULT_RESERVATION_TIMEZONE,
  });

  return {
    valid: true,
    payload: {
      propertyId: form.propertyId.trim(),
      source: "manual_booking",
      status: "Confirmed",
      checkInAt,
      checkOutAt,
      timezone: DEFAULT_RESERVATION_TIMEZONE,
      guestName,
      guestPhone: form.guestPhone.trim() || null,
      guestEmail: guestEmail || null,
      reason: form.reason.trim() || "Direct Booking",
      notes: form.notes.trim() || null,
    },
  };
}

/**
 * Validates edits to an existing guest reservation while preserving non-edited
 * clock times when dates are unchanged and retaining Confirmed/existing active status.
 */
export function validateEditReservationForm(
  existing: PropertyReservation,
  form: ManualReservationFormState
):
  | { valid: true; payload: UpdateReservationInput }
  | { valid: false; error: string } {
  const checked = validateManualReservationForm(form);
  if (!checked.valid) return checked;

  const tz = existing.timezone || DEFAULT_RESERVATION_TIMEZONE;
  const origIn = formatTimestampInTimeZone(existing.checkInAt, tz);
  const origOut = formatTimestampInTimeZone(existing.checkOutAt, tz);

  const checkInAt =
    form.checkInDate === origIn.date
      ? existing.checkInAt
      : localDateTimeToIso({
          date: form.checkInDate,
          time: origIn.time || RESERVATION_DEFAULT_CHECK_IN_TIME,
          timeZone: tz,
        });

  const checkOutAt =
    form.checkOutDate === origOut.date
      ? existing.checkOutAt
      : localDateTimeToIso({
          date: form.checkOutDate,
          time: origOut.time || RESERVATION_DEFAULT_CHECK_OUT_TIME,
          timeZone: tz,
        });

  if (Date.parse(checkOutAt) <= Date.parse(checkInAt)) {
    return {
      valid: false,
      error: "Check-out date must be strictly after check-in date.",
    };
  }

  return {
    valid: true,
    payload: {
      propertyId: checked.payload.propertyId,
      checkInAt,
      checkOutAt,
      guestName: checked.payload.guestName,
      guestPhone: checked.payload.guestPhone,
      guestEmail: checked.payload.guestEmail,
      reason: checked.payload.reason,
      notes: checked.payload.notes,
      status: existing.status,
    },
  };
}

/**
 * Validates and converts the Admin Block Dates form into a `CreateReservationInput`
 * with `source = 'admin_block'`, `status = 'Confirmed'`, and no guest details.
 */
export function validateAdminBlockForm(
  form: AdminBlockFormState
):
  | { valid: true; payload: CreateReservationInput }
  | { valid: false; error: string } {
  if (!form.propertyId.trim()) {
    return { valid: false, error: "Please select a property." };
  }

  if (!isValidYYYYMMDD(form.startDate) || !isValidYYYYMMDD(form.endDate)) {
    return {
      valid: false,
      error: "Please select valid start and end dates.",
    };
  }

  if (form.endDate <= form.startDate) {
    return {
      valid: false,
      error: "End date must be after the start date.",
    };
  }

  const appliedReason =
    form.reason === "Custom" ? form.customReason.trim() : form.reason.trim();
  if (!appliedReason) {
    return {
      valid: false,
      error: "Please enter a reason for blocking these dates.",
    };
  }

  const checkInAt = localDateTimeToIso({
    date: form.startDate,
    time: RESERVATION_DEFAULT_CHECK_IN_TIME,
    timeZone: DEFAULT_RESERVATION_TIMEZONE,
  });
  const checkOutAt = localDateTimeToIso({
    date: form.endDate,
    time: RESERVATION_DEFAULT_CHECK_OUT_TIME,
    timeZone: DEFAULT_RESERVATION_TIMEZONE,
  });

  return {
    valid: true,
    payload: {
      propertyId: form.propertyId.trim(),
      source: "admin_block",
      status: "Confirmed",
      checkInAt,
      checkOutAt,
      timezone: DEFAULT_RESERVATION_TIMEZONE,
      guestName: null,
      guestPhone: null,
      guestEmail: null,
      reason: appliedReason,
      notes: form.notes.trim() || null,
    },
  };
}

/**
 * Converts reservations, admin blocks, and legacy day blocks into a unified sorted model
 * adhering strictly to `[check-in, check-out)` occupied-night semantics.
 */
export function buildUnifiedAvailabilityItems(
  properties: Property[],
  reservations: PropertyReservation[],
  legacyDates: UnavailableDate[],
  todayYyyyMmDd: string
): UnifiedAvailabilityItem[] {
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const items: UnifiedAvailabilityItem[] = [];

  for (const res of reservations) {
    const prop = propMap.get(res.propertyId);
    const tz = res.timezone || DEFAULT_RESERVATION_TIMEZONE;
    const checkInDate = formatTimestampInTimeZone(res.checkInAt, tz).date;
    const checkOutDate = formatTimestampInTimeZone(res.checkOutAt, tz).date;
    const occupiedDates = getOccupiedNights(res.checkInAt, res.checkOutAt, tz);
    const nights = Math.max(1, occupiedDates.length);
    const isCancelled = res.status === "Cancelled";
    const isPast =
      !isCancelled &&
      (res.status === "Checked-out" || checkOutDate <= todayYyyyMmDd);
    const isActiveUpcoming =
      isBlockingStatus(res.status) && checkOutDate > todayYyyyMmDd;

    items.push({
      kind: res.source === "admin_block" ? "admin_block" : "reservation",
      id: res.id,
      propertyId: res.propertyId,
      propertyTitle: prop?.title ?? "Unknown Property",
      propertyLocation: prop?.location ?? "",
      checkInDate,
      checkOutDate,
      nights,
      occupiedDates,
      reservation: res,
      isCancelled,
      isPast,
      isActiveUpcoming,
    });
  }

  for (const legacy of legacyDates) {
    const prop = propMap.get(legacy.propertyId);
    const checkOutDate = addDaysToYYYYMMDD(legacy.date, 1);
    const isPast = legacy.date < todayYyyyMmDd;

    items.push({
      kind: "legacy_block",
      id: legacy.id,
      propertyId: legacy.propertyId,
      propertyTitle: prop?.title ?? "Unknown Property",
      propertyLocation: prop?.location ?? "",
      checkInDate: legacy.date,
      checkOutDate,
      nights: 1,
      occupiedDates: [legacy.date],
      legacyRecord: legacy,
      isCancelled: false,
      isPast,
      isActiveUpcoming: !isPast,
    });
  }

  items.sort((a, b) => a.checkInDate.localeCompare(b.checkInDate));
  return items;
}

/**
 * Computes summary counts from live records without counting cancelled or past stays.
 */
export function computeAvailabilitySummary(
  properties: Property[],
  items: UnifiedAvailabilityItem[],
  todayYyyyMmDd: string
): AvailabilitySummaryCounts {
  let upcomingConfirmedReservations = 0;
  let activeDateBlocks = 0;
  let legacyBlockedDatesCount = 0;
  const blockedTodayPropertyIds = new Set<string>();

  for (const prop of properties) {
    if (prop.availability === false) {
      blockedTodayPropertyIds.add(prop.id);
    }
  }

  for (const item of items) {
    if (item.kind === "reservation") {
      if (item.isActiveUpcoming) {
        upcomingConfirmedReservations += 1;
      }
      if (
        !item.isCancelled &&
        isBlockingStatus(item.reservation.status) &&
        item.occupiedDates.includes(todayYyyyMmDd)
      ) {
        blockedTodayPropertyIds.add(item.propertyId);
      }
    } else if (item.kind === "admin_block") {
      if (item.isActiveUpcoming) {
        activeDateBlocks += 1;
      }
      if (
        !item.isCancelled &&
        isBlockingStatus(item.reservation.status) &&
        item.occupiedDates.includes(todayYyyyMmDd)
      ) {
        blockedTodayPropertyIds.add(item.propertyId);
      }
    } else {
      if (item.isActiveUpcoming) {
        legacyBlockedDatesCount += 1;
      }
      if (item.checkInDate === todayYyyyMmDd) {
        blockedTodayPropertyIds.add(item.propertyId);
      }
    }
  }

  return {
    upcomingConfirmedReservations,
    activeDateBlocks,
    legacyBlockedDatesCount,
    currentlyUnavailableProperties: blockedTodayPropertyIds.size,
  };
}

/**
 * Filters unified availability items by property, entry type, visibility, date range, and text query.
 */
export function filterAvailabilityItems(
  items: UnifiedAvailabilityItem[],
  filters: AvailabilityListFilters
): UnifiedAvailabilityItem[] {
  const search = filters.search.trim().toLowerCase();
  const hasFrom = isValidYYYYMMDD(filters.fromDate);
  const hasTo = isValidYYYYMMDD(filters.toDate);

  return items.filter((item) => {
    if (filters.propertyId !== "all" && item.propertyId !== filters.propertyId) {
      return false;
    }

    if (filters.type !== "all" && item.kind !== filters.type) {
      return false;
    }

    if (filters.visibility === "active" && !item.isActiveUpcoming) {
      return false;
    }
    if (filters.visibility === "cancelled" && !item.isCancelled) {
      return false;
    }
    if (filters.visibility === "past" && !item.isPast) {
      return false;
    }

    // Half-open [checkInDate, checkOutDate) overlap against [fromDate, toDate]
    if (hasFrom && item.checkOutDate <= filters.fromDate) {
      return false;
    }
    if (hasTo && item.checkInDate > filters.toDate) {
      return false;
    }

    if (search) {
      const haystacks = [item.propertyTitle, item.propertyLocation];
      if (item.kind === "legacy_block") {
        haystacks.push(
          item.legacyRecord.guestName,
          item.legacyRecord.guestPhone,
          item.legacyRecord.reason
        );
      } else {
        haystacks.push(
          item.reservation.guestName ?? "",
          item.reservation.guestPhone ?? "",
          item.reservation.reason ?? "",
          item.reservation.notes ?? ""
        );
      }
      if (!haystacks.some((val) => val.toLowerCase().includes(search))) {
        return false;
      }
    }

    return true;
  });
}

export function formatShortDisplayDate(yyyyMmDd: string): string {
  if (!isValidYYYYMMDD(yyyyMmDd)) return yyyyMmDd;
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function getNightsCount(checkInDate: string, checkOutDate: string): number {
  if (!isValidYYYYMMDD(checkInDate) || !isValidYYYYMMDD(checkOutDate)) return 0;
  return Math.max(1, diffCalendarDays(checkInDate, checkOutDate));
}
