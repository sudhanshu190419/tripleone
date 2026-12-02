import SearchResultsClient from "@/components/haven/SearchResultsClient";
import { createClient } from "@/lib/supabase/server";
import { isServiceError } from "@/lib/services/errors";
import { getProperties } from "@/lib/services/properties";
import { parseSearchQueryParams } from "@/lib/utils/search-filters";

export const dynamic = "force-dynamic";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const {
    filters: initialFilters,
    page: initialPage,
    validationError,
  } = parseSearchQueryParams(params);

  let initialResult = {
    items: [] as Awaited<ReturnType<typeof getProperties>>["items"],
    total: 0,
    page: initialPage,
    pageSize: 24,
    totalPages: 0,
  };
  let initialError: string | null = validationError;

  if (!validationError) {
    try {
      const supabase = await createClient();
      initialResult = await getProperties(
        {
          ...initialFilters,
          page: initialPage,
          pageSize: 24,
        },
        supabase
      );
    } catch (err) {
      initialError = isServiceError(err)
        ? err.userMessage
        : "Unable to load properties for these dates right now.";
    }
  }

  return (
    <div className="relative isolate min-h-screen overflow-hidden bg-[#FAF8F5] text-[#1C1917]">
      <div className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_top_left,_rgba(224,123,84,0.10),_transparent_34%),radial-gradient(circle_at_top_right,_rgba(193,127,83,0.10),_transparent_30%),linear-gradient(180deg,_#FAF8F5_0%,_#FFFDFB_100%)]" />
      <div className="absolute left-0 top-24 -z-10 h-64 w-64 rounded-full bg-[#E07B54]/10 blur-3xl" />
      <div className="absolute right-0 top-40 -z-10 h-72 w-72 rounded-full bg-[#C17F53]/10 blur-3xl" />

      <SearchResultsClient
        properties={initialResult.items}
        initialTotal={initialResult.total}
        initialPage={initialResult.page}
        initialTotalPages={initialResult.totalPages}
        initialFilters={initialFilters}
        initialError={initialError}
      />
    </div>
  );
}
