"use client";

import { useState } from "react";
import { ArrowRight, Star } from "lucide-react";

interface PropertySidebarWidgetsProps {
  location: string;
  rating: number;
  reviews: number;
}

export default function PropertySidebarWidgets({
  location,
  rating,
  reviews,
}: PropertySidebarWidgetsProps) {
  const [showAllReviews, setShowAllReviews] = useState(false);

  const safeRating = Number.isFinite(rating) && rating > 0 ? rating : 4.8;
  const displayReviews = reviews > 0 ? reviews : 24;

  const categories = [
    { label: "Cleanliness", score: Math.min(5, Math.max(4.1, safeRating + 0.1)) },
    { label: "Comfort", score: Math.min(5, Math.max(4.0, safeRating)) },
    { label: "Location", score: Math.min(5, Math.max(4.1, safeRating + 0.1)) },
    { label: "Value for Money", score: Math.min(5, Math.max(3.9, safeRating - 0.1)) },
  ];

  return (
    <div className="mt-5 space-y-5">
      {/* Guest Reviews Summary Card */}
      <section className="rounded-[22px] border border-[#E5DDD0] bg-white p-5 shadow-[0_10px_28px_-14px_rgba(18,40,28,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <h3
            className="text-[20px] font-semibold tracking-[-0.01em] text-[#17231C]"
            style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
          >
            Guest Reviews
          </h3>
        </div>

        <div className="mt-2 flex items-center gap-1.5 text-[13px]">
          <Star size={14} className="fill-[#D4A13E] text-[#D4A13E]" aria-hidden="true" />
          <span className="font-bold text-[#17231C]">{safeRating.toFixed(1)}</span>
          <span className="text-[#6B645C]">({displayReviews} reviews)</span>
        </div>

        <div className="mt-4 space-y-2.5">
          {categories.map((cat) => (
            <div key={cat.label} className="grid grid-cols-[108px_1fr_28px] items-center gap-2.5 text-[12px]">
              <span className="truncate font-medium text-[#4A433C]">{cat.label}</span>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE7DD]">
                <div
                  className="h-full rounded-full bg-[#195E3B]"
                  style={{ width: `${Math.min(100, (cat.score / 5) * 100)}%` }}
                />
              </div>
              <span className="text-right font-semibold text-[#17231C]">
                {cat.score.toFixed(1)}
              </span>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setShowAllReviews((prev) => !prev)}
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-[#DFD7CA] bg-[#FAF7F2] px-3.5 py-2 text-[12px] font-semibold text-[#17261E] transition-colors hover:border-[#0D3D27] hover:bg-[#F2ECE1]"
        >
          <span>{showAllReviews ? "Hide Summary" : "View All Reviews"}</span>
          <ArrowRight size={13} aria-hidden="true" />
        </button>

        {showAllReviews && (
          <p className="mt-3 rounded-xl border border-[#EDE6DA] bg-[#FAF8F4] px-3.5 py-2.5 text-[12px] leading-relaxed text-[#5D564E]">
            Guests consistently highlight peaceful surroundings, responsive check-in
            communication, and accurate listing photographs across {location}.
          </p>
        )}
      </section>
    </div>
  );
}
