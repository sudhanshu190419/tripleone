import {
  addDaysToYYYYMMDD,
  diffCalendarDays,
  isValidYYYYMMDD,
} from "@/lib/utils/date";

export const DEFAULT_RESERVATION_TIMEZONE = "Asia/Kolkata";

const IANA_TIMEZONE_REGEX =
  /^(?:UTC|Etc\/[A-Za-z0-9_+-]+|[A-Za-z_]+\/[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)?)$/;
const TIME_24H_REGEX = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

interface WallClockParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export interface LocalDateTimeInspection {
  status: "valid" | "ambiguous" | "nonexistent" | "invalid";
  iso?: string;
  candidates?: string[];
  reason?: string;
}

export interface LocalDateTimeToIsoOptions {
  date: string;
  time: string;
  timeZone?: string;
  disambiguate?: "earlier" | "later";
  rejectAmbiguous?: boolean;
}

export interface FormattedPropertyDateTime {
  date: string;
  time: string;
  dateTimeLabel: string;
  timeZone: string;
}

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
}

function getWallClockParts(
  instantMs: number,
  formatter: Intl.DateTimeFormat
): WallClockParts {
  const parts = formatter.formatToParts(new Date(instantMs));
  const lookup: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      lookup[part.type] = part.value;
    }
  }
  const rawHour = Number(lookup.hour);
  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(lookup.minute),
    second: Number(lookup.second),
  };
}

function partsEqual(a: WallClockParts, b: WallClockParts): boolean {
  return (
    a.year === b.year &&
    a.month === b.month &&
    a.day === b.day &&
    a.hour === b.hour &&
    a.minute === b.minute &&
    a.second === b.second
  );
}

function getOffsetMsAtInstant(
  instantMs: number,
  formatter: Intl.DateTimeFormat
): number {
  const truncatedMs = Math.floor(instantMs / 1000) * 1000;
  const p = getWallClockParts(truncatedMs, formatter);
  const localAsUtcMs = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second
  );
  return localAsUtcMs - truncatedMs;
}

function parseTimeString(
  rawTime: string
): { hour: number; minute: number; second: number } | null {
  const match = TIME_24H_REGEX.exec(rawTime.trim());
  if (!match) return null;
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
    second: match[3] ? Number(match[3]) : 0,
  };
}

/**
 * Validates that a string is a recognized IANA time zone identifier.
 */
export function isValidTimeZone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed || !IANA_TIMEZONE_REGEX.test(trimmed)) {
    return false;
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

/**
 * Validates 24-hour HH:MM or HH:MM:SS clock input.
 */
export function isValidTimeHHMM(time: string): boolean {
  return TIME_24H_REGEX.test(time.trim());
}

/**
 * Inspects a local calendar date and clock time inside a target IANA time zone,
 * identifying invalid inputs, DST spring-forward gaps (`nonexistent`), and DST
 * fall-back folds (`ambiguous`).
 */
export function inspectLocalDateTime(
  date: string,
  time: string,
  timeZone: string = DEFAULT_RESERVATION_TIMEZONE
): LocalDateTimeInspection {
  const cleanDate = date.trim();
  const cleanTime = time.trim();
  const cleanZone = timeZone.trim() || DEFAULT_RESERVATION_TIMEZONE;

  if (!isValidYYYYMMDD(cleanDate)) {
    return {
      status: "invalid",
      reason: `Invalid calendar date: ${date}`,
    };
  }

  const parsedTime = parseTimeString(cleanTime);
  if (!parsedTime) {
    return {
      status: "invalid",
      reason: `Invalid 24-hour time (expected HH:MM): ${time}`,
    };
  }

  if (!isValidTimeZone(cleanZone)) {
    return {
      status: "invalid",
      reason: `Invalid IANA timezone: ${cleanZone}`,
    };
  }

  const [year, month, day] = cleanDate.split("-").map(Number);
  const target: WallClockParts = {
    year,
    month,
    day,
    hour: parsedTime.hour,
    minute: parsedTime.minute,
    second: parsedTime.second,
  };
  const targetUtcMs = Date.UTC(
    year,
    month - 1,
    day,
    parsedTime.hour,
    parsedTime.minute,
    parsedTime.second
  );

  const formatter = getFormatter(cleanZone);
  const probes = [-6 * 3600_000, -2 * 3600_000, 0, 2 * 3600_000, 6 * 3600_000];
  const matchedInstants = new Set<number>();

  for (const delta of probes) {
    const off1 = getOffsetMsAtInstant(targetUtcMs + delta, formatter);
    const guess1 = targetUtcMs - off1;
    const off2 = getOffsetMsAtInstant(guess1, formatter);
    const candidate = targetUtcMs - off2;
    const actual = getWallClockParts(candidate, formatter);
    if (partsEqual(actual, target)) {
      matchedInstants.add(candidate);
    }
  }

  if (matchedInstants.size === 0) {
    return {
      status: "nonexistent",
      reason: `Local time ${cleanDate} ${cleanTime} does not exist in timezone ${cleanZone} (DST transition gap).`,
    };
  }

  const sorted = Array.from(matchedInstants).sort((a, b) => a - b);
  const candidates = sorted.map((ms) => new Date(ms).toISOString());

  if (candidates.length > 1) {
    return {
      status: "ambiguous",
      iso: candidates[0],
      candidates,
      reason: `Local time ${cleanDate} ${cleanTime} occurs twice in timezone ${cleanZone} (DST fall-back fold).`,
    };
  }

  return {
    status: "valid",
    iso: candidates[0],
    candidates,
  };
}

/**
 * Converts a local calendar date (`YYYY-MM-DD`), 24-hour time (`HH:MM`), and IANA timezone
 * into a UTC ISO-8601 timestamp string. Rejects invalid or nonexistent DST gap times.
 */
export function localDateTimeToIso(options: LocalDateTimeToIsoOptions): string {
  const inspection = inspectLocalDateTime(
    options.date,
    options.time,
    options.timeZone ?? DEFAULT_RESERVATION_TIMEZONE
  );

  if (inspection.status === "invalid" || inspection.status === "nonexistent") {
    throw new Error(inspection.reason ?? "Invalid local reservation date/time.");
  }

  if (inspection.status === "ambiguous") {
    if (options.rejectAmbiguous) {
      throw new Error(
        inspection.reason ?? "Ambiguous local reservation date/time."
      );
    }
    const candidates = inspection.candidates ?? [];
    return options.disambiguate === "later" && candidates.length > 1
      ? candidates[candidates.length - 1]
      : candidates[0];
  }

  return inspection.iso!;
}

/**
 * Validates check-in local date and time in the given IANA timezone.
 */
export function validateCheckInDateTime(
  date: string,
  time: string,
  timeZone: string = DEFAULT_RESERVATION_TIMEZONE
): LocalDateTimeInspection {
  return inspectLocalDateTime(date, time, timeZone);
}

/**
 * Validates check-out local date and time in the given IANA timezone.
 */
export function validateCheckOutDateTime(
  date: string,
  time: string,
  timeZone: string = DEFAULT_RESERVATION_TIMEZONE
): LocalDateTimeInspection {
  return inspectLocalDateTime(date, time, timeZone);
}

/**
 * Formats an ISO timestamp into the reservation's stored property timezone,
 * completely independent of host/browser timezone.
 */
export function formatTimestampInTimeZone(
  isoTimestamp: string,
  timeZone: string = DEFAULT_RESERVATION_TIMEZONE
): FormattedPropertyDateTime {
  const cleanZone = timeZone.trim() || DEFAULT_RESERVATION_TIMEZONE;
  if (!isValidTimeZone(cleanZone)) {
    throw new Error(`Invalid IANA timezone: ${cleanZone}`);
  }

  const instant = new Date(isoTimestamp);
  if (Number.isNaN(instant.getTime())) {
    throw new Error(`Invalid timestamp: ${isoTimestamp}`);
  }

  const parts = getWallClockParts(instant.getTime(), getFormatter(cleanZone));
  const date = `${String(parts.year).padStart(4, "0")}-${String(
    parts.month
  ).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  const time = `${String(parts.hour).padStart(2, "0")}:${String(
    parts.minute
  ).padStart(2, "0")}`;

  const dateTimeLabel = new Intl.DateTimeFormat("en-IN", {
    timeZone: cleanZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(instant);

  return {
    date,
    time,
    dateTimeLabel,
    timeZone: cleanZone,
  };
}

function toPropertyLocalDate(value: string, timeZone: string): string {
  const trimmed = value.trim();
  if (DATE_ONLY_REGEX.test(trimmed)) {
    if (!isValidYYYYMMDD(trimmed)) {
      throw new Error(`Invalid calendar date: ${trimmed}`);
    }
    return trimmed;
  }
  return formatTimestampInTimeZone(trimmed, timeZone).date;
}

/**
 * Computes occupied calendar nights under `[check-in, check-out)` semantics.
 * Check-out date is excluded for multi-day stays; same-day stays occupy that single date.
 */
export function getOccupiedNights(
  checkIn: string,
  checkOut: string,
  timeZone: string = DEFAULT_RESERVATION_TIMEZONE
): string[] {
  const cleanZone = timeZone.trim() || DEFAULT_RESERVATION_TIMEZONE;
  if (!isValidTimeZone(cleanZone)) {
    throw new Error(`Invalid IANA timezone: ${cleanZone}`);
  }

  const isDateOnlyPair =
    DATE_ONLY_REGEX.test(checkIn.trim()) && DATE_ONLY_REGEX.test(checkOut.trim());

  const startDate = toPropertyLocalDate(checkIn, cleanZone);
  const endDate = toPropertyLocalDate(checkOut, cleanZone);

  if (!isDateOnlyPair) {
    const startMs = Date.parse(checkIn);
    const endMs = Date.parse(checkOut);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      throw new Error("Check-out timestamp must be strictly after check-in.");
    }
  } else if (endDate <= startDate) {
    throw new Error("Check-out date must be after check-in date.");
  }

  const span = diffCalendarDays(startDate, endDate);
  const nightsCount = span === 0 ? 1 : span;
  const nights: string[] = [];
  for (let i = 0; i < nightsCount; i += 1) {
    nights.push(addDaysToYYYYMMDD(startDate, i));
  }
  return nights;
}

/**
 * Compares two timestamp intervals using half-open `[start, end)` semantics.
 * Adjacent intervals (`aEnd === bStart` or `bEnd === aStart`) return `false`.
 */
export function doBookingIntervalsOverlap(
  aStartIso: string,
  aEndIso: string,
  bStartIso: string,
  bEndIso: string
): boolean {
  const aStart = Date.parse(aStartIso);
  const aEnd = Date.parse(aEndIso);
  const bStart = Date.parse(bStartIso);
  const bEnd = Date.parse(bEndIso);

  if (
    Number.isNaN(aStart) ||
    Number.isNaN(aEnd) ||
    Number.isNaN(bStart) ||
    Number.isNaN(bEnd)
  ) {
    throw new Error("Valid ISO timestamps are required for interval comparison.");
  }

  if (aEnd <= aStart || bEnd <= bStart) {
    throw new Error("Interval end must be strictly after interval start.");
  }

  return aStart < bEnd && bStart < aEnd;
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in the target IANA timezone
 * (defaults to `Asia/Kolkata`), avoiding UTC/device timezone day-shift around midnight.
 */
export function getCurrentDateInTimeZone(
  timeZone: string = DEFAULT_RESERVATION_TIMEZONE
): string {
  const cleanZone = timeZone.trim() || DEFAULT_RESERVATION_TIMEZONE;
  const effectiveZone = isValidTimeZone(cleanZone)
    ? cleanZone
    : DEFAULT_RESERVATION_TIMEZONE;

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: effectiveZone,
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
