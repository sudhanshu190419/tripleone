"use client";

import { useEffect, useState } from "react";
import ExploreDestinationsHeader from "./destinations/ExploreDestinationsHeader";
import ExploreDestinationsRows, {
  EXPLORE_DESTINATIONS,
} from "./destinations/ExploreDestinationsRows";
import FindYourPerfectStay from "./destinations/FindYourPerfectStay";
import type { FilterValues } from "@/components/haven/FilterBar";
import { getProperties } from "@/lib/services/properties";
import type { Property } from "@/lib/types/domain";

export default function HomeSections({
  filters,
}: {
  filters: FilterValues;
}) {
  const [propertiesByCity, setPropertiesByCity] = useState<
    Record<string, Property[]>
  >({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    const fetchHomeSections = async () => {
      setLoading(true);
      try {
        const selectedLocation = filters.location?.trim().toLowerCase() ?? "";

        const cityPromises = EXPLORE_DESTINATIONS.map((city) => {
          const matchesSelected =
            !selectedLocation ||
            selectedLocation.includes(city.query.toLowerCase()) ||
            city.query.toLowerCase().includes(selectedLocation);

          if (!matchesSelected) {
            return Promise.resolve({ items: [] as Property[] });
          }

          return getProperties({
            ...filters,
            location: city.query,
            page: 1,
            pageSize: 12,
          });
        });

        const cityResults = await Promise.all(cityPromises);

        if (!active) return;

        const nextByCity: Record<string, Property[]> = {};
        EXPLORE_DESTINATIONS.forEach((city, idx) => {
          nextByCity[city.id] = cityResults[idx]?.items ?? [];
        });

        setPropertiesByCity(nextByCity);
      } catch (error) {
        console.error("Failed to load homepage properties:", error);
        if (!active) return;
        setPropertiesByCity({});
      } finally {
        if (active) setLoading(false);
      }
    };

    void fetchHomeSections();

    return () => {
      active = false;
    };
  }, [filters]);

  return (
    <>
      <ExploreDestinationsHeader />

      <ExploreDestinationsRows
        propertiesByCity={propertiesByCity}
        loading={loading}
        selectedLocation={filters.location}
        searchDates={{
          checkIn: filters.checkIn,
          checkOut: filters.checkOut,
          date: filters.date,
        }}
      />

      <FindYourPerfectStay />
    </>
  );
}
