import type { FilterValues } from "@/components/haven/FilterBar";
import { diffCalendarDays, isValidYYYYMMDD } from "@/lib/utils/date";

export interface ParsedSearchQuery {
  filters: FilterValues;
  page: number;
  validationError: string | null;
}

function readSingleParam(
  raw: string | string[] | null | undefined
): string | null {
  const first = Array.isArray(raw) ? raw[0] : raw;
  const trimmed = first?.trim();
  if (
    !trimmed ||
    trimmed.toLowerCase() === "null" ||
    trimmed.toLowerCase() === "undefined"
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Normalizes URL search parameters into structured `FilterValues`, supporting both
 * full `[checkIn, checkOut)` ranges and legacy single-date `date` / `checkIn` links.
 */
export function parseSearchQueryParams(
  params:
    | URLSearchParams
    | Record<string, string | string[] | undefined>
): ParsedSearchQuery {
  const getParam = (key: string): string | null => {
    if (params instanceof URLSearchParams) {
      return readSingleParam(params.get(key));
    }
    return readSingleParam(params[key]);
  };

  const rawDate = getParam("date");
  const rawCheckIn = getParam("checkIn");
  const rawCheckOut = getParam("checkOut");

  let checkIn: string | null = null;
  let checkOut: string | null = null;
  let date: string | null = null;
  let validationError: string | null = null;

  if (rawCheckIn && rawCheckOut) {
    checkIn = rawCheckIn;
    checkOut = rawCheckOut;
    if (!isValidYYYYMMDD(checkIn) || !isValidYYYYMMDD(checkOut)) {
      validationError =
        "Check-in and check-out dates must use valid YYYY-MM-DD format.";
    } else if (checkOut <= checkIn) {
      validationError = "Check-out date must be after check-in date.";
    }
  } else if (rawCheckOut && !rawCheckIn) {
    checkOut = rawCheckOut;
    validationError =
      "A check-in date is required when a check-out date is specified.";
  } else {
    date = rawDate ?? rawCheckIn;
    if (date && !isValidYYYYMMDD(date)) {
      validationError = "Date must use valid YYYY-MM-DD format.";
    }
  }

  const parsedPage = Number(getParam("page"));
  const page =
    Number.isFinite(parsedPage) && parsedPage >= 1
      ? Math.floor(parsedPage)
      : 1;

  return {
    filters: {
      type: getParam("type"),
      location: getParam("location"),
      date,
      checkIn,
      checkOut,
      budget: getParam("budget"),
      availability: getParam("availability"),
      sort: getParam("sort"),
    },
    page,
    validationError,
  };
}

/**
 * Serializes `FilterValues` and page back into a canonical query string,
 * preserving both `checkIn` and `checkOut` across all filter & pagination transitions.
 */
export function serializeSearchQueryParams(
  filters: FilterValues,
  page: number = 1
): string {
  const params = new URLSearchParams();
  if (filters.location) params.set("location", filters.location);
  if (filters.type) params.set("type", filters.type);
  if (filters.checkIn && filters.checkOut) {
    params.set("checkIn", filters.checkIn);
    params.set("checkOut", filters.checkOut);
  } else if (filters.date) {
    params.set("date", filters.date);
  } else if (filters.checkIn) {
    params.set("checkIn", filters.checkIn);
  } else if (filters.checkOut) {
    params.set("checkOut", filters.checkOut);
  }
  if (filters.budget) params.set("budget", filters.budget);
  if (filters.availability) params.set("availability", filters.availability);
  if (filters.sort) params.set("sort", filters.sort);
  if (page > 1) params.set("page", String(page));
  return params.toString();
}

export interface SearchDateSelection {
  checkIn?: string | null;
  checkOut?: string | null;
  date?: string | null;
}

/**
 * Builds a Property Detail link while preserving any active search dates.
 */
export function buildPropertyDetailHref(
  propertyId: string,
  dates?: SearchDateSelection
): string {
  const base = `/property/${encodeURIComponent(propertyId)}`;
  if (!dates) return base;

  const params = new URLSearchParams();
  const checkIn = dates.checkIn?.trim() || null;
  const checkOut = dates.checkOut?.trim() || null;
  const date = dates.date?.trim() || null;

  if (checkIn && checkOut) {
    params.set("checkIn", checkIn);
    params.set("checkOut", checkOut);
  } else if (date) {
    params.set("date", date);
  } else if (checkIn) {
    params.set("checkIn", checkIn);
  }

  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

/**
 * Formats a public WhatsApp enquiry message for the property host.
 * Never implies a confirmed booking, contains zero guest PII or internal notes,
 * and allows asking about alternative dates when selected dates are unavailable.
 */
export function buildWhatsAppInquiryMessage(input: {
  propertyTitle: string;
  checkIn?: string | null;
  checkOut?: string | null;
  date?: string | null;
  datesUnavailable?: boolean;
  propertyUnavailable?: boolean;
}): string {
  const title = input.propertyTitle.trim() || "this property";
  const checkIn = input.checkIn?.trim() || null;
  const checkOut = input.checkOut?.trim() || null;
  const date = input.date?.trim() || null;
  const datesUnavailable = Boolean(input.datesUnavailable);
  const propertyUnavailable = Boolean(input.propertyUnavailable);

  if (
    checkIn &&
    checkOut &&
    isValidYYYYMMDD(checkIn) &&
    isValidYYYYMMDD(checkOut)
  ) {
    const nights = diffCalendarDays(checkIn, checkOut);
    if (nights > 0) {
      const nightLabel = `${nights} ${nights === 1 ? "night" : "nights"}`;
      if (datesUnavailable || propertyUnavailable) {
        return `Hi, I noticed ${title} is currently unavailable from ${checkIn} to ${checkOut} (${nightLabel}). Could you please share any alternative available dates?`;
      }
      return `Hi, I would like to inquire about ${title} from ${checkIn} to ${checkOut} (${nightLabel}). Could you confirm if these dates are available?`;
    }
  }

  const singleDate = date ?? checkIn;
  if (singleDate && isValidYYYYMMDD(singleDate)) {
    if (datesUnavailable || propertyUnavailable) {
      return `Hi, I noticed ${title} is currently unavailable for check-in on ${singleDate}. Could you please suggest alternative available dates?`;
    }
    return `Hi, I would like to inquire about ${title} for check-in on ${singleDate}. Could you confirm availability?`;
  }

  if (propertyUnavailable) {
    return `Hi, I noticed ${title} is currently marked unavailable. Could you please let me know when upcoming dates might be open?`;
  }

  return `Hi, I would like to inquire about availability for ${title}.`;
}
