"use client";

import { useEffect, type RefObject } from "react";

type UseCarouselAutoplayOptions = {
  /** The horizontally scrollable track. */
  trackRef: RefObject<HTMLElement | null>;
  /** How many cards the track holds. Autoplay is skipped below 2. */
  itemCount: number;
  /** Distance of one step in px (card width + gap). */
  step: number;
  /** Disable while content is loading. */
  enabled?: boolean;
  /** Delay between advances. */
  delayMs?: number;
  /** Delay before resuming after an interaction. */
  resumeMs?: number;
};

/**
 * Gentle autoplay for a native, scroll-snapping horizontal track.
 *
 * - Uses the track's own `scrollTo` (no cloned nodes, no custom ticker).
 * - Pauses on hover, keyboard focus, touch, and when the tab is hidden.
 * - Stops entirely while the carousel is offscreen.
 * - Returns to the first card instead of looping with duplicated content.
 * - Never runs for reduced-motion users or on phone-width viewports.
 */
export function useCarouselAutoplay({
  trackRef,
  itemCount,
  step,
  enabled = true,
  delayMs = 5200,
  resumeMs = 4000,
}: UseCarouselAutoplayOptions) {
  useEffect(() => {
    const track = trackRef.current;
    if (!track || !enabled || itemCount <= 1) return;

    // Motion preference and touch-width devices keep manual control only.
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const smallViewport = window.matchMedia("(max-width: 639px)");
    if (reducedMotion.matches || smallViewport.matches) return;

    // Hover / focus are scoped to the whole section so the arrow buttons pause
    // autoplay too, not just the track itself.
    const root = (track.closest("section") as HTMLElement | null) ?? track;

    let timer: number | undefined;
    let hovered = false;
    let focused = false;
    let touching = false;
    let visible = true;

    const isPaused = () => hovered || focused || touching;

    const clear = () => {
      if (timer !== undefined) {
        window.clearTimeout(timer);
        timer = undefined;
      }
    };

    const schedule = (delay = delayMs) => {
      clear();
      if (isPaused() || !visible || document.hidden) return;
      timer = window.setTimeout(advance, delay);
    };

    const scheduleIfIdle = () => schedule(resumeMs);

    const advance = () => {
      timer = undefined;
      if (isPaused() || !visible || document.hidden) return;

      const max = track.scrollWidth - track.clientWidth;
      if (max <= 8) return;

      const next = track.scrollLeft + step;
      track.scrollTo({
        left: next > max + 8 ? 0 : next,
        behavior: "smooth",
      });
      schedule();
    };

    const handlePointerEnter = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      hovered = true;
      clear();
    };
    const handlePointerLeave = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      hovered = false;
      scheduleIfIdle();
    };
    const handleFocusIn = () => {
      focused = true;
      clear();
    };
    const handleFocusOut = (event: FocusEvent) => {
      if (root.contains(event.relatedTarget as Node | null)) return;
      focused = false;
      scheduleIfIdle();
    };
    const handleTouchStart = () => {
      touching = true;
      clear();
    };
    const handleTouchEnd = () => {
      touching = false;
      scheduleIfIdle();
    };
    const handleVisibilityChange = () => {
      if (document.hidden) clear();
      else scheduleIfIdle();
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        if (visible) scheduleIfIdle();
        else clear();
      },
      { threshold: 0.25 }
    );
    observer.observe(root);

    root.addEventListener("pointerenter", handlePointerEnter);
    root.addEventListener("pointerleave", handlePointerLeave);
    root.addEventListener("focusin", handleFocusIn);
    root.addEventListener("focusout", handleFocusOut);
    root.addEventListener("touchstart", handleTouchStart, { passive: true });
    root.addEventListener("touchend", handleTouchEnd, { passive: true });
    document.addEventListener("visibilitychange", handleVisibilityChange);

    schedule();

    return () => {
      clear();
      observer.disconnect();
      root.removeEventListener("pointerenter", handlePointerEnter);
      root.removeEventListener("pointerleave", handlePointerLeave);
      root.removeEventListener("focusin", handleFocusIn);
      root.removeEventListener("focusout", handleFocusOut);
      root.removeEventListener("touchstart", handleTouchStart);
      root.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [trackRef, itemCount, step, enabled, delayMs, resumeMs]);
}
