"use client";

import { useRouter } from "next/navigation";
import type { CSSProperties, FocusEvent, RefObject } from "react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ArrowRight, Search } from "lucide-react";

import {
  createHeroMorphAnimator,
  parseSvgPathCoords,
  supportsCssSvgPathMorphing,
  type MorphSlotTarget,
} from "@/lib/utils/hero-carousel-morph";
import { shouldRunHeroAutoplay } from "@/lib/utils/scroll-performance";

import {
  CalendarIcon,
  MapPinIcon,
  SearchIcon,
  UsersIcon,
} from "@/components/havenIcons";

type HavenHeroProps = {
  ready: boolean;
  searchLocation: string;
  stayType: string;
  checkInDate?: string;
  checkOutDate?: string;
  dateDisplayLabel?: string;

  setSearchLocation: (value: string) => void;
  setStayType: (value: string) => void;

  focusIndex: number | null;
  setFocusIndex: (value: number | null) => void;
  stickyActive: boolean;
  searchRef: RefObject<HTMLDivElement | null>;
  heroRef: RefObject<HTMLDivElement | null>;
  onSearchFocus: () => void;
};

interface HeroCarouselSlide {
  src: string;
  alt: string;
  title: string;
  location: string;
  locationWidth: number;
}

// Existing hero carousel images plus local scenic stay assets matching the 5-card fan
const CAROUSEL_IMAGES: HeroCarouselSlide[] = [
  {
    src: "/destinations/dehradun.webp",
    alt: "The Forest Stay in Dehradun",
    title: "The Forest Stay",
    location: "Dehradun",
    locationWidth: 43,
  },
  {
    src: "https://images.unsplash.com/photo-1505691938895-1758d7feb511?w=600&q=70",
    alt: "Artisan Villa in Noida",
    title: "Artisan Villa",
    location: "Noida",
    locationWidth: 26,
  },
  {
    src: "https://images.unsplash.com/photo-1494526585095-c41746248156?w=600&q=70",
    alt: "The Urban Retreat in Greater Noida",
    title: "The Urban Retreat",
    location: "Greater Noida",
    locationWidth: 62,
  },
  {
    src: "/destinations/rishikesh.webp",
    alt: "Riverside Escape in Rishikesh",
    title: "Riverside Escape",
    location: "Rishikesh",
    locationWidth: 42,
  },
  {
    src: "https://images.unsplash.com/photo-1501785888041-af3ef285b470?w=600&q=70",
    alt: "Lakeview Villa in Nainital",
    title: "Lakeview Villa",
    location: "Nainital",
    locationWidth: 35,
  },
];

const searchFields = [
  {
    icon: <MapPinIcon />,
    label: "Destination",
    placeholder: "Destination",
  },
  {
    icon: <CalendarIcon />,
    label: "Dates",
    placeholder: "Dates",
  },
  {
    icon: <UsersIcon />,
    label: "Stay Type",
    placeholder: "Stay type",
  },
];

interface SlotPose {
  xPct: number;
  yPx: number;
  scale: number;
  rotateDeg: number;
  opacity: number;
  zIndex: number;
  d: string;
  interactive: boolean;
  textOffsetY: number;
  textScale: number;
}

// Unified 168x300 viewBox poses matching the exact original 5-card dome silhouette & sizes at [-2..+2]
// while pre-mounting offstage buffer slots [-3, +3] for zero-jump infinite circular rotation.
const SLOT_POSES: Record<number, SlotPose> = {
  [-3]: {
    xPct: -270,
    yPx: 14,
    scale: 0.86,
    rotateDeg: -2.5,
    opacity: 0,
    zIndex: 5,
    d: "M 30 113 Q 30 85 58 75 L 114 62 Q 138 58 138 81 L 138 215 Q 138 237 114 235 L 50 225 Q 30 222 30 201 Z",
    interactive: false,
    textOffsetY: -64,
    textScale: 0.76,
  },
  [-2]: {
    xPct: -181,
    yPx: 0,
    scale: 1,
    rotateDeg: 0,
    opacity: 1,
    zIndex: 10,
    d: "M 30 113 Q 30 85 58 75 L 114 62 Q 138 58 138 81 L 138 215 Q 138 237 114 235 L 50 225 Q 30 222 30 201 Z",
    interactive: true,
    textOffsetY: -64,
    textScale: 0.76,
  },
  [-1]: {
    xPct: -98.2,
    yPx: 0,
    scale: 1,
    rotateDeg: 0,
    opacity: 1,
    zIndex: 20,
    d: "M 21 68 Q 21 44 45 39 L 123 30 Q 147 28 147 52 L 147 244 Q 147 268 123 266 L 45 258 Q 21 255 21 232 Z",
    interactive: true,
    textOffsetY: -32,
    textScale: 0.88,
  },
  [0]: {
    xPct: 0,
    yPx: 0,
    scale: 1,
    rotateDeg: 0,
    opacity: 1,
    zIndex: 30,
    d: "M 4 32 Q 4 4 32 4 L 136 4 Q 164 4 164 32 L 164 268 Q 164 296 136 296 L 32 296 Q 4 296 4 268 Z",
    interactive: true,
    textOffsetY: 0,
    textScale: 1,
  },
  [1]: {
    xPct: 98.2,
    yPx: 0,
    scale: 1,
    rotateDeg: 0,
    opacity: 1,
    zIndex: 20,
    d: "M 21 52 Q 21 28 45 30 L 123 39 Q 147 44 147 68 L 147 232 Q 147 255 123 258 L 45 266 Q 21 268 21 244 Z",
    interactive: true,
    textOffsetY: -32,
    textScale: 0.88,
  },
  [2]: {
    xPct: 181,
    yPx: 0,
    scale: 1,
    rotateDeg: 0,
    opacity: 1,
    zIndex: 10,
    d: "M 30 81 Q 30 58 54 62 L 110 75 Q 138 85 138 113 L 138 201 Q 138 222 118 225 L 54 235 Q 30 237 30 215 Z",
    interactive: true,
    textOffsetY: -64,
    textScale: 0.76,
  },
  [3]: {
    xPct: 270,
    yPx: 14,
    scale: 0.86,
    rotateDeg: 2.5,
    opacity: 0,
    zIndex: 5,
    d: "M 30 81 Q 30 58 54 62 L 110 75 Q 138 85 138 113 L 138 201 Q 138 222 118 225 L 54 235 Q 30 237 30 215 Z",
    interactive: false,
    textOffsetY: -64,
    textScale: 0.76,
  },
};

const SLOT_COORDS: Record<number, number[]> = {
  [-3]: parseSvgPathCoords(SLOT_POSES[-3].d),
  [-2]: parseSvgPathCoords(SLOT_POSES[-2].d),
  [-1]: parseSvgPathCoords(SLOT_POSES[-1].d),
  [0]: parseSvgPathCoords(SLOT_POSES[0].d),
  [1]: parseSvgPathCoords(SLOT_POSES[1].d),
  [2]: parseSvgPathCoords(SLOT_POSES[2].d),
  [3]: parseSvgPathCoords(SLOT_POSES[3].d),
};

const FALLBACK_BASE_PATH_D = SLOT_POSES[0].d;

const subscribeNoop = () => () => {};
const getServerCssMorphSupport = () => true;
const getClientCssMorphSupport = () => supportsCssSvgPathMorphing();

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

export default function HavenHero({
  ready,
  searchLocation,
  stayType,
  checkInDate = "",
  checkOutDate = "",
  dateDisplayLabel = "",

  setSearchLocation,
  setStayType,

  focusIndex,
  setFocusIndex,
  stickyActive,
  searchRef,
  heroRef,
  onSearchFocus,
}: HavenHeroProps) {
  const [isMobile, setIsMobile] = useState(false);
  const [step, setStep] = useState(2);
  const [isHeroInView, setIsHeroInView] = useState(true);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocusedWithin, setIsFocusedWithin] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [isPageVisible, setIsPageVisible] = useState(true);
  const usesNativeCssMorph = useSyncExternalStore(
    subscribeNoop,
    getClientCssMorphSupport,
    getServerCssMorphSupport
  );
  const carouselRegionRef = useRef<HTMLDivElement>(null);
  const hasInitialKickRef = useRef(false);
  const mobileTouchStartXRef = useRef<number | null>(null);
  const slotPathElementsRef = useRef<
    Map<
      number,
      {
        clipEl: SVGPathElement | null;
        outlineEl: SVGPathElement | null;
      }
    >
  >(new Map());
  const morphAnimatorRef = useRef<ReturnType<
    typeof createHeroMorphAnimator
  > | null>(null);

  const router = useRouter();

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const rmq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setPrefersReducedMotion(rmq.matches);
    update();
    rmq.addEventListener("change", update);
    return () => rmq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      setIsPageVisible(!document.hidden);
    };
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    const heroElement = heroRef.current;
    if (!heroElement || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsHeroInView(entry?.isIntersecting ?? true);
      },
      { threshold: 0.05 }
    );

    observer.observe(heroElement);
    return () => observer.disconnect();
  }, [heroRef]);

  const isAutoplayPaused = !shouldRunHeroAutoplay({
    isHeroInView,
    isHovered,
    isFocusedWithin,
    prefersReducedMotion,
    isPageVisible,
  });

  useEffect(() => {
    if (isAutoplayPaused) return;

    let intervalId: number | undefined;
    let initialTimerId: number | undefined;

    const startSteadyInterval = () => {
      intervalId = window.setInterval(() => {
        setStep((prev) => prev + 1);
      }, 1800);
    };

    if (!hasInitialKickRef.current) {
      initialTimerId = window.setTimeout(() => {
        hasInitialKickRef.current = true;
        setStep((prev) => prev + 1);
        startSteadyInterval();
      }, 300);
    } else {
      startSteadyInterval();
    }

    return () => {
      if (initialTimerId !== undefined) window.clearTimeout(initialTimerId);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [isAutoplayPaused]);

  const handleCarouselBlur = useCallback((e: FocusEvent<HTMLDivElement>) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (!carouselRegionRef.current?.contains(nextTarget)) {
      setIsFocusedWithin(false);
    }
  }, []);

  const handleSearch = () => {
    if (!searchLocation.trim()) {
      alert("Please enter destination");
      return;
    }

    const params = new URLSearchParams();
    params.set("location", searchLocation.trim());

    if (stayType.trim()) {
      params.set("type", stayType.trim());
    }

    const trimmedCheckIn = checkInDate.trim();
    const trimmedCheckOut = checkOutDate.trim();
    if (trimmedCheckIn && trimmedCheckOut && trimmedCheckOut > trimmedCheckIn) {
      params.set("checkIn", trimmedCheckIn);
      params.set("checkOut", trimmedCheckOut);
    } else if (trimmedCheckIn) {
      params.set("date", trimmedCheckIn);
    }

    router.push(`/search?${params.toString()}`);
  };

  const totalSlides = CAROUSEL_IMAGES.length;

  const renderedVirtualIndices = [
    step - 3,
    step - 2,
    step - 1,
    step,
    step + 1,
    step + 2,
    step + 3,
  ];

  const setSlotClipRef = useCallback(
    (vIndex: number, el: SVGPathElement | null) => {
      const map = slotPathElementsRef.current;
      if (el) {
        const entry = map.get(vIndex) ?? { clipEl: null, outlineEl: null };
        entry.clipEl = el;
        map.set(vIndex, entry);
      } else {
        const entry = map.get(vIndex);
        if (entry) {
          entry.clipEl = null;
          if (!entry.outlineEl) map.delete(vIndex);
        }
      }
    },
    []
  );

  const setSlotOutlineRef = useCallback(
    (vIndex: number, el: SVGPathElement | null) => {
      const map = slotPathElementsRef.current;
      if (el) {
        const entry = map.get(vIndex) ?? { clipEl: null, outlineEl: null };
        entry.outlineEl = el;
        map.set(vIndex, entry);
      } else {
        const entry = map.get(vIndex);
        if (entry) {
          entry.outlineEl = null;
          if (!entry.clipEl) map.delete(vIndex);
        }
      }
    },
    []
  );

  useIsomorphicLayoutEffect(() => {
    if (usesNativeCssMorph) {
      morphAnimatorRef.current?.destroy();
      morphAnimatorRef.current = null;
      return;
    }

    if (!morphAnimatorRef.current) {
      morphAnimatorRef.current = createHeroMorphAnimator();
    }

    const targets: MorphSlotTarget[] = [];
    for (let rel = -3; rel <= 3; rel++) {
      const vIndex = step + rel;
      const pose = SLOT_POSES[rel];
      const coords = SLOT_COORDS[rel];
      if (!pose || !coords) continue;
      const elements = slotPathElementsRef.current.get(vIndex);
      targets.push({
        key: vIndex,
        coords,
        targetD: pose.d,
        clipEl: elements?.clipEl ?? null,
        outlineEl: elements?.outlineEl ?? null,
      });
    }

    const canAnimate =
      isHeroInView && isPageVisible && !prefersReducedMotion;
    morphAnimatorRef.current.syncSlots(targets, { animate: canAnimate });
  }, [
    usesNativeCssMorph,
    step,
    isHeroInView,
    isPageVisible,
    prefersReducedMotion,
  ]);

  useEffect(() => {
    if (
      !usesNativeCssMorph &&
      (!isHeroInView || !isPageVisible || prefersReducedMotion)
    ) {
      morphAnimatorRef.current?.pauseAndSettle();
    }
  }, [usesNativeCssMorph, isHeroInView, isPageVisible, prefersReducedMotion]);

  useEffect(() => {
    return () => {
      morphAnimatorRef.current?.destroy();
      morphAnimatorRef.current = null;
    };
  }, []);

  const activeSlideIndex = ((step % totalSlides) + totalSlides) % totalSlides;

  const mobileSearchSummary = [searchLocation, dateDisplayLabel, stayType]
    .map((item) => item.trim())
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <style>{`
        @keyframes heroFadeUp {
          from { opacity: 0; transform: translateY(18px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes heroCardsIn {
          from { opacity: 0; transform: translateY(20px) scale(0.97); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }

        .hero-carousel-group {
          opacity: 0;
          animation: ${ready ? "heroCardsIn .4s cubic-bezier(.16,1,.3,1) forwards" : "none"};
        }

        .hero-search-pill {
          opacity: 0;
          animation: ${ready ? "heroFadeUp .65s cubic-bezier(.16,1,.3,1) .24s forwards" : "none"};
          transition: opacity .28s ease, transform .4s cubic-bezier(.16,1,.3,1);
        }

        .hero-search-btn {
          background: #0F3D29;
          transition: background .2s ease, transform .15s ease, box-shadow .2s ease;
        }
        .hero-search-btn:hover {
          background: #165439;
          transform: scale(1.04);
          box-shadow: 0 8px 20px rgba(15, 61, 41, 0.28);
        }
        .hero-search-btn:active {
          transform: scale(0.97);
        }

        @media (prefers-reduced-motion: reduce) {
          .hero-carousel-group,
          .hero-search-pill {
            opacity: 1;
            animation: none;
          }
        }
      `}</style>

      <section
        ref={heroRef}
        className="relative w-full overflow-x-clip bg-[#FCF1E9] pt-[58px] sm:pt-[80px]"
      >
        {/* Phone Top Flowing Artwork (/hero-mobile.webp converted from hero_mobile.png) */}
        <div className="relative w-full overflow-hidden sm:hidden">
          <picture className="block w-full">
            <img
              src="/hero-mobile.webp"
              alt="Sunlit arched balcony bedroom overlooking mountain views"
              fetchPriority="high"
              decoding="async"
              width={820}
              height={746}
              className="mx-auto block h-auto w-full max-w-[440px] select-none object-contain"
            />
          </picture>
        </div>

        {/* Tablet Top Hero Visual (sm to lg; desktop lg+ unchanged) */}
        <div className="relative hidden h-[310px] w-full overflow-hidden sm:block lg:hidden">
          <picture className="block h-full w-full">
            <img
              src="/hero.webp"
              alt="Sunlit arched balcony bedroom overlooking mountain views"
              fetchPriority="high"
              decoding="async"
              width={1686}
              height={851}
              className="h-full w-full object-cover object-[18%_35%]"
            />
          </picture>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#FCF1E9] to-transparent"
          />
        </div>

        {/* Desktop & Interactive Canvas */}
        <div className="relative mx-auto w-full max-w-[1686px] lg:min-h-[520px] lg:h-[clamp(520px,50.5vw,730px)]">
          {/* Desktop Full-Width Hero Artwork */}
          <div className="pointer-events-none absolute inset-0 hidden overflow-hidden lg:block">
            <picture className="block h-full w-full">
              <img
                src="/hero.webp"
                alt="Sunlit arched balcony bedroom overlooking mountains"
                fetchPriority="high"
                decoding="async"
                width={1686}
                height={851}
                className="h-full w-full object-cover object-[left_top]"
              />
            </picture>
            <div
              aria-hidden="true"
              className="absolute inset-y-0 right-0 w-24 bg-gradient-to-l from-[#FCF1E9] to-transparent"
            />
          </div>

          {/* Right-Hand Interactive Area (Centered Over Soft Peach Halo on Desktop) */}
          <div className="relative z-10 flex h-full w-full flex-col items-center justify-center px-1 pb-6 pt-0 sm:px-6 sm:pb-14 sm:pt-3 lg:ml-[38%] lg:w-[62%] lg:px-8 lg:pb-12 lg:pt-2 xl:ml-[37%] xl:w-[63%]">
            {/* ── Sculpted Infinite 5-Card Dome Carousel (Shared Exact Card Shapes on Mobile & Desktop) ── */}
            <div
              ref={carouselRegionRef}
              onMouseEnter={() => setIsHovered(true)}
              onMouseLeave={() => setIsHovered(false)}
              onFocusCapture={() => setIsFocusedWithin(true)}
              onBlurCapture={handleCarouselBlur}
              onTouchStart={(e) => {
                mobileTouchStartXRef.current = e.touches[0]?.clientX ?? null;
                setIsHovered(true);
              }}
              onTouchEnd={(e) => {
                const startX = mobileTouchStartXRef.current;
                const endX = e.changedTouches[0]?.clientX ?? null;
                mobileTouchStartXRef.current = null;
                setIsHovered(false);
                if (startX !== null && endX !== null) {
                  const delta = endX - startX;
                  if (delta < -32) {
                    setStep((prev) => prev + 1);
                  } else if (delta > 32) {
                    setStep((prev) => prev - 1);
                  }
                }
              }}
              onTouchCancel={() => {
                mobileTouchStartXRef.current = null;
                setIsHovered(false);
              }}
              role="region"
              aria-roledescription="carousel"
              aria-label="Featured property rooms showcase"
              className="hero-carousel-group relative -mt-2 w-full max-w-[766px] overflow-x-clip px-2 py-2 sm:mt-0 sm:px-[18px]"
            >
              {/* Maintain exact responsive aspect container sized to the 5 sculpted cards */}
              <div className="relative mx-auto aspect-[730/308] w-full max-w-[730px]">
                {renderedVirtualIndices.map((vIndex) => {
                  const rel = vIndex - step;
                  const pose = SLOT_POSES[rel];
                  if (!pose) return null;

                  const slideIndex =
                    ((vIndex % totalSlides) + totalSlides) % totalSlides;
                  const slide = CAROUSEL_IMAGES[slideIndex];
                  const clipId = `hero-card-clip-${vIndex}`;
                  const scrimId = `hero-card-scrim-${vIndex}`;
                  const shouldDisableTransition =
                    prefersReducedMotion || !isHeroInView;
                  const transitionSpec = shouldDisableTransition
                    ? "none"
                    : "transform 650ms cubic-bezier(0.22, 1, 0.36, 1), opacity 520ms cubic-bezier(0.22, 1, 0.36, 1)";
                  const pathStyle = usesNativeCssMorph
                    ? ((shouldDisableTransition
                        ? { d: `path("${pose.d}")` }
                        : {
                            d: `path("${pose.d}")`,
                            transition:
                              "d 650ms cubic-bezier(0.22, 1, 0.36, 1)",
                          }) as CSSProperties)
                    : undefined;
                  const pathDAttr = usesNativeCssMorph
                    ? pose.d
                    : FALLBACK_BASE_PATH_D;
                  const overlayTransition = shouldDisableTransition
                    ? "none"
                    : "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)";

                  return (
                    <button
                      key={vIndex}
                      type="button"
                      onClick={() => {
                        if (rel !== 0 && pose.interactive) {
                          setStep((prev) => prev + rel);
                        }
                      }}
                      tabIndex={pose.interactive ? 0 : -1}
                      aria-hidden={!pose.interactive}
                      aria-label={`View ${slide.title} in ${slide.location}`}
                      style={{
                        transform: `translate3d(${pose.xPct}%, calc(-50% + ${pose.yPx}px), 0) scale(${pose.scale}) rotate(${pose.rotateDeg}deg)`,
                        opacity: pose.opacity,
                        zIndex: pose.zIndex,
                        transition: transitionSpec,
                        willChange: isHeroInView
                          ? "transform, opacity"
                          : undefined,
                        pointerEvents: pose.interactive ? "auto" : "none",
                        filter:
                          "drop-shadow(0 12px 24px rgba(28, 25, 23, 0.16))",
                      }}
                      className="group absolute left-1/2 top-1/2 -ml-[11.507%] w-[23.014%] max-w-[168px] cursor-pointer bg-transparent p-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F3D29]"
                    >
                      <svg
                        viewBox="0 0 168 300"
                        className="block h-auto w-full overflow-visible transition-transform duration-300 group-hover:-translate-y-1.5"
                        role="img"
                        aria-label={slide.alt}
                      >
                        <defs>
                          <clipPath id={clipId}>
                            <path
                              ref={(el) => setSlotClipRef(vIndex, el)}
                              d={pathDAttr}
                              style={pathStyle}
                            />
                          </clipPath>
                          <linearGradient
                            id={scrimId}
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="#000000"
                              stopOpacity="0"
                            />
                            <stop
                              offset="35%"
                              stopColor="#000000"
                              stopOpacity="0.34"
                            />
                            <stop
                              offset="68%"
                              stopColor="#000000"
                              stopOpacity="0.78"
                            />
                            <stop
                              offset="100%"
                              stopColor="#000000"
                              stopOpacity="0.94"
                            />
                          </linearGradient>
                        </defs>
                        <g clipPath={`url(#${clipId})`}>
                          <image
                            href={slide.src}
                            x="0"
                            y="0"
                            width="168"
                            height="300"
                            preserveAspectRatio="xMidYMid slice"
                          />
                          <g
                            style={{
                              transform: `translateY(${pose.textOffsetY}px)`,
                              transition: overlayTransition,
                            }}
                          >
                            <rect
                              x="0"
                              y="182"
                              width="168"
                              height="136"
                              fill={`url(#${scrimId})`}
                            />
                            <g
                              style={{
                                transform: `scale(${pose.textScale})`,
                                transformOrigin: "84px 270px",
                                transition: overlayTransition,
                              }}
                            >
                              <text
                                x="84"
                                y="261"
                                textAnchor="middle"
                                fill="#FFFFFF"
                                fontSize="13.5"
                                fontWeight="700"
                                fontFamily="inherit"
                                letterSpacing="-0.015em"
                                style={{
                                  textShadow: "0 1px 4px rgba(0, 0, 0, 0.55)",
                                }}
                              >
                                {slide.title}
                              </text>
                              <g
                                transform={`translate(${78.5 - slide.locationWidth / 2}, 267.5) scale(0.375)`}
                                fill="none"
                                stroke="#FFFFFF"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
                                <circle cx="12" cy="10" r="3" />
                              </g>
                              <text
                                x="90"
                                y="275"
                                textAnchor="middle"
                                fill="rgba(255, 255, 255, 0.94)"
                                fontSize="9.5"
                                fontWeight="500"
                                fontFamily="inherit"
                                style={{
                                  textShadow: "0 1px 3px rgba(0, 0, 0, 0.55)",
                                }}
                              >
                                {slide.location}
                              </text>
                            </g>
                          </g>
                        </g>
                        <path
                          ref={(el) => setSlotOutlineRef(vIndex, el)}
                          d={pathDAttr}
                          style={pathStyle}
                          fill="none"
                          stroke="#FFFFFF"
                          strokeWidth="4.5"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mobile Carousel Step Dots */}
            <div className="mt-1.5 flex items-center justify-center gap-1.5 sm:hidden">
              {CAROUSEL_IMAGES.map((slide, idx) => {
                const isActive = idx === activeSlideIndex;
                return (
                  <button
                    key={slide.title}
                    type="button"
                    onClick={() =>
                      setStep((prev) => prev + (idx - activeSlideIndex))
                    }
                    aria-label={`Show ${slide.title}`}
                    aria-current={isActive ? "true" : undefined}
                    className={`rounded-full transition-all duration-300 ${
                      isActive
                        ? "h-[7px] w-5 bg-[#0F3D29]"
                        : "h-[6px] w-[6px] bg-[#CFC5BC]"
                    }`}
                  />
                );
              })}
            </div>

            {/* ── Pill Search Bar ── */}
            <div
              ref={searchRef}
              className="hero-search-pill mt-4 w-full max-w-[660px] px-4 sm:mt-7 sm:px-0"
              style={{
                opacity: stickyActive ? 0 : undefined,
                transform: stickyActive
                  ? "scale(0.94) translateY(-20px)"
                  : "scale(1) translateY(0)",
                pointerEvents: stickyActive ? "none" : "auto",
              }}
            >
              {/* Phone-Only Compact Search Pill */}
              <div className="mx-auto flex w-full max-w-[368px] items-center justify-between gap-2 rounded-full border border-[#EFE5DC] bg-white py-1.5 pl-4 pr-1.5 shadow-[0_14px_34px_-12px_rgba(28,25,23,0.16)] sm:hidden">
                <button
                  type="button"
                  onClick={onSearchFocus}
                  className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                >
                  <Search
                    size={17}
                    strokeWidth={2.1}
                    className="shrink-0 text-[#0F3D29]"
                    aria-hidden="true"
                  />
                  <span
                    className={`truncate text-[13px] ${
                      mobileSearchSummary
                        ? "font-semibold text-[#1C1917]"
                        : "font-medium text-[#57534E]"
                    }`}
                  >
                    {mobileSearchSummary ||
                      "Search destination, dates or stay type"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (searchLocation.trim()) {
                      handleSearch();
                    } else {
                      onSearchFocus();
                    }
                  }}
                  aria-label="Search stays"
                  className="hero-search-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
                >
                  <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </div>

              {/* Tablet & Desktop 3-Column Pill Search Bar (Unchanged) */}
              <div className="hidden flex-col gap-2.5 rounded-3xl border border-[#EFE5DC] bg-white p-2 shadow-[0_16px_40px_-12px_rgba(28,25,23,0.16)] sm:flex sm:flex-row sm:items-center sm:gap-0 sm:rounded-full sm:py-1.5 sm:pl-4 sm:pr-1.5">
                <div className="flex flex-1 flex-col divide-y divide-[#ECE3DA] sm:flex-row sm:items-center sm:divide-x sm:divide-y-0">
                  {searchFields.map((field, idx) => (
                    <div
                      key={field.label}
                      className={`min-w-0 flex-1 cursor-text px-3 py-2 transition-colors sm:px-4 sm:py-1.5 ${
                        idx === 0 ? "sm:flex-[1.25]" : "sm:flex-1"
                      } ${
                        focusIndex === idx
                          ? "rounded-2xl bg-[#FDF5F1] sm:rounded-full"
                          : ""
                      }`}
                      onMouseDown={(e) => {
                        if (isMobile) {
                          e.preventDefault();
                          onSearchFocus();
                          return;
                        }
                        setFocusIndex(idx);
                      }}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className="shrink-0"
                          style={{
                            color: focusIndex === idx ? "#0F3D29" : "#57534E",
                          }}
                        >
                          {field.icon}
                        </span>
                        <div className="min-w-0 flex-1 text-left">
                          <label className="sr-only">{field.label}</label>
                          <input
                            value={
                              field.label === "Destination"
                                ? searchLocation
                                : field.label === "Dates"
                                  ? dateDisplayLabel
                                  : stayType
                            }
                            onChange={(e) => {
                              if (field.label === "Destination") {
                                setSearchLocation(e.target.value);
                              } else if (field.label === "Stay Type") {
                                setStayType(e.target.value);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleSearch();
                            }}
                            placeholder={field.placeholder}
                            type="text"
                            aria-label={field.label}
                            inputMode={
                              isMobile && field.label !== "Dates"
                                ? "none"
                                : "text"
                            }
                            readOnly={
                              field.label === "Dates" || isMobile
                            }
                            onFocus={() => {
                              setFocusIndex(idx);
                              onSearchFocus();
                            }}
                            onBlur={() => setFocusIndex(null)}
                            className="w-full truncate bg-transparent text-[13.5px] font-medium text-[#1C1917] outline-none placeholder:text-[#57534E]"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={handleSearch}
                  aria-label="Search stays"
                  className="hero-search-btn flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white sm:h-11 sm:w-11 sm:rounded-full"
                >
                  <SearchIcon />
                  <span className="sm:hidden">Search</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
