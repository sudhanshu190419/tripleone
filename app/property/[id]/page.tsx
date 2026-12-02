import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import PropertyGallery from "@/components/property/PropertyGallery";
import PropertyPanoramaTrigger from "@/components/property/PropertyPanoramaTrigger";
import PropertyInfo from "@/components/property/PropertyInfo";
import BookingCard from "@/components/property/BookingCard";
import PropertyLocationCard from "@/components/property/PropertyLocationCard";
import PropertySidebarWidgets from "@/components/property/PropertySidebarWidgets";
import SimilarStaysSection from "@/components/property/SimilarStaysSection";
import Footer from "@/components/layout/Footer";
import { getPropertyPanorama } from "@/lib/config/property-panoramas";
import { createClient } from "@/lib/supabase/server";
import { getPropertyAvailability } from "@/lib/services/availability";
import { getProperties, getPropertyById } from "@/lib/services/properties";
import type { PropertyAvailabilitySummary } from "@/lib/types/domain";
import {
  parseSearchQueryParams,
  serializeSearchQueryParams,
  type SearchDateSelection,
} from "@/lib/utils/search-filters";

export const dynamic = "force-dynamic";

export default async function PropertyPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, rawSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({}),
  ]);
  const supabase = await createClient();
  const property = await getPropertyById(id, supabase);

  if (!property) {
    notFound();
  }

  const parsedQuery = parseSearchQueryParams(rawSearchParams);
  const searchDates: SearchDateSelection = {
    checkIn: parsedQuery.filters.checkIn,
    checkOut: parsedQuery.filters.checkOut,
    date: parsedQuery.filters.date,
  };

  let initialAvailability: PropertyAvailabilitySummary | null = null;
  let initialAvailabilityError: string | null = parsedQuery.validationError;

  if (!initialAvailabilityError) {
    try {
      initialAvailability = await getPropertyAvailability(
        property.id,
        supabase,
        {
          ...searchDates,
          requireDates: true,
        }
      );
    } catch (error) {
      console.error("PropertyPage availability check failed:", error);
      initialAvailabilityError =
        "Unable to verify availability right now. Please try again.";
    }
  }

  const exploreQuery = serializeSearchQueryParams({
    type: null,
    location: null,
    date: searchDates.date ?? null,
    checkIn: searchDates.checkIn ?? null,
    checkOut: searchDates.checkOut ?? null,
    budget: null,
    availability: null,
    sort: null,
  });
  const locationSearchQuery = serializeSearchQueryParams({
    type: null,
    location: property.location,
    date: searchDates.date ?? null,
    checkIn: searchDates.checkIn ?? null,
    checkOut: searchDates.checkOut ?? null,
    budget: null,
    availability: null,
    sort: null,
  });

  // Fetch similar published stays cleanly without failing the page if secondary query returns empty
  let similarProperties: Awaited<ReturnType<typeof getProperties>>["items"] = [];
  try {
    const cityRes = await getProperties(
      {
        location: property.location,
        page: 1,
        pageSize: 8,
        sort: "Top rated",
      },
      supabase
    );
    const sameCityFiltered = cityRes.items.filter((item) => item.id !== property.id);

    if (sameCityFiltered.length >= 4) {
      similarProperties = sameCityFiltered.slice(0, 8);
    } else {
      const fallbackRes = await getProperties(
        { page: 1, pageSize: 8, sort: "Top rated" },
        supabase
      );
      const seen = new Set(sameCityFiltered.map((item) => item.id));
      seen.add(property.id);
      similarProperties = [
        ...sameCityFiltered,
        ...fallbackRes.items.filter((item) => !seen.has(item.id)),
      ].slice(0, 8);
    }
  } catch (err) {
    console.error("Failed to fetch similar properties:", err);
  }

  const panoramaConfig = getPropertyPanorama(property.id);

  return (
    <main className="min-h-screen bg-[#FAF7F2] pt-[80px] text-[#17231C]">
      <div className="mx-auto max-w-[1220px] px-4 pt-6 sm:px-6 sm:pt-8">
        {/* Existing Top 3 Images Gallery — Preserved Unchanged */}
        <PropertyGallery images={property.images || []} />

        {panoramaConfig && (
          <PropertyPanoramaTrigger
            panorama={panoramaConfig}
            propertyTitle={property.title}
            propertyLocation={property.location}
          />
        )}

        {/* Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-3 flex flex-wrap items-center gap-1.5 text-[12px] font-medium text-[#6B645C]"
        >
          <Link
            href={exploreQuery ? `/search?${exploreQuery}` : "/search"}
            className="hover:text-[#15452D] transition-colors"
          >
            Explore
          </Link>
          <ChevronRight size={13} aria-hidden="true" />
          <Link
            href={`/search?${locationSearchQuery}`}
            className="hover:text-[#15452D] transition-colors"
          >
            {property.location}
          </Link>
          <ChevronRight size={13} aria-hidden="true" />
          <span className="truncate font-semibold text-[#17231C]">{property.title}</span>
        </nav>

        {/* Mobile Booking Card above fold on small screens */}
        <div className="mb-7 block lg:hidden">
          <BookingCard
            key={`mobile-${property.id}-${searchDates.checkIn ?? ""}-${searchDates.checkOut ?? ""}-${searchDates.date ?? ""}`}
            property={property}
            searchDates={searchDates}
            initialAvailability={initialAvailability}
            initialAvailabilityError={initialAvailabilityError}
          />
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid items-start gap-8 lg:grid-cols-[1.68fr_1fr] lg:gap-10">
          <PropertyInfo property={property} />

          <aside className="min-w-0 lg:sticky lg:top-24">
            <div className="hidden lg:block">
              <BookingCard
                key={`desktop-${property.id}-${searchDates.checkIn ?? ""}-${searchDates.checkOut ?? ""}-${searchDates.date ?? ""}`}
                property={property}
                searchDates={searchDates}
                initialAvailability={initialAvailability}
                initialAvailabilityError={initialAvailabilityError}
              />
            </div>
            <PropertyLocationCard property={property} />
            <PropertySidebarWidgets
              location={property.location}
              rating={property.rating}
              reviews={property.reviews}
            />
          </aside>
        </div>
      </div>

      <SimilarStaysSection
        location={property.location}
        properties={similarProperties}
        searchDates={searchDates}
      />

      <Footer />
    </main>
  );
}
