"use client";

import { useState } from "react";
import { Check, Heart, Share2 } from "lucide-react";

export default function PropertyHeaderActions({ title }: { title: string }) {
  const [copied, setCopied] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleShare = async () => {
    const shareUrl = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title, url: shareUrl });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      try {
        await navigator.clipboard.writeText(shareUrl);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        // Ignore clipboard errors in restricted environments
      }
    }
  };

  return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        onClick={handleShare}
        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#E2D9CB] bg-white px-3 text-[12.5px] font-medium text-[#2A332D] transition-colors hover:border-[#0D3D27] hover:text-[#0D3D27]"
      >
        {copied ? (
          <Check size={14} className="text-[#145534]" aria-hidden="true" />
        ) : (
          <Share2 size={14} aria-hidden="true" />
        )}
        <span>{copied ? "Copied" : "Share"}</span>
      </button>

      <button
        type="button"
        onClick={() => setSaved((prev) => !prev)}
        aria-pressed={saved}
        className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[12.5px] font-medium transition-colors ${
          saved
            ? "border-[#D7A99A] bg-[#FFF4F1] text-[#B8452A]"
            : "border-[#E2D9CB] bg-white text-[#2A332D] hover:border-[#0D3D27] hover:text-[#0D3D27]"
        }`}
      >
        <Heart
          size={14}
          fill={saved ? "currentColor" : "none"}
          aria-hidden="true"
        />
        <span>{saved ? "Saved" : "Save"}</span>
      </button>
    </div>
  );
}
