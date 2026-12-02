import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  createHeroMorphAnimator,
  evaluateHeroMorphEasing,
  formatSvgPathFromCoords,
  HERO_MORPH_COORD_COUNT,
  HERO_MORPH_DURATION_MS,
  HERO_MORPH_TOPOLOGY,
  interpolateSvgPathCoords,
  parseSvgPathCoords,
  supportsCssSvgPathMorphing,
  syncSlotPathElements,
  type AnimationFrameScheduler,
  type PathAttributeTarget,
} from "@/lib/utils/hero-carousel-morph";

const ROOT_DIR = path.resolve(__dirname, "..");

function extractHeroSlotPaths(): Array<{ slot: number; d: string }> {
  const heroSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "home", "Hero.tsx"),
    "utf8"
  );
  const matches = [
    ...heroSource.matchAll(/\[(-?\d+)\]:\s*\{[\s\S]*?d:\s*"([^"]+)"/g),
  ];
  return matches.map((m) => ({ slot: Number(m[1]), d: m[2] }));
}

function createPathSpy(): PathAttributeTarget & {
  history: string[];
  latest: string | null;
} {
  const spy = {
    history: [] as string[],
    latest: null as string | null,
    setAttribute(name: string, value: string) {
      assert.equal(name, "d");
      spy.history.push(value);
      spy.latest = value;
    },
  };
  return spy;
}

function createMockScheduler(initialNow = 1000) {
  let nowMs = initialNow;
  let nextId = 1;
  const callbacks = new Map<number, (ts: number) => void>();
  const cancelledIds: number[] = [];

  const scheduler: AnimationFrameScheduler = {
    requestFrame(cb) {
      const id = nextId++;
      callbacks.set(id, cb);
      return id;
    },
    cancelFrame(id) {
      cancelledIds.push(id);
      callbacks.delete(id);
    },
    now: () => nowMs,
  };

  return {
    scheduler,
    setNow(ts: number) {
      nowMs = ts;
    },
    pendingCount() {
      return callbacks.size;
    },
    cancelledIds,
    stepFrame(ts: number) {
      nowMs = ts;
      const entries = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of entries) {
        cb(ts);
      }
    },
  };
}

test("1 & 2. SVG path parsing and matching command topology across all 7 Hero SLOT_POSES", () => {
  const poses = extractHeroSlotPaths();
  assert.deepEqual(
    poses.map((p) => p.slot),
    [-3, -2, -1, 0, 1, 2, 3]
  );

  for (const pose of poses) {
    const cmds = (pose.d.match(/[A-Za-z]/g) ?? []).join(" ");
    assert.equal(
      cmds,
      HERO_MORPH_TOPOLOGY,
      `Slot ${pose.slot} must use canonical topology`
    );

    const coords = parseSvgPathCoords(pose.d);
    assert.equal(coords.length, HERO_MORPH_COORD_COUNT);
    assert.equal(formatSvgPathFromCoords(coords), pose.d);
  }

  assert.throws(() => parseSvgPathCoords("M 0 0 L 10 10 Z"));
  assert.throws(() => parseSvgPathCoords("M 0 0 Q 1 2 3 4 L 5 6 Z"));
});

test("3. Coordinate interpolation matches start, eased midpoint, and exact target completion", () => {
  const poses = new Map(extractHeroSlotPaths().map((p) => [p.slot, p.d]));
  const fromCoords = parseSvgPathCoords(poses.get(-1)!);
  const toCoords = parseSvgPathCoords(poses.get(0)!);

  const atStart = interpolateSvgPathCoords(fromCoords, toCoords, 0);
  assert.deepEqual(atStart, fromCoords);

  const midEased = evaluateHeroMorphEasing(0.5);
  const atMid = interpolateSvgPathCoords(fromCoords, toCoords, midEased);
  assert.ok(atMid[0] < fromCoords[0] && atMid[0] > toCoords[0]);
  assert.ok(atMid[1] < fromCoords[1] && atMid[1] > toCoords[1]);

  const atEnd = interpolateSvgPathCoords(fromCoords, toCoords, 1);
  assert.deepEqual(atEnd, toCoords);
  assert.equal(formatSvgPathFromCoords(atEnd), poses.get(0)!);
});

test("4. Cubic-bezier(0.22, 1, 0.36, 1) easing solver is non-linear and accurate", () => {
  assert.equal(evaluateHeroMorphEasing(0), 0);
  assert.equal(evaluateHeroMorphEasing(-0.2), 0);
  assert.equal(evaluateHeroMorphEasing(1), 1);
  assert.equal(evaluateHeroMorphEasing(1.4), 1);

  // Fast ease-out curve (y1=1, y2=1) must be well above linear 0.5 at t=0.5 (~0.92+)
  const t25 = evaluateHeroMorphEasing(0.25);
  const t50 = evaluateHeroMorphEasing(0.5);
  const t75 = evaluateHeroMorphEasing(0.75);
  assert.ok(t25 > 0.65 && t25 < t50);
  assert.ok(t50 > 0.85 && t50 < t75);
  assert.ok(t75 > 0.96 && t75 < 1);
});

test("5. ClipPath and white outline paths update synchronously with identical d in every frame", () => {
  const poses = new Map(extractHeroSlotPaths().map((p) => [p.slot, p.d]));
  const mock = createMockScheduler(1000);
  const animator = createHeroMorphAnimator(mock.scheduler);
  const clipSpy = createPathSpy();
  const outlineSpy = createPathSpy();

  const startCoords = parseSvgPathCoords(poses.get(-1)!);
  const targetCoords = parseSvgPathCoords(poses.get(0)!);

  syncSlotPathElements(clipSpy, outlineSpy, poses.get(-1)!);
  syncSlotPathElements(null, undefined, poses.get(0)!);
  assert.equal(clipSpy.latest, poses.get(-1)!);
  assert.equal(outlineSpy.latest, poses.get(-1)!);

  // Initial mount
  animator.syncSlots(
    [{ key: 10, coords: startCoords, targetD: poses.get(-1)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  assert.equal(clipSpy.latest, poses.get(-1)!);
  assert.equal(outlineSpy.latest, poses.get(-1)!);
  assert.equal(animator.isAnimating(), false);

  // Transition slot 10 -> center slot 0 over 650ms
  animator.syncSlots(
    [{ key: 10, coords: targetCoords, targetD: poses.get(0)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  assert.equal(animator.isAnimating(), true);

  mock.stepFrame(1000 + HERO_MORPH_DURATION_MS / 2);
  assert.equal(clipSpy.latest, outlineSpy.latest);
  assert.notEqual(clipSpy.latest, poses.get(-1)!);
  assert.notEqual(clipSpy.latest, poses.get(0)!);

  mock.stepFrame(1000 + HERO_MORPH_DURATION_MS);
  assert.equal(clipSpy.latest, poses.get(0)!);
  assert.equal(outlineSpy.latest, poses.get(0)!);
  assert.equal(animator.isAnimating(), false);
  assert.deepEqual(clipSpy.history, outlineSpy.history);
});

test("6. Rapid transition interruption starts from live mid-flight coordinates without snap-back or duplicate loops", () => {
  const poses = new Map(extractHeroSlotPaths().map((p) => [p.slot, p.d]));
  const mock = createMockScheduler(2000);
  const animator = createHeroMorphAnimator(mock.scheduler);
  const clipSpy = createPathSpy();
  const outlineSpy = createPathSpy();

  const coordsNeg1 = parseSvgPathCoords(poses.get(-1)!);
  const coords0 = parseSvgPathCoords(poses.get(0)!);
  const coordsNeg2 = parseSvgPathCoords(poses.get(-2)!);

  // Start at -1
  animator.syncSlots(
    [{ key: 5, coords: coordsNeg1, targetD: poses.get(-1)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );

  // Advance toward 0
  animator.syncSlots(
    [{ key: 5, coords: coords0, targetD: poses.get(0)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  assert.equal(mock.pendingCount(), 1);

  // Mid-flight (~150ms): card x shifts toward 4 (wider card than -1)
  mock.stepFrame(2150);
  const midCoordsBeforeInterrupt = parseSvgPathCoords(clipSpy.latest!);
  assert.ok(midCoordsBeforeInterrupt[0] < coordsNeg1[0]);

  // Interrupt immediately with reverse swipe back to -2
  animator.syncSlots(
    [{ key: 5, coords: coordsNeg2, targetD: poses.get(-2)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  // Prior rAF cancelled cleanly, only 1 loop active
  assert.equal(mock.cancelledIds.length, 1);
  assert.equal(mock.pendingCount(), 1);

  // First tiny tick after interrupt (2151ms): must start near midCoordsBeforeInterrupt, NOT coordsNeg1 (21)
  mock.stepFrame(2155);
  const afterInterruptCoords = parseSvgPathCoords(clipSpy.latest!);
  assert.ok(
    Math.abs(afterInterruptCoords[0] - midCoordsBeforeInterrupt[0]) < 2.5,
    `Expected smooth continuation from ${midCoordsBeforeInterrupt[0]}, got ${afterInterruptCoords[0]}`
  );

  // Complete second transition
  mock.stepFrame(2150 + HERO_MORPH_DURATION_MS);
  assert.equal(clipSpy.latest, poses.get(-2)!);
  assert.equal(outlineSpy.latest, poses.get(-2)!);
});

test("7 & 8. Offscreen pause settles cleanly and resumes safely; destroy() cancels active rAF", () => {
  const poses = new Map(extractHeroSlotPaths().map((p) => [p.slot, p.d]));
  const mock = createMockScheduler(3000);
  const animator = createHeroMorphAnimator(mock.scheduler);
  const clipSpy = createPathSpy();
  const outlineSpy = createPathSpy();

  const coordsNeg1 = parseSvgPathCoords(poses.get(-1)!);
  const coords0 = parseSvgPathCoords(poses.get(0)!);
  const coordsPos1 = parseSvgPathCoords(poses.get(1)!);

  animator.syncSlots(
    [{ key: 1, coords: coordsNeg1, targetD: poses.get(-1)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  animator.syncSlots(
    [{ key: 1, coords: coords0, targetD: poses.get(0)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  mock.stepFrame(3200);
  assert.equal(animator.isAnimating(), true);

  // Hero scrolls offscreen -> cancel rAF and settle shape to target
  animator.pauseAndSettle();
  assert.equal(animator.isAnimating(), false);
  assert.equal(mock.pendingCount(), 0);
  assert.equal(clipSpy.latest, poses.get(0)!);
  assert.equal(outlineSpy.latest, poses.get(0)!);

  // Resume onscreen -> next slide animates cleanly again
  mock.setNow(5000);
  animator.syncSlots(
    [{ key: 1, coords: coordsPos1, targetD: poses.get(1)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: true }
  );
  assert.equal(animator.isAnimating(), true);
  assert.equal(mock.pendingCount(), 1);

  // Unmount cleanup cancels active animation frame
  animator.destroy();
  assert.equal(animator.isAnimating(), false);
  assert.equal(mock.pendingCount(), 0);
});

test("9. Reduced-motion snaps immediately without scheduling animation frames", () => {
  const poses = new Map(extractHeroSlotPaths().map((p) => [p.slot, p.d]));
  const mock = createMockScheduler(4000);
  const animator = createHeroMorphAnimator(mock.scheduler);
  const clipSpy = createPathSpy();
  const outlineSpy = createPathSpy();

  animator.syncSlots(
    [{ key: 2, coords: parseSvgPathCoords(poses.get(-1)!), targetD: poses.get(-1)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: false }
  );
  animator.syncSlots(
    [{ key: 2, coords: parseSvgPathCoords(poses.get(0)!), targetD: poses.get(0)!, clipEl: clipSpy, outlineEl: outlineSpy }],
    { animate: false }
  );

  assert.equal(mock.pendingCount(), 0);
  assert.equal(animator.isAnimating(), false);
  assert.equal(clipSpy.latest, poses.get(0)!);
  assert.equal(outlineSpy.latest, poses.get(0)!);
});

test("10. Feature detection preserves CSS d transitions where supported and enables fallback only where unsupported", () => {
  // Desktop Chrome / Android Chrome / Firefox supporting CSS d: path(...)
  assert.equal(
    supportsCssSvgPathMorphing((prop, val) => prop === "d" && val === 'path("M 0 0")'),
    true
  );
  // iOS Safari / Chrome on iPhone (WebKit) lacking CSS d support
  assert.equal(supportsCssSvgPathMorphing(() => false), false);
  assert.equal(supportsCssSvgPathMorphing(), false);

  const heroSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "home", "Hero.tsx"),
    "utf8"
  );
  assert.match(heroSource, /supportsCssSvgPathMorphing\(\)/);
  assert.doesNotMatch(heroSource, /navigator\.userAgent/i);
  assert.match(heroSource, /"d 650ms cubic-bezier\(0\.22, 1, 0\.36, 1\)"/);
  assert.match(heroSource, /1800/);
});
