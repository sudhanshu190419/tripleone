"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import type { Property } from "@/lib/types/domain";
import type { SearchDateSelection } from "@/lib/utils/search-filters";
import {
  DestinationEmptyState,
  DestinationShowcaseCard,
  DestinationShowcaseSkeleton,
} from "./DestinationShowcaseCard";
import "./ExploreDestinationsRows.css";

export interface DestinationConfig {
  id: string;
  name: string;
  query: string;
  tagline: string;
  image: string;
}

export const EXPLORE_DESTINATIONS: DestinationConfig[] = [
  {
    id: "delhi",
    name: "Delhi",
    query: "Delhi",
    tagline: "Experience the capital in comfort",
    image: "/destinations/delhi.webp",
  },
  {
    id: "noida",
    name: "Noida",
    query: "Noida",
    tagline: "Modern stays for a better tomorrow",
    image: "/destinations/noida.webp",
  },
  {
    id: "dehradun",
    name: "Dehradun",
    query: "Dehradun",
    tagline: "Relax. Rejuvenate. Rewind.",
    image: "/destinations/dehradun.webp",
  },
  {
    id: "rishikesh",
    name: "Rishikesh",
    query: "Rishikesh",
    tagline: "Stay closer to peace",
    image: "/destinations/rishikesh.webp",
  },
];

function DestinationRow({
  city,
  properties,
  loading,
  searchDates,
}: {
  city: DestinationConfig;
  properties: Property[];
  loading: boolean;
  searchDates?: SearchDateSelection;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const syncScroll = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    syncScroll();
    el.addEventListener("scroll", syncScroll, { passive: true });
    const ro = new ResizeObserver(syncScroll);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", syncScroll);
      ro.disconnect();
    };
  }, [syncScroll, properties, loading]);

  const scrollTrack = (direction: "left" | "right") => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(240, el.clientWidth * 0.75);
    el.scrollBy({
      left: direction === "left" ? -step : step,
      behavior: "smooth",
    });
  };

  const viewAllParams = new URLSearchParams({ location: city.query });
  if (
    searchDates?.checkIn &&
    searchDates?.checkOut &&
    searchDates.checkOut > searchDates.checkIn
  ) {
    viewAllParams.set("checkIn", searchDates.checkIn);
    viewAllParams.set("checkOut", searchDates.checkOut);
  } else if (searchDates?.date) {
    viewAllParams.set("date", searchDates.date);
  }
  const viewAllHref = `/search?${viewAllParams.toString()}`;

  return (
    <div className="dest-city-row">
      <div className="dest-row-topbar">
        <Link href={viewAllHref} className="dest-row-view-all">
          <span>View All</span>
          <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>

      <div className="dest-row-grid">
        {/* Left featured destination showcase card */}
        <Link
          href={viewAllHref}
          className="dest-banner-card"
          aria-label={`Explore stays in ${city.name}`}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={city.image}
            alt={city.name}
            loading="lazy"
            decoding="async"
            width={880}
            height={657}
            className="dest-banner-img"
          />
          <div className="dest-banner-scrim" aria-hidden="true" />

          <span className="dest-banner-mobile-view-all" aria-hidden="true">
            <span>View All</span>
            <ArrowRight size={12.5} strokeWidth={2} />
          </span>

          <div className="dest-banner-copy">
            <div className="dest-banner-title-row">
              <MapPin size={19} strokeWidth={2.2} aria-hidden="true" className="shrink-0" />
              <h3 className="dest-banner-title">{city.name}</h3>
            </div>
            <p className="dest-banner-tagline">{city.tagline}</p>
          </div>
        </Link>

        {/* Right property cards strip */}
        <div className="dest-cards-stage">
          {canScrollLeft && (
            <button
              type="button"
              onClick={() => scrollTrack("left")}
              aria-label={`Scroll ${city.name} stays left`}
              className="dest-scroll-btn dest-scroll-btn--left"
            >
              <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}

          <div
            ref={trackRef}
            className="dest-cards-track"
            role="region"
            aria-label={`Stays in ${city.name}`}
          >
            {loading ? (
              Array.from({ length: 3 }, (_, index) => (
                <DestinationShowcaseSkeleton key={`${city.id}-skel-${index}`} />
              ))
            ) : properties.length > 0 ? (
              properties.map((property) => (
                <DestinationShowcaseCard
                  key={property.id}
                  property={property}
                  searchDates={searchDates}
                />
              ))
            ) : (
              <DestinationEmptyState cityName={city.name} />
            )}
          </div>

          {!loading && canScrollRight && (
            <button
              type="button"
              onClick={() => scrollTrack("right")}
              aria-label={`Scroll ${city.name} stays right`}
              className="dest-scroll-btn dest-scroll-btn--right"
            >
              <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface ExploreDestinationsRowsProps {
  propertiesByCity: Record<string, Property[]>;
  loading: boolean;
  selectedLocation?: string | null;
  searchDates?: SearchDateSelection;
}

export default function ExploreDestinationsRows({
  propertiesByCity,
  loading,
  selectedLocation,
  searchDates,
}: ExploreDestinationsRowsProps) {
  const normalizedFilter = selectedLocation?.trim().toLowerCase() ?? "";

  const visibleCities = normalizedFilter
    ? EXPLORE_DESTINATIONS.filter(
        (city) =>
          normalizedFilter.includes(city.query.toLowerCase()) ||
          city.query.toLowerCase().includes(normalizedFilter)
      )
    : EXPLORE_DESTINATIONS;

  const citiesToRender =
    visibleCities.length > 0 ? visibleCities : EXPLORE_DESTINATIONS;

  return (
    <section
      className="explore-dest-rows-wrap"
      aria-label="Stays by destination"
    >
      {/* Shared organic wave clip-path for destination banner cards */}
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <defs>
          <clipPath id="dest-banner-wave" clipPathUnits="objectBoundingBox">
            <path d="M 0.06, 0.02 C 0.18, 0.00 0.34, 0.00 0.48, 0.04 C 0.66, 0.09 0.82, 0.11 0.94, 0.10 Q 1.00, 0.10 1.00, 0.18 L 1.00, 0.91 Q 1.00, 0.99 0.94, 0.99 C 0.72, 0.99 0.56, 0.95 0.34, 0.96 C 0.18, 0.97 0.09, 0.99 0.06, 0.99 Q 0.00, 0.99 0.00, 0.91 L 0.00, 0.10 Q 0.00, 0.02 0.06, 0.02 Z" />
          </clipPath>
        </defs>
      </svg>

      <div className="explore-dest-texture" aria-hidden="true" />

      <div className="explore-dest-rows-inner">
        {citiesToRender.map((city) => (
          <DestinationRow
            key={city.id}
            city={city}
            properties={propertiesByCity[city.id] ?? []}
            loading={loading}
            searchDates={searchDates}
          />
        ))}
      </div>
    </section>
  );
}
