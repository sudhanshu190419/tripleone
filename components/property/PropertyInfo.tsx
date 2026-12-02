"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  AirVent,
  ArrowRight,
  Bath,
  BedDouble,
  Box,
  Car,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Mail,
  MapPin,
  Phone,
  Sparkles,
  Star,
  Thermometer,
  Tv,
  Utensils,
  Waves,
  Wifi,
  X,
} from "lucide-react";
import PropertyHeaderActions from "./PropertyHeaderActions";
import { formatShortPropertyAddress } from "@/lib/utils/address";

interface PropertyDetailData {
  title: string;
  location: string;
  category?: string;
  rating?: number;
  reviews?: number;
  description: string;
  images?: string[];
  amenities?: string[];
  address?: string;
  addressLine1?: string;
  addressLine2?: string;
  landmark?: string;
  locality?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  phone?: string;
  email?: string;
  checkIn?: string;
  checkOut?: string;
}

const DEFAULT_AMENITIES = [
  "Scenic View",
  "King Bed",
  "Free Wi-Fi",
  "AC",
  "Heater",
  "Private Balcony",
  "Attached Bath",
];

function resolveAmenityIcon(label: string) {
  const token = label.toLowerCase();
  if (token.includes("wifi") || token.includes("wi-fi") || token.includes("internet")) {
    return Wifi;
  }
  if (token.includes("ac") || token.includes("air")) return AirVent;
  if (token.includes("heat") || token.includes("fireplace")) return Thermometer;
  if (token.includes("bed") || token.includes("king") || token.includes("queen")) {
    return BedDouble;
  }
  if (token.includes("bath") || token.includes("tub") || token.includes("shower")) {
    return Bath;
  }
  if (token.includes("pool") || token.includes("river") || token.includes("lake") || token.includes("water")) {
    return Waves;
  }
  if (token.includes("park") || token.includes("car")) return Car;
  if (token.includes("kitchen") || token.includes("dining") || token.includes("food")) {
    return Utensils;
  }
  if (token.includes("tv")) return Tv;
  if (token.includes("coffee") || token.includes("breakfast")) return Coffee;
  return Sparkles;
}

export default function PropertyInfo({
  property,
}: {
  property: PropertyDetailData;
}) {
  const [expanded, setExpanded] = useState(false);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourIndex, setTourIndex] = useState(0);

  const safeRating =
    typeof property.rating === "number" && Number.isFinite(property.rating) && property.rating > 0
      ? property.rating
      : 4.8;
  const displayReviews =
    typeof property.reviews === "number" && property.reviews > 0 ? property.reviews : 24;

  const tourImages =
    property.images && property.images.length > 0
      ? property.images
      : ["/fallback-property.jpg"];
  const previewTourImage = tourImages[1] || tourImages[0] || "/fallback-property.jpg";

  const amenityList =
    Array.isArray(property.amenities) && property.amenities.length > 0
      ? property.amenities.slice(0, 7)
      : DEFAULT_AMENITIES;

  const rawDescription = property.description?.trim() ?? "";
  const summaryText =
    rawDescription.length > 0
      ? rawDescription.split(/(?<=[.!?])\s+/)[0]
      : `A thoughtfully designed ${property.category?.toLowerCase() || "stay"} in ${property.location}, tailored for quiet comfort and memorable hospitality.`;

  const bodyDescription =
    rawDescription.length > 0
      ? rawDescription
      : `Experience a peaceful and comfortable stay in ${property.location}. Thoughtfully maintained with welcoming interiors, reliable amenities, and responsive host support — ideal for couples, families, and travelers seeking a relaxing getaway.`;

  useEffect(() => {
    if (!tourOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTourOpen(false);
      else if (e.key === "ArrowRight") {
        setTourIndex((prev) => (prev + 1) % tourImages.length);
      } else if (e.key === "ArrowLeft") {
        setTourIndex((prev) => (prev - 1 + tourImages.length) % tourImages.length);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tourOpen, tourImages.length]);

  const hasAreaSummary = Boolean(
    property.locality?.trim() ||
      property.city?.trim() ||
      property.state?.trim()
  );
  const headerLocationLabel = hasAreaSummary
    ? formatShortPropertyAddress(property)
    : property.location;

  return (
    <div className="min-w-0 space-y-6">
      {/* Title, Share/Save & Key Badges */}
      <div>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1
            className="text-[clamp(1.95rem,3.6vw,2.75rem)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#17231C]"
            style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
          >
            {property.title}
          </h1>

          <PropertyHeaderActions title={property.title} />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2.5 text-[12.5px]">
          <a
            href="#location"
            className="inline-flex items-center gap-1.5 font-medium text-[#2A332D] underline-offset-4 transition-colors hover:text-[#12452B] hover:underline"
          >
            <MapPin size={14} className="shrink-0 text-[#12452B]" aria-hidden="true" />
            <span>{headerLocationLabel}</span>
          </a>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5DDD0] bg-[#FAF6EE] px-2.5 py-1 font-semibold text-[#17231C]">
            <Star size={12.5} className="fill-[#D4A13E] text-[#D4A13E]" aria-hidden="true" />
            {safeRating.toFixed(1)} ({displayReviews} Reviews)
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CBE0CE] bg-[#ECF5EE] px-2.5 py-1 font-semibold text-[#144B2F]">
            <CheckCircle2 size={13} aria-hidden="true" />
            Verified Stay
          </span>
        </div>

        <p className="mt-4 max-w-2xl text-[14.5px] leading-[1.65] text-[#4E4740]">
          {summaryText}
        </p>
      </div>

      {/* Horizontal Amenity Icon Bar */}
      <div className="rounded-2xl border border-[#E5DDD0] bg-white px-3 py-4 shadow-[0_6px_22px_-12px_rgba(18,40,28,0.08)]">
        <div className="grid grid-cols-3 gap-x-2 gap-y-4 sm:grid-cols-4 md:grid-cols-7">
          {amenityList.map((label, idx) => {
            const Icon = resolveAmenityIcon(label);
            return (
              <div
                key={`${label}-${idx}`}
                className="flex flex-col items-center justify-center gap-1.5 px-1 text-center"
              >
                <Icon size={20} strokeWidth={1.6} className="text-[#232F28]" aria-hidden="true" />
                <span className="text-[11.5px] font-medium leading-tight text-[#3E3832]">
                  {label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Explore in 3D / Virtual Walkthrough Feature Card */}
      <div className="grid overflow-hidden rounded-2xl border border-[#E5DDD0] bg-[#FAF5EB] shadow-[0_8px_24px_-12px_rgba(18,40,28,0.08)] sm:grid-cols-[1.15fr_1fr]">
        <div className="relative min-h-[190px] sm:min-h-[210px] overflow-hidden bg-[#E5DDD0]">
          <Image
            src={previewTourImage}
            alt={`${property.title} interactive preview`}
            fill
            sizes="(max-width: 639px) 100vw, 380px"
            loading="lazy"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-black/22" aria-hidden="true" />
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="flex flex-col items-center gap-1 rounded-full bg-black/45 px-5 py-2.5 text-white backdrop-blur-sm border border-white/25">
              <span className="text-[16px] font-semibold tracking-wide">360°</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col items-start justify-center p-5 sm:p-6">
          <div className="flex items-center gap-2 text-[#17231C]">
            <Box size={19} strokeWidth={1.7} className="text-[#15452D]" aria-hidden="true" />
            <h2
              className="text-[22px] font-semibold leading-tight"
              style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
            >
              Explore in 3D
            </h2>
          </div>

          <p className="mt-2 text-[13px] leading-[1.55] text-[#554E47]">
            Walk through the room, view every angle and get a real feel of your stay.
          </p>

          <button
            type="button"
            onClick={() => {
              setTourIndex(0);
              setTourOpen(true);
            }}
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#0D3D27] px-5 py-2.5 text-[13px] font-semibold text-[#FAF6EE] transition-colors hover:bg-[#135235]"
          >
            <span>Start Virtual Tour</span>
            <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* About This Stay */}
      <section className="pt-2">
        <h2
          className="text-[22px] font-semibold tracking-[-0.01em] text-[#17231C]"
          style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
        >
          About This Stay
        </h2>

        <div className={`relative mt-2.5 ${!expanded ? "max-h-24 overflow-hidden" : ""}`}>
          <p className="whitespace-pre-line text-[14px] leading-[1.7] text-[#4E4740]">
            {bodyDescription}
          </p>
          {!expanded && bodyDescription.length > 180 && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#FAF7F2] to-transparent" />
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="mt-2 inline-flex items-center gap-1 text-[13px] font-semibold text-[#14442C] transition-colors hover:text-[#0B2A1A]"
        >
          <span>{expanded ? "Read Less" : "Read More"}</span>
          <ChevronDown
            size={14}
            className={`transition-transform ${expanded ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </button>

        {/* Compact Check-in & Host Details Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-2xl border border-[#E6DFD3] bg-white px-4 py-3 text-[12.5px] text-[#4E4740]">
          <span className="inline-flex items-center gap-1.5">
            <Clock size={14} className="text-[#15452D]" aria-hidden="true" />
            Check-in: <strong className="font-semibold text-[#17231C]">{property.checkIn || "3:00 PM"}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock size={14} className="text-[#15452D]" aria-hidden="true" />
            Check-out: <strong className="font-semibold text-[#17231C]">{property.checkOut || "11:00 AM"}</strong>
          </span>
          {property.phone && (
            <a
              href={`tel:${property.phone}`}
              className="inline-flex items-center gap-1.5 font-medium text-[#17231C] hover:text-[#15452D]"
            >
              <Phone size={13.5} className="text-[#15452D]" aria-hidden="true" />
              {property.phone}
            </a>
          )}
          {property.email && (
            <a
              href={`mailto:${property.email}`}
              className="inline-flex items-center gap-1.5 font-medium text-[#17231C] hover:text-[#15452D]"
            >
              <Mail size={13.5} className="text-[#15452D]" aria-hidden="true" />
              {property.email}
            </a>
          )}
        </div>
      </section>

      {/* Interactive Virtual Tour Dialog */}
      {tourOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${property.title} Virtual Tour`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setTourOpen(false)}
        >
          <div
            className="relative w-full max-w-4xl overflow-hidden rounded-3xl border border-white/15 bg-[#112419] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5 text-white">
              <div>
                <p className="text-[11px] uppercase tracking-[0.18em] text-[#EAD1AC]">
                  Virtual Photo Walkthrough · {tourIndex + 1} of {tourImages.length}
                </p>
                <p className="text-sm font-semibold">{property.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setTourOpen(false)}
                aria-label="Close virtual tour"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
              >
                <X size={18} />
              </button>
            </div>

            <div className="relative h-[55vh] min-h-[300px] w-full bg-black">
              <Image
                src={tourImages[tourIndex]}
                alt={`${property.title} view ${tourIndex + 1}`}
                fill
                sizes="(max-width: 1024px) 100vw, 896px"
                className="object-contain"
              />

              {tourImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setTourIndex((prev) => (prev - 1 + tourImages.length) % tourImages.length)
                    }
                    aria-label="Previous angle"
                    className="absolute left-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
                  >
                    <ChevronLeft size={20} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setTourIndex((prev) => (prev + 1) % tourImages.length)}
                    aria-label="Next angle"
                    className="absolute right-3 top-1/2 -translate-y-1/2 flex h-10 w-10 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75"
                  >
                    <ChevronRight size={20} />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
