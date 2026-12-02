"use client";

import Link from "next/link";
import { Check, ImageIcon } from "lucide-react";
import type { StayCategory } from "@/lib/types/domain";

interface StayCategorySelectorProps {
  categories: StayCategory[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
  loading?: boolean;
  error?: string | null;
  disabled?: boolean;
}

export default function StayCategorySelector({
  categories,
  selectedIds,
  onChange,
  loading = false,
  error = null,
  disabled = false,
}: StayCategorySelectorProps) {
  const selectedSet = new Set(selectedIds);

  // Show active categories + any inactive categories currently assigned so
  // existing assignments are preserved and removable rather than silently dropped.
  const visibleCategories = categories.filter(
    (cat) => cat.isActive || selectedSet.has(cat.id)
  );

  const toggleCategory = (cat: StayCategory) => {
    if (disabled) return;
    if (selectedSet.has(cat.id)) {
      onChange(selectedIds.filter((id) => id !== cat.id));
      return;
    }
    if (!cat.isActive) {
      return;
    }
    onChange(Array.from(new Set([...selectedIds, cat.id])));
  };

  return (
    <div className="rounded-xl border border-[#EDE5DB] bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <p className="text-sm font-semibold text-neutral-900">
            Stay Categories
          </p>
          <p className="text-xs text-neutral-500">
            Assign one or more discovery categories independently of city and
            Property Type.
          </p>
        </div>
        <span className="rounded-full border border-neutral-200 bg-neutral-50 px-2.5 py-0.5 text-xs font-semibold text-neutral-700">
          {selectedIds.length} selected
        </span>
      </div>

      {error && (
        <p className="mb-3 text-xs text-red-600" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-14 rounded-xl border border-neutral-200 bg-neutral-50 animate-pulse"
            />
          ))}
        </div>
      ) : visibleCategories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50 p-4 text-center">
          <p className="text-xs text-neutral-600">
            No active Stay Categories found yet.
          </p>
          <Link
            href="/admin/settings/stay-categories"
            className="mt-2 inline-block text-xs font-semibold text-black underline"
          >
            Create Stay Categories
          </Link>
        </div>
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {visibleCategories.map((cat) => {
            const isSelected = selectedSet.has(cat.id);
            const isInactive = !cat.isActive;

            return (
              <button
                key={cat.id}
                type="button"
                disabled={disabled || (isInactive && !isSelected)}
                onClick={() => toggleCategory(cat)}
                aria-pressed={isSelected}
                className={`flex items-center justify-between gap-3 rounded-xl border p-2.5 text-left transition ${
                  isSelected
                    ? "border-black bg-[#FFF9F4] ring-1 ring-black/15"
                    : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50"
                } disabled:opacity-60`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {cat.coverImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cat.coverImageUrl}
                      alt={cat.name}
                      className="h-10 w-10 rounded-lg object-cover border border-neutral-200 shrink-0"
                    />
                  ) : (
                    <div className="h-10 w-10 rounded-lg border border-neutral-200 bg-neutral-100 flex items-center justify-center text-neutral-400 shrink-0">
                      <ImageIcon className="h-4 w-4" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-neutral-900 truncate">
                        {cat.name}
                      </span>
                      {isInactive && (
                        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 shrink-0">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-neutral-500 truncate">
                      /{cat.slug}
                    </p>
                  </div>
                </div>

                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-white ${
                    isSelected
                      ? "border-black bg-black"
                      : "border-neutral-300 bg-white"
                  }`}
                >
                  {isSelected && <Check className="h-3.5 w-3.5" />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
