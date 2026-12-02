"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ChevronRight, MapPin, Sparkles } from "lucide-react";
import HavenPropertyCard from "@/components/haven/HavenPropertyCard";
import PropertyCardSkeleton from "@/components/skeletons/PropertyCardSkeleton";
import { useReveal } from "@/components/animations/useReveal";
import { getProperties } from "@/lib/services/properties";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import type {
  PaginatedResult,
  Property,
  StayCategory,
  StayCategoryLocationOption,
  StayCategoryWithCounts,
} from "@/lib/types/domain";
import "./StayCategoryPage.css";

const BUDGET_OPTIONS = [
  "Under ₹2,000",
  "₹2,000–₹5,000",
  "₹5,000–₹10,000",
  "₹10,000+",
] as const;

const SORT_OPTIONS = [
  { value: "", label: "Recommended (Newest)" },
  { value: "Top rated", label: "Top rated" },
  { value: "Price: low to high", label: "Price: low to high" },
  { value: "Price: high to low", label: "Price: high to low" },
] as const;

const PAGE_SIZE = 12;

export interface StayCategoryQueryState {
  location: string | null;
  sort: string | null;
  budget: string | null;
  date: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  page: number;
}

interface StayCategoryClientProps {
  category: StayCategory;
  locations: StayCategoryLocationOption[];
  otherCategories: StayCategoryWithCounts[];
  initialResult: PaginatedResult<Property>;
  totalCategoryPropertyCount: number;
  initialQuery: StayCategoryQueryState;
}

function parsePageParam(raw: string | null): number {
  const num = Number(raw);
  return Number.isFinite(num) && num >= 1 ? Math.floor(num) : 1;
}

function normalizeTextParam(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function findMatchingLocation(
  locations: StayCategoryLocationOption[],
  locationName: string | null
): StayCategoryLocationOption | null {
  if (!locationName) return null;
  const target = locationName.trim().toLowerCase();
  return (
    locations.find(
      (loc) => loc.locationName.trim().toLowerCase() === target
    ) ?? null
  );
}

function serializeQueryState(q: StayCategoryQueryState): string {
  const params = new URLSearchParams();
  if (q.location) params.set("location", q.location);
  if (q.sort) params.set("sort", q.sort);
  if (q.budget) params.set("budget", q.budget);
  if (q.checkIn && q.checkOut) {
    params.set("checkIn", q.checkIn);
    params.set("checkOut", q.checkOut);
  } else if (q.date) {
    params.set("date", q.date);
  }
  if (q.page > 1 || params.toString().length > 0) {
    if (q.page > 1) params.set("page", String(q.page));
  }
  return params.toString();
}

export default function StayCategoryClient({
  category,
  locations,
  otherCategories,
  initialResult,
  totalCategoryPropertyCount,
  initialQuery,
}: StayCategoryClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [queryState, setQueryState] =
    useState<StayCategoryQueryState>(initialQuery);
  const [result, setResult] =
    useState<PaginatedResult<Property>>(initialResult);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const requestSeqRef = useRef(0);
  const lastFetchedKeyRef = useRef<string>(serializeQueryState(initialQuery));
  const todayStr = useMemo(
    () => getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE),
    []
  );

  const revealRef = useReveal<HTMLDivElement>({
    deps: [category.id],
  });

  const executeQuery = useCallback(
    async (next: StayCategoryQueryState) => {
      const seq = ++requestSeqRef.current;
      const stateKey = serializeQueryState(next);
      lastFetchedKeyRef.current = stateKey;
      setLoading(true);
      setFetchError(null);

      const matchedLocation = findMatchingLocation(locations, next.location);

      if (next.location && !matchedLocation) {
        if (seq === requestSeqRef.current) {
          setResult({
            items: [],
            total: 0,
            page: next.page,
            pageSize: PAGE_SIZE,
            totalPages: 0,
          });
          setLoading(false);
        }
        return;
      }

      try {
        const nextResult = await getProperties({
          stayCategorySlug: category.slug,
          locationId: matchedLocation?.locationId ?? null,
          sort: next.sort,
          budget: next.budget,
          date: next.date,
          checkIn: next.checkIn,
          checkOut: next.checkOut,
          page: next.page,
          pageSize: PAGE_SIZE,
        });

        if (seq !== requestSeqRef.current) return;
        setResult(nextResult);
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        console.error("Failed to fetch stays for category:", err);
        setFetchError("Unable to load stays right now. Please try again.");
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [category.slug, locations]
  );

  // Synchronize with browser Back / Forward URL transitions cleanly
  useEffect(() => {
    const rawCheckIn = normalizeTextParam(searchParams.get("checkIn"));
    const rawCheckOut = normalizeTextParam(searchParams.get("checkOut"));
    const urlState: StayCategoryQueryState = {
      location: normalizeTextParam(searchParams.get("location")),
      sort: normalizeTextParam(searchParams.get("sort")),
      budget: normalizeTextParam(searchParams.get("budget")),
      date:
        rawCheckIn && rawCheckOut
          ? null
          : (normalizeTextParam(searchParams.get("date")) ?? rawCheckIn),
      checkIn: rawCheckIn && rawCheckOut ? rawCheckIn : null,
      checkOut: rawCheckIn && rawCheckOut ? rawCheckOut : null,
      page: parsePageParam(searchParams.get("page")),
    };

    const canonicalUrlKey = serializeQueryState(urlState);
    if (canonicalUrlKey === lastFetchedKeyRef.current) {
      return;
    }

    setQueryState(urlState);
    void executeQuery(urlState);
  }, [executeQuery, searchParams]);

  const applyFilterChange = (
    updater: (prev: StayCategoryQueryState) => StayCategoryQueryState
  ) => {
    const next = updater(queryState);
    setQueryState(next);

    const qs = serializeQueryState(next);
    const href = qs ? `${pathname}?${qs}` : pathname;
    router.push(href, { scroll: false });
    void executeQuery(next);
  };

  const activeLocationObj = findMatchingLocation(locations, queryState.location);
  const selectedLocationName =
    activeLocationObj?.locationName ?? queryState.location;

  const hasActiveFilters = Boolean(
    queryState.location ||
      queryState.sort ||
      queryState.budget ||
      queryState.date ||
      queryState.checkIn ||
      queryState.checkOut
  );

  const visiblePropertyCount =
    totalCategoryPropertyCount > 0 ? totalCategoryPropertyCount : result.total;

  return (
    <div ref={revealRef} className="stay-cat-page">
      {/* Category Header */}
      <header className="stay-cat-hero">
        <div
          className={`stay-cat-hero-inner ${
            category.coverImageUrl?.trim()
              ? ""
              : "stay-cat-hero-inner--no-cover"
          }`}
        >
          <div data-reveal="">
            <nav className="stay-cat-breadcrumb" aria-label="Breadcrumb">
              <Link href="/">Home</Link>
              <ChevronRight size={13} aria-hidden="true" />
              <span>Stay Categories</span>
              <ChevronRight size={13} aria-hidden="true" />
              <span className="font-semibold text-[#1f2922]">
                {category.name}
              </span>
            </nav>

            <h1 className="stay-cat-title">{category.name}</h1>

            {category.description?.trim() && (
              <p className="stay-cat-description">{category.description}</p>
            )}

            <div className="stay-cat-stats">
              <span className="stay-cat-stat-pill">
                <Sparkles size={13} aria-hidden="true" />
                {visiblePropertyCount}{" "}
                {visiblePropertyCount === 1 ? "Curated Stay" : "Curated Stays"}
              </span>
              {locations.length > 0 && (
                <span className="stay-cat-stat-pill">
                  <MapPin size={13} aria-hidden="true" />
                  {locations.length}{" "}
                  {locations.length === 1 ? "Destination" : "Destinations"}
                </span>
              )}
            </div>
          </div>

          {category.coverImageUrl?.trim() && (
            <div className="stay-cat-cover-frame" data-reveal="">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={category.coverImageUrl}
                alt={category.name}
                className="stay-cat-cover-img"
              />
            </div>
          )}
        </div>
      </header>

      {/* Dynamic Location Selector & Filters */}
      <section
        className="stay-cat-controls-band"
        aria-label="Destination and stay filters"
      >
        <div className="stay-cat-controls-inner">
          {/* Dynamic Locations for this Category */}
          <div
            className="stay-cat-location-row"
            role="group"
            aria-label="Filter by destination"
          >
            <button
              type="button"
              onClick={() =>
                applyFilterChange((prev) => ({
                  ...prev,
                  location: null,
                  page: 1,
                }))
              }
              aria-pressed={!selectedLocationName}
              className={`stay-cat-loc-pill ${
                !selectedLocationName ? "stay-cat-loc-pill--active" : ""
              }`}
            >
              <span>All Destinations</span>
              <span className="stay-cat-loc-count">{visiblePropertyCount}</span>
            </button>

            {locations.map((loc) => {
              const isSelected =
                selectedLocationName?.trim().toLowerCase() ===
                loc.locationName.trim().toLowerCase();

              return (
                <button
                  key={loc.locationId}
                  type="button"
                  onClick={() =>
                    applyFilterChange((prev) => ({
                      ...prev,
                      location: loc.locationName,
                      page: 1,
                    }))
                  }
                  aria-pressed={isSelected}
                  className={`stay-cat-loc-pill ${
                    isSelected ? "stay-cat-loc-pill--active" : ""
                  }`}
                >
                  <span>{loc.locationName}</span>
                  <span className="stay-cat-loc-count">{loc.propertyCount}</span>
                </button>
              );
            })}
          </div>

          {/* Supported Sorting, Budget & Check-in Date */}
          <div className="stay-cat-filters-row">
            <div className="stay-cat-filter-inputs">
              <select
                aria-label="Sort stays"
                value={queryState.sort ?? ""}
                onChange={(e) =>
                  applyFilterChange((prev) => ({
                    ...prev,
                    sort: e.target.value || null,
                    page: 1,
                  }))
                }
                className="stay-cat-select"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                aria-label="Filter by budget"
                value={queryState.budget ?? ""}
                onChange={(e) =>
                  applyFilterChange((prev) => ({
                    ...prev,
                    budget: e.target.value || null,
                    page: 1,
                  }))
                }
                className="stay-cat-select"
              >
                <option value="">All Budgets</option>
                {BUDGET_OPTIONS.map((budget) => (
                  <option key={budget} value={budget}>
                    {budget}
                  </option>
                ))}
              </select>

              <input
                type="date"
                aria-label="Check-in availability date"
                min={todayStr}
                value={queryState.date ?? queryState.checkIn ?? ""}
                onChange={(e) =>
                  applyFilterChange((prev) => ({
                    ...prev,
                    date: e.target.value || null,
                    checkIn: null,
                    checkOut: null,
                    page: 1,
                  }))
                }
                className="stay-cat-date"
              />

              {queryState.checkIn && queryState.checkOut && (
                <span className="inline-flex items-center rounded-full border border-[#d6cfc4] bg-white px-3 py-1.5 text-xs font-medium text-[#1f2922]">
                  {queryState.checkIn} → {queryState.checkOut}
                </span>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() =>
                    applyFilterChange(() => ({
                      location: null,
                      sort: null,
                      budget: null,
                      date: null,
                      checkIn: null,
                      checkOut: null,
                      page: 1,
                    }))
                  }
                  className="stay-cat-clear-btn"
                >
                  Clear filters
                </button>
              )}
            </div>

            <div className="stay-cat-results-meta" role="status">
              {loading
                ? "Updating stays..."
                : `Showing ${result.items.length} of ${result.total} ${
                    result.total === 1 ? "stay" : "stays"
                  }${selectedLocationName ? ` in ${selectedLocationName}` : ""}`}
            </div>
          </div>
        </div>
      </section>

      {/* Main Property Results */}
      <main className="stay-cat-main">
        {fetchError && (
          <div
            role="alert"
            className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-700"
          >
            {fetchError}
          </div>
        )}

        {loading ? (
          <div className="stay-cat-grid" aria-busy="true">
            {Array.from({ length: 8 }).map((_, idx) => (
              <PropertyCardSkeleton key={idx} />
            ))}
          </div>
        ) : result.items.length === 0 ? (
          <div className="stay-cat-empty">
            <h2 className="stay-cat-empty-title">
              {result.total > 0 && result.page > 1
                ? `No stays on page ${result.page}.`
                : selectedLocationName
                ? `No stays found in ${selectedLocationName}.`
                : `No stays available in ${category.name} right now.`}
            </h2>
            <p className="stay-cat-empty-body">
              {result.total > 0 && result.page > 1
                ? `This selection has ${result.total} matching ${
                    result.total === 1 ? "stay" : "stays"
                  } across ${result.totalPages} page${
                    result.totalPages === 1 ? "" : "s"
                  }.`
                : selectedLocationName ||
                    queryState.budget ||
                    queryState.date ||
                    queryState.checkIn ||
                    queryState.checkOut
                ? "Try resetting your destination or date filters to view every property in this curated collection."
                : "Our team is curating new properties for this collection. Explore all TripleOne stays meanwhile."}
            </p>

            {result.total > 0 && result.page > 1 ? (
              <button
                type="button"
                onClick={() =>
                  applyFilterChange((prev) => ({
                    ...prev,
                    page: 1,
                  }))
                }
                className="stay-cat-empty-cta"
              >
                Go to Page 1
              </button>
            ) : selectedLocationName ||
              queryState.budget ||
              queryState.date ||
              queryState.checkIn ||
              queryState.checkOut ? (
              <button
                type="button"
                onClick={() =>
                  applyFilterChange(() => ({
                    location: null,
                    sort: null,
                    budget: null,
                    date: null,
                    checkIn: null,
                    checkOut: null,
                    page: 1,
                  }))
                }
                className="stay-cat-empty-cta"
              >
                Show All Destinations
              </button>
            ) : (
              <Link
                href="/search"
                className="stay-cat-empty-cta"
                style={{ textDecoration: "none" }}
              >
                Explore All Stays
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="stay-cat-grid">
              {result.items.map((property, index) => (
                <HavenPropertyCard
                  key={property.id}
                  property={property}
                  index={index}
                  searchDates={{
                    checkIn: queryState.checkIn,
                    checkOut: queryState.checkOut,
                    date: queryState.date,
                  }}
                />
              ))}
            </div>

            {result.totalPages > 1 && (
              <nav
                className="stay-cat-pagination"
                aria-label="Category pagination"
              >
                <button
                  type="button"
                  disabled={result.page <= 1}
                  onClick={() =>
                    applyFilterChange((prev) => ({
                      ...prev,
                      page: Math.max(1, prev.page - 1),
                    }))
                  }
                  className="stay-cat-page-btn"
                >
                  Previous
                </button>

                {Array.from({ length: result.totalPages }, (_, i) => i + 1).map(
                  (pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() =>
                        applyFilterChange((prev) => ({
                          ...prev,
                          page: pageNum,
                        }))
                      }
                      aria-current={pageNum === result.page ? "page" : undefined}
                      className={`stay-cat-page-btn ${
                        pageNum === result.page ? "stay-cat-page-btn--active" : ""
                      }`}
                    >
                      {pageNum}
                    </button>
                  )
                )}

                <button
                  type="button"
                  disabled={result.page >= result.totalPages}
                  onClick={() =>
                    applyFilterChange((prev) => ({
                      ...prev,
                      page: Math.min(result.totalPages, prev.page + 1),
                    }))
                  }
                  className="stay-cat-page-btn"
                >
                  Next
                </button>
              </nav>
            )}
          </>
        )}

        {/* Explore Other Active Stay Categories */}
        {otherCategories.length > 0 && (
          <section
            className="stay-cat-related"
            aria-labelledby="related-categories-heading"
          >
            <h2
              id="related-categories-heading"
              className="stay-cat-related-title"
            >
              Explore Other Stay Categories
            </h2>
            <div className="stay-cat-related-list">
              {otherCategories.map((other) => (
                <Link
                  key={other.id}
                  href={`/stays/${other.slug}`}
                  className="stay-cat-related-link"
                >
                  <span>{other.name}</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
