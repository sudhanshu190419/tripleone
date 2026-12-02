"use client";

import "lenis/dist/lenis.css";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";

import { shouldHandleViewportResize } from "@/lib/utils/scroll-performance";

type ScrollToTarget = number | string | HTMLElement;
type ScrollToOptions = Parameters<Lenis["scrollTo"]>[1];

type SmoothScrollContextValue = {
  /** True while Lenis owns wheel scrolling (false for reduced-motion users). */
  isEnabled: boolean;
  /** Pause smooth scrolling until the matching unlock (ref-counted). */
  lockScroll: () => void;
  unlockScroll: () => void;
  /** Scroll programmatically, using Lenis when it is active. */
  scrollTo: (target: ScrollToTarget, options?: ScrollToOptions) => void;
};

const noop = () => {};

const SmoothScrollContext = createContext<SmoothScrollContextValue>({
  isEnabled: false,
  lockScroll: noop,
  unlockScroll: noop,
  scrollTo: noop,
});

export function useSmoothScroll() {
  return useContext(SmoothScrollContext);
}

const REFRESH_DEBOUNCE_MS = 150;
const ROUTE_REFRESH_DELAYS = [100, 350];

export default function SmoothScrollProvider({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const lenisRef = useRef<Lenis | null>(null);
  const lockCountRef = useRef(0);
  const mountRef = useRef<(() => void) | null>(null);
  const unmountRef = useRef<(() => void) | null>(null);
  const [isEnabled, setIsEnabled] = useState(false);

  const syncLockState = useCallback(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;
    if (lockCountRef.current > 0) {
      lenis.stop();
    } else {
      lenis.start();
    }
  }, []);

  const lockScroll = useCallback(() => {
    lockCountRef.current += 1;
    syncLockState();
  }, [syncLockState]);

  const unlockScroll = useCallback(() => {
    lockCountRef.current = Math.max(0, lockCountRef.current - 1);
    syncLockState();
  }, [syncLockState]);

  const scrollTo = useCallback(
    (target: ScrollToTarget, options?: ScrollToOptions) => {
      const lenis = lenisRef.current;
      if (lenis) {
        lenis.scrollTo(target, options);
        return;
      }

      // Reduced motion / pre-hydration: use the browser's own scrolling.
      if (typeof target === "number") {
        window.scrollTo({ top: target, behavior: "auto" });
        return;
      }
      const element =
        typeof target === "string"
          ? document.querySelector<HTMLElement>(target)
          : target;
      element?.scrollIntoView({ behavior: "auto" });
    },
    []
  );

  /* ── Create / destroy the single Lenis instance ─────────────────────────── */
  useEffect(() => {
    if (typeof window === "undefined") return;

    gsap.registerPlugin(ScrollTrigger);
    // Keep the mobile URL bar from triggering refreshes on every scroll.
    ScrollTrigger.config({ ignoreMobileResize: true });

    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    let dispose: (() => void) | null = null;

    const mount = () => {
      if (dispose) return;
      // Reduced motion: keep the browser's native scrolling untouched.
      if (motionQuery.matches) return;

      const lenis = new Lenis({
        duration: 1.1,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        orientation: "vertical",
        gestureOrientation: "vertical",
        smoothWheel: true,
        wheelMultiplier: 1,
        syncTouch: false,
        // Driven by gsap.ticker below — never run a second rAF loop.
        autoRaf: false,
        autoResize: true,
        // Nested scrollers (filter chips, sheets, horizontal galleries) keep
        // their own native scrolling.
        allowNestedScroll: true,
        stopInertiaOnNavigate: true,
      });

      lenisRef.current = lenis;
      if (lockCountRef.current > 0) lenis.stop();

      // ── One shared clock: Lenis ← gsap.ticker, ScrollTrigger ← Lenis scroll
      const handleLenisScroll = () => ScrollTrigger.update();
      lenis.on("scroll", handleLenisScroll);

      const tick = (time: number) => {
        lenis.raf(time * 1000);
      };
      gsap.ticker.add(tick);
      gsap.ticker.lagSmoothing(0);

      // ── Refreshes: coalesced so layout changes cannot loop
      let refreshTimer: ReturnType<typeof setTimeout> | undefined;

      const scheduleRefresh = () => {
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          refreshTimer = undefined;
          lenis.resize();
          ScrollTrigger.refresh();
        }, REFRESH_DEBOUNCE_MS);
      };

      const refreshNow = () => {
        if (refreshTimer) {
          clearTimeout(refreshTimer);
          refreshTimer = undefined;
        }
        lenis.resize();
        ScrollTrigger.refresh();
      };

      let lastBodyHeight = document.body.clientHeight;
      const resizeObserver = new ResizeObserver(() => {
        const nextHeight = document.body.clientHeight;
        if (Math.abs(nextHeight - lastBodyHeight) < 2) return;
        lastBodyHeight = nextHeight;
        scheduleRefresh();
      });
      resizeObserver.observe(document.body);

      let lastViewportWidth = window.innerWidth;
      let lastViewportHeight = window.innerHeight;
      const handleWindowResize = () => {
        const nextWidth = window.innerWidth;
        const nextHeight = window.innerHeight;
        if (
          !shouldHandleViewportResize(
            lastViewportWidth,
            lastViewportHeight,
            nextWidth,
            nextHeight
          )
        ) {
          lastViewportHeight = nextHeight;
          return;
        }
        lastViewportWidth = nextWidth;
        lastViewportHeight = nextHeight;
        scheduleRefresh();
      };
      const handleOrientationChange = () => {
        lastViewportWidth = window.innerWidth;
        lastViewportHeight = window.innerHeight;
        scheduleRefresh();
      };
      const handleWindowLoad = () => refreshNow();
      window.addEventListener("resize", handleWindowResize, { passive: true });
      window.addEventListener("orientationchange", handleOrientationChange, {
        passive: true,
      });
      window.addEventListener("load", handleWindowLoad);

      let cancelled = false;
      document.fonts?.ready
        .then(() => {
          if (!cancelled) refreshNow();
        })
        .catch(() => {
          // Font loading metrics are unavailable in some browsers.
        });

      dispose = () => {
        cancelled = true;
        if (refreshTimer) clearTimeout(refreshTimer);
        resizeObserver.disconnect();
        window.removeEventListener("resize", handleWindowResize);
        window.removeEventListener("orientationchange", handleOrientationChange);
        window.removeEventListener("load", handleWindowLoad);
        gsap.ticker.remove(tick);
        lenis.off("scroll", handleLenisScroll);
        lenis.destroy();
        lenisRef.current = null;
        // The lock counter is intentionally left alone: owners unlock in their
        // own cleanup, so a Strict Mode remount re-applies the current state.
      };

      setIsEnabled(true);
    };

    const unmount = () => {
      dispose?.();
      dispose = null;
      setIsEnabled(false);
    };

    const handleMotionPreferenceChange = () => {
      unmount();
      mount();
    };

    mountRef.current = mount;
    unmountRef.current = unmount;

    mount();
    motionQuery.addEventListener("change", handleMotionPreferenceChange);

    return () => {
      motionQuery.removeEventListener("change", handleMotionPreferenceChange);
      unmount();
      mountRef.current = null;
      unmountRef.current = null;
    };
  }, []);

  /* ── Admin screens keep native scrolling ─────────────────────────────────
     Wheel easing is pleasant on marketing pages but adds lag to dense forms
     and long tables, so Lenis is destroyed for the whole /admin area. */
  useEffect(() => {
    if (!pathname) return;

    if (pathname.startsWith("/admin")) {
      unmountRef.current?.();
      return;
    }

    mountRef.current?.();
  }, [pathname]);

  /* ── Route changes: refresh, never force scroll-to-top ──────────────────── */
  useEffect(() => {
    const lenis = lenisRef.current;
    if (!lenis) return;

    // Next.js resets scroll on navigation and restores it for back/forward.
    // Adopt whatever the browser decided instead of overriding it.
    let frame = 0;
    if (lockCountRef.current === 0) {
      frame = window.requestAnimationFrame(() => {
        lenis.scrollTo(window.scrollY, { immediate: true, force: true });
      });
    }

    // Late-loading content (images, fonts, streamed sections) can still change
    // the document height after the first paint.
    const timers = ROUTE_REFRESH_DELAYS.map((delay) =>
      window.setTimeout(() => {
        lenis.resize();
        ScrollTrigger.refresh();
      }, delay)
    );

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [pathname]);

  const value = useMemo<SmoothScrollContextValue>(
    () => ({ isEnabled, lockScroll, unlockScroll, scrollTo }),
    [isEnabled, lockScroll, unlockScroll, scrollTo]
  );

  return (
    <SmoothScrollContext.Provider value={value}>
      {children}
    </SmoothScrollContext.Provider>
  );
}
