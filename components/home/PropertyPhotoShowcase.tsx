"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { getProperties } from "@/lib/services/properties";
import { useReveal } from "@/components/animations/useReveal";
import type { Property } from "@/lib/types/domain";
import {
  buildShowcasePhotos,
  getCollageSlotMeta,
  getShowcaseCaption,
  type ShowcaseIconKey,
  type ShowcasePhotoItem,
} from "./showcaseUtils";
import "./PropertyPhotoShowcase.css";

function ShowcaseCornerBotanicalTopLeft() {
  return (
    <svg
      className="showcase-decor showcase-decor--tl"
      viewBox="0 0 240 150"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M-12 128 C 38 112, 74 52, 162 8"
        stroke="#D4B37D"
        strokeWidth="1.05"
        strokeOpacity="0.42"
      />
      <path
        d="M-8 92 C 30 78, 56 36, 118 -4"
        stroke="#D4B37D"
        strokeWidth="0.8"
        strokeOpacity="0.24"
      />
      {/* Crisp botanical leaves along top-left edge */}
      <g opacity="0.86">
        <path
          d="M12 64 C 14 40, 28 24, 46 14 C 42 36, 28 54, 12 64 Z"
          fill="#4A7447"
        />
        <path
          d="M28 48 C 42 28, 62 18, 82 14 C 68 32, 48 44, 28 48 Z"
          fill="#628955"
        />
        <path
          d="M6 36 C 14 18, 28 8, 44 2 C 32 18, 20 28, 6 36 Z"
          fill="#769A64"
        />
        <path
          d="M2 88 C 12 68, 26 56, 44 50 C 32 68, 18 80, 2 88 Z"
          fill="#3E643D"
        />
        <path
          d="M44 26 C 58 14, 76 6, 94 4 C 80 18, 62 24, 44 26 Z"
          fill="#7D9F68"
        />
      </g>
    </svg>
  );
}

function ShowcaseCornerBotanicalBottomLeft() {
  return (
    <svg
      className="showcase-decor showcase-decor--bl"
      viewBox="0 0 170 110"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M8 108 C 48 92, 92 98, 152 104"
        stroke="#D4B37D"
        strokeWidth="0.9"
        strokeOpacity="0.28"
      />
      <g opacity="0.84">
        <path
          d="M8 108 C 6 82, 18 62, 34 48 C 32 72, 22 92, 8 108 Z"
          fill="#4A7447"
        />
        <path
          d="M20 106 C 28 86, 46 72, 66 64 C 52 84, 36 98, 20 106 Z"
          fill="#698F59"
        />
        <path
          d="M36 108 C 48 92, 66 84, 86 84 C 70 98, 52 106, 36 108 Z"
          fill="#7D9F68"
        />
      </g>
    </svg>
  );
}

function ShowcaseCornerCurveBottomRight() {
  return (
    <svg
      className="showcase-decor showcase-decor--br"
      viewBox="0 0 240 120"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M24 118 C 98 108, 162 82, 232 34"
        stroke="#D4B37D"
        strokeWidth="1.05"
        strokeOpacity="0.34"
      />
      <path
        d="M90 120 C 148 112, 198 92, 242 62"
        stroke="#D4B37D"
        strokeWidth="0.8"
        strokeOpacity="0.2"
      />
    </svg>
  );
}

function ShowcaseSkeletonMosaic() {
  const skeletonSlots = [
    "arch-tall",
    "wide-top",
    "med-bottom",
    "compact-bottom",
    "tall-col4",
  ] as const;

  return (
    <div className="showcase-collage-grid" aria-hidden="true">
      {skeletonSlots.map((slot) => (
        <div
          key={slot}
          className={`showcase-card showcase-slot--${slot} showcase-skeleton`}
        />
      ))}
    </div>
  );
}

function ShowcaseCaptionIcon({ iconKey }: { iconKey: ShowcaseIconKey }) {
  const props = {
    width: 24,
    height: 24,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
    focusable: false as const,
  };

  switch (iconKey) {
    case "mountain":
      return (
        <svg {...props}>
          <path d="M2.5 19L9 8L13.4 15.2L16.3 11.2L21.5 19H2.5Z" />
          <path d="M7 11.6L9 13L11.1 11.6" />
          <circle cx="17.5" cy="7.2" r="2.1" />
        </svg>
      );
    case "bed":
      return (
        <svg {...props}>
          <path d="M3.5 16.5V12.4C3.5 11.3 4.4 10.4 5.5 10.4H18.5C19.6 10.4 20.5 11.3 20.5 12.4V16.5" />
          <path d="M5.5 10.4V7.2C5.5 6.1 6.4 5.2 7.5 5.2H16.5C17.6 5.2 18.5 6.1 18.5 7.2V10.4" />
          <rect x="7" y="7.6" width="4.2" height="2.8" rx="1" />
          <rect x="12.8" y="7.6" width="4.2" height="2.8" rx="1" />
          <path d="M2.5 14.5H21.5M5 16.5V19M19 16.5V19" />
        </svg>
      );
    case "living":
      return (
        <svg {...props}>
          <path d="M5 12V8.2C5 7.1 5.9 6.2 7 6.2H17C18.1 6.2 19 7.1 19 8.2V12" />
          <path d="M3 12.4C3 11.6 3.7 10.9 4.5 10.9C5.3 10.9 6 11.6 6 12.4V13.8H18V12.4C18 11.6 18.7 10.9 19.5 10.9C20.3 10.9 21 11.6 21 12.4V16.4C21 17.2 20.3 17.9 19.5 17.9H4.5C3.7 17.9 3 17.2 3 16.4V12.4Z" />
          <path d="M5.5 17.9V19.6M18.5 17.9V19.6" />
        </svg>
      );
    case "essentials":
      return (
        <svg {...props}>
          <path d="M5.5 11H14.8V14.8C14.8 17.1 12.9 19 10.6 19H9.7C7.4 19 5.5 17.1 5.5 14.8V11Z" />
          <path d="M14.8 12H16.5C17.7 12 18.6 12.9 18.6 14.1C18.6 15.2 17.7 16.1 16.5 16.1H14.8" />
          <path d="M3.5 19.5H17.2" />
          <path d="M8.4 8.2C8.4 6.9 9.5 6.6 9.5 5.2M12 8.2C12 6.9 13.1 6.6 13.1 5.2" />
        </svg>
      );
    case "pool":
      return (
        <svg {...props}>
          <circle cx="9" cy="7.5" r="1.7" />
          <path d="M6 12.2C7.6 10.5 10 10.5 12.4 12.2L15.4 10.4" />
          <path d="M3 15.5C4.5 14.3 6 14.3 7.5 15.5C9 16.7 10.5 16.7 12 15.5C13.5 14.3 15 14.3 16.5 15.5C18 16.7 19.5 16.7 21 15.5" />
          <path d="M3 18.9C4.5 17.7 6 17.7 7.5 18.9C9 20.1 10.5 20.1 12 18.9C13.5 17.7 15 17.7 16.5 18.9C18 20.1 19.5 20.1 21 18.9" />
        </svg>
      );
    case "spa":
      return (
        <svg {...props}>
          <path d="M3.5 12H20.5V14.2C20.5 17 18.3 19.2 15.5 19.2H8.5C5.7 19.2 3.5 17 3.5 14.2V12Z" />
          <path d="M6.8 19.2V20.7M17.2 19.2V20.7" />
          <path d="M10.2 9C10.2 7.7 11.3 7.3 11.3 6M14.2 9C14.2 7.7 15.3 7.3 15.3 6" />
          <path d="M5.8 12V8.6C5.8 7.5 6.7 6.6 7.8 6.6C8.5 6.6 9.1 7 9.4 7.6" />
        </svg>
      );
    case "dining":
      return (
        <svg {...props}>
          <path d="M7.2 4.5V10.5C7.2 11.7 8.2 12.6 9.4 12.6V19.6M9.4 4.5V9.2M11.6 4.5V10.5C11.6 11.7 10.6 12.6 9.4 12.6" />
          <path d="M16.6 12.1V19.6M16.6 12.1C18.1 12.1 19.2 10.4 19.2 8.2C19.2 6 18.1 4.4 16.6 4.4C15.1 4.4 14 6 14 8.2C14 10.4 15.1 12.1 16.6 12.1Z" />
        </svg>
      );
    default:
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="8.5" />
          <polygon points="15.5,8.5 13.4,13.4 8.5,15.5 10.6,10.6" />
        </svg>
      );
  }
}

export default function PropertyPhotoShowcase() {
  const [properties, setProperties] = useState<Property[]>([]);
  const [loading, setLoading] = useState(true);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");

  const trackRef = useRef<HTMLDivElement>(null);
  const prevBtnRef = useRef<HTMLButtonElement>(null);
  const nextBtnRef = useRef<HTMLButtonElement>(null);
  const lastNavDirectionRef = useRef<"prev" | "next" | null>(null);

  const dragStateRef = useRef({
    active: false,
    pointerId: -1,
    startX: 0,
    startScrollLeft: 0,
    didDrag: false,
  });

  useEffect(() => {
    let active = true;

    const loadPublishedProperties = async () => {
      try {
        const res = await getProperties({
          page: 1,
          pageSize: 24,
          sort: "Top rated",
        });
        if (!active) return;
        setProperties(res.items);
      } catch (err) {
        if (!active) return;
        console.error("Failed to load showcase photographs:", err);
        setProperties([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadPublishedProperties();

    return () => {
      active = false;
    };
  }, []);

  const photos = useMemo<ShowcasePhotoItem[]>(
    () => buildShowcasePhotos(properties, 8),
    [properties]
  );

  const scopeRef = useReveal<HTMLElement>({
    deps: [loading, photos.length],
  });

  const syncScrollControls = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;

    const nextCanLeft = el.scrollLeft > 4;
    const nextCanRight = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;

    // Keep keyboard focus valid if a navigation button becomes disabled on click.
    if (!nextCanLeft && document.activeElement === prevBtnRef.current && nextCanRight) {
      nextBtnRef.current?.focus();
    } else if (
      !nextCanRight &&
      document.activeElement === nextBtnRef.current &&
      nextCanLeft
    ) {
      prevBtnRef.current?.focus();
    }

    setCanScrollLeft(nextCanLeft);
    setCanScrollRight(nextCanRight);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    syncScrollControls();

    const handleScroll = () => syncScrollControls();
    const handleScrollEnd = () => {
      syncScrollControls();
      if (lastNavDirectionRef.current) {
        const total = photos.length;
        const approxRatio =
          el.scrollWidth > el.clientWidth
            ? el.scrollLeft / (el.scrollWidth - el.clientWidth)
            : 0;
        const approxPosition = Math.max(
          1,
          Math.min(total, Math.round(approxRatio * (total - 1)) + 1)
        );
        setLiveStatus(`Showing stay photograph ${approxPosition} of ${total}`);
        lastNavDirectionRef.current = null;
      }
    };

    el.addEventListener("scroll", handleScroll, { passive: true });
    el.addEventListener("scrollend", handleScrollEnd, { passive: true });

    const ro = new ResizeObserver(syncScrollControls);
    ro.observe(el);

    return () => {
      el.removeEventListener("scroll", handleScroll);
      el.removeEventListener("scrollend", handleScrollEnd);
      ro.disconnect();
    };
  }, [syncScrollControls, photos.length, loading]);

  const scrollByStep = useCallback((direction: "prev" | "next") => {
    const el = trackRef.current;
    if (!el) return;

    lastNavDirectionRef.current = direction;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const step = Math.max(240, Math.round(el.clientWidth * 0.65));

    el.scrollBy({
      left: direction === "prev" ? -step : step,
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, []);

  const handleTrackKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        scrollByStep("next");
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        scrollByStep("prev");
      }
    },
    [scrollByStep]
  );

  const handlePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    // Enable drag scrolling strictly for primary mouse pointer so touch swipe remains native.
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    const el = trackRef.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;

    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      didDrag: false,
    };
  }, []);

  const handlePointerMove = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    const el = trackRef.current;
    if (!drag.active || !el) return;

    const deltaX = e.clientX - drag.startX;
    if (!drag.didDrag && Math.abs(deltaX) > 6) {
      drag.didDrag = true;
      setIsDragging(true);
      el.setPointerCapture?.(e.pointerId);
    }

    if (drag.didDrag) {
      el.scrollLeft = drag.startScrollLeft - deltaX;
    }
  }, []);

  const finishDrag = useCallback(() => {
    const drag = dragStateRef.current;
    if (!drag.active) return;

    const el = trackRef.current;
    if (el && el.hasPointerCapture?.(drag.pointerId)) {
      el.releasePointerCapture(drag.pointerId);
    }

    drag.active = false;
    setIsDragging(false);

    if (drag.didDrag) {
      // Clear flag right after the browser finishes any click synthesis for this gesture.
      window.setTimeout(() => {
        dragStateRef.current.didDrag = false;
      }, 40);
    }
  }, []);

  const handleTrackClickCapture = useCallback((e: ReactMouseEvent<HTMLDivElement>) => {
    if (dragStateRef.current.didDrag) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  const hasOverflowControls = !loading && (canScrollLeft || canScrollRight);

  return (
    <section
      ref={scopeRef}
      className="showcase-band"
      aria-roledescription="carousel"
      aria-labelledby="tripleone-showcase-heading"
    >
      <div className="showcase-container">
        <div className="showcase-panel">
          <ShowcaseCornerBotanicalTopLeft />
          <ShowcaseCornerBotanicalBottomLeft />
          <ShowcaseCornerCurveBottomRight />

          <div className="showcase-shell">
            {/* Left Editorial Intro */}
            <div className="showcase-intro" data-reveal-group="" data-reveal-stagger="0.08">
              <div className="showcase-eyebrow-row" data-reveal="">
                <p className="showcase-eyebrow">THE TRIPLEONE COLLECTION</p>
                <span className="showcase-eyebrow-rule" aria-hidden="true" />
              </div>

              <h2
                id="tripleone-showcase-heading"
                className="showcase-heading"
                data-reveal=""
              >
                Spaces Worth
                <br />
                <em>Staying In</em>
              </h2>

              <p className="showcase-desc" data-reveal="">
                A glimpse into our stays, where design, comfort and destination come
                together.
              </p>

              <div className="showcase-actions-row" data-reveal="">
                <Link href="/search" className="showcase-cta">
                  <span>Explore All Stays</span>
                  <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" />
                </Link>

                {hasOverflowControls && (
                  <div className="showcase-arrows">
                    <button
                      ref={prevBtnRef}
                      type="button"
                      className="showcase-arrow-btn"
                      onClick={() => scrollByStep("prev")}
                      disabled={!canScrollLeft}
                      aria-label="Previous property photographs"
                    >
                      <ChevronLeft size={16} strokeWidth={2.2} aria-hidden="true" />
                    </button>

                    <button
                      ref={nextBtnRef}
                      type="button"
                      className="showcase-arrow-btn"
                      onClick={() => scrollByStep("next")}
                      disabled={!canScrollRight}
                      aria-label="Next property photographs"
                    >
                      <ChevronRight size={16} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Right Horizontally Scrollable Collage */}
            <div className="showcase-gallery-wrap">
              {loading ? (
                <div className="showcase-gallery-track">
                  <ShowcaseSkeletonMosaic />
                </div>
              ) : photos.length === 0 ? (
                <div className="flex min-h-[220px] items-center justify-center rounded-2xl border border-[#EAD1AC]/20 bg-white/5 px-6 text-center">
                  <p className="max-w-sm text-sm text-[#EAD1AC]/85">
                    Curated photographs from our published TripleOne residences will
                    appear here soon.
                  </p>
                </div>
              ) : (
                <div
                  ref={trackRef}
                  className="showcase-gallery-track"
                  role="region"
                  aria-label="TripleOne curated stay photographs"
                  tabIndex={0}
                  data-dragging={isDragging ? "true" : "false"}
                  onKeyDown={handleTrackKeyDown}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishDrag}
                  onPointerCancel={finishDrag}
                  onClickCapture={handleTrackClickCapture}
                >
                  <div className="showcase-collage-grid">
                    {photos.map((item, idx) => {
                      const slotMeta = getCollageSlotMeta(idx, photos.length);
                      const caption = getShowcaseCaption(idx);

                      return (
                        <Link
                          key={item.id}
                          href={`/property/${item.propertyId}`}
                          className={`showcase-card showcase-slot--${slotMeta.slot}`}
                          draggable={false}
                          title={`${item.propertyTitle} · ${item.location}`}
                          aria-label={`${idx + 1} of ${photos.length}: ${caption.label} — ${item.propertyTitle} in ${item.location}`}
                        >
                          <Image
                            src={item.imageUrl}
                            alt={`${caption.label} — ${item.propertyTitle} in ${item.location}`}
                            fill
                            sizes={slotMeta.sizes}
                            loading="lazy"
                            draggable={false}
                            className="showcase-card-img"
                          />

                          <div className="showcase-card-scrim" aria-hidden="true" />

                          <div className="showcase-card-caption">
                            <span className="showcase-card-icon" aria-hidden="true">
                              <ShowcaseCaptionIcon iconKey={caption.icon} />
                            </span>

                            <span className="showcase-card-label">{caption.label}</span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>

          <p className="sr-only" role="status" aria-live="polite">
            {liveStatus}
          </p>
        </div>
      </div>
    </section>
  );
}
