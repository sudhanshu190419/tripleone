"use client";

import { useEffect, useState } from "react";
import {
  createReservation,
  updateReservation,
} from "@/lib/services/reservations";
import { isServiceError } from "@/lib/services/errors";
import { addDaysToYYYYMMDD } from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  formatTimestampInTimeZone,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import {
  MANUAL_RESERVATION_REASONS,
  formatShortDisplayDate,
  getNightsCount,
  validateEditReservationForm,
  validateManualReservationForm,
} from "@/lib/utils/admin-availability";
import {
  InlineAlert,
  primaryButton,
  secondaryButton,
} from "@/components/admin/ui";
import type { Property, PropertyReservation } from "@/lib/types/domain";

interface ReservationFormModalProps {
  open: boolean;
  properties: Property[];
  editingReservation?: PropertyReservation | null;
  defaultPropertyId?: string;
  defaultCheckInDate?: string;
  onClose: () => void;
  onSaved: (reservation: PropertyReservation, mode: "create" | "edit") => void;
}

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500 focus:outline-none disabled:bg-neutral-50";

const labelClass = "mb-1 block text-xs font-medium text-neutral-700";

function resolveReasonPreset(rawReason: string | null): {
  preset: string;
  custom: string;
} {
  const trimmed = rawReason?.trim() ?? "";
  if (!trimmed) {
    return { preset: MANUAL_RESERVATION_REASONS[0], custom: "" };
  }
  if (
    MANUAL_RESERVATION_REASONS.includes(
      trimmed as (typeof MANUAL_RESERVATION_REASONS)[number]
    ) &&
    trimmed !== "Custom"
  ) {
    return { preset: trimmed, custom: "" };
  }
  return { preset: "Custom", custom: trimmed };
}

export default function ReservationFormModal({
  open,
  properties,
  editingReservation = null,
  defaultPropertyId = "",
  defaultCheckInDate = "",
  onClose,
  onSaved,
}: ReservationFormModalProps) {
  const isEdit = Boolean(editingReservation);

  const [propertyId, setPropertyId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [checkInDate, setCheckInDate] = useState("");
  const [checkOutDate, setCheckOutDate] = useState("");
  const [reasonPreset, setReasonPreset] = useState<string>(
    MANUAL_RESERVATION_REASONS[0]
  );
  const [customReason, setCustomReason] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSubmitting(false);

    if (editingReservation) {
      const tz = editingReservation.timezone || DEFAULT_RESERVATION_TIMEZONE;
      const inFormatted = formatTimestampInTimeZone(
        editingReservation.checkInAt,
        tz
      );
      const outFormatted = formatTimestampInTimeZone(
        editingReservation.checkOutAt,
        tz
      );
      const resolved = resolveReasonPreset(editingReservation.reason);

      setPropertyId(editingReservation.propertyId);
      setGuestName(editingReservation.guestName ?? "");
      setGuestPhone(editingReservation.guestPhone ?? "");
      setGuestEmail(editingReservation.guestEmail ?? "");
      setCheckInDate(inFormatted.date);
      setCheckOutDate(outFormatted.date);
      setReasonPreset(resolved.preset);
      setCustomReason(resolved.custom);
      setNotes(editingReservation.notes ?? "");
      return;
    }

    const today = getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE);
    const initialIn = defaultCheckInDate || today;
    const initialOut = addDaysToYYYYMMDD(initialIn, 1);

    setPropertyId(
      defaultPropertyId || (properties.length === 1 ? properties[0].id : "")
    );
    setGuestName("");
    setGuestPhone("");
    setGuestEmail("");
    setCheckInDate(initialIn);
    setCheckOutDate(initialOut);
    setReasonPreset(MANUAL_RESERVATION_REASONS[0]);
    setCustomReason("");
    setNotes("");
  }, [
    defaultCheckInDate,
    defaultPropertyId,
    editingReservation,
    open,
    properties,
  ]);

  if (!open) return null;

  const nights =
    checkInDate && checkOutDate && checkOutDate > checkInDate
      ? getNightsCount(checkInDate, checkOutDate)
      : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const appliedReason =
      reasonPreset === "Custom"
        ? customReason.trim() || "Direct Booking"
        : reasonPreset;

    const formState = {
      propertyId,
      guestName,
      guestPhone,
      guestEmail,
      checkInDate,
      checkOutDate,
      reason: appliedReason,
      notes,
    };

    if (isEdit && editingReservation) {
      const validated = validateEditReservationForm(
        editingReservation,
        formState
      );
      if (!validated.valid) {
        setError(validated.error);
        return;
      }

      setSubmitting(true);
      try {
        const updated = await updateReservation(
          editingReservation.id,
          validated.payload
        );
        onSaved(updated, "edit");
      } catch (err) {
        setError(
          isServiceError(err)
            ? err.userMessage
            : "Could not update the reservation. Please try again."
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const validated = validateManualReservationForm(formState);
    if (!validated.valid) {
      setError(validated.error);
      return;
    }

    setSubmitting(true);
    try {
      const created = await createReservation(validated.payload);
      onSaved(created, "create");
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Could not save the reservation. Please try again."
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
      aria-labelledby="reservation-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-neutral-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-emerald-700">
              {isEdit ? "Edit Guest Reservation" : "Confirmed Reservation"}
            </p>
            <h2
              id="reservation-modal-title"
              className="mt-1 text-lg font-semibold text-neutral-900"
            >
              {isEdit ? "Update Manual Reservation" : "Add Manual Reservation"}
            </h2>
            <p className="mt-1 text-xs text-neutral-500">
              {isEdit
                ? "Changes preserve existing details and keep the reservation Confirmed."
                : "Saved immediately as Confirmed and blocks the selected nights automatically."}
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
            <label htmlFor="res-property" className={labelClass}>
              Property <span className="text-rose-600">*</span>
            </label>
            <select
              id="res-property"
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

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="res-guest-name" className={labelClass}>
                Guest name <span className="text-rose-600">*</span>
              </label>
              <input
                id="res-guest-name"
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                disabled={submitting}
                placeholder="e.g. Aarav Mehta"
                className={inputClass}
                required
              />
            </div>

            <div>
              <label htmlFor="res-guest-phone" className={labelClass}>
                Guest phone
              </label>
              <input
                id="res-guest-phone"
                type="tel"
                value={guestPhone}
                onChange={(e) => setGuestPhone(e.target.value)}
                disabled={submitting}
                placeholder="+91 98765 43210"
                className={inputClass}
              />
            </div>

            <div>
              <label htmlFor="res-guest-email" className={labelClass}>
                Guest email (optional)
              </label>
              <input
                id="res-guest-email"
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                disabled={submitting}
                placeholder="guest@example.com"
                className={inputClass}
              />
            </div>
          </div>

          <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="res-check-in" className={labelClass}>
                  Check-in date <span className="text-rose-600">*</span>
                </label>
                <input
                  id="res-check-in"
                  type="date"
                  value={checkInDate}
                  onChange={(e) => {
                    const nextIn = e.target.value;
                    setCheckInDate(nextIn);
                    if (nextIn && (!checkOutDate || checkOutDate <= nextIn)) {
                      setCheckOutDate(addDaysToYYYYMMDD(nextIn, 1));
                    }
                  }}
                  disabled={submitting}
                  className={inputClass}
                  required
                />
              </div>

              <div>
                <label htmlFor="res-check-out" className={labelClass}>
                  Check-out date <span className="text-rose-600">*</span>
                </label>
                <input
                  id="res-check-out"
                  type="date"
                  value={checkOutDate}
                  min={
                    checkInDate ? addDaysToYYYYMMDD(checkInDate, 1) : undefined
                  }
                  onChange={(e) => setCheckOutDate(e.target.value)}
                  disabled={submitting}
                  className={inputClass}
                  required
                />
              </div>
            </div>

            <p className="mt-2 text-xs text-neutral-600">
              Timezone: <strong>Asia/Kolkata</strong> (2:00 PM check-in / 11:00
              AM check-out).{" "}
              {nights > 0 && (
                <span>
                  Blocks <strong>{nights}</strong> night
                  {nights === 1 ? "" : "s"} ({formatShortDisplayDate(checkInDate)}{" "}
                  – {formatShortDisplayDate(checkOutDate)}; checkout morning
                  remains free).
                </span>
              )}
            </p>
          </div>

          <div>
            <label htmlFor="res-reason" className={labelClass}>
              Booking source / reason
            </label>
            <select
              id="res-reason"
              value={reasonPreset}
              onChange={(e) => setReasonPreset(e.target.value)}
              disabled={submitting}
              className={inputClass}
            >
              {MANUAL_RESERVATION_REASONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>

            {reasonPreset === "Custom" && (
              <input
                type="text"
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                disabled={submitting}
                placeholder="Describe booking source or reason"
                className={`${inputClass} mt-2`}
              />
            )}
          </div>

          <div>
            <label htmlFor="res-notes" className={labelClass}>
              Internal admin notes (private)
            </label>
            <textarea
              id="res-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              disabled={submitting}
              placeholder="Private operational notes (never visible to public visitors)"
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
              {submitting
                ? isEdit
                  ? "Saving changes…"
                  : "Creating reservation…"
                : isEdit
                ? "Save Changes"
                : "Save Confirmed Reservation"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
