"use client";

import { useState } from "react";
import { ArrowUpRight, Compass } from "lucide-react";
import RoomPanoramaViewer from "./RoomPanoramaViewer";
import type { PropertyPanoramaConfig } from "@/lib/config/property-panoramas";

export interface PropertyPanoramaTriggerProps {
  panorama: PropertyPanoramaConfig;
  propertyTitle: string;
  propertyLocation?: string;
}

/**
 * Renders the "Explore in 360°" call-to-action strip near the Property Gallery
 * only for properties configured with an interactive 360° room panorama.
 */
export default function PropertyPanoramaTrigger({
  panorama,
  propertyTitle,
  propertyLocation,
}: PropertyPanoramaTriggerProps) {
  const [isOpen, setIsOpen] = useState(false);

  const subtitle = [panorama.roomLabel, propertyLocation]
    .filter(Boolean)
    .join(" · ");

  return (
    <>
      <div className="-mt-4 mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#DCE5DD] bg-gradient-to-r from-[#F6F2EA] via-[#FAF7F2] to-[#EEF5F0] px-4 py-3 shadow-[0_8px_24px_-14px_rgba(15,61,41,0.16)] sm:-mt-6 sm:mb-7 sm:px-5 sm:py-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#CBE0CE] bg-[#EAF4EC] text-[#0F3D29]">
            <Compass size={19} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-[#0F3D29] px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#FAF7F2]">
                360° View
              </span>
              {panorama.roomLabel && (
                <span className="truncate text-[13px] font-semibold text-[#17231C]">
                  {panorama.roomLabel} Panorama
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] text-[#5B544C]">
              Look around the room in an interactive 360° spherical view.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen(true)}
          className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[#0F3D29] px-4 py-2.5 text-[13px] font-semibold text-[#FAF7F2] shadow-[0_8px_20px_-6px_rgba(15,61,41,0.45)] transition-all hover:scale-[1.02] hover:bg-[#165439] active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0F3D29] sm:px-5"
        >
          <span>Explore in 360°</span>
          <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      <RoomPanoramaViewer
        panoramaUrl={panorama.panoramaUrl}
        title={propertyTitle}
        subtitle={subtitle || undefined}
        initialYaw={panorama.initialYaw}
        initialPitch={panorama.initialPitch}
        initialZoom={panorama.initialZoom}
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
      />
    </>
  );
}
