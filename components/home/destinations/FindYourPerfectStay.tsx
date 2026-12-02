"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Compass,
  Crown,
  Heart,
  Home,
  Mountain,
  Waves,
} from "lucide-react";
import { MountainDivider } from "./DestinationDecorations";
import { getActiveStayCategoriesWithCounts } from "@/lib/services/stayCategories";
import { useReveal } from "@/components/animations/useReveal";
import type { StayCategoryWithCounts } from "@/lib/types/domain";
import "./FindYourPerfectStay.css";

function getCategoryIcon(slug: string, name: string) {
  const token = `${slug} ${name}`.toLowerCase();
  if (token.includes("romantic") || token.includes("couple")) return Heart;
  if (token.includes("luxury") || token.includes("suite")) return Crown;
  if (token.includes("private") || token.includes("retreat")) return Home;
  if (token.includes("scenic") || token.includes("mountain") || token.includes("hill")) {
    return Mountain;
  }
  if (token.includes("pool") || token.includes("beach") || token.includes("water")) {
    return Waves;
  }
  return Compass;
}

function formatMetaCount(category: StayCategoryWithCounts): string {
  if (category.propertyCount === 0) {
    return "Curating stays";
  }
  const stayWord = category.propertyCount === 1 ? "stay" : "stays";
  if (category.locationCount > 0) {
    const cityWord =
      category.locationCount === 1 ? "destination" : "destinations";
    return `${category.propertyCount} ${stayWord} · ${category.locationCount} ${cityWord}`;
  }
  return `${category.propertyCount} ${stayWord}`;
}

export default function FindYourPerfectStay() {
  const [categories, setCategories] = useState<StayCategoryWithCounts[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const fetchCategories = async () => {
      try {
        const rows = await getActiveStayCategoriesWithCounts();
        if (!active) return;
        setCategories(rows);
        setLoadError(null);
      } catch (err) {
        if (!active) return;
        console.error("Failed to load active stay categories:", err);
        setCategories([]);
        setLoadError(
          "Stay collections are temporarily unavailable. Please explore all stays meanwhile."
        );
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchCategories();

    return () => {
      active = false;
    };
  }, []);

  const revealRef = useReveal<HTMLElement>({
    deps: [loading, categories.length],
  });

  const gridClassName =
    !loading && categories.length > 0 && categories.length < 5
      ? "perfect-stay-grid perfect-stay-grid--compact"
      : "perfect-stay-grid";

  return (
    <section
      ref={revealRef}
      className="perfect-stay-band"
      aria-labelledby="find-perfect-stay-heading"
    >
      <div className="explore-dest-texture" aria-hidden="true" />

      <div className="perfect-stay-inner">
        <div className="perfect-stay-header">
          <MountainDivider className="perfect-stay-divider" />

          <h2
            id="find-perfect-stay-heading"
            className="perfect-stay-title"
          >
            Find Your Perfect Stay
          </h2>

          <p className="perfect-stay-subtitle">
            From romantic escapes to luxurious retreats, discover a stay that
            matches your mood.
          </p>
        </div>

        {loading ? (
          <div className="perfect-stay-grid" aria-busy="true" aria-label="Loading stay categories">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="mood-card-skeleton" />
            ))}
          </div>
        ) : categories.length === 0 ? (
          <div className="perfect-stay-empty" role="status">
            <p className="perfect-stay-empty-text">
              {loadError ??
                "New curated stay collections are being added soon."}
            </p>
            <Link href="/search" className="perfect-stay-empty-link">
              Explore All Stays
              <ArrowRight size={14} strokeWidth={2} />
            </Link>
          </div>
        ) : (
          <div
            className={gridClassName}
            data-reveal-group=""
            data-reveal-stagger="0.08"
            data-reveal-scale=""
          >
            {categories.map((cat) => {
              const Icon = getCategoryIcon(cat.slug, cat.name);
              const hasCover = Boolean(cat.coverImageUrl?.trim());
              const description =
                cat.description?.trim() || "Handpicked TripleOne collection.";

              return (
                <Link
                  key={cat.id}
                  href={`/stays/${cat.slug}`}
                  data-reveal=""
                  className="mood-card"
                  aria-label={`${cat.name} — ${description}`}
                >
                  {hasCover ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cat.coverImageUrl}
                      alt={cat.name}
                      loading="lazy"
                      decoding="async"
                      className="mood-card-img"
                    />
                  ) : (
                    <div className="mood-card-fallback-bg" aria-hidden="true">
                      <Icon size={44} strokeWidth={1.1} className="mood-card-fallback-mark" />
                    </div>
                  )}

                  <div className="mood-card-scrim" aria-hidden="true" />

                  <div className="mood-card-count-pill">
                    {formatMetaCount(cat)}
                  </div>

                  <div className="mood-card-content">
                    <div className="mood-card-text">
                      <Icon
                        size={21}
                        strokeWidth={1.65}
                        className="mood-card-icon"
                        aria-hidden="true"
                      />
                      <h3 className="mood-card-heading">{cat.name}</h3>
                      <p className="mood-card-desc">{description}</p>
                    </div>

                    <span className="mood-card-arrow" aria-hidden="true">
                      <ArrowRight size={14} strokeWidth={2.2} />
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
