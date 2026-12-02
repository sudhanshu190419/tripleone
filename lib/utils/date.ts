const CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Formats a Date into local YYYY-MM-DD without shifting across UTC timezones.
 */
export function formatLocalDateYYYYMMDD(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Adds a whole number of calendar days to a YYYY-MM-DD string in local calendar arithmetic.
 */
export function addDaysToYYYYMMDD(dateStr: string, days: number): string {
  const match = CALENDAR_DATE_REGEX.exec(dateStr.trim());
  if (!match) {
    throw new Error(`Invalid calendar date: ${dateStr}`);
  }
  const [year, month, day] = dateStr.split("-").map(Number);
  const dt = new Date(year, month - 1, day);
  dt.setDate(dt.getDate() + days);
  return formatLocalDateYYYYMMDD(dt);
}

/**
 * Validates strict YYYY-MM-DD calendar date format and real calendar validity (e.g., rejects 2026-02-30).
 */
export function isValidYYYYMMDD(value: string): boolean {
  if (!CALENDAR_DATE_REGEX.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const dt = new Date(year, month - 1, day);
  return (
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day
  );
}

export function diffCalendarDays(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split("-").map(Number);
  const [ty, tm, td] = toDate.split("-").map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}
