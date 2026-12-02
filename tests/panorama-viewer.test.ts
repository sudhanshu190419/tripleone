import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

import {
  getPropertyPanorama,
  GOLF_RETREAT_PROPERTY_ID,
  PROPERTY_PANORAMAS,
} from "@/lib/config/property-panoramas";
import {
  buildPanoramaViewerConfig,
  clampHoverSensitivity,
  clampPanoramaZoom,
  clampPointerDelta,
  clampSafePitch,
  DEFAULT_HOVER_SENSITIVITY,
  DEFAULT_PANORAMA_ZOOM,
  getNextZoomLevel,
  MAX_HOVER_SENSITIVITY,
  MAX_PANORAMA_ZOOM,
  MAX_POINTER_DELTA_PX,
  MAX_SAFE_PITCH,
  MIN_HOVER_SENSITIVITY,
  MIN_PANORAMA_ZOOM,
  MIN_SAFE_PITCH,
  normalizePanoramaError,
  PANORAMA_SENSITIVITY_PRESETS,
  PANORAMA_ZOOM_STEP,
  pointerDeltaToCameraDelta,
  stepSmoothCameraDelta,
} from "@/lib/utils/panorama-viewer";

const ROOT_DIR = path.resolve(__dirname, "..");

test("Golf retreat demo panorama asset exists with exact casing and 2:1 equirectangular dimensions", async () => {
  const assetPath = path.join(ROOT_DIR, "public", "panoramas", "Elegant.webp");
  assert.equal(fs.existsSync(assetPath), true, "public/panoramas/Elegant.webp must exist");

  const entries = fs.readdirSync(path.join(ROOT_DIR, "public", "panoramas"));
  assert.ok(
    entries.includes("Elegant.webp"),
    "Exact filename Elegant.webp (case-sensitive) must be present"
  );

  const metadata = await sharp(assetPath).metadata();
  assert.equal(metadata.format, "webp");
  assert.equal(metadata.width, 7096);
  assert.equal(metadata.height, 3548);
  assert.equal(metadata.width! / metadata.height!, 2);
});

test("Property panorama mapping resolves strictly by Golf retreat UUID and stays inactive for other properties", () => {
  const golfPanorama = getPropertyPanorama(GOLF_RETREAT_PROPERTY_ID);
  assert.ok(golfPanorama, "Expected Golf retreat panorama configuration");
  assert.equal(golfPanorama.panoramaUrl, "/panoramas/Elegant.webp");

  // Handles whitespace/uppercase UUID formatting cleanly
  const normalizedLookup = getPropertyPanorama(
    `  ${GOLF_RETREAT_PROPERTY_ID.toUpperCase()}  `
  );
  assert.deepEqual(normalizedLookup, golfPanorama);

  // Must not match by title or unknown UUIDs
  assert.equal(getPropertyPanorama("Golf retreat"), null);
  assert.equal(getPropertyPanorama("74436c4a-b757-4542-92fe-06a3e6879a45"), null);
  assert.equal(getPropertyPanorama(""), null);
  assert.equal(getPropertyPanorama(null), null);
  assert.equal(getPropertyPanorama(undefined), null);
  assert.equal(Object.keys(PROPERTY_PANORAMAS).length, 1);
});

test("Panorama zoom helpers clamp within bounds and step accurately", () => {
  assert.equal(clampPanoramaZoom(undefined), DEFAULT_PANORAMA_ZOOM);
  assert.equal(clampPanoramaZoom(Number.NaN), DEFAULT_PANORAMA_ZOOM);
  assert.equal(clampPanoramaZoom(-20), MIN_PANORAMA_ZOOM);
  assert.equal(clampPanoramaZoom(150), MAX_PANORAMA_ZOOM);
  assert.equal(clampPanoramaZoom(62.4), 62);

  assert.equal(
    getNextZoomLevel(45, PANORAMA_ZOOM_STEP),
    45 + PANORAMA_ZOOM_STEP
  );
  assert.equal(
    getNextZoomLevel(95, PANORAMA_ZOOM_STEP),
    MAX_PANORAMA_ZOOM
  );
  assert.equal(
    getNextZoomLevel(5, -PANORAMA_ZOOM_STEP),
    MIN_PANORAMA_ZOOM
  );
});

test("Viewer configuration builder applies safe defaults, inertia, wheel zoom, and touch controls", () => {
  const config = buildPanoramaViewerConfig({
    initialYaw: "45deg",
    initialPitch: -0.1,
    initialZoom: 55,
  });

  assert.equal(config.defaultYaw, "45deg");
  assert.equal(config.defaultPitch, -0.1);
  assert.equal(config.defaultZoomLvl, 55);
  assert.equal(config.navbar, false);
  assert.equal(config.mousewheel, true);
  assert.equal(config.mousemove, true);
  assert.equal(config.touchmoveTwoFingers, false);
  assert.equal(config.moveInertia, 0.85);
});

test("Error normalizer translates WebGL, abort, and network errors cleanly", () => {
  assert.match(
    normalizePanoramaError(new Error("WebGL context is not supported")),
    /WebGL/i
  );
  assert.match(
    normalizePanoramaError(new Error("Request aborted")),
    /interrupted/i
  );
  assert.match(normalizePanoramaError("unexpected"), /try again/i);
});

test("RoomPanoramaViewer and RoomPanoramaCanvas enforce dynamic SSR-disabled loading, reusability, and cleanup", () => {
  const viewerSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "property", "RoomPanoramaViewer.tsx"),
    "utf8"
  );
  const canvasSource = fs.readFileSync(
    path.join(ROOT_DIR, "components", "property", "RoomPanoramaCanvas.tsx"),
    "utf8"
  );
  const propertyPageSource = fs.readFileSync(
    path.join(ROOT_DIR, "app", "property", "[id]", "page.tsx"),
    "utf8"
  );

  // Reusable viewer must not hardcode Elegant.webp and must dynamically load client-only WebGL canvas
  assert.equal(viewerSource.includes("Elegant.webp"), false);
  assert.equal(canvasSource.includes("Elegant.webp"), false);
  assert.match(viewerSource, /dynamic\s*\(\s*\(\)\s*=>\s*import\(\s*["']\.\/RoomPanoramaCanvas["']\s*\)/);
  assert.match(viewerSource, /ssr:\s*false/);
  assert.match(viewerSource, /if\s*\(\s*!isOpen\s*\)\s*\{\s*return null;/);

  // Canvas cleans up event listeners, Pointer Lock state, and PSV WebGL instance on unmount/re-init
  assert.match(canvasSource, /viewer\.destroy\(\)/);
  assert.match(canvasSource, /removeEventListener/);
  assert.match(canvasSource, /exitPointerLock/);
  assert.match(canvasSource, /requestPointerLock/);
  assert.match(canvasSource, /Explore Freely/);
  assert.match(canvasSource, /pointerlockchange/);
  assert.match(canvasSource, /before-render/);
  assert.match(canvasSource, /touch-action:\s*none/);
  assert.match(canvasSource, /cursor-grabbing/);
  assert.match(canvasSource, /Retry/);

  // Viewer modal guards Escape so exiting Pointer Lock doesn't close the entire dialog
  assert.match(viewerSource, /document\.pointerLockElement/);
  assert.match(viewerSource, /pointerLockExitedAtRef/);

  // Property page resolves panorama strictly via property.id config lookup
  assert.match(propertyPageSource, /getPropertyPanorama\(property\.id\)/);
});

test("Hover-to-Look helpers enforce safe pitch limits, sensitivity bounds, and anti-jump delta clamping", () => {
  assert.equal(clampSafePitch(0.5), 0.5);
  assert.equal(clampSafePitch(5), MAX_SAFE_PITCH);
  assert.equal(clampSafePitch(-5), MIN_SAFE_PITCH);
  assert.equal(clampSafePitch(Number.NaN), 0);

  assert.equal(clampHoverSensitivity(undefined), DEFAULT_HOVER_SENSITIVITY);
  assert.equal(clampHoverSensitivity(0.01), MIN_HOVER_SENSITIVITY);
  assert.equal(clampHoverSensitivity(10), MAX_HOVER_SENSITIVITY);
  assert.equal(PANORAMA_SENSITIVITY_PRESETS.length, 3);

  assert.equal(clampPointerDelta(500), MAX_POINTER_DELTA_PX);
  assert.equal(clampPointerDelta(-500), -MAX_POINTER_DELTA_PX);
  assert.equal(clampPointerDelta(Number.NaN), 0);

  // Moving right (dx > 0) turns yaw right (+); moving up (dy < 0) tilts pitch up (+)
  const rightUp = pointerDeltaToCameraDelta(20, -10, { sensitivity: 1 });
  assert.ok(rightUp.yaw > 0);
  assert.ok(rightUp.pitch > 0);

  const leftDown = pointerDeltaToCameraDelta(-20, 10, { sensitivity: 1 });
  assert.ok(leftDown.yaw < 0);
  assert.ok(leftDown.pitch < 0);
});

test("Smooth camera interpolation damps deltas evenly without overshoot or pitch limit oscillation", () => {
  const step1 = stepSmoothCameraDelta({
    pendingYaw: 0.4,
    pendingPitch: 0.2,
    currentYaw: 1.0,
    currentPitch: 0.0,
    elapsedMs: 16,
  });

  assert.equal(step1.hasMovement, true);
  assert.ok(step1.nextYaw > 1.0 && step1.nextYaw < 1.4);
  assert.ok(step1.nextPitch > 0.0 && step1.nextPitch < 0.2);
  assert.ok(step1.nextPendingYaw > 0 && step1.nextPendingYaw < 0.4);
  assert.ok(step1.nextPendingPitch > 0 && step1.nextPendingPitch < 0.2);

  // Hitting the upper vertical limit zeroes remaining pitch momentum immediately
  const clampedStep = stepSmoothCameraDelta({
    pendingYaw: 0,
    pendingPitch: 0.5,
    currentYaw: 0,
    currentPitch: MAX_SAFE_PITCH,
    elapsedMs: 16,
  });
  assert.equal(clampedStep.nextPitch, MAX_SAFE_PITCH);
  assert.equal(clampedStep.nextPendingPitch, 0);
});
