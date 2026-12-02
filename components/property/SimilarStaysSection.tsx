"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Heart, Star } from "lucide-react";
import { isValidShowcaseImageUrl } from "@/components/home/showcaseUtils";
import {
  buildPropertyDetailHref,
  type SearchDateSelection,
} from "@/lib/utils/search-filters";
import type { Property } from "@/lib/types/domain";

export default function SimilarStaysSection({
  location,
  properties,
  searchDates,
}: {
  location: string;
  properties: Property[];
  searchDates?: SearchDateSelection;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [likedIds, setLikedIds] = useState<Record<string, boolean>>({});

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
  }, [syncScroll, properties.length]);

  if (properties.length === 0) {
    return null;
  }

  const scrollByCards = (direction: "prev" | "next") => {
    const el = trackRef.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = Math.max(260, Math.round(el.clientWidth * 0.72));
    el.scrollBy({
      left: direction === "prev" ? -step : step,
      behavior: reduced ? "auto" : "smooth",
    });
  };

  const toggleLike = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setLikedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const formatINR = (amount: number) =>
    `₹${Number(amount).toLocaleString("en-IN")}`;

  const viewAllParams = new URLSearchParams({ location });
  if (searchDates?.checkIn && searchDates?.checkOut) {
    viewAllParams.set("checkIn", searchDates.checkIn);
    viewAllParams.set("checkOut", searchDates.checkOut);
  } else if (searchDates?.date) {
    viewAllParams.set("date", searchDates.date);
  }

  return (
    <section className="mx-auto mt-10 max-w-[1220px] border-t border-[#E6DFD3] px-4 pt-9 pb-12 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h2
          className="text-[22px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[#17231C]"
          style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
        >
          Similar Stays in {location}
        </h2>

        <Link
          href={`/search?${viewAllParams.toString()}`}
          className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#173A28] transition-colors hover:text-[#0D281B]"
        >
          <span>View All</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      </div>

      <div className="relative">
        {canScrollLeft && (
          <button
            type="button"
            onClick={() => scrollByCards("prev")}
            aria-label="Scroll similar stays left"
            className="absolute -left-3 top-[38%] z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E2D9CB] bg-white text-[#17231C] shadow-md transition-transform hover:scale-105 md:flex"
          >
            <ChevronLeft size={16} />
          </button>
        )}

        {canScrollRight && (
          <button
            type="button"
            onClick={() => scrollByCards("next")}
            aria-label="Scroll similar stays right"
            className="absolute -right-3 top-[38%] z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-[#E2D9CB] bg-white text-[#17231C] shadow-md transition-transform hover:scale-105 md:flex"
          >
            <ChevronRight size={16} />
          </button>
        )}

        <div
          ref={trackRef}
          className="flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          style={{ overscrollBehaviorX: "contain" }}
        >
          {properties.map((stay) => {
            const liked = Boolean(likedIds[stay.id]);
            const rawImg = stay.images?.[0]?.trim();
            const cover = rawImg && isValidShowcaseImageUrl(rawImg) ? rawImg : "/fallback-property.jpg";

            return (
              <Link
                key={stay.id}
                href={buildPropertyDetailHref(stay.id, searchDates)}
                className="group w-[240px] shrink-0 snap-start sm:w-[265px] lg:w-[calc((100%-48px)/4)] lg:min-w-[240px]"
              >
                <div className="overflow-hidden rounded-2xl border border-[#E5DDD0] bg-white shadow-[0_6px_20px_-10px_rgba(18,40,28,0.1)] transition-all duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_14px_30px_-12px_rgba(18,40,28,0.18)]">
                  <div className="relative h-40 w-full overflow-hidden bg-[#ECE6DB]">
                    <Image
                      src={cover}
                      alt={stay.title}
                      fill
                      sizes="(max-width: 639px) 240px, 280px"
                      loading="lazy"
                      className="object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                    <button
                      type="button"
                      onClick={(e) => toggleLike(e, stay.id)}
                      aria-label={`Save ${stay.title}`}
                      className="absolute right-2.5 top-2.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition-colors hover:bg-black/55"
                    >
                      <Heart
                        size={13}
                        fill={liked ? "#FFFFFF" : "none"}
                        aria-hidden="true"
                      />
                    </button>
                  </div>

                  <div className="p-3.5">
                    <h3 className="truncate text-[14.5px] font-semibold text-[#17231C]">
                      {stay.title}
                    </h3>
                    <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-[#5C544B]">
                      <Star
                        size={12.5}
                        className="shrink-0 fill-[#D4A13E] text-[#D4A13E]"
                        aria-hidden="true"
                      />
                      <span className="font-semibold text-[#17231C]">
                        {(stay.rating || 4.8).toFixed(1)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-[#17231C]">
                        {formatINR(stay.price)}
                      </span>
                      <span>/ night</span>
                    </div>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
