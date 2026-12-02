"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { useSmoothScroll } from "@/components/providers/SmoothScrollProvider";
import "./TripleOneIntro.css";

gsap.registerPlugin(useGSAP);

const INTRO_STORAGE_KEY = "tripleone_intro_seen";

function markIntroSeen(): void {
  try {
    window.sessionStorage.setItem(INTRO_STORAGE_KEY, "1");
  } catch {
    // Ignore storage failures in restricted browsing modes
  }
}

function shouldSkipOnClient(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.sessionStorage.getItem(INTRO_STORAGE_KEY) === "1") {
      return true;
    }
  } catch {
    // Ignore storage access failures
  }
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export default function TripleOneIntro() {
  const containerRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const completedRef = useRef(false);
  const { lockScroll, unlockScroll } = useSmoothScroll();

  const [dismissed, setDismissed] = useState(false);

  const finishIntro = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    markIntroSeen();
    setDismissed(true);
  }, []);

  const handleSkip = useCallback(() => {
    if (completedRef.current) return;
    markIntroSeen();

    if (timelineRef.current) {
      timelineRef.current.kill();
      timelineRef.current = null;
    }

    const root = containerRef.current;
    if (!root) {
      finishIntro();
      return;
    }

    gsap.to(root, {
      opacity: 0,
      duration: 0.2,
      ease: "power2.out",
      onComplete: finishIntro,
    });
  }, [finishIntro]);

  // Lock page scrolling while the splash is visible: without this the homepage
  // keeps scrolling behind the overlay and the visitor can land mid-page.
  useEffect(() => {
    if (dismissed) return;

    const body = document.body;
    const html = document.documentElement;
    const previous = {
      bodyOverflow: body.style.overflow,
      bodyPaddingRight: body.style.paddingRight,
      htmlOverflow: html.style.overflow,
    };
    const scrollbarWidth = window.innerWidth - html.clientWidth;

    // Pause Lenis as well as native overflow, so no wheel/touch inertia can
    // accumulate behind the splash.
    lockScroll();

    body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    if (scrollbarWidth > 0) {
      // Compensate for the removed scrollbar so the layout does not shift.
      body.style.paddingRight = `${scrollbarWidth}px`;
    }
    window.scrollTo(0, 0);

    return () => {
      body.style.overflow = previous.bodyOverflow;
      body.style.paddingRight = previous.bodyPaddingRight;
      html.style.overflow = previous.htmlOverflow;
      unlockScroll();
    };
  }, [dismissed, lockScroll, unlockScroll]);

  useEffect(() => {
    if (dismissed) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        handleSkip();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [dismissed, handleSkip]);

  useGSAP(
    () => {
      if (dismissed) return;
      const root = containerRef.current;
      if (!root) return;

      if (shouldSkipOnClient()) {
        finishIntro();
        return;
      }

      const spotlight = root.querySelector(".tripleone-intro-spotlight");
      const logoStage = root.querySelector(".tripleone-intro-logo-stage");
      const keyGlow = root.querySelector(".tripleone-intro-key-glow");
      const lightSweep = root.querySelector(".tripleone-intro-light-sweep");
      const keySymbol = root.querySelector("#key-symbol");
      const tripleText = root.querySelector("#triple-text");
      const oneText = root.querySelector("#one-text");
      const skipBtn = root.querySelector(".tripleone-intro-skip");

      // Initial concealed states on white backdrop
      gsap.set(spotlight, { opacity: 0.25, scale: 0.92 });
      gsap.set(keyGlow, { opacity: 0, scale: 0.78 });
      gsap.set(keySymbol, {
        opacity: 0,
        scale: 0.82,
        rotation: -28,
      });
      gsap.set(tripleText, { opacity: 0, x: -36 });
      gsap.set(oneText, { opacity: 0, x: 36 });
      gsap.set(lightSweep, { opacity: 0, xPercent: -140 });
      gsap.set(skipBtn, { opacity: 0, y: -4 });

      const tl = gsap.timeline({
        defaults: { ease: "power2.out" },
        onComplete: finishIntro,
      });
      timelineRef.current = tl;

      // Scene 1 (0–0.5s): Crisp white atmosphere & subtle warm spotlight
      tl.to(
        spotlight,
        { opacity: 0.75, scale: 1, duration: 0.5, ease: "sine.out" },
        0
      ).to(
        skipBtn,
        { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" },
        0.12
      );

      // Scene 2 (0.4–1.1s): Signature key appearance with unhurried rotation
      tl.to(
        keyGlow,
        { opacity: 0.85, scale: 1, duration: 0.6, ease: "power2.out" },
        0.4
      ).to(
        keySymbol,
        {
          opacity: 1,
          scale: 1,
          rotation: -8,
          duration: 0.7,
          ease: "power2.out",
        },
        0.4
      );

      // Scene 3 (0.85–1.5s): TRIPLE slides from left, ONE slides from right, key settles
      tl.to(
        tripleText,
        { opacity: 1, x: 0, duration: 0.55, ease: "power2.out" },
        0.85
      )
        .to(
          oneText,
          { opacity: 1, x: 0, duration: 0.5, ease: "power2.out" },
          1.0
        )
        .to(
          keySymbol,
          { rotation: 0, duration: 0.5, ease: "power2.inOut" },
          0.9
        );

      // Scene 4 (1.45–2.0s): Golden light sweep + poised hold
      tl.to(
        spotlight,
        { opacity: 1, scale: 1.06, duration: 0.5, ease: "sine.inOut" },
        1.45
      )
        .to(
          lightSweep,
          { opacity: 1, duration: 0.15, ease: "sine.out" },
          1.45
        )
        .to(
          lightSweep,
          { xPercent: 280, duration: 0.65, ease: "sine.inOut" },
          1.45
        )
        .to(
          lightSweep,
          { opacity: 0, duration: 0.18, ease: "sine.in" },
          1.9
        );

      // Scene 5 (1.95–2.45s): Smooth fade & reveal of existing homepage hero
      tl.set(root, { pointerEvents: "none" }, 1.95)
        .to(
          logoStage,
          { scale: 1.03, opacity: 0, duration: 0.45, ease: "power2.inOut" },
          1.95
        )
        .to(
          [root, skipBtn],
          { opacity: 0, duration: 0.5, ease: "power2.inOut" },
          1.95
        );
    },
    { scope: containerRef, dependencies: [dismissed, finishIntro] }
  );

  if (dismissed) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className="tripleone-intro-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="TripleOne welcome animation"
    >
      <div className="tripleone-intro-spotlight" aria-hidden="true" />

      <div className="tripleone-intro-logo-stage">
        <div className="tripleone-intro-key-glow" aria-hidden="true" />

        <div className="tripleone-intro-sweep-bounds" aria-hidden="true">
          <div className="tripleone-intro-light-sweep" />
        </div>

        <svg
          className="tripleone-intro-svg"
          xmlns="http://www.w3.org/2000/svg"
          width="427.728"
          height="238.960"
          viewBox="0 0 427.728 238.960"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="TripleOne logo"
        >
          <g id="logo-artwork" transform="translate(-4909.480,-300.699)">
            <g id="triple-text">
              <path
                id="path59"
                d="m 0,0 v -12.012 h -16.309 v -49.541 h -14.994 v 49.541 H -47.611 V 0 Z"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,4984.9596,334.45827)"
              />
              <path
                id="path60"
                d="m 0,0 h 9.295 c 2.747,0 4.808,0.671 6.182,2.017 1.373,1.344 2.06,3.244 2.06,5.699 0,2.337 -0.687,4.179 -2.06,5.524 -1.374,1.344 -3.435,2.017 -6.182,2.017 L 0,15.257 Z M 16.397,-33.846 3.596,-10.61 H 0 v -23.236 h -14.993 v 61.554 h 25.165 c 4.851,0 8.987,-0.848 12.407,-2.543 3.419,-1.696 5.976,-4.02 7.672,-6.971 1.694,-2.952 2.543,-6.24 2.543,-9.864 0,-4.093 -1.155,-7.747 -3.464,-10.96 -2.309,-3.216 -5.714,-5.496 -10.215,-6.84 L 33.32,-33.846 Z"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5015.0039,371.4016)"
              />
              <path
                id="path61"
                d="m 0,0 c 1.403,1.344 2.104,3.244 2.104,5.7 0,2.455 -0.701,4.353 -2.104,5.699 -1.402,1.344 -3.537,2.017 -6.4,2.017 h -8.156 V -2.017 H -6.4 c 2.863,0 4.998,0.672 6.4,2.017 m 14.906,-4.077 c -1.637,-2.953 -4.151,-5.335 -7.541,-7.146 -3.39,-1.813 -7.599,-2.718 -12.626,-2.718 h -9.295 v -22.097 h -14.993 v 61.554 h 24.288 c 4.91,0 9.06,-0.848 12.451,-2.543 3.39,-1.696 5.932,-4.034 7.628,-7.015 1.696,-2.981 2.543,-6.4 2.543,-10.258 0,-3.567 -0.819,-6.826 -2.455,-9.777"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5184.9883,368.47907)"
              />
              <path
                id="path62"
                d="M 0,0 H 19.642 V -11.574 H -14.993 V 49.979 H 0 Z"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5238.5325,401.09693)"
              />
              <path
                id="path63"
                d="M 0,0 V -12.451 H 20.08 V -24.025 H 0 V -37.528 H 22.71 V -49.541 H -14.993 V 12.012 H 22.71 V 0 Z"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5294.2968,350.47453)"
              />
            </g>

            <g id="one-text">
              <path
                id="path64"
                d="M 0,0 H -17.312 L -46.265,43.834 V 0 h -17.31 v 71.065 h 17.31 L -17.312,27.029 V 71.065 H 0 Z"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5249.2123,526.7128)"
              />
              <path
                id="path65"
                d="M 0,0 V -14.376 H 23.183 V -27.738 H 0 v -15.59 H 26.22 V -57.197 H -17.311 V 13.868 H 26.22 V 0 Z"
                style={{
                  display: "inline",
                  fill: "#CC8127",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5290.2435,450.44973)"
              />
            </g>

            <g id="key-symbol">
              <path
                id="path66"
                d="m 0,0 c -3.41,-3.78 -7.94,-5.67 -13.61,-5.67 -5.741,0 -10.31,1.88 -13.72,5.62 -3.41,3.75 -5.11,8.76 -5.11,15.04 0,6.34 1.7,11.369 5.11,15.079 3.41,3.711 7.979,5.571 13.72,5.571 5.67,0 10.2,-1.88 13.61,-5.62 C 3.409,26.27 5.12,21.26 5.12,14.99 5.12,8.78 3.409,3.78 0,0 m 17.92,33.71 c -3.21,5.54 -7.59,9.859 -13.16,12.96 -1.611,0.899 -3.25,1.66 -4.95,2.29 v 90.8 h -35.42 v -20.34 h 12.66 V 50.23 c -3.16,-0.77 -6.17,-1.96 -9.04,-3.56 -5.561,-3.101 -9.99,-7.42 -13.26,-12.96 -3.271,-5.53 -4.91,-11.771 -4.91,-18.72 0,-6.96 1.639,-13.22 4.91,-18.78 3.27,-5.57 7.699,-9.91 13.26,-13.01 5.57,-3.11 11.7,-4.66 18.38,-4.66 6.679,0 12.79,1.55 18.32,4.66 5.529,3.1 9.92,7.44 13.16,13.01 3.239,5.56 4.859,11.82 4.859,18.78 0,6.949 -1.599,13.19 -4.809,18.72"
                style={{
                  display: "inline",
                  fill: "#A33E1F",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5120.1015,499.04613)"
              />
              <path
                id="path67"
                d="m 0,0 v 0 c -4.214,0 -7.63,3.417 -7.63,7.631 0,4.214 3.416,7.631 7.63,7.631 4.215,0 7.631,-3.417 7.631,-7.631 C 7.631,3.417 4.215,0 0,0"
                style={{
                  display: "inline",
                  fill: "#A33E1F",
                  fillOpacity: 1,
                  fillRule: "nonzero",
                  stroke: "none",
                }}
                transform="matrix(1.3333333,0,0,-1.3333333,5102.4583,498.45893)"
              />
            </g>
          </g>
        </svg>
      </div>

      <button
        type="button"
        onClick={handleSkip}
        className="tripleone-intro-skip"
        aria-label="Skip intro animation"
      >
        <span>Skip Intro</span>
        <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}
