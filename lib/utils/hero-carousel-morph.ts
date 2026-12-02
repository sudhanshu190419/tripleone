/**
 * Cross-browser SVG path interpolation utilities for the Hero coverflow carousel.
 *
 * Desktop/Android browsers that support CSS `d: path(...)` transitions continue
 * using the pure CSS path morphing. Browsers without CSS `d` support (notably
 * iOS Safari and all WebKit-based iOS browsers) use a feature-detected
 * requestAnimationFrame interpolator operating directly on the 24 numeric
 * coordinates of the shared `M Q L Q L Q L Q Z` silhouette topology.
 */

export const HERO_MORPH_DURATION_MS = 650;
export const HERO_MORPH_TOPOLOGY = "M Q L Q L Q L Q Z";
export const HERO_MORPH_COORD_COUNT = 24;

// Cubic-bezier(0.22, 1, 0.36, 1) control points matching Hero CSS transitions
const BEZIER_X1 = 0.22;
const BEZIER_Y1 = 1;
const BEZIER_X2 = 0.36;
const BEZIER_Y2 = 1;

export interface PathAttributeTarget {
  setAttribute(name: string, value: string): void;
}

export interface AnimationFrameScheduler {
  requestFrame: (callback: (timestamp: number) => void) => number;
  cancelFrame: (id: number) => void;
  now: () => number;
}

export interface MorphSlotTarget {
  key: number;
  coords: readonly number[];
  targetD: string;
  clipEl?: PathAttributeTarget | null;
  outlineEl?: PathAttributeTarget | null;
}

interface ActiveMorphTrack {
  key: number;
  fromCoords: number[];
  toCoords: readonly number[];
  targetD: string;
}

interface SlotRecord {
  clipEl: PathAttributeTarget | null;
  outlineEl: PathAttributeTarget | null;
  currentCoords: number[];
  targetCoords: readonly number[];
  targetD: string;
}

/**
 * Feature-detects CSS `d: path(...)` support without User-Agent sniffing.
 * Returns false in WebKit/iOS Safari where CSS `d` is unsupported.
 */
export function supportsCssSvgPathMorphing(
  cssSupports?: (property: string, value: string) => boolean
): boolean {
  try {
    if (cssSupports) {
      return Boolean(cssSupports("d", 'path("M 0 0")'));
    }
    if (typeof CSS === "undefined" || typeof CSS.supports !== "function") {
      return false;
    }
    return Boolean(CSS.supports("d", 'path("M 0 0")'));
  } catch {
    return false;
  }
}

/**
 * Parses a slot SVG path string and verifies it matches the exact 9-command,
 * 24-coordinate `M Q L Q L Q L Q Z` topology used across all `SLOT_POSES`.
 */
export function parseSvgPathCoords(d: string): number[] {
  const cmds = d.match(/[A-Za-z]/g) ?? [];
  if (cmds.join(" ") !== HERO_MORPH_TOPOLOGY) {
    throw new Error(
      `Unexpected Hero SVG path topology "${cmds.join(" ")}" (expected "${HERO_MORPH_TOPOLOGY}")`
    );
  }

  const rawNums = d.match(/-?\d+(?:\.\d+)?/g) ?? [];
  if (rawNums.length !== HERO_MORPH_COORD_COUNT) {
    throw new Error(
      `Unexpected Hero SVG coordinate count ${rawNums.length} (expected ${HERO_MORPH_COORD_COUNT})`
    );
  }

  return rawNums.map((token) => {
    const value = Number(token);
    if (!Number.isFinite(value)) {
      throw new Error(`Invalid numeric coordinate "${token}" in Hero SVG path`);
    }
    return value;
  });
}

function formatCoord(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  const clean = Math.abs(rounded) < 1e-6 ? 0 : rounded;
  return String(clean);
}

/**
 * Formats 24 numeric coordinates back into the canonical `M Q L Q L Q L Q Z`
 * SVG path string without altering command structure.
 */
export function formatSvgPathFromCoords(coords: readonly number[]): string {
  if (coords.length !== HERO_MORPH_COORD_COUNT) {
    throw new Error(
      `Expected ${HERO_MORPH_COORD_COUNT} coordinates, received ${coords.length}`
    );
  }

  const c = coords.map(formatCoord);
  return (
    `M ${c[0]} ${c[1]} ` +
    `Q ${c[2]} ${c[3]} ${c[4]} ${c[5]} ` +
    `L ${c[6]} ${c[7]} ` +
    `Q ${c[8]} ${c[9]} ${c[10]} ${c[11]} ` +
    `L ${c[12]} ${c[13]} ` +
    `Q ${c[14]} ${c[15]} ${c[16]} ${c[17]} ` +
    `L ${c[18]} ${c[19]} ` +
    `Q ${c[20]} ${c[21]} ${c[22]} ${c[23]} Z`
  );
}

/**
 * Evaluates CSS `cubic-bezier(0.22, 1, 0.36, 1)` at normalized time `t` in [0, 1]
 * using Newton-Raphson with bisection fallback.
 */
export function evaluateHeroMorphEasing(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;

  const cx = 3 * BEZIER_X1;
  const bx = 3 * (BEZIER_X2 - BEZIER_X1) - cx;
  const ax = 1 - cx - bx;

  const cy = 3 * BEZIER_Y1;
  const by = 3 * (BEZIER_Y2 - BEZIER_Y1) - cy;
  const ay = 1 - cy - by;

  const sampleCurveX = (u: number) => ((ax * u + bx) * u + cx) * u;
  const sampleCurveY = (u: number) => ((ay * u + by) * u + cy) * u;
  const sampleCurveDerivativeX = (u: number) => (3 * ax * u + 2 * bx) * u + cx;

  // Solve X(u) = t
  let u = t;
  for (let i = 0; i < 8; i++) {
    const err = sampleCurveX(u) - t;
    if (Math.abs(err) < 1e-7) {
      return sampleCurveY(u);
    }
    const dx = sampleCurveDerivativeX(u);
    if (Math.abs(dx) < 1e-6) break;
    u -= err / dx;
  }

  // Fallback bisection inside [0, 1]
  let lo = 0;
  let hi = 1;
  u = t;
  for (let i = 0; i < 20 && lo < hi; i++) {
    const x = sampleCurveX(u);
    if (Math.abs(x - t) < 1e-7) break;
    if (t > x) lo = u;
    else hi = u;
    u = 0.5 * (lo + hi);
  }

  return sampleCurveY(u);
}

/**
 * Interpolates 24 coordinates between `from` and `to` using eased progress `p`.
 */
export function interpolateSvgPathCoords(
  from: readonly number[],
  to: readonly number[],
  easedProgress: number,
  out: number[] = new Array<number>(HERO_MORPH_COORD_COUNT)
): number[] {
  for (let i = 0; i < HERO_MORPH_COORD_COUNT; i++) {
    out[i] = from[i] + (to[i] - from[i]) * easedProgress;
  }
  return out;
}

export function coordsAlmostEqual(
  a: readonly number[],
  b: readonly number[]
): boolean {
  for (let i = 0; i < HERO_MORPH_COORD_COUNT; i++) {
    if (Math.abs(a[i] - b[i]) > 1e-4) return false;
  }
  return true;
}

/**
 * Updates both the `<clipPath>` `<path>` and matching white border `<path>`
 * in the exact same frame so mask and stroke never visually drift.
 */
export function syncSlotPathElements(
  clipPathEl: PathAttributeTarget | null | undefined,
  outlinePathEl: PathAttributeTarget | null | undefined,
  d: string
): void {
  if (clipPathEl) clipPathEl.setAttribute("d", d);
  if (outlinePathEl) outlinePathEl.setAttribute("d", d);
}

const defaultScheduler: AnimationFrameScheduler = {
  requestFrame: (cb) => window.requestAnimationFrame(cb),
  cancelFrame: (id) => window.cancelAnimationFrame(id),
  now: () =>
    typeof performance !== "undefined" ? performance.now() : Date.now(),
};

/**
 * Manages one shared `requestAnimationFrame` morph loop for all visible Hero
 * carousel cards on browsers without CSS `d` animation support.
 */
export function createHeroMorphAnimator(
  scheduler: AnimationFrameScheduler = defaultScheduler
) {
  const slots = new Map<number, SlotRecord>();
  let tracks: ActiveMorphTrack[] = [];
  let rafId: number | null = null;
  let startTimeMs = 0;
  let activeDurationMs = HERO_MORPH_DURATION_MS;

  const cancelPendingFrame = () => {
    if (rafId !== null) {
      scheduler.cancelFrame(rafId);
      rafId = null;
    }
  };

  const applyFinalTargets = () => {
    cancelPendingFrame();
    tracks = [];
    for (const slot of slots.values()) {
      for (let i = 0; i < HERO_MORPH_COORD_COUNT; i++) {
        slot.currentCoords[i] = slot.targetCoords[i];
      }
      syncSlotPathElements(slot.clipEl, slot.outlineEl, slot.targetD);
    }
  };

  const tick = (timestamp: number) => {
    rafId = null;
    if (tracks.length === 0) return;

    const elapsed = Math.max(0, timestamp - startTimeMs);
    const rawT =
      activeDurationMs <= 0 ? 1 : Math.min(1, elapsed / activeDurationMs);
    const easedT = evaluateHeroMorphEasing(rawT);

    if (rawT >= 1) {
      for (const track of tracks) {
        const slot = slots.get(track.key);
        if (!slot) continue;
        for (let i = 0; i < HERO_MORPH_COORD_COUNT; i++) {
          slot.currentCoords[i] = track.toCoords[i];
        }
        syncSlotPathElements(slot.clipEl, slot.outlineEl, track.targetD);
      }
      tracks = [];
      return;
    }

    for (const track of tracks) {
      const slot = slots.get(track.key);
      if (!slot) continue;
      interpolateSvgPathCoords(
        track.fromCoords,
        track.toCoords,
        easedT,
        slot.currentCoords
      );
      const nextD = formatSvgPathFromCoords(slot.currentCoords);
      syncSlotPathElements(slot.clipEl, slot.outlineEl, nextD);
    }

    rafId = scheduler.requestFrame(tick);
  };

  return {
    registerSlotElements(
      key: number,
      clipEl: PathAttributeTarget | null,
      outlineEl: PathAttributeTarget | null
    ) {
      const existing = slots.get(key);
      if (existing) {
        existing.clipEl = clipEl;
        existing.outlineEl = outlineEl;
      }
    },

    syncSlots(
      targets: readonly MorphSlotTarget[],
      options: { animate: boolean; durationMs?: number }
    ) {
      cancelPendingFrame();
      tracks = [];

      const activeKeys = new Set<number>();
      for (const target of targets) {
        activeKeys.add(target.key);
      }
      for (const existingKey of Array.from(slots.keys())) {
        if (!activeKeys.has(existingKey)) {
          slots.delete(existingKey);
        }
      }

      for (const target of targets) {
        const existing = slots.get(target.key);
        if (!existing) {
          // Brand-new offstage virtual card mounts directly at its initial pose
          const clipEl = target.clipEl ?? null;
          const outlineEl = target.outlineEl ?? null;
          slots.set(target.key, {
            clipEl,
            outlineEl,
            currentCoords: [...target.coords],
            targetCoords: target.coords,
            targetD: target.targetD,
          });
          syncSlotPathElements(clipEl, outlineEl, target.targetD);
          continue;
        }

        if (target.clipEl !== undefined) existing.clipEl = target.clipEl;
        if (target.outlineEl !== undefined) existing.outlineEl = target.outlineEl;
        existing.targetCoords = target.coords;
        existing.targetD = target.targetD;

        if (!options.animate) {
          for (let i = 0; i < HERO_MORPH_COORD_COUNT; i++) {
            existing.currentCoords[i] = target.coords[i];
          }
          syncSlotPathElements(
            existing.clipEl,
            existing.outlineEl,
            target.targetD
          );
          continue;
        }

        // Start from the live interpolated coordinates to support rapid interruption
        const startCoords = [...existing.currentCoords];
        if (coordsAlmostEqual(startCoords, target.coords)) {
          syncSlotPathElements(
            existing.clipEl,
            existing.outlineEl,
            target.targetD
          );
          continue;
        }

        tracks.push({
          key: target.key,
          fromCoords: startCoords,
          toCoords: target.coords,
          targetD: target.targetD,
        });
      }

      if (tracks.length > 0) {
        activeDurationMs = options.durationMs ?? HERO_MORPH_DURATION_MS;
        startTimeMs = scheduler.now();
        rafId = scheduler.requestFrame(tick);
      }
    },

    pauseAndSettle() {
      applyFinalTargets();
    },

    isAnimating() {
      return rafId !== null;
    },

    destroy() {
      cancelPendingFrame();
      tracks = [];
      slots.clear();
    },
  };
}
