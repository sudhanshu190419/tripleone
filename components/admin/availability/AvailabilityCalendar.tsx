"use client";

import { useMemo } from "react";
import { formatLocalDateYYYYMMDD } from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import type { UnifiedAvailabilityItem } from "@/lib/utils/admin-availability";
import { secondaryButton } from "@/components/admin/ui";

interface AvailabilityCalendarProps {
  monthDate: Date;
  items: UnifiedAvailabilityItem[];
  onMonthChange: (nextMonth: Date) => void;
  onSelectItem: (item: UnifiedAvailabilityItem) => void;
  onQuickCreateReservation: (date: string) => void;
  onQuickBlockDates: (date: string) => void;
}

function buildMonthCells(date: Date): Array<string | null> {
  const year = date.getFullYear();
  const month = date.getMonth();
  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<string | null> = [];
  for (let i = 0; i < firstDay; i += 1) cells.push(null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(formatLocalDateYYYYMMDD(new Date(year, month, day)));
  }
  return cells;
}

export default function AvailabilityCalendar({
  monthDate,
  items,
  onMonthChange,
  onSelectItem,
  onQuickCreateReservation,
  onQuickBlockDates,
}: AvailabilityCalendarProps) {
  const year = monthDate.getFullYear();
  const month = monthDate.getMonth();
  const today = getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE);

  const cells = useMemo(() => buildMonthCells(monthDate), [monthDate]);

  // Index ONLY non-cancelled items by their [checkIn, checkOut) occupied dates so
  // the checkout date is never shown as occupied by that reservation.
  const entriesByDate = useMemo(() => {
    const map = new Map<string, UnifiedAvailabilityItem[]>();
    for (const item of items) {
      if (item.isCancelled) continue;
      for (const date of item.occupiedDates) {
        const list = map.get(date) ?? [];
        list.push(item);
        map.set(date, list);
      }
    }
    return map;
  }, [items]);

  const monthLabel = monthDate.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-4">
        <div>
          <h2 className="text-base font-semibold text-neutral-900">
            {monthLabel}
          </h2>
          <p className="mt-0.5 text-xs text-neutral-500">
            Displays occupied nights under [check-in, check-out) rules.
            Check-out dates remain open for new afternoon arrivals.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onMonthChange(new Date(year, month - 1, 1))}
            className={secondaryButton}
          >
            Prev
          </button>
          <button
            type="button"
            onClick={() => {
              const now = new Date();
              onMonthChange(new Date(now.getFullYear(), now.getMonth(), 1));
            }}
            className={secondaryButton}
          >
            Today
          </button>
          <button
            type="button"
            onClick={() => onMonthChange(new Date(year, month + 1, 1))}
            className={secondaryButton}
          >
            Next
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-neutral-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-600" />
          Confirmed Reservation
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-amber-500" />
          Admin Date Block
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
          Legacy Individual-Day Block
        </span>
      </div>

      <div className="mt-4 overflow-x-auto">
        <div className="min-w-[720px]">
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1.5">
            {cells.map((cell, idx) => {
              if (!cell) {
                return (
                  <div
                    key={`empty-${idx}`}
                    className="min-h-[108px] rounded-lg border border-transparent bg-neutral-50/40"
                  />
                );
              }

              const dayNum = Number(cell.slice(-2));
              const dayEntries = entriesByDate.get(cell) ?? [];
              const isToday = cell === today;

              return (
                <div
                  key={cell}
                  className={`flex min-h-[108px] flex-col rounded-lg border p-1.5 ${
                    isToday
                      ? "border-neutral-900 bg-neutral-50/70"
                      : "border-neutral-200 bg-white"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`text-xs font-semibold ${
                        isToday ? "text-neutral-900" : "text-neutral-700"
                      }`}
                    >
                      {dayNum}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title={`Add reservation starting ${cell}`}
                        onClick={() => onQuickCreateReservation(cell)}
                        className="rounded px-1 text-[10px] font-medium text-emerald-700 hover:bg-emerald-50"
                      >
                        +Book
                      </button>
                      <button
                        type="button"
                        title={`Block dates starting ${cell}`}
                        onClick={() => onQuickBlockDates(cell)}
                        className="rounded px-1 text-[10px] font-medium text-amber-700 hover:bg-amber-50"
                      >
                        +Block
                      </button>
                    </div>
                  </div>

                  <div className="mt-1.5 space-y-1 overflow-y-auto">
                    {dayEntries.slice(0, 4).map((entry) => {
                      const pillClass =
                        entry.kind === "reservation"
                          ? "border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100"
                          : entry.kind === "admin_block"
                          ? "border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100"
                          : "border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100";

                      const label =
                        entry.kind === "legacy_block"
                          ? `Legacy: ${
                              entry.legacyRecord.guestName ||
                              entry.legacyRecord.reason
                            } · ${entry.propertyTitle}`
                          : entry.kind === "admin_block"
                          ? `${entry.reservation.reason || "Block"} · ${
                              entry.propertyTitle
                            }`
                          : `${entry.reservation.guestName || "Guest"} · ${
                              entry.propertyTitle
                            }`;

                      return (
                        <button
                          key={`${entry.kind}-${entry.id}-${cell}`}
                          type="button"
                          onClick={() => onSelectItem(entry)}
                          title={label}
                          className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[10.5px] font-medium transition-colors ${pillClass}`}
                        >
                          {label}
                        </button>
                      );
                    })}
                    {dayEntries.length > 4 && (
                      <button
                        type="button"
                        onClick={() => onSelectItem(dayEntries[4])}
                        className="block w-full text-left text-[10px] font-medium text-neutral-500 hover:underline"
                      >
                        +{dayEntries.length - 4} more
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
