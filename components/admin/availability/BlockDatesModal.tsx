"use client";

import { useEffect, useState } from "react";
import { createReservation } from "@/lib/services/reservations";
import { isServiceError } from "@/lib/services/errors";
import { addDaysToYYYYMMDD } from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import {
  ADMIN_BLOCK_REASONS,
  formatShortDisplayDate,
  getNightsCount,
  validateAdminBlockForm,
} from "@/lib/utils/admin-availability";
import {
  InlineAlert,
  primaryButton,
  secondaryButton,
} from "@/components/admin/ui";
import type { Property, PropertyReservation } from "@/lib/types/domain";

interface BlockDatesModalProps {
  open: boolean;
  properties: Property[];
  defaultPropertyId?: string;
  defaultStartDate?: string;
  onClose: () => void;
  onCreated: (block: PropertyReservation) => void;
}

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none disabled:bg-neutral-50";

const labelClass = "mb-1 block text-xs font-medium text-neutral-700";

export default function BlockDatesModal({
  open,
  properties,
  defaultPropertyId = "",
  defaultStartDate = "",
  onClose,
  onCreated,
}: BlockDatesModalProps) {
  const [propertyId, setPropertyId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [reason, setReason] = useState<string>(ADMIN_BLOCK_REASONS[0]);
  const [customReason, setCustomReason] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const today = getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE);
    const initialStart = defaultStartDate || today;
    setPropertyId(
      defaultPropertyId || (properties.length === 1 ? properties[0].id : "")
    );
    setStartDate(initialStart);
    setEndDate(addDaysToYYYYMMDD(initialStart, 1));
    setReason(ADMIN_BLOCK_REASONS[0]);
    setCustomReason("");
    setNotes("");
    setSubmitting(false);
    setError(null);
  }, [defaultPropertyId, defaultStartDate, open, properties]);

  if (!open) return null;

  const nights =
    startDate && endDate && endDate > startDate
      ? getNightsCount(startDate, endDate)
      : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const validated = validateAdminBlockForm({
      propertyId,
      startDate,
      endDate,
      reason,
      customReason,
      notes,
    });

    if (!validated.valid) {
      setError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      const created = await createReservation(validated.payload);
      onCreated(created);
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Could not block the selected dates. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="block-dates-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-neutral-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-700">
              Administrative Block
            </p>
            <h2
              id="block-dates-modal-title"
              className="mt-1 text-lg font-semibold text-neutral-900"
            >
              Block Dates (No Guest Record)
            </h2>
            <p className="mt-1 text-xs text-neutral-500">
              Reserve dates for maintenance, renovation, owner stay, or temporary
              closure without creating a guest booking.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close modal"
            className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {error && <InlineAlert tone="error">{error}</InlineAlert>}

          <div>
            <label htmlFor="block-property" className={labelClass}>
              Property <span className="text-rose-600">*</span>
            </label>
            <select
              id="block-property"
              value={propertyId}
              onChange={(e) => setPropertyId(e.target.value)}
              disabled={submitting}
              className={inputClass}
              required
            >
              <option value="">Select a property…</option>
              {properties.map((prop) => (
                <option key={prop.id} value={prop.id}>
                  {prop.title} — {prop.location}
                  {prop.isPublished === false ? " (Draft)" : ""}
                </option>
              ))}
            </select>
          </div>

          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="block-start" className={labelClass}>
                  Start date <span className="text-rose-600">*</span>
                </label>
                <input
                  id="block-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    if (nextStart && (!endDate || endDate <= nextStart)) {
                      setEndDate(addDaysToYYYYMMDD(nextStart, 1));
                    }
                  }}
                  disabled={submitting}
                  className={inputClass}
                  required
                />
              </div>

              <div>
                <label htmlFor="block-end" className={labelClass}>
                  End date (exclusive) <span className="text-rose-600">*</span>
                </label>
                <input
                  id="block-end"
                  type="date"
                  value={endDate}
                  min={startDate ? addDaysToYYYYMMDD(startDate, 1) : undefined}
                  onChange={(e) => setEndDate(e.target.value)}
                  disabled={submitting}
                  className={inputClass}
                  required
                />
              </div>
            </div>

            {nights > 0 && (
              <p className="mt-2 text-xs text-neutral-600">
                Blocks <strong>{nights}</strong> night
                {nights === 1 ? "" : "s"} ({formatShortDisplayDate(startDate)} –{" "}
                {formatShortDisplayDate(endDate)} in Asia/Kolkata).
              </p>
            )}
          </div>

          <div>
            <label htmlFor="block-reason" className={labelClass}>
              Reason <span className="text-rose-600">*</span>
            </label>
            <select
              id="block-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              disabled={submitting}
              className={inputClass}
            >
              {ADMIN_BLOCK_REASONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>

            {reason === "Custom" && (
              <input
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                disabled={submitting}
                placeholder="Enter reason (e.g. Deep cleaning)"
                className={`${inputClass} mt-2`}
                required
              />
            )}
          </div>

          <div>
            <label htmlFor="block-notes" className={labelClass}>
              Internal notes (optional)
            </label>
            <textarea
              id="block-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              placeholder="Optional internal maintenance or owner details"
              className={inputClass}
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-neutral-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className={secondaryButton}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className={primaryButton}
            >
              {submitting ? "Blocking dates…" : "Block Selected Dates"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
