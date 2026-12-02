"use client";

import { useEffect, useState } from "react";
import { cancelReservation } from "@/lib/services/reservations";
import {
  deleteBlockedDate,
  updateBlockedDate,
} from "@/lib/services/availability";
import { isServiceError } from "@/lib/services/errors";
import {
  formatShortDisplayDate,
  type UnifiedAvailabilityItem,
} from "@/lib/utils/admin-availability";
import {
  InlineAlert,
  StatusBadge,
  dangerButton,
  primaryButton,
  secondaryButton,
} from "@/components/admin/ui";
import type {
  BookingStatus,
  PropertyReservation,
  UnavailableDate,
} from "@/lib/types/domain";

interface AvailabilityDetailModalProps {
  item: UnifiedAvailabilityItem | null;
  onClose: () => void;
  onEditReservation: (reservation: PropertyReservation) => void;
  onReservationCancelled: (updated: PropertyReservation) => void;
  onLegacyUpdated: (updated: UnavailableDate) => void;
  onLegacyDeleted: (recordId: string) => void;
}

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none disabled:bg-neutral-50";

export default function AvailabilityDetailModal({
  item,
  onClose,
  onEditReservation,
  onReservationCancelled,
  onLegacyUpdated,
  onLegacyDeleted,
}: AvailabilityDetailModalProps) {
  const [confirmingAction, setConfirmingAction] = useState(false);
  const [editingLegacy, setEditingLegacy] = useState(false);
  const [legacyGuestName, setLegacyGuestName] = useState("");
  const [legacyGuestPhone, setLegacyGuestPhone] = useState("");
  const [legacyReason, setLegacyReason] = useState("");
  const [legacyStatus, setLegacyStatus] = useState<BookingStatus>("Confirmed");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setConfirmingAction(false);
    setEditingLegacy(false);
    setBusy(false);
    setError(null);
    if (item?.kind === "legacy_block") {
      setLegacyGuestName(item.legacyRecord.guestName);
      setLegacyGuestPhone(item.legacyRecord.guestPhone);
      setLegacyReason(item.legacyRecord.reason);
      setLegacyStatus(item.legacyRecord.status);
    }
  }, [item]);

  if (!item) return null;

  const handleConfirmCancelReservation = async () => {
    if (item.kind === "legacy_block" || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await cancelReservation(item.reservation.id);
      onReservationCancelled(updated);
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to cancel reservation. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteLegacy = async () => {
    if (item.kind !== "legacy_block" || busy) return;
    setBusy(true);
    setError(null);
    try {
      await deleteBlockedDate(item.legacyRecord.id);
      onLegacyDeleted(item.legacyRecord.id);
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to remove legacy blocked date."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveLegacyEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (item.kind !== "legacy_block" || busy) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await updateBlockedDate(item.legacyRecord.id, {
        guestName: legacyGuestName.trim(),
        guestPhone: legacyGuestPhone.trim(),
        reason: legacyReason.trim() || "Booked",
        status: legacyStatus,
      });
      setEditingLegacy(false);
      onLegacyUpdated(updated);
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to update legacy blocked date."
      );
    } finally {
      setBusy(false);
    }
  };

  const renderBadge = () => {
    if (item.kind === "reservation") {
      if (item.isCancelled) {
        return <StatusBadge tone="negative">Cancelled Reservation</StatusBadge>;
      }
      return <StatusBadge tone="positive">Confirmed Reservation</StatusBadge>;
    }
    if (item.kind === "admin_block") {
      if (item.isCancelled) {
        return <StatusBadge tone="neutral">Removed Block</StatusBadge>;
      }
      return <StatusBadge tone="warning">Admin Date Block</StatusBadge>;
    }
    return <StatusBadge tone="neutral">Legacy Day Block</StatusBadge>;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="detail-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-xl border border-neutral-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-200 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              {renderBadge()}
              {item.isPast && !item.isCancelled && (
                <StatusBadge tone="neutral">Completed Stay</StatusBadge>
              )}
            </div>
            <h2
              id="detail-modal-title"
              className="mt-2 text-lg font-semibold text-neutral-900"
            >
              {item.propertyTitle}
            </h2>
            <p className="text-xs text-neutral-500">{item.propertyLocation}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close modal"
            className="rounded-md border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 space-y-4 text-sm">
          {error && <InlineAlert tone="error">{error}</InlineAlert>}

          <dl className="grid grid-cols-2 gap-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs">
            <div>
              <dt className="font-medium text-neutral-500">
                {item.kind === "reservation" ? "Check-in" : "Start date"}
              </dt>
              <dd className="mt-0.5 font-semibold text-neutral-900">
                {formatShortDisplayDate(item.checkInDate)}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-500">
                {item.kind === "reservation"
                  ? "Check-out (exclusive)"
                  : item.kind === "admin_block"
                  ? "End date (exclusive)"
                  : "Scope"}
              </dt>
              <dd className="mt-0.5 font-semibold text-neutral-900">
                {item.kind === "legacy_block"
                  ? "Single full-day block"
                  : formatShortDisplayDate(item.checkOutDate)}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-500">Occupied nights</dt>
              <dd className="mt-0.5 font-semibold text-neutral-900">
                {item.nights} night{item.nights === 1 ? "" : "s"}
              </dd>
            </div>
            <div>
              <dt className="font-medium text-neutral-500">Created</dt>
              <dd className="mt-0.5 font-semibold text-neutral-900">
                {new Date(
                  item.kind === "legacy_block"
                    ? item.legacyRecord.createdAt
                    : item.reservation.createdAt
                ).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </dd>
            </div>
          </dl>

          {item.kind === "reservation" && (
            <div className="space-y-2 rounded-lg border border-neutral-200 p-3 text-xs">
              <p className="font-semibold uppercase tracking-wide text-neutral-500">
                Guest Information
              </p>
              <p className="text-sm font-semibold text-neutral-900">
                {item.reservation.guestName || "—"}
              </p>
              {item.reservation.guestPhone && (
                <p className="text-neutral-700">
                  Phone: {item.reservation.guestPhone}
                </p>
              )}
              {item.reservation.guestEmail && (
                <p className="text-neutral-700">
                  Email: {item.reservation.guestEmail}
                </p>
              )}
              {item.reservation.reason && (
                <p className="text-neutral-600">
                  Reason: {item.reservation.reason}
                </p>
              )}
              {item.reservation.notes && (
                <div className="mt-2 rounded bg-neutral-50 p-2 text-neutral-700">
                  <span className="font-semibold">Internal notes: </span>
                  {item.reservation.notes}
                </div>
              )}
            </div>
          )}

          {item.kind === "admin_block" && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50/40 p-3 text-xs">
              <p className="font-semibold uppercase tracking-wide text-amber-800">
                Block Details
              </p>
              <p className="text-sm font-semibold text-neutral-900">
                {item.reservation.reason || "Administrative Block"}
              </p>
              {item.reservation.notes && (
                <p className="text-neutral-700">
                  Internal notes: {item.reservation.notes}
                </p>
              )}
            </div>
          )}

          {item.kind === "legacy_block" && !editingLegacy && (
            <div className="space-y-2 rounded-lg border border-neutral-200 p-3 text-xs">
              <p className="font-semibold uppercase tracking-wide text-neutral-500">
                Legacy Individual-Day Record
              </p>
              <p className="text-sm font-semibold text-neutral-900">
                {item.legacyRecord.guestName || "No guest name recorded"}
              </p>
              {item.legacyRecord.guestPhone && (
                <p className="text-neutral-700">
                  Phone: {item.legacyRecord.guestPhone}
                </p>
              )}
              <p className="text-neutral-600">
                Reason: {item.legacyRecord.reason} · Legacy status:{" "}
                {item.legacyRecord.status}
              </p>
            </div>
          )}

          {item.kind === "legacy_block" && editingLegacy && (
            <form
              onSubmit={handleSaveLegacyEdit}
              className="space-y-3 rounded-lg border border-neutral-200 bg-neutral-50 p-3 text-xs"
            >
              <p className="font-semibold text-neutral-900">
                Edit Legacy Blocked-Date Metadata
              </p>
              <input
                type="text"
                value={legacyGuestName}
                onChange={(e) => setLegacyGuestName(e.target.value)}
                placeholder="Guest name"
                className={inputClass}
              />
              <input
                type="tel"
                value={legacyGuestPhone}
                onChange={(e) => setLegacyGuestPhone(e.target.value)}
                placeholder="Guest phone"
                className={inputClass}
              />
              <input
                type="text"
                value={legacyReason}
                onChange={(e) => setLegacyReason(e.target.value)}
                placeholder="Reason"
                className={inputClass}
              />
              <select
                value={legacyStatus}
                onChange={(e) =>
                  setLegacyStatus(e.target.value as BookingStatus)
                }
                className={inputClass}
              >
                <option value="Confirmed">Confirmed</option>
                <option value="Pending">Pending</option>
                <option value="Checked-in">Checked-in</option>
              </select>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLegacy(false)}
                  disabled={busy}
                  className={secondaryButton}
                >
                  Cancel
                </button>
                <button type="submit" disabled={busy} className={primaryButton}>
                  {busy ? "Saving…" : "Update Legacy Record"}
                </button>
              </div>
            </form>
          )}

          {/* Confirmation dialog views */}
          {confirmingAction && item.kind === "reservation" && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <p className="text-sm font-semibold">Confirm Cancellation</p>
              <p className="mt-1">
                <strong>Property:</strong> {item.propertyTitle}
              </p>
              <p>
                <strong>Guest:</strong>{" "}
                {item.reservation.guestName || "Guest"}
              </p>
              <p>
                <strong>Dates:</strong>{" "}
                {formatShortDisplayDate(item.checkInDate)} –{" "}
                {formatShortDisplayDate(item.checkOutDate)} ({item.nights}{" "}
                night{item.nights === 1 ? "" : "s"})
              </p>
              <p className="mt-2">
                Cancelling will release the blocked dates immediately (subject
                to any other active reservations or legacy blocks) while
                preserving historical guest and reservation records.
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingAction(false)}
                  disabled={busy}
                  className={secondaryButton}
                >
                  Keep Reservation
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCancelReservation()}
                  disabled={busy}
                  className="inline-flex items-center justify-center rounded-md bg-rose-700 px-3 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {busy ? "Cancelling…" : "Confirm Cancellation"}
                </button>
              </div>
            </div>
          )}

          {confirmingAction && item.kind === "admin_block" && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <p className="text-sm font-semibold">Confirm Block Removal</p>
              <p className="mt-1">
                <strong>Property:</strong> {item.propertyTitle}
              </p>
              <p>
                <strong>Reason:</strong>{" "}
                {item.reservation.reason || "Administrative Block"}
              </p>
              <p>
                <strong>Dates:</strong>{" "}
                {formatShortDisplayDate(item.checkInDate)} –{" "}
                {formatShortDisplayDate(item.checkOutDate)}
              </p>
              <p className="mt-2">
                Removing this block will release its blocked dates without
                affecting unrelated reservations or legacy blocks.
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingAction(false)}
                  disabled={busy}
                  className={secondaryButton}
                >
                  Keep Block
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmCancelReservation()}
                  disabled={busy}
                  className="inline-flex items-center justify-center rounded-md bg-rose-700 px-3 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {busy ? "Removing…" : "Confirm Remove Block"}
                </button>
              </div>
            </div>
          )}

          {confirmingAction && item.kind === "legacy_block" && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-900">
              <p className="text-sm font-semibold">
                Confirm Legacy Block Removal
              </p>
              <p className="mt-1">
                <strong>Property:</strong> {item.propertyTitle}
              </p>
              <p>
                <strong>Date:</strong>{" "}
                {formatShortDisplayDate(item.checkInDate)}
              </p>
              <p>
                <strong>Guest info:</strong>{" "}
                {item.legacyRecord.guestName || "None"}
                {item.legacyRecord.guestPhone
                  ? ` (${item.legacyRecord.guestPhone})`
                  : ""}
              </p>
              <p className="mt-2">
                Removing this legacy individual-day block will permanently delete
                the blocked-date record and its associated guest information.
              </p>
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmingAction(false)}
                  disabled={busy}
                  className={secondaryButton}
                >
                  Keep Record
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDeleteLegacy()}
                  disabled={busy}
                  className="inline-flex items-center justify-center rounded-md bg-rose-700 px-3 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
                >
                  {busy ? "Removing…" : "Delete Legacy Block"}
                </button>
              </div>
            </div>
          )}

          {/* Action footer */}
          {!confirmingAction && !editingLegacy && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 pt-4">
              <div>
                {item.kind === "reservation" && !item.isCancelled && (
                  <button
                    type="button"
                    onClick={() => setConfirmingAction(true)}
                    disabled={busy}
                    className={dangerButton}
                  >
                    Cancel Reservation
                  </button>
                )}
                {item.kind === "admin_block" && !item.isCancelled && (
                  <button
                    type="button"
                    onClick={() => setConfirmingAction(true)}
                    disabled={busy}
                    className={dangerButton}
                  >
                    Remove Block
                  </button>
                )}
                {item.kind === "legacy_block" && (
                  <button
                    type="button"
                    onClick={() => setConfirmingAction(true)}
                    disabled={busy}
                    className={dangerButton}
                  >
                    Remove Legacy Block
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {item.kind === "reservation" && !item.isCancelled && (
                  <button
                    type="button"
                    onClick={() => onEditReservation(item.reservation)}
                    disabled={busy}
                    className={primaryButton}
                  >
                    Edit Reservation
                  </button>
                )}
                {item.kind === "legacy_block" && (
                  <button
                    type="button"
                    onClick={() => setEditingLegacy(true)}
                    disabled={busy}
                    className={secondaryButton}
                  >
                    Edit Legacy Details
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  disabled={busy}
                  className={secondaryButton}
                >
                  Close
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
