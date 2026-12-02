import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { assertAdminAccess } from "@/lib/services/auth";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import { getUnavailablePropertyIds } from "@/lib/services/reservations";
import {
  addDaysToYYYYMMDD,
  diffCalendarDays,
  formatLocalDateYYYYMMDD,
  isValidYYYYMMDD,
} from "@/lib/utils/date";
import type { Database } from "@/lib/types/database";
import type {
  AppSupabaseClient,
  BookingStatus,
  PropertyAvailabilityRangeOptions,
  PropertyAvailabilitySummary,
  PublicBlockedDate,
  UnavailableDate,
  UpdateBlockedDateInput,
  UpsertBlockedDateInput,
} from "@/lib/types/domain";

type UnavailableDateRow =
  Database["public"]["Tables"]["property_unavailable_dates"]["Row"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

function toBookingStatus(value: string): BookingStatus {
  if (value === "Pending" || value === "Checked-in") {
    return value;
  }
  return "Confirmed";
}

function mapUnavailableDateRow(row: UnavailableDateRow): UnavailableDate {
  return {
    id: row.id,
    propertyId: row.property_id,
    date: row.blocked_date,
    reason: row.reason,
    guestName: row.guest_name,
    guestPhone: row.guest_phone,
    status: toBookingStatus(row.status),
    createdAt: row.created_at,
  };
}

/**
 * Publicly queries blocked calendar dates using the hardened RPC
 * `public.get_public_property_blocked_dates()`. Never touches private PII columns.
 */
export async function getPublicBlockedDates(
  params: {
    propertyId?: string;
    fromDate?: string;
    toDate?: string;
  },
  client?: AppSupabaseClient
): Promise<PublicBlockedDate[]> {
  const today = formatLocalDateYYYYMMDD();
  const propertyId = params.propertyId;

  if (propertyId !== undefined && !UUID_REGEX.test(propertyId)) {
    return [];
  }

  let fromDate = params.fromDate;
  let toDate = params.toDate;

  if (!propertyId) {
    if (!fromDate || !toDate) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage:
          "A property ID or bounded date range is required for availability queries.",
      });
    }

    if (!isValidYYYYMMDD(fromDate) || !isValidYYYYMMDD(toDate)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Dates must use valid YYYY-MM-DD format.",
      });
    }

    if (fromDate < today) {
      fromDate = today;
    }

    if (toDate < fromDate) {
      return [];
    }

    if (diffCalendarDays(fromDate, toDate) > 90) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Multi-property availability queries cannot exceed 90 days.",
      });
    }
  } else {
    fromDate = fromDate && isValidYYYYMMDD(fromDate) ? fromDate : today;
    if (fromDate < today) {
      fromDate = today;
    }

    toDate =
      toDate && isValidYYYYMMDD(toDate)
        ? toDate
        : addDaysToYYYYMMDD(fromDate, 365);

    if (toDate < fromDate) {
      return [];
    }

    if (diffCalendarDays(fromDate, toDate) > 366) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Single-property availability queries cannot exceed 366 days.",
      });
    }
  }

  const supabase = getClient(client);
  const { data, error } = await supabase.rpc(
    "get_public_property_blocked_dates",
    {
      p_property_id: propertyId,
      p_from_date: fromDate,
      p_to_date: toDate,
    }
  );

  if (error) {
    throw mapSupabaseError(error, "getPublicBlockedDates");
  }

  return (data ?? []).map((row) => ({
    propertyId: row.property_id,
    date: row.blocked_date,
  }));
}

function resolveAvailabilityRange(
  options?: PropertyAvailabilityRangeOptions
): {
  hasSelectedDates: boolean;
  checkIn: string | null;
  checkOut: string | null;
  nights: number | null;
} {
  const rawCheckIn = options?.checkIn?.trim() || null;
  const rawCheckOut = options?.checkOut?.trim() || null;
  const rawDate = options?.date?.trim() || null;

  if (rawCheckIn && rawCheckOut) {
    if (!isValidYYYYMMDD(rawCheckIn) || !isValidYYYYMMDD(rawCheckOut)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage:
          "Check-in and check-out dates must use valid YYYY-MM-DD format.",
      });
    }
    const nights = diffCalendarDays(rawCheckIn, rawCheckOut);
    if (nights <= 0) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Check-out date must be after check-in date.",
      });
    }
    if (nights > 90) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Date-range availability queries cannot exceed 90 nights.",
      });
    }
    return {
      hasSelectedDates: true,
      checkIn: rawCheckIn,
      checkOut: rawCheckOut,
      nights,
    };
  }

  if (rawCheckOut && !rawCheckIn) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage:
        "A check-in date is required when a check-out date is specified.",
    });
  }

  const singleDate = rawDate ?? rawCheckIn;
  if (singleDate) {
    if (!isValidYYYYMMDD(singleDate)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Date must use valid YYYY-MM-DD format.",
      });
    }
    return {
      hasSelectedDates: true,
      checkIn: singleDate,
      checkOut: addDaysToYYYYMMDD(singleDate, 1),
      nights: 1,
    };
  }

  return {
    hasSelectedDates: false,
    checkIn: null,
    checkOut: null,
    nights: null,
  };
}

/**
 * Returns public availability summary for a single property.
 * When a stay range (`checkIn`/`checkOut`) or single `date` is supplied, checks
 * reservations + admin blocks + legacy blocks for `[checkIn, checkOut)` (check-out exclusive).
 * When no dates are selected, does not invent a date-range availability result.
 */
export async function getPropertyAvailability(
  propertyId: string,
  client?: AppSupabaseClient,
  options?: PropertyAvailabilityRangeOptions
): Promise<PropertyAvailabilitySummary> {
  if (!UUID_REGEX.test(propertyId)) {
    return {
      propertyId,
      propertyAvailable: false,
      isPublished: false,
      blockedDates: [],
      isAvailable: false,
      availabilityState: "unpublished",
      checkedCheckIn: null,
      checkedCheckOut: null,
      checkedNights: null,
    };
  }

  const range = resolveAvailabilityRange(options);
  const supabase = getClient(client);

  const propQuery = supabase
    .from("properties")
    .select("availability, is_published")
    .eq("id", propertyId)
    .eq("is_published", true)
    .maybeSingle();

  if (!range.hasSelectedDates && options?.requireDates) {
    const propRes = await propQuery;
    if (propRes.error) {
      throw mapSupabaseError(propRes.error, "getPropertyAvailability");
    }

    if (!propRes.data) {
      return {
        propertyId,
        propertyAvailable: false,
        isPublished: false,
        blockedDates: [],
        isAvailable: false,
        availabilityState: "unpublished",
        checkedCheckIn: null,
        checkedCheckOut: null,
        checkedNights: null,
      };
    }

    const isPublished = Boolean(propRes.data.is_published);
    const propertyAvailable = Boolean(propRes.data.availability);
    const availabilityState = !isPublished
      ? "unpublished"
      : !propertyAvailable
        ? "currently_unavailable"
        : "unspecified";

    return {
      propertyId,
      propertyAvailable,
      isPublished,
      blockedDates: [],
      isAvailable: false,
      availabilityState,
      checkedCheckIn: null,
      checkedCheckOut: null,
      checkedNights: null,
    };
  }

  const today = formatLocalDateYYYYMMDD();
  const checkIn = range.checkIn ?? today;
  const checkOut = range.checkOut ?? addDaysToYYYYMMDD(today, 1);

  const [propRes, blocked, unavailableIds] = await Promise.all([
    propQuery,
    range.hasSelectedDates
      ? Promise.resolve<PublicBlockedDate[]>([])
      : getPublicBlockedDates({ propertyId }, supabase),
    getUnavailablePropertyIds(checkIn, checkOut, supabase),
  ]);

  if (propRes.error) {
    throw mapSupabaseError(propRes.error, "getPropertyAvailability");
  }

  if (!propRes.data) {
    return {
      propertyId,
      propertyAvailable: false,
      isPublished: false,
      blockedDates: [],
      isAvailable: false,
      availabilityState: "unpublished",
      checkedCheckIn: range.hasSelectedDates ? checkIn : null,
      checkedCheckOut: range.hasSelectedDates ? checkOut : null,
      checkedNights: range.hasSelectedDates ? range.nights : null,
    };
  }

  const isPublished = Boolean(propRes.data.is_published);
  const propertyAvailable = Boolean(propRes.data.availability);
  const blockedDates = blocked.map((b) => b.date);
  const isBlockedForRange = range.hasSelectedDates
    ? unavailableIds.includes(propertyId)
    : blockedDates.includes(today) || unavailableIds.includes(propertyId);
  const isAvailable = isPublished && propertyAvailable && !isBlockedForRange;

  const availabilityState = !isPublished
    ? "unpublished"
    : !propertyAvailable
      ? "currently_unavailable"
      : isBlockedForRange
        ? "booked"
        : "available";

  return {
    propertyId,
    propertyAvailable,
    isPublished,
    blockedDates,
    isAvailable,
    availabilityState,
    checkedCheckIn: range.hasSelectedDates ? checkIn : null,
    checkedCheckOut: range.hasSelectedDates ? checkOut : null,
    checkedNights: range.hasSelectedDates ? range.nights : null,
  };
}

/**
 * Fetches private availability & guest booking records (authenticated administrators only via RLS).
 */
export async function getAdminBlockedDates(
  propertyId?: string,
  client?: AppSupabaseClient
): Promise<UnavailableDate[]> {
  const supabase = getClient(client);
  await assertAdminAccess(supabase, "getAdminBlockedDates");

  let query = supabase
    .from("property_unavailable_dates")
    .select("*")
    .order("blocked_date", { ascending: true });

  if (propertyId) {
    if (!UUID_REGEX.test(propertyId)) {
      return [];
    }
    query = query.eq("property_id", propertyId);
  }

  const { data, error } = await query;

  if (error) {
    throw mapSupabaseError(error, "getAdminBlockedDates", {
      FORBIDDEN: "Administrator access is required to view guest booking details.",
    });
  }

  return (data ?? []).map(mapUnavailableDateRow);
}

/**
 * Blocks a calendar date for a property with optional guest booking metadata (admin-only).
 */
export async function addBlockedDate(
  input: UpsertBlockedDateInput,
  client?: AppSupabaseClient
): Promise<UnavailableDate> {
  if (!UUID_REGEX.test(input.propertyId) || !isValidYYYYMMDD(input.date)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "A valid property ID and YYYY-MM-DD date are required.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "addBlockedDate");
  const { data, error } = await supabase
    .from("property_unavailable_dates")
    .insert({
      property_id: input.propertyId,
      blocked_date: input.date,
      reason: input.reason?.trim() || "Booked",
      guest_name: input.guestName?.trim() ?? "",
      guest_phone: input.guestPhone?.trim() ?? "",
      status: input.status ?? "Confirmed",
    })
    .select("*")
    .single();

  if (error) {
    throw mapSupabaseError(error, "addBlockedDate", {
      DUPLICATE: "This date is already blocked for this property.",
      CONFLICT:
        "This date overlaps an active reservation for this property.",
      FORBIDDEN: "Only administrators can manage property availability.",
    });
  }

  return mapUnavailableDateRow(data);
}

/**
 * Updates an existing blocked-date record (admin-only).
 */
export async function updateBlockedDate(
  id: string,
  input: UpdateBlockedDateInput,
  client?: AppSupabaseClient
): Promise<UnavailableDate> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Blocked date record not found.",
    });
  }

  const payload: Database["public"]["Tables"]["property_unavailable_dates"]["Update"] =
    {};
  if (input.reason !== undefined) payload.reason = input.reason.trim() || "Booked";
  if (input.guestName !== undefined) payload.guest_name = input.guestName.trim();
  if (input.guestPhone !== undefined) payload.guest_phone = input.guestPhone.trim();
  if (input.status !== undefined) payload.status = input.status;

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "updateBlockedDate");
  const { data, error } = await supabase
    .from("property_unavailable_dates")
    .update(payload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "updateBlockedDate", {
      CONFLICT:
        "This date overlaps an active reservation for this property.",
      FORBIDDEN: "Only administrators can update availability records.",
    });
  }

  if (!data) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Blocked date record not found.",
    });
  }

  return mapUnavailableDateRow(data);
}

/**
 * Unblocks/deletes a blocked-date record by ID (admin-only).
 */
export async function deleteBlockedDate(
  id: string,
  client?: AppSupabaseClient
): Promise<void> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Blocked date record not found.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "deleteBlockedDate");
  const { error } = await supabase
    .from("property_unavailable_dates")
    .delete()
    .eq("id", id);

  if (error) {
    throw mapSupabaseError(error, "deleteBlockedDate", {
      FORBIDDEN: "Only administrators can unblock dates.",
    });
  }
}

/**
 * Unblocks a date by (propertyId, YYYY-MM-DD) pair (admin-only).
 */
export async function deleteBlockedDateByPropertyAndDate(
  propertyId: string,
  date: string,
  client?: AppSupabaseClient
): Promise<void> {
  if (!UUID_REGEX.test(propertyId) || !isValidYYYYMMDD(date)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Valid property ID and YYYY-MM-DD date are required.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "deleteBlockedDateByPropertyAndDate");
  const { error } = await supabase
    .from("property_unavailable_dates")
    .delete()
    .eq("property_id", propertyId)
    .eq("blocked_date", date);

  if (error) {
    throw mapSupabaseError(error, "deleteBlockedDateByPropertyAndDate", {
      FORBIDDEN: "Only administrators can unblock dates.",
    });
  }
}
