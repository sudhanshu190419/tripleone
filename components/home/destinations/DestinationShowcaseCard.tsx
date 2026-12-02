"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, Heart, MapPin, Star } from "lucide-react";
import type { Property } from "@/lib/types/domain";
import {
  buildPropertyDetailHref,
  type SearchDateSelection,
} from "@/lib/utils/search-filters";

function formatINR(amount: number): string {
  return "₹" + Number(amount || 0).toLocaleString("en-IN");
}

export function DestinationShowcaseCard({
  property,
  searchDates,
}: {
  property: Property;
  searchDates?: SearchDateSelection;
}) {
  const [liked, setLiked] = useState(false);
  const imageSrc = property.images?.[0] || "/fallback-property.jpg";

  return (
    <Link
      href={buildPropertyDetailHref(property.id, searchDates)}
      className="dest-prop-card group"
    >
      <div className="dest-prop-media">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageSrc}
          alt={property.title}
          loading="lazy"
          decoding="async"
          className="dest-prop-img"
        />

        <button
          type="button"
          aria-label={liked ? `Remove ${property.title} from saved stays` : `Save ${property.title}`}
          aria-pressed={liked}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setLiked((prev) => !prev);
          }}
          className={`dest-prop-heart ${liked ? "is-liked" : ""}`}
        >
          <Heart
            size={14}
            strokeWidth={2}
            color="#ffffff"
            fill={liked ? "#ffffff" : "none"}
          />
        </button>
      </div>

      <div className="dest-prop-body">
        <h3 className="dest-prop-title">{property.title}</h3>

        <div className="dest-prop-loc">
          <MapPin size={12} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          <span className="truncate">{property.location}</span>
        </div>

        <div className="dest-prop-footer">
          <span className="dest-prop-meta">
            {property.rating > 0 ? (
              <>
                <Star size={12} fill="#C6824B" color="#C6824B" aria-hidden="true" />
                <span>{property.rating.toFixed(1)}</span>
              </>
            ) : (
              <>
                <Building2 size={12} strokeWidth={1.9} aria-hidden="true" />
                <span className="truncate">{property.category || "Boutique Stay"}</span>
              </>
            )}
          </span>

          <span className="dest-prop-price">
            <strong>{formatINR(property.price)}</strong>
            <span className="dest-prop-night"> /night</span>
          </span>
        </div>
      </div>
    </Link>
  );
}

export function DestinationShowcaseSkeleton() {
  return (
    <div className="dest-prop-card dest-prop-skeleton" aria-hidden="true">
      <div className="dest-prop-skeleton-media animate-pulse" />
      <div className="dest-prop-body">
        <div className="h-4 w-3/4 rounded bg-[#EDE7DC] animate-pulse" />
        <div className="mt-2 h-3 w-1/2 rounded bg-[#F1ECE3] animate-pulse" />
        <div className="mt-3 flex items-center justify-between">
          <div className="h-3 w-16 rounded bg-[#F1ECE3] animate-pulse" />
          <div className="h-4 w-20 rounded bg-[#EDE7DC] animate-pulse" />
        </div>
      </div>
    </div>
  );
}

export function DestinationEmptyState({ cityName }: { cityName: string }) {
  return (
    <div className="dest-empty-state">
      <div>
        <p className="dest-empty-title">Stays in {cityName} coming soon</p>
        <p className="dest-empty-sub">
          Handpicked properties for {cityName} are being curated. Explore all available stays across India meanwhile.
        </p>
      </div>
      <Link href="/search" className="dest-empty-link">
        <span>Browse available stays</span>
        <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
      </Link>
    </div>
  );
}
