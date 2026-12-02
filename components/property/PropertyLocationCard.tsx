import { MapPin } from "lucide-react";
import {
  buildGoogleMapsDirectionsUrl,
  buildGoogleMapsSearchUrl,
  formatPropertyAddressLines,
  hasPhysicalAddress,
  type PropertyMapsUrlInput,
} from "@/lib/utils/address";

interface PropertyLocationCardProps {
  property: PropertyMapsUrlInput & {
    location: string;
  };
}

export default function PropertyLocationCard({
  property,
}: PropertyLocationCardProps) {
  const addressLines = formatPropertyAddressLines(property);
  const showMapActions = hasPhysicalAddress(property);
  const searchUrl = showMapActions ? buildGoogleMapsSearchUrl(property) : null;
  const directionsUrl = showMapActions
    ? buildGoogleMapsDirectionsUrl(property)
    : null;

  return (
    <section
      id="location"
      aria-labelledby="property-location-heading"
      className="mt-5 scroll-mt-24 rounded-[22px] border border-[#E5DDD0] bg-white p-5 shadow-[0_10px_28px_-14px_rgba(18,40,28,0.08)] sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5DDD0] bg-[#FAF6EE] text-[#0D3D27]">
            <MapPin size={17} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <div>
            <h3
              id="property-location-heading"
              className="text-[20px] font-semibold leading-tight tracking-[-0.01em] text-[#17231C]"
              style={{
                fontFamily:
                  "var(--font-display), 'Cormorant Garamond', Georgia, serif",
              }}
            >
              Location &amp; Address
            </h3>
            {property.location && (
              <p className="mt-0.5 text-[12px] font-medium text-[#6B645C]">
                Destination: <span className="text-[#15452D]">{property.location}</span>
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-[#EDE6DA] bg-[#FAF8F4] p-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B645C]">
          Property Address
        </p>

        {addressLines.length > 0 ? (
          <address className="mt-2 space-y-1 not-italic text-[13.5px] leading-relaxed text-[#1F2D25]">
            {addressLines.map((line, index) => (
              <p
                key={`${index}-${line}`}
                className={`break-words ${
                  index === 0 ? "font-semibold text-[#17231C]" : "text-[#3F3A34]"
                }`}
              >
                {line}
              </p>
            ))}
          </address>
        ) : (
          <div className="mt-2 space-y-1 text-[13.5px] leading-relaxed text-[#4E4740]">
            {property.location && (
              <p className="font-semibold text-[#17231C]">{property.location}</p>
            )}
            <p className="text-[12.5px] text-[#6B645C]">
              Full street address is shared by the host after booking inquiry.
            </p>
          </div>
        )}
      </div>

      {(searchUrl || directionsUrl) && (
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {searchUrl && (
            <a
              href={searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-[#DFD7CA] bg-[#FAF7F2] px-3.5 py-2.5 text-center text-[12.5px] font-semibold text-[#17261E] transition-colors hover:border-[#0D3D27] hover:bg-[#F2ECE1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D3D27]"
            >
              View on Google Maps ↗
            </a>
          )}

          {directionsUrl && (
            <a
              href={directionsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-[#0D3D27] px-3.5 py-2.5 text-center text-[12.5px] font-semibold text-[#FAF6EE] transition-colors hover:bg-[#135235] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0D3D27]"
            >
              Get Directions →
            </a>
          )}
        </div>
      )}
    </section>
  );
}
