import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { assertAdminAccess } from "@/lib/services/auth";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import {
  addDaysToYYYYMMDD,
  diffCalendarDays,
  formatLocalDateYYYYMMDD,
  isValidYYYYMMDD,
} from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  isValidTimeZone,
  localDateTimeToIso,
} from "@/lib/utils/reservation-date";
import type { Database } from "@/lib/types/database";
import type {
  AppSupabaseClient,
  CreateReservationInput,
  PaginatedResult,
  PropertyReservation,
  ReservationFilters,
  ReservationSource,
  ReservationStatus,
  UpdateReservationInput,
} from "@/lib/types/domain";

type ReservationRow =
  Database["public"]["Tables"]["property_reservations"]["Row"];
type ReservationInsert =
  Database["public"]["Tables"]["property_reservations"]["Insert"];
type ReservationUpdate =
  Database["public"]["Tables"]["property_reservations"]["Update"];

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HAS_TZ_OR_UTC_REGEX = /(?:Z|[+-]\d{2}:\d{2})$/i;

const VALID_SOURCES = new Set<ReservationSource>([
  "manual_booking",
  "admin_block",
  "online_booking",
]);

const VALID_STATUSES = new Set<ReservationStatus>([
  "Pending",
  "Confirmed",
  "Checked-in",
  "Checked-out",
  "Cancelled",
]);

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toReservationSource(value: string): ReservationSource {
  if (value === "manual_booking" || value === "admin_block" || value === "online_booking") {
    return value;
  }
  return "manual_booking";
}

function toReservationStatus(value: string): ReservationStatus {
  if (
    value === "Pending" ||
    value === "Confirmed" ||
    value === "Checked-in" ||
    value === "Checked-out" ||
    value === "Cancelled"
  ) {
    return value;
  }
  return "Confirmed";
}

function mapReservationRow(row: ReservationRow): PropertyReservation {
  return {
    id: row.id,
    propertyId: row.property_id,
    source: toReservationSource(row.source),
    status: toReservationStatus(row.status),
    checkInAt: row.check_in_at,
    checkOutAt: row.check_out_at,
    timezone: row.timezone,
    guestName: row.guest_name,
    guestPhone: row.guest_phone,
    guestEmail: row.guest_email,
    reason: row.reason,
    notes: row.notes,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function validateAndNormalizeTimestamp(value: string, label: string): string {
  const trimmed = value.trim();
  if (!trimmed || !HAS_TZ_OR_UTC_REGEX.test(trimmed)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: `${label} must be a valid ISO timestamp with explicit timezone offset.`,
    });
  }

  const parsedMs = Date.parse(trimmed);
  if (Number.isNaN(parsedMs)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: `${label} is not a valid timestamp.`,
    });
  }

  return new Date(parsedMs).toISOString();
}

function validateGuestEmail(email: string | null): void {
  if (email && !EMAIL_REGEX.test(email)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Please provide a valid guest email address.",
    });
  }
}

function getTodayInKolkata(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DEFAULT_RESERVATION_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const lookup: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") lookup[part.type] = part.value;
  }
  return `${lookup.year}-${lookup.month}-${lookup.day}`;
}

/**
 * Creates a manual reservation or administrative availability block (admin-only via RLS).
 * Database exclusion constraints and cross-table triggers enforce concurrency-safe overlap protection.
 */
export async function createReservation(
  input: CreateReservationInput,
  client?: AppSupabaseClient
): Promise<PropertyReservation> {
  if (!UUID_REGEX.test(input.propertyId)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "A valid property ID is required.",
    });
  }

  if (!VALID_SOURCES.has(input.source)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Invalid reservation source.",
    });
  }

  const status = input.status ?? "Confirmed";
  if (!VALID_STATUSES.has(status)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Invalid reservation status.",
    });
  }

  const timezone = (input.timezone ?? DEFAULT_RESERVATION_TIMEZONE).trim();
  if (!isValidTimeZone(timezone)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Please specify a valid IANA timezone.",
    });
  }

  const checkInAt = validateAndNormalizeTimestamp(
    input.checkInAt,
    "Check-in timestamp"
  );
  const checkOutAt = validateAndNormalizeTimestamp(
    input.checkOutAt,
    "Check-out timestamp"
  );

  if (Date.parse(checkOutAt) <= Date.parse(checkInAt)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Check-out date and time must be strictly after check-in.",
    });
  }

  const guestName = normalizeOptionalText(input.guestName);
  const guestPhone = normalizeOptionalText(input.guestPhone);
  const guestEmail = normalizeOptionalText(input.guestEmail);
  validateGuestEmail(guestEmail);

  if (input.source === "manual_booking" && !guestName) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Guest name is required for manual bookings.",
    });
  }

  const payload: ReservationInsert = {
    property_id: input.propertyId,
    source: input.source,
    status,
    check_in_at: checkInAt,
    check_out_at: checkOutAt,
    timezone,
    guest_name: guestName,
    guest_phone: guestPhone,
    guest_email: guestEmail,
    reason: normalizeOptionalText(input.reason),
    notes: normalizeOptionalText(input.notes),
  };

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "createReservation");
  const { data, error } = await supabase
    .from("property_reservations")
    .insert(payload)
    .select("*")
    .single();

  if (error) {
    throw mapSupabaseError(error, "createReservation", {
      CONFLICT:
        "Selected dates and times overlap an existing reservation or blocked date.",
      FORBIDDEN: "Administrator access is required to create reservations.",
      VALIDATION:
        "Reservation details are invalid or the selected property does not exist.",
    });
  }

  return mapReservationRow(data);
}

/**
 * Retrieves paginated reservation records with server-side filtering (admin-only via RLS).
 */
export async function getAdminReservations(
  filters: ReservationFilters = {},
  client?: AppSupabaseClient
): Promise<PaginatedResult<PropertyReservation>> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.floor(filters.pageSize ?? DEFAULT_PAGE_SIZE))
  );
  const rangeFrom = (page - 1) * pageSize;
  const rangeTo = rangeFrom + pageSize - 1;

  if (filters.propertyId && !UUID_REGEX.test(filters.propertyId)) {
    return {
      items: [],
      total: 0,
      page,
      pageSize,
      totalPages: 0,
    };
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "getAdminReservations");
  let query = supabase
    .from("property_reservations")
    .select("*", { count: "exact" });

  if (filters.propertyId) {
    query = query.eq("property_id", filters.propertyId);
  }

  if (filters.source) {
    if (!VALID_SOURCES.has(filters.source)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Invalid reservation source filter.",
      });
    }
    query = query.eq("source", filters.source);
  }

  if (filters.status) {
    const statuses = Array.isArray(filters.status)
      ? filters.status
      : [filters.status];
    for (const s of statuses) {
      if (!VALID_STATUSES.has(s)) {
        throw new ServiceError({
          code: "VALIDATION",
          status: 400,
          userMessage: "Invalid reservation status filter.",
        });
      }
    }
    if (statuses.length === 1) {
      query = query.eq("status", statuses[0]);
    } else if (statuses.length > 1) {
      query = query.in("status", statuses);
    }
  }

  if (filters.fromDate) {
    if (!isValidYYYYMMDD(filters.fromDate)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "fromDate must use valid YYYY-MM-DD format.",
      });
    }
    const fromIso = localDateTimeToIso({
      date: filters.fromDate,
      time: "00:00",
      timeZone: DEFAULT_RESERVATION_TIMEZONE,
    });
    query = query.gt("check_out_at", fromIso);
  }

  if (filters.toDate) {
    if (!isValidYYYYMMDD(filters.toDate)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "toDate must use valid YYYY-MM-DD format.",
      });
    }
    const nextDay = addDaysToYYYYMMDD(filters.toDate, 1);
    const toIso = localDateTimeToIso({
      date: nextDay,
      time: "00:00",
      timeZone: DEFAULT_RESERVATION_TIMEZONE,
    });
    query = query.lt("check_in_at", toIso);
  }

  const { data, count, error } = await query
    .order("check_in_at", { ascending: true })
    .order("created_at", { ascending: false })
    .range(rangeFrom, rangeTo);

  if (error) {
    if (error.code === "PGRST103") {
      return {
        items: [],
        total: count ?? 0,
        page,
        pageSize,
        totalPages: count ? Math.ceil(count / pageSize) : 0,
      };
    }
    throw mapSupabaseError(error, "getAdminReservations", {
      FORBIDDEN: "Administrator access is required to view reservations.",
    });
  }

  const total = count ?? 0;
  return {
    items: (data ?? []).map(mapReservationRow),
    total,
    page,
    pageSize,
    totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
  };
}

/**
 * Fetches a single reservation with complete guest details and internal notes (admin-only via RLS).
 */
export async function getAdminReservationById(
  id: string,
  client?: AppSupabaseClient
): Promise<PropertyReservation | null> {
  if (!UUID_REGEX.test(id)) {
    return null;
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "getAdminReservationById");
  const { data, error } = await supabase
    .from("property_reservations")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "getAdminReservationById", {
      FORBIDDEN: "Administrator access is required to view reservation details.",
    });
  }

  return data ? mapReservationRow(data) : null;
}

/**
 * Partially updates a reservation while preserving unspecified fields and enforcing
 * transition rules and overlap protection (admin-only via RLS).
 */
export async function updateReservation(
  id: string,
  input: UpdateReservationInput,
  client?: AppSupabaseClient
): Promise<PropertyReservation> {
  if (!UUID_REGEX.test(id)) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Reservation not found.",
    });
  }

  const supabase = getClient(client);
  await assertAdminAccess(supabase, "updateReservation");
  const existing = await getAdminReservationById(id, supabase);
  if (!existing) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Reservation not found.",
    });
  }

  const payload: ReservationUpdate = {};

  if (input.propertyId !== undefined) {
    if (!UUID_REGEX.test(input.propertyId)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "A valid property ID is required.",
      });
    }
    payload.property_id = input.propertyId;
  }

  const nextSource = input.source ?? existing.source;
  if (input.source !== undefined) {
    if (!VALID_SOURCES.has(input.source)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Invalid reservation source.",
      });
    }
    if (
      existing.source === "online_booking" &&
      input.source !== "online_booking"
    ) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage:
          "Online booking records cannot be reclassified to a manual or block source.",
      });
    }
    payload.source = input.source;
  }

  if (input.status !== undefined) {
    if (!VALID_STATUSES.has(input.status)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Invalid reservation status.",
      });
    }
    payload.status = input.status;
  }

  if (input.timezone !== undefined) {
    const cleanTz = input.timezone.trim();
    if (!isValidTimeZone(cleanTz)) {
      throw new ServiceError({
        code: "VALIDATION",
        status: 400,
        userMessage: "Please specify a valid IANA timezone.",
      });
    }
    payload.timezone = cleanTz;
  }

  const nextCheckInAt =
    input.checkInAt !== undefined
      ? validateAndNormalizeTimestamp(input.checkInAt, "Check-in timestamp")
      : existing.checkInAt;
  const nextCheckOutAt =
    input.checkOutAt !== undefined
      ? validateAndNormalizeTimestamp(input.checkOutAt, "Check-out timestamp")
      : existing.checkOutAt;

  if (Date.parse(nextCheckOutAt) <= Date.parse(nextCheckInAt)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Check-out date and time must be strictly after check-in.",
    });
  }

  if (input.checkInAt !== undefined) payload.check_in_at = nextCheckInAt;
  if (input.checkOutAt !== undefined) payload.check_out_at = nextCheckOutAt;

  const nextGuestName =
    input.guestName !== undefined
      ? normalizeOptionalText(input.guestName)
      : existing.guestName;

  if (nextSource === "manual_booking" && !nextGuestName) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Guest name is required for manual bookings.",
    });
  }

  if (input.guestName !== undefined) payload.guest_name = nextGuestName;
  if (input.guestPhone !== undefined) {
    payload.guest_phone = normalizeOptionalText(input.guestPhone);
  }
  if (input.guestEmail !== undefined) {
    const email = normalizeOptionalText(input.guestEmail);
    validateGuestEmail(email);
    payload.guest_email = email;
  }
  if (input.reason !== undefined) {
    payload.reason = normalizeOptionalText(input.reason);
  }
  if (input.notes !== undefined) {
    payload.notes = normalizeOptionalText(input.notes);
  }

  if (Object.keys(payload).length === 0) {
    return existing;
  }

  const { data, error } = await supabase
    .from("property_reservations")
    .update(payload)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error) {
    throw mapSupabaseError(error, "updateReservation", {
      CONFLICT:
        "Updated dates conflict with an existing reservation or blocked date.",
      FORBIDDEN: "Administrator access is required to update reservations.",
    });
  }

  if (!data) {
    throw new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: "Reservation not found.",
    });
  }

  return mapReservationRow(data);
}

/**
 * Cancels a reservation by setting `status = 'Cancelled'` while preserving guest and audit history.
 */
export async function cancelReservation(
  id: string,
  client?: AppSupabaseClient
): Promise<PropertyReservation> {
  return updateReservation(id, { status: "Cancelled" }, client);
}

/**
 * Queries the PII-free public database RPC `public.get_unavailable_property_ids`
 * for properties occupied at any point during `[checkIn, checkOut)`.
 */
export async function getUnavailablePropertyIds(
  checkIn: string,
  checkOut: string,
  client?: AppSupabaseClient
): Promise<string[]> {
  const cleanCheckIn = checkIn.trim();
  const cleanCheckOut = checkOut.trim();

  if (!isValidYYYYMMDD(cleanCheckIn) || !isValidYYYYMMDD(cleanCheckOut)) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Check-in and check-out dates must use valid YYYY-MM-DD format.",
    });
  }

  if (cleanCheckOut <= cleanCheckIn) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Check-out date must be after check-in date.",
    });
  }

  const localToday = formatLocalDateYYYYMMDD();
  const istToday = getTodayInKolkata();
  const minAllowedDate = localToday < istToday ? localToday : istToday;

  if (cleanCheckIn < minAllowedDate) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Check-in date cannot be in the past.",
    });
  }

  if (diffCalendarDays(cleanCheckIn, cleanCheckOut) > 90) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Date-range availability queries cannot exceed 90 nights.",
    });
  }

  const supabase = getClient(client);
  const { data, error } = await supabase.rpc("get_unavailable_property_ids", {
    p_check_in: cleanCheckIn,
    p_check_out: cleanCheckOut,
  });

  if (error) {
    throw mapSupabaseError(error, "getUnavailablePropertyIds", {
      VALIDATION: "Invalid check-in or check-out date range.",
    });
  }

  return Array.from(new Set((data ?? []).map((row) => row.property_id)));
}
