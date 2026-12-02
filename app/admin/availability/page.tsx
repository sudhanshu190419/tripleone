"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { getAdminProperties } from "@/lib/services/properties";
import { getAdminBlockedDates } from "@/lib/services/availability";
import { getAdminReservations } from "@/lib/services/reservations";
import { isServiceError } from "@/lib/services/errors";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import {
  type AvailabilityListFilters,
  type UnifiedAvailabilityItem,
  buildUnifiedAvailabilityItems,
  computeAvailabilitySummary,
  filterAvailabilityItems,
  formatShortDisplayDate,
} from "@/lib/utils/admin-availability";
import {
  EmptyState,
  InlineAlert,
  PageHeader,
  Panel,
  StatusBadge,
  dangerButton,
  primaryButton,
  secondaryButton,
} from "@/components/admin/ui";
import AvailabilityCalendar from "@/components/admin/availability/AvailabilityCalendar";
import ReservationFormModal from "@/components/admin/availability/ReservationFormModal";
import BlockDatesModal from "@/components/admin/availability/BlockDatesModal";
import AvailabilityDetailModal from "@/components/admin/availability/AvailabilityDetailModal";
import type {
  Property,
  PropertyReservation,
  UnavailableDate,
} from "@/lib/types/domain";

const LIST_PAGE_SIZE = 15;

const inputClass =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm text-neutral-900 focus:border-neutral-500 focus:outline-none";

async function fetchAllAdminProperties(): Promise<Property[]> {
  const first = await getAdminProperties({ page: 1, pageSize: 100 });
  const items = [...first.items];
  for (let p = 2; p <= first.totalPages; p += 1) {
    const next = await getAdminProperties({ page: p, pageSize: 100 });
    items.push(...next.items);
  }
  return items;
}

async function fetchAllAdminReservations(): Promise<PropertyReservation[]> {
  const first = await getAdminReservations({ page: 1, pageSize: 100 });
  const items = [...first.items];
  for (let p = 2; p <= first.totalPages; p += 1) {
    const next = await getAdminReservations({ page: p, pageSize: 100 });
    items.push(...next.items);
  }
  return items;
}

function AvailabilityManagementContent() {
  const searchParams = useSearchParams();
  const initialPropertyParam = searchParams.get("propertyId") ?? "all";

  const [properties, setProperties] = useState<Property[]>([]);
  const [reservations, setReservations] = useState<PropertyReservation[]>([]);
  const [legacyDates, setLegacyDates] = useState<UnavailableDate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [filters, setFilters] = useState<AvailabilityListFilters>({
    propertyId: initialPropertyParam || "all",
    type: "all",
    visibility: "active",
    fromDate: "",
    toDate: "",
    search: "",
  });
  const [listPage, setListPage] = useState(1);
  const [viewMode, setViewMode] = useState<"both" | "calendar" | "list">(
    "both"
  );
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // Modals state
  const [reservationModalOpen, setReservationModalOpen] = useState(false);
  const [editingReservation, setEditingReservation] =
    useState<PropertyReservation | null>(null);
  const [quickStartDate, setQuickStartDate] = useState("");
  const [blockModalOpen, setBlockModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] =
    useState<UnifiedAvailabilityItem | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [allProps, allRes, allLegacy] = await Promise.all([
        fetchAllAdminProperties(),
        fetchAllAdminReservations(),
        getAdminBlockedDates(),
      ]);
      setProperties(allProps);
      setReservations(allRes);
      setLegacyDates(allLegacy);
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to load availability and reservation data."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const today = getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE);

  const unifiedItems = useMemo(
    () =>
      buildUnifiedAvailabilityItems(
        properties,
        reservations,
        legacyDates,
        today
      ),
    [legacyDates, properties, reservations, today]
  );

  const summary = useMemo(
    () => computeAvailabilitySummary(properties, unifiedItems, today),
    [properties, today, unifiedItems]
  );

  // Calendar respects property/type/search filters while showing active & past stays (never cancelled)
  const calendarItems = useMemo(
    () =>
      filterAvailabilityItems(unifiedItems, {
        ...filters,
        visibility: "all",
      }).filter((item) => !item.isCancelled),
    [filters, unifiedItems]
  );

  const filteredListItems = useMemo(
    () => filterAvailabilityItems(unifiedItems, filters),
    [filters, unifiedItems]
  );

  const totalListPages = Math.max(
    1,
    Math.ceil(filteredListItems.length / LIST_PAGE_SIZE)
  );
  const safeListPage = Math.min(listPage, totalListPages);
  const pagedListItems = useMemo(() => {
    const start = (safeListPage - 1) * LIST_PAGE_SIZE;
    return filteredListItems.slice(start, start + LIST_PAGE_SIZE);
  }, [filteredListItems, safeListPage]);

  const updateFilter = <K extends keyof AvailabilityListFilters>(
    key: K,
    value: AvailabilityListFilters[K]
  ) => {
    setListPage(1);
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const resetFilters = () => {
    setListPage(1);
    setFilters({
      propertyId: "all",
      type: "all",
      visibility: "active",
      fromDate: "",
      toDate: "",
      search: "",
    });
  };

  const openCreateReservation = (startDate: string = "") => {
    setEditingReservation(null);
    setQuickStartDate(startDate);
    setReservationModalOpen(true);
  };

  const openBlockDates = (startDate: string = "") => {
    setQuickStartDate(startDate);
    setBlockModalOpen(true);
  };

  const handleReservationSaved = (
    saved: PropertyReservation,
    mode: "create" | "edit"
  ) => {
    setReservations((prev) => {
      if (mode === "edit") {
        return prev.map((r) => (r.id === saved.id ? saved : r));
      }
      return [...prev, saved];
    });
    setReservationModalOpen(false);
    setEditingReservation(null);
    setSelectedItem(null);
    setNotice(
      mode === "create"
        ? `Confirmed reservation created for ${
            saved.guestName || "guest"
          }. Dates are now blocked automatically.`
        : `Reservation updated for ${saved.guestName || "guest"}.`
    );
  };

  const handleBlockCreated = (created: PropertyReservation) => {
    setReservations((prev) => [...prev, created]);
    setBlockModalOpen(false);
    setNotice(
      `Dates blocked (${created.reason || "Administrative block"}). Visitors cannot book this period.`
    );
  };

  const handleReservationCancelled = (updated: PropertyReservation) => {
    setReservations((prev) =>
      prev.map((r) => (r.id === updated.id ? updated : r))
    );
    setSelectedItem(null);
    setNotice(
      updated.source === "admin_block"
        ? "Administrative block removed and dates released."
        : `Reservation for ${
            updated.guestName || "guest"
          } has been cancelled and its dates released.`
    );
  };

  const handleLegacyUpdated = (updated: UnavailableDate) => {
    setLegacyDates((prev) =>
      prev.map((d) => (d.id === updated.id ? updated : d))
    );
    setSelectedItem(null);
    setNotice("Legacy blocked-date record updated.");
  };

  const handleLegacyDeleted = (recordId: string) => {
    setLegacyDates((prev) => prev.filter((d) => d.id !== recordId));
    setSelectedItem(null);
    setNotice("Legacy blocked-date record removed and date released.");
  };

  const activePropertyParam =
    filters.propertyId !== "all" ? filters.propertyId : "";

  return (
    <div>
      <PageHeader
        title="Availability & Reservations"
        description="Manage confirmed guest reservations, administrative date blocks, and legacy day blocks across all properties."
        actions={
          <>
            <button
              type="button"
              onClick={() => openBlockDates("")}
              disabled={properties.length === 0}
              className={secondaryButton}
            >
              Block Dates
            </button>
            <button
              type="button"
              onClick={() => openCreateReservation("")}
              disabled={properties.length === 0}
              className={primaryButton}
            >
              + Add Manual Reservation
            </button>
          </>
        }
      />

      {error && (
        <div className="mb-4">
          <InlineAlert tone="error">
            {error}{" "}
            <button
              type="button"
              onClick={() => void loadAll()}
              className="font-semibold underline"
            >
              Retry
            </button>
          </InlineAlert>
        </div>
      )}

      {notice && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <div className="flex-1">
            <InlineAlert tone="success">{notice}</InlineAlert>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs text-neutral-500 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Summary metrics */}
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Upcoming Confirmed Reservations
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-neutral-900">
            {loading ? "—" : summary.upcomingConfirmedReservations}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Active & upcoming guest stays (excludes cancelled)
          </p>
        </Panel>

        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Active Date Blocks
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-neutral-900">
            {loading ? "—" : summary.activeDateBlocks}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Maintenance / owner blocks ({summary.legacyBlockedDatesCount} legacy
            day block{summary.legacyBlockedDatesCount === 1 ? "" : "s"})
          </p>
        </Panel>

        <Panel className="p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
            Currently Unavailable Properties
          </p>
          <p className="mt-2 text-2xl font-semibold tabular-nums text-neutral-900">
            {loading ? "—" : summary.currentlyUnavailableProperties}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            Global unavailable toggle or occupied today
          </p>
        </Panel>
      </div>

      {/* Filters & View Switch */}
      <Panel className="mb-6 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label
              htmlFor="avail-search"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              Search property or guest
            </label>
            <input
              id="avail-search"
              type="search"
              value={filters.search}
              onChange={(e) => updateFilter("search", e.target.value)}
              placeholder="Property name, guest name, phone, reason…"
              className={inputClass}
            />
          </div>

          <div>
            <label
              htmlFor="avail-property"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              Property
            </label>
            <select
              id="avail-property"
              value={filters.propertyId}
              onChange={(e) => updateFilter("propertyId", e.target.value)}
              className={inputClass}
            >
              <option value="all">All properties ({properties.length})</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="avail-type"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              Entry type
            </label>
            <select
              id="avail-type"
              value={filters.type}
              onChange={(e) =>
                updateFilter(
                  "type",
                  e.target.value as AvailabilityListFilters["type"]
                )
              }
              className={inputClass}
            >
              <option value="all">All types</option>
              <option value="reservation">Guest Reservations</option>
              <option value="admin_block">Admin Date Blocks</option>
              <option value="legacy_block">Legacy Day Blocks</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="avail-visibility"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              Status view
            </label>
            <select
              id="avail-visibility"
              value={filters.visibility}
              onChange={(e) =>
                updateFilter(
                  "visibility",
                  e.target.value as AvailabilityListFilters["visibility"]
                )
              }
              className={inputClass}
            >
              <option value="active">Active & Upcoming</option>
              <option value="cancelled">Cancelled History</option>
              <option value="past">Completed / Past</option>
              <option value="all">All Records</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="avail-view-mode"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              Display
            </label>
            <select
              id="avail-view-mode"
              value={viewMode}
              onChange={(e) =>
                setViewMode(e.target.value as "both" | "calendar" | "list")
              }
              className={inputClass}
            >
              <option value="both">Calendar & List</option>
              <option value="calendar">Calendar Only</option>
              <option value="list">List Only</option>
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-neutral-100 pt-3">
          <div className="w-44">
            <label
              htmlFor="avail-from"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              From date
            </label>
            <input
              id="avail-from"
              type="date"
              value={filters.fromDate}
              onChange={(e) => updateFilter("fromDate", e.target.value)}
              className={inputClass}
            />
          </div>

          <div className="w-44">
            <label
              htmlFor="avail-to"
              className="mb-1 block text-xs font-medium text-neutral-600"
            >
              To date
            </label>
            <input
              id="avail-to"
              type="date"
              value={filters.toDate}
              onChange={(e) => updateFilter("toDate", e.target.value)}
              className={inputClass}
            />
          </div>

          {(filters.propertyId !== "all" ||
            filters.type !== "all" ||
            filters.visibility !== "active" ||
            filters.fromDate ||
            filters.toDate ||
            filters.search) && (
            <button
              type="button"
              onClick={resetFilters}
              className={secondaryButton}
            >
              Reset filters
            </button>
          )}
        </div>
      </Panel>

      {loading ? (
        <Panel className="p-6">
          <div className="space-y-3">
            <div className="h-5 w-48 animate-pulse rounded bg-neutral-200" />
            <div className="h-24 animate-pulse rounded bg-neutral-100" />
          </div>
        </Panel>
      ) : properties.length === 0 ? (
        <EmptyState
          title="No properties created yet"
          description="Create your first property before adding manual reservations or blocking dates."
          action={
            <Link href="/admin/add-property" className={primaryButton}>
              Add property
            </Link>
          }
        />
      ) : (
        <div className="space-y-6">
          {(viewMode === "both" || viewMode === "calendar") && (
            <AvailabilityCalendar
              monthDate={calendarMonth}
              items={calendarItems}
              onMonthChange={setCalendarMonth}
              onSelectItem={setSelectedItem}
              onQuickCreateReservation={(date) => openCreateReservation(date)}
              onQuickBlockDates={(date) => openBlockDates(date)}
            />
          )}

          {(viewMode === "both" || viewMode === "list") && (
            <section aria-labelledby="availability-list-heading">
              <div className="mb-2 flex items-center justify-between">
                <h2
                  id="availability-list-heading"
                  className="text-sm font-semibold text-neutral-900"
                >
                  Reservations & Date Blocks ({filteredListItems.length})
                </h2>
              </div>

              {pagedListItems.length === 0 ? (
                <EmptyState
                  title="No matching reservations or blocks"
                  description="Adjust your filters or add a new confirmed reservation or date block."
                  action={
                    <button
                      type="button"
                      onClick={() => openCreateReservation("")}
                      className={primaryButton}
                    >
                      + Add Manual Reservation
                    </button>
                  }
                />
              ) : (
                <Panel>
                  <ul className="divide-y divide-neutral-100">
                    {pagedListItems.map((item) => (
                      <li
                        key={`${item.kind}-${item.id}`}
                        className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.kind === "reservation" && (
                              <StatusBadge
                                tone={
                                  item.isCancelled ? "negative" : "positive"
                                }
                              >
                                {item.isCancelled
                                  ? "Cancelled Reservation"
                                  : "Confirmed Reservation"}
                              </StatusBadge>
                            )}
                            {item.kind === "admin_block" && (
                              <StatusBadge
                                tone={item.isCancelled ? "neutral" : "warning"}
                              >
                                {item.isCancelled
                                  ? "Removed Block"
                                  : "Admin Date Block"}
                              </StatusBadge>
                            )}
                            {item.kind === "legacy_block" && (
                              <StatusBadge tone="neutral">
                                Legacy Day Block
                              </StatusBadge>
                            )}
                            <span className="text-sm font-semibold text-neutral-900">
                              {item.propertyTitle}
                            </span>
                            {item.propertyLocation && (
                              <span className="text-xs text-neutral-500">
                                · {item.propertyLocation}
                              </span>
                            )}
                          </div>

                          {item.kind === "reservation" && (
                            <div className="mt-1.5 space-y-0.5 text-xs text-neutral-600">
                              <p>
                                <strong className="text-neutral-900">
                                  {item.reservation.guestName || "Guest"}
                                </strong>
                                {item.reservation.guestPhone
                                  ? ` · ${item.reservation.guestPhone}`
                                  : ""}
                                {" · "}
                                {formatShortDisplayDate(item.checkInDate)} →{" "}
                                {formatShortDisplayDate(item.checkOutDate)} (
                                {item.nights} night
                                {item.nights === 1 ? "" : "s"})
                              </p>
                              <p className="text-neutral-500">
                                Status: {item.reservation.status} · Created{" "}
                                {new Date(
                                  item.reservation.createdAt
                                ).toLocaleDateString("en-IN", {
                                  day: "2-digit",
                                  month: "short",
                                  year: "numeric",
                                })}
                                {item.reservation.reason
                                  ? ` · ${item.reservation.reason}`
                                  : ""}
                              </p>
                            </div>
                          )}

                          {item.kind === "admin_block" && (
                            <div className="mt-1.5 space-y-0.5 text-xs text-neutral-600">
                              <p>
                                <strong className="text-neutral-900">
                                  {item.reservation.reason ||
                                    "Administrative Block"}
                                </strong>{" "}
                                · Administrative Block ·{" "}
                                {formatShortDisplayDate(item.checkInDate)} →{" "}
                                {formatShortDisplayDate(item.checkOutDate)} (
                                {item.nights} night
                                {item.nights === 1 ? "" : "s"})
                              </p>
                              {item.reservation.notes && (
                                <p className="truncate text-neutral-500">
                                  Notes: {item.reservation.notes}
                                </p>
                              )}
                            </div>
                          )}

                          {item.kind === "legacy_block" && (
                            <div className="mt-1.5 space-y-0.5 text-xs text-neutral-600">
                              <p>
                                <strong className="text-neutral-900">
                                  {item.legacyRecord.guestName ||
                                    item.legacyRecord.reason}
                                </strong>
                                {item.legacyRecord.guestPhone
                                  ? ` · ${item.legacyRecord.guestPhone}`
                                  : ""}
                                {" · "}
                                {formatShortDisplayDate(item.checkInDate)} (1
                                legacy day) · {item.legacyRecord.reason} ·{" "}
                                {item.legacyRecord.status}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedItem(item)}
                            className={secondaryButton}
                          >
                            View
                          </button>

                          {item.kind === "reservation" && !item.isCancelled && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingReservation(item.reservation);
                                  setReservationModalOpen(true);
                                }}
                                className={secondaryButton}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setSelectedItem(item)}
                                className={dangerButton}
                              >
                                Cancel Reservation
                              </button>
                            </>
                          )}

                          {item.kind === "admin_block" && !item.isCancelled && (
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className={dangerButton}
                            >
                              Remove Block
                            </button>
                          )}

                          {item.kind === "legacy_block" && (
                            <button
                              type="button"
                              onClick={() => setSelectedItem(item)}
                              className={dangerButton}
                            >
                              Remove Legacy Block
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}

              {totalListPages > 1 && (
                <div className="mt-4 flex items-center justify-between">
                  <p className="text-xs text-neutral-500">
                    Page {safeListPage} of {totalListPages}
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={safeListPage <= 1}
                      onClick={() =>
                        setListPage((p) => Math.max(1, p - 1))
                      }
                      className={secondaryButton}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={safeListPage >= totalListPages}
                      onClick={() =>
                        setListPage((p) => Math.min(totalListPages, p + 1))
                      }
                      className={secondaryButton}
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <ReservationFormModal
        open={reservationModalOpen}
        properties={properties}
        editingReservation={editingReservation}
        defaultPropertyId={activePropertyParam}
        defaultCheckInDate={quickStartDate}
        onClose={() => {
          setReservationModalOpen(false);
          setEditingReservation(null);
        }}
        onSaved={handleReservationSaved}
      />

      <BlockDatesModal
        open={blockModalOpen}
        properties={properties}
        defaultPropertyId={activePropertyParam}
        defaultStartDate={quickStartDate}
        onClose={() => setBlockModalOpen(false)}
        onCreated={handleBlockCreated}
      />

      <AvailabilityDetailModal
        item={selectedItem}
        onClose={() => setSelectedItem(null)}
        onEditReservation={(reservation) => {
          setSelectedItem(null);
          setEditingReservation(reservation);
          setReservationModalOpen(true);
        }}
        onReservationCancelled={handleReservationCancelled}
        onLegacyUpdated={handleLegacyUpdated}
        onLegacyDeleted={handleLegacyDeleted}
      />
    </div>
  );
}

export default function AvailabilityPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-neutral-200 bg-white p-6 text-sm text-neutral-500">
          Loading availability…
        </div>
      }
    >
      <AvailabilityManagementContent />
    </Suspense>
  );
}
