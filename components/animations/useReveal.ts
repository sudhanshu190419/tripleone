"use client";

import { useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { useGSAP } from "@gsap/react";

// Module scope so every section shares one registration. `typeof window` keeps
// this a no-op during server rendering.
if (typeof window !== "undefined") {
  gsap.registerPlugin(useGSAP, ScrollTrigger);
}

export const REVEAL_EASE = "power3.out";

/**
 * Scroll-triggered entrance reveal.
 *
 * Markup contract:
 *   [data-reveal-group]                 one trigger for a batch of items
 *     [data-reveal]                     item inside the group (staggered)
 *     [data-reveal-stagger="0.1"]       optional per-group stagger override
 *     [data-reveal-scale]               optional: items ease in from 0.985
 *   [data-reveal]                       outside a group: own trigger
 *
 * The hook returns the element to attach as the animation scope. Nothing is
 * hidden in CSS, so content is always visible without JavaScript; reduced
 * motion users get no tweens and no hidden state at all.
 */
const DESKTOP = { y: 28, duration: 0.85, stagger: 0.12, start: "top 85%" };
const MOBILE = { y: 12, duration: 0.55, stagger: 0.06, start: "top 92%" };

type UseRevealOptions = {
  /** Re-run the reveals when async content changes (e.g. loaded cards). */
  deps?: unknown[];
};

export function useReveal<T extends HTMLElement = HTMLDivElement>({
  deps = [],
}: UseRevealOptions = {}) {
  const scope = useRef<T>(null);

  useGSAP(
    () => {
      const root = scope.current;
      if (!root) return;

      // Reduced motion: keep every element in its natural, visible state.
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

      const mobile = window.matchMedia("(max-width: 639px)").matches;
      const config = mobile ? MOBILE : DESKTOP;

      const reveal = (
        targets: HTMLElement[],
        trigger: Element,
        stagger: number,
        withScale = false
      ) => {
        if (!targets.length) return;

        gsap.from(targets, {
          opacity: 0,
          y: config.y,
          ...(withScale ? { scale: 0.985 } : {}),
          duration: config.duration,
          ease: REVEAL_EASE,
          stagger,
          // Hand the elements back to CSS once they have arrived.
          clearProps: "transform,opacity,visibility",
          scrollTrigger: {
            trigger,
            start: config.start,
            once: true,
          },
        });
      };

      const claimed = new Set<HTMLElement>();

      gsap.utils.toArray<HTMLElement>("[data-reveal-group]", root).forEach((group) => {
        const items = gsap.utils.toArray<HTMLElement>("[data-reveal]", group);
        if (!items.length) return;

        items.forEach((item) => claimed.add(item));

        const staggerAttr = Number(group.dataset.revealStagger);
        reveal(
          items,
          group,
          Number.isFinite(staggerAttr) && staggerAttr > 0 ? staggerAttr : config.stagger,
          group.hasAttribute("data-reveal-scale")
        );
      });

      gsap.utils
        .toArray<HTMLElement>("[data-reveal]", root)
        .filter((element) => !claimed.has(element))
        .forEach((element) => reveal([element], element, 0));
    },
    { scope, dependencies: deps, revertOnUpdate: true }
  );

  return scope;
}
