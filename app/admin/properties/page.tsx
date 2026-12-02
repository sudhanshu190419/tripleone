"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { deleteProperty, getAdminProperties } from "@/lib/services/properties";
import { isServiceError } from "@/lib/services/errors";
import type { Property } from "@/lib/types/domain";
import {
  ConfirmButton,
  EmptyState,
  InlineAlert,
  PageHeader,
  Panel,
  StatusBadge,
  primaryButton,
  secondaryButton,
} from "@/components/admin/ui";

type PublishFilter = "all" | "published" | "draft";
type AvailabilityFilter = "all" | "available" | "unavailable";

const PAGE_SIZE = 50;

const selectClass =
  "rounded-md border border-neutral-300 bg-white px-2.5 py-2 text-sm text-neutral-800 focus:border-neutral-500 focus:outline-none";

function formatPrice(price: number) {
  return `₹${price.toLocaleString("en-IN")}`;
}

export default function AdminPropertiesPage() {
  const searchParams = useSearchParams();

  const initialPublish = searchParams.get("publish");
  const initialAvailability = searchParams.get("availability");

  const [properties, setProperties] = useState<Property[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [publishFilter, setPublishFilter] = useState<PublishFilter>(
    initialPublish === "published" || initialPublish === "draft"
      ? initialPublish
      : "all"
  );
  const [availabilityFilter, setAvailabilityFilter] =
    useState<AvailabilityFilter>(
      initialAvailability === "available" || initialAvailability === "unavailable"
        ? initialAvailability
        : "all"
    );
  const [searchInput, setSearchInput] = useState(searchParams.get("q") ?? "");
  const [search, setSearch] = useState(searchParams.get("q") ?? "");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  // Debounce typing so every keystroke does not hit the list query.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchProperties = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);

    try {
      const result = await getAdminProperties({
        page,
        pageSize: PAGE_SIZE,
        isPublished:
          publishFilter === "all" ? null : publishFilter === "published",
        availability:
          availabilityFilter === "all"
            ? null
            : availabilityFilter === "available",
        search: search || null,
      });

      // Ignore responses from superseded requests (fast filter changes).
      if (requestId !== requestIdRef.current) return;

      setProperties(result.items);
      setTotal(result.total);
      setTotalPages(result.totalPages);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      console.error(err);
      setError(
        isServiceError(err) ? err.userMessage : "Failed to load properties."
      );
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [availabilityFilter, page, publishFilter, search]);

  useEffect(() => {
    void fetchProperties();
  }, [fetchProperties]);

  const handleDelete = async (id: string) => {
    setNotice(null);
    setError(null);

    try {
      const result = await deleteProperty(id);
      if (result.cleanupWarning) setNotice(result.cleanupWarning);
      await fetchProperties();
    } catch (err) {
      console.error(err);
      setError(
        isServiceError(err) ? err.userMessage : "Failed to delete property."
      );
    }
  };

  const hasFilters =
    publishFilter !== "all" ||
    availabilityFilter !== "all" ||
    searchInput.trim() !== "";

  const clearFilters = () => {
    setPublishFilter("all");
    setAvailabilityFilter("all");
    setSearchInput("");
  };

  const rangeStart = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(page * PAGE_SIZE, total);

  const activeFilterCount = useMemo(
    () =>
      [publishFilter !== "all", availabilityFilter !== "all", search !== ""].filter(
        Boolean
      ).length,
    [availabilityFilter, publishFilter, search]
  );

  return (
    <div>
      <PageHeader
        title="Properties"
        description={
          <>
            {total} propert{total === 1 ? "y" : "ies"}
            {activeFilterCount > 0 ? ` · ${activeFilterCount} filter applied` : ""}
            {activeFilterCount > 1 ? "s" : ""}
          </>
        }
        actions={
          <Link href="/admin/add-property" className={primaryButton}>
            Add property
          </Link>
        }
      />

      {/* Toolbar stays visible while rows reload */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <label htmlFor="property-search" className="sr-only">
            Search properties by title or location
          </label>
          <input
            id="property-search"
            type="search"
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search by title or location"
            className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm focus:border-neutral-500 focus:outline-none"
          />
        </div>

        <label htmlFor="publish-filter" className="sr-only">
          Filter by publishing status
        </label>
        <select
          id="publish-filter"
          value={publishFilter}
          onChange={(event) => {
            setPage(1);
            setPublishFilter(event.target.value as PublishFilter);
          }}
          className={selectClass}
        >
          <option value="all">Any status</option>
          <option value="published">Published</option>
          <option value="draft">Draft / hidden</option>
        </select>

        <label htmlFor="availability-filter" className="sr-only">
          Filter by booking availability
        </label>
        <select
          id="availability-filter"
          value={availabilityFilter}
          onChange={(event) => {
            setPage(1);
            setAvailabilityFilter(event.target.value as AvailabilityFilter);
          }}
          className={selectClass}
        >
          <option value="all">Any availability</option>
          <option value="available">Available</option>
          <option value="unavailable">Currently unavailable</option>
        </select>

        {hasFilters && (
          <button type="button" onClick={clearFilters} className={secondaryButton}>
            Clear
          </button>
        )}
      </div>

      {error && (
        <div className="mb-4">
          <InlineAlert>
            {error}{" "}
            <button
              type="button"
              onClick={() => void fetchProperties()}
              className="font-semibold underline"
            >
              Retry
            </button>
          </InlineAlert>
        </div>
      )}
      {notice && (
        <div className="mb-4">
          <InlineAlert tone="warning">{notice}</InlineAlert>
        </div>
      )}

      {loading && properties.length === 0 ? (
        <Panel>
          <ul className="divide-y divide-neutral-100">
            {Array.from({ length: 6 }).map((_, index) => (
              <li key={index} className="flex items-center gap-3 p-3">
                <div className="h-12 w-16 shrink-0 animate-pulse rounded bg-neutral-200" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-48 animate-pulse rounded bg-neutral-200" />
                  <div className="h-3 w-32 animate-pulse rounded bg-neutral-100" />
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ) : properties.length === 0 ? (
        <EmptyState
          title={hasFilters ? "No properties match these filters" : "No properties yet"}
          description={
            hasFilters
              ? "Try a different search term, or clear the filters."
              : "Add your first property to start taking bookings."
          }
          action={
            hasFilters ? (
              <button type="button" onClick={clearFilters} className={secondaryButton}>
                Clear filters
              </button>
            ) : (
              <Link href="/admin/add-property" className={primaryButton}>
                Add property
              </Link>
            )
          }
        />
      ) : (
        <Panel className={loading ? "opacity-60 transition-opacity" : ""}>
          <ul className="divide-y divide-neutral-100">
            {properties.map((property) => {
              const isPublished = property.isPublished ?? true;
              const image = property.images?.[0];

              return (
                <li
                  key={property.id}
                  className="flex flex-wrap items-center gap-3 px-3 py-3 sm:flex-nowrap"
                >
                  <div className="h-12 w-16 shrink-0 overflow-hidden rounded bg-neutral-100">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={image}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[10px] text-neutral-400">
                        No image
                      </div>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/admin/properties/${property.id}`}
                      className="block truncate text-sm font-medium text-neutral-900 hover:underline"
                    >
                      {property.title}
                    </Link>
                    <p className="truncate text-xs text-neutral-500">
                      {property.location} · {property.category} ·{" "}
                      {formatPrice(property.price)}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <StatusBadge tone={isPublished ? "positive" : "warning"}>
                      {isPublished ? "Published" : "Draft"}
                    </StatusBadge>
                    <StatusBadge tone={property.availability ? "neutral" : "negative"}>
                      {property.availability ? "Available" : "Unavailable"}
                    </StatusBadge>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <Link
                      href={`/admin/properties/${property.id}`}
                      className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
                    >
                      Edit
                    </Link>
                    <Link
                      href={`/property/${property.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:bg-neutral-50"
                    >
                      View
                    </Link>
                    <ConfirmButton
                      onConfirm={() => handleDelete(property.id)}
                      label="Delete"
                      confirmLabel="Confirm"
                      pendingLabel="Deleting…"
                      className="rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}

      {totalPages > 1 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-neutral-500">
            Showing {rangeStart}–{rangeEnd} of {total}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className={secondaryButton}
            >
              Previous
            </button>
            <span className="text-sm text-neutral-600">
              Page {page} of {totalPages}
            </span>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
              className={secondaryButton}
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
