"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { getDashboardStats } from "@/lib/services/properties";
import type { DashboardStats, Property } from "@/lib/types/domain";
import {
  EmptyState,
  InlineAlert,
  PageHeader,
  Panel,
  StatusBadge,
  primaryButton,
  secondaryButton,
} from "@/components/admin/ui";

const emptyStats: DashboardStats = {
  totalProperties: 0,
  publishedProperties: 0,
  draftProperties: 0,
  availableProperties: 0,
  bookedProperties: 0,
  recentProperties: [],
};

function formatPrice(price: number) {
  return `₹${price.toLocaleString("en-IN")}`;
}

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function StatTile({
  label,
  value,
  hint,
  href,
  loading,
}: {
  label: string;
  value: number;
  hint: string;
  href: string;
  loading: boolean;
}) {
  return (
    <Link
      href={href}
      className="group rounded-lg border border-neutral-200 bg-white p-4 transition-colors hover:border-neutral-400"
    >
      <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">
        {label}
      </p>
      <p className="mt-2 text-2xl font-semibold tabular-nums text-neutral-900">
        {loading ? (
          <span className="inline-block h-7 w-10 animate-pulse rounded bg-neutral-200 align-middle" />
        ) : (
          value
        )}
      </p>
      <p className="mt-1 text-xs text-neutral-500 group-hover:text-neutral-700">
        {hint} →
      </p>
    </Link>
  );
}

export default function AdminDashboardPage() {
  const [stats, setStats] = useState<DashboardStats>(emptyStats);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setStats(await getDashboardStats(5));
    } catch (err) {
      console.error(err);
      setError("Could not load dashboard statistics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const recent: Property[] = stats.recentProperties ?? [];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description="What is live right now, and what needs attention."
        actions={
          <>
            <Link href="/admin/properties" className={secondaryButton}>
              All properties
            </Link>
            <Link href="/admin/add-property" className={primaryButton}>
              Add property
            </Link>
          </>
        }
      />

      {error && (
        <div className="mb-4">
          <InlineAlert>
            {error}{" "}
            <button
              type="button"
              onClick={() => void loadStats()}
              className="font-semibold underline"
            >
              Retry
            </button>
          </InlineAlert>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatTile
          label="Total"
          value={stats.totalProperties}
          hint="All listings"
          href="/admin/properties"
          loading={loading}
        />
        <StatTile
          label="Published"
          value={stats.publishedProperties ?? stats.totalProperties}
          hint={`${stats.draftProperties ?? 0} draft / hidden`}
          href="/admin/properties?publish=published"
          loading={loading}
        />
        <StatTile
          label="Available"
          value={stats.availableProperties}
          hint="Accepting bookings"
          href="/admin/properties?availability=available"
          loading={loading}
        />
        <StatTile
          label="Unavailable"
          value={stats.bookedProperties}
          hint="Booked or blocked"
          href="/admin/properties?availability=unavailable"
          loading={loading}
        />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <section aria-labelledby="recent-heading">
          <div className="mb-2 flex items-center justify-between">
            <h2 id="recent-heading" className="text-sm font-semibold text-neutral-900">
              Recently added
            </h2>
            <Link
              href="/admin/properties"
              className="text-sm text-neutral-600 underline-offset-2 hover:underline"
            >
              View all
            </Link>
          </div>

          {loading ? (
            <Panel>
              <ul className="divide-y divide-neutral-100">
                {Array.from({ length: 4 }).map((_, index) => (
                  <li key={index} className="flex items-center gap-3 p-3">
                    <div className="h-10 w-14 shrink-0 animate-pulse rounded bg-neutral-200" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-40 animate-pulse rounded bg-neutral-200" />
                      <div className="h-3 w-24 animate-pulse rounded bg-neutral-100" />
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          ) : recent.length === 0 ? (
            <EmptyState
              title="No properties yet"
              description="Create your first listing to see it here."
              action={
                <Link href="/admin/add-property" className={primaryButton}>
                  Add property
                </Link>
              }
            />
          ) : (
            <Panel>
              <ul className="divide-y divide-neutral-100">
                {recent.map((property) => {
                  const isPublished = property.isPublished ?? true;
                  const image = property.images?.[0];

                  return (
                    <li
                      key={property.id}
                      className="flex flex-wrap items-center gap-3 p-3 sm:flex-nowrap"
                    >
                      <div className="h-10 w-14 shrink-0 overflow-hidden rounded bg-neutral-100">
                        {image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={image}
                            alt=""
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : null}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-neutral-900">
                          {property.title}
                        </p>
                        <p className="truncate text-xs text-neutral-500">
                          {property.location} · {formatPrice(property.price)} ·{" "}
                          {formatDate(property.createdAt)}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <StatusBadge tone={isPublished ? "positive" : "warning"}>
                          {isPublished ? "Published" : "Draft"}
                        </StatusBadge>
                        <StatusBadge
                          tone={property.availability ? "neutral" : "negative"}
                        >
                          {property.availability ? "Available" : "Unavailable"}
                        </StatusBadge>
                      </div>

                      <Link
                        href={`/admin/properties/${property.id}`}
                        className="shrink-0 rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-50"
                      >
                        Edit
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
        </section>

        <section aria-labelledby="setup-heading">
          <h2 id="setup-heading" className="mb-2 text-sm font-semibold text-neutral-900">
            Setup
          </h2>
          <Panel className="divide-y divide-neutral-100">
            {[
              { href: "/admin/availability", label: "Blocked dates", hint: "Per property" },
              { href: "/admin/settings/locations", label: "Locations", hint: "Cities in forms" },
              { href: "/admin/settings/categories", label: "Property types", hint: "Villa, apartment…" },
              { href: "/admin/settings/stay-categories", label: "Stay categories", hint: "Guest filters" },
              { href: "/admin/settings/carousel", label: "Carousel images", hint: "Homepage slides" },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm hover:bg-neutral-50"
              >
                <span className="text-neutral-800">{item.label}</span>
                <span className="text-xs text-neutral-500">{item.hint}</span>
              </Link>
            ))}
          </Panel>
        </section>
      </div>
    </div>
  );
}
