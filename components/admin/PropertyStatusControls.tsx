"use client";

interface PropertyStatusControlsProps {
  isPublished: boolean;
  availability: boolean;
  onPublishedChange: (value: boolean) => void;
  onAvailabilityChange: (value: boolean) => void;
  disabled?: boolean;
}

export default function PropertyStatusControls({
  isPublished,
  availability,
  onPublishedChange,
  onAvailabilityChange,
  disabled = false,
}: PropertyStatusControlsProps) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {/* Published on Website */}
      <div className="rounded-xl border border-[#EDE5DB] bg-white p-4">
        <p className="text-sm font-semibold text-neutral-900">
          Published on Website
        </p>
        <p className="mt-1 text-xs text-neutral-500">
          Drafts are hidden from public search, discovery categories, and
          property pages.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPublishedChange(true)}
            aria-pressed={isPublished}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              isPublished
                ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
            }`}
          >
            Published
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onPublishedChange(false)}
            aria-pressed={!isPublished}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              !isPublished
                ? "border-amber-600 bg-amber-50 text-amber-800"
                : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
            }`}
          >
            Draft / Hidden
          </button>
        </div>
      </div>

      {/* Booking Availability */}
      <div className="rounded-xl border border-[#EDE5DB] bg-white p-4">
        <p className="text-sm font-semibold text-neutral-900">
          Booking Availability
        </p>
        <p className="mt-1 text-xs text-neutral-500">
          Published properties marked Currently Unavailable remain visible with
          booking disabled.
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAvailabilityChange(true)}
            aria-pressed={availability}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              availability
                ? "border-emerald-600 bg-emerald-50 text-emerald-800"
                : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
            }`}
          >
            Available
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAvailabilityChange(false)}
            aria-pressed={!availability}
            className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
              !availability
                ? "border-rose-600 bg-rose-50 text-rose-800"
                : "border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"
            }`}
          >
            Currently Unavailable
          </button>
        </div>
      </div>
    </div>
  );
}
