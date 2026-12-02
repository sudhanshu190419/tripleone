import type { Metadata } from "next";
import { notFound } from "next/navigation";
import StayCategoryClient, {
  type StayCategoryQueryState,
} from "@/components/stays/StayCategoryClient";
import Footer from "@/components/layout/Footer";
import { createClient } from "@/lib/supabase/server";
import {
  getActiveStayCategoriesWithCounts,
  getStayCategoryBySlug,
  getStayCategoryLocations,
} from "@/lib/services/stayCategories";
import { getProperties } from "@/lib/services/properties";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 12;

function extractParam(
  value: string | string[] | undefined
): string | null {
  const first = Array.isArray(value) ? value[0] : value;
  const trimmed = first?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  try {
    const supabase = await createClient();
    const category = await getStayCategoryBySlug(slug, supabase);

    if (!category) {
      return {
        title: "Stay Category Not Found | TripleOne",
        robots: { index: false, follow: false },
      };
    }

    const title =
      category.seoTitle?.trim() || `${category.name} | Curated Stays | TripleOne`;
    const description =
      category.seoDescription?.trim() ||
      category.description?.trim() ||
      `Explore ${category.name} handpicked across top destinations on TripleOne.`;
    const canonicalPath = `/stays/${category.slug}`;
    const coverImage = category.coverImageUrl?.trim() || null;

    return {
      title,
      description,
      alternates: {
        canonical: canonicalPath,
      },
      openGraph: {
        title,
        description,
        url: canonicalPath,
        type: "website",
        ...(coverImage
          ? { images: [{ url: coverImage, alt: category.name }] }
          : {}),
      },
      twitter: {
        card: coverImage ? "summary_large_image" : "summary",
        title,
        description,
        ...(coverImage ? { images: [coverImage] } : {}),
      },
    };
  } catch {
    return {
      title: "Stay Categories | TripleOne",
      description: "Explore curated luxury & boutique stays across India.",
    };
  }
}

export default async function StayCategoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const [{ slug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams,
  ]);

  const supabase = await createClient();
  const category = await getStayCategoryBySlug(slug, supabase);

  if (!category) {
    notFound();
  }

  const rawPage = Number(extractParam(resolvedSearchParams.page));
  const rawCheckIn = extractParam(resolvedSearchParams.checkIn);
  const rawCheckOut = extractParam(resolvedSearchParams.checkOut);
  const rawDate = extractParam(resolvedSearchParams.date);

  const initialQuery: StayCategoryQueryState = {
    location: extractParam(resolvedSearchParams.location),
    sort: extractParam(resolvedSearchParams.sort),
    budget: extractParam(resolvedSearchParams.budget),
    date: rawCheckIn && rawCheckOut ? null : (rawDate ?? rawCheckIn),
    checkIn: rawCheckIn && rawCheckOut ? rawCheckIn : null,
    checkOut: rawCheckIn && rawCheckOut ? rawCheckOut : null,
    page: Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1,
  };

  const [locations, activeCategories] = await Promise.all([
    getStayCategoryLocations(category.slug, supabase),
    getActiveStayCategoriesWithCounts(supabase).catch(() => []),
  ]);

  const matchedLocation = initialQuery.location
    ? locations.find(
        (loc) =>
          loc.locationName.trim().toLowerCase() ===
          initialQuery.location!.trim().toLowerCase()
      ) ?? null
    : null;

  const isUnmatchedRequestedLocation = Boolean(
    initialQuery.location && !matchedLocation
  );

  const initialResult = isUnmatchedRequestedLocation
    ? {
        items: [],
        total: 0,
        page: initialQuery.page,
        pageSize: PAGE_SIZE,
        totalPages: 0,
      }
    : await getProperties(
        {
          stayCategorySlug: category.slug,
          locationId: matchedLocation?.locationId ?? null,
          sort: initialQuery.sort,
          budget: initialQuery.budget,
          date: initialQuery.date,
          checkIn: initialQuery.checkIn,
          checkOut: initialQuery.checkOut,
          page: initialQuery.page,
          pageSize: PAGE_SIZE,
        },
        supabase
      );

  const summaryMatch = activeCategories.find((c) => c.id === category.id);
  const totalCategoryPropertyCount =
    summaryMatch?.propertyCount ??
    (matchedLocation
      ? locations.reduce((acc, item) => acc + item.propertyCount, 0)
      : initialResult.total);

  const otherCategories = activeCategories.filter((c) => c.id !== category.id);

  return (
    <>
      <StayCategoryClient
        category={category}
        locations={locations}
        otherCategories={otherCategories}
        initialResult={initialResult}
        totalCategoryPropertyCount={totalCategoryPropertyCount}
        initialQuery={initialQuery}
      />
      <Footer />
    </>
  );
}
