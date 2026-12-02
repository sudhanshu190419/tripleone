import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

import {
  shouldHandleViewportResize,
  shouldRunHeroAutoplay,
} from "@/lib/utils/scroll-performance";

const ROOT_DIR = path.resolve(__dirname, "..");

test("shouldHandleViewportResize ignores iOS Safari height-only toolbar resizes", () => {
  // Dynamic toolbar collapse while scrolling down
  assert.equal(shouldHandleViewportResize(390, 760, 390, 844), false);
  // Dynamic toolbar expand while scrolling back up
  assert.equal(shouldHandleViewportResize(390, 844, 390, 760), false);
  // Fractional sub-pixel rounding at constant width
  assert.equal(shouldHandleViewportResize(390.2, 760, 390.4, 844), false);
});

test("shouldHandleViewportResize accepts horizontal width and orientation changes", () => {
  // Device rotation from portrait to landscape
  assert.equal(shouldHandleViewportResize(390, 844, 844, 390), true);
  // Desktop window resize
  assert.equal(shouldHandleViewportResize(1440, 900, 1280, 900), true);
  // Uninitialized previous width or invalid next width
  assert.equal(shouldHandleViewportResize(0, 0, 390, 844), true);
  assert.equal(shouldHandleViewportResize(390, 844, 0, 844), false);
});

test("shouldRunHeroAutoplay runs only when hero is visible and interactive pauses are clear", () => {
  assert.equal(
    shouldRunHeroAutoplay({
      isHeroInView: true,
      isHovered: false,
      isFocusedWithin: false,
      prefersReducedMotion: false,
      isPageVisible: true,
    }),
    true
  );

  // Offscreen hero must pause autoplay during vertical scroll
  assert.equal(
    shouldRunHeroAutoplay({
      isHeroInView: false,
      isHovered: false,
      isFocusedWithin: false,
      prefersReducedMotion: false,
      isPageVisible: true,
    }),
    false
  );

  // Existing hover / focus / reduced-motion / background-tab pauses remain intact
  assert.equal(
    shouldRunHeroAutoplay({
      isHeroInView: true,
      isHovered: true,
      isFocusedWithin: false,
      prefersReducedMotion: false,
      isPageVisible: true,
    }),
    false
  );
  assert.equal(
    shouldRunHeroAutoplay({
      isHeroInView: true,
      isHovered: false,
      isFocusedWithin: true,
      prefersReducedMotion: false,
      isPageVisible: true,
    }),
    false
  );
  assert.equal(
    shouldRunHeroAutoplay({
      isHeroInView: true,
      isHovered: false,
      isFocusedWithin: false,
      prefersReducedMotion: true,
      isPageVisible: true,
    }),
    false
  );
  assert.equal(
    shouldRunHeroAutoplay({
      isHeroInView: true,
      isHovered: false,
      isFocusedWithin: false,
      prefersReducedMotion: false,
      isPageVisible: false,
    }),
    false
  );
});

test("optimized destination WebP assets exist and remain lightweight", async () => {
  const cities = ["delhi", "noida", "dehradun", "rishikesh"];
  for (const city of cities) {
    const filePath = path.join(ROOT_DIR, "public", "destinations", `${city}.webp`);
    assert.equal(fs.existsSync(filePath), true, `${city}.webp must exist`);

    const size = fs.statSync(filePath).size;
    assert.ok(size > 0 && size < 200 * 1024, `${city}.webp size (${size} B) must be under 200 KB`);

    const metadata = await sharp(filePath).metadata();
    assert.equal(metadata.format, "webp");
    assert.ok((metadata.width ?? 0) <= 880, `${city}.webp width must be <= 880px`);
  }
});

test("mobile scrolling optimizations are wired into Hero, SmoothScrollProvider, FilterBar, and Navbar", () => {
  const heroSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "home", "Hero.tsx"),
    "utf8"
  );
  assert.match(heroSource, /IntersectionObserver/);
  assert.match(heroSource, /shouldRunHeroAutoplay/);
  assert.match(heroSource, /supportsCssSvgPathMorphing/);
  assert.match(heroSource, /"d 650ms cubic-bezier\(0\.22, 1, 0\.36, 1\)"/);
  assert.match(heroSource, /<clipPath id=\{clipId\}>[\s\S]*?<path[\s\S]*?d=\{pathDAttr\}[\s\S]*?style=\{pathStyle\}/);
  assert.match(heroSource, /setSlotOutlineRef[\s\S]*?d=\{pathDAttr\}[\s\S]*?style=\{pathStyle\}/);
  assert.match(heroSource, /1800/);
  assert.match(heroSource, /\/destinations\/dehradun\.webp/);
  assert.match(heroSource, /\/destinations\/rishikesh\.webp/);

  const smoothScrollSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "providers", "SmoothScrollProvider.tsx"),
    "utf8"
  );
  assert.match(smoothScrollSource, /shouldHandleViewportResize/);

  const filterBarSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "haven", "FilterBar.tsx"),
    "utf8"
  );
  assert.match(filterBarSource, /top:\s*80px;/);
  assert.match(filterBarSource, /top:\s*60px;/);
  assert.match(filterBarSource, /backdrop-filter:\s*none;/);

  const navbarSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "layout", "Navbar.tsx"),
    "utf8"
  );
  assert.match(navbarSource, /transition-\[background-color,border-color\]/);
  assert.doesNotMatch(navbarSource, /\bhaven-nav\b[^`]*transition-all/);
});
