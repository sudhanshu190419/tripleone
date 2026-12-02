export const MIN_PANORAMA_ZOOM = 0;
export const MAX_PANORAMA_ZOOM = 100;
export const DEFAULT_PANORAMA_ZOOM = 45;
export const PANORAMA_ZOOM_STEP = 18;

export const MIN_SAFE_PITCH = -1.22; // ~ -70 degrees
export const MAX_SAFE_PITCH = 1.22; // ~ +70 degrees

export const MIN_HOVER_SENSITIVITY = 0.25;
export const MAX_HOVER_SENSITIVITY = 2.0;
export const DEFAULT_HOVER_SENSITIVITY = 0.75;

export const HOVER_RADIANS_PER_PIXEL = 0.0022;
export const POINTER_LOCK_RADIANS_PER_PIXEL = 0.002;
export const MAX_POINTER_DELTA_PX = 96;
export const HOVER_DAMPING_PER_SEC = 14;
export const CAMERA_DELTA_EPSILON = 1e-5;

export interface SensitivityPreset {
  id: "subtle" | "balanced" | "responsive";
  label: string;
  value: number;
}

export const PANORAMA_SENSITIVITY_PRESETS: readonly SensitivityPreset[] =
  Object.freeze([
    { id: "subtle", label: "Slow", value: 0.45 },
    { id: "balanced", label: "Medium", value: 0.75 },
    { id: "responsive", label: "Fast", value: 1.15 },
  ]);

/**
 * Clamps a zoom level into Photo Sphere Viewer's [0, 100] range.
 */
export function clampPanoramaZoom(zoom?: number): number {
  if (typeof zoom !== "number" || !Number.isFinite(zoom)) {
    return DEFAULT_PANORAMA_ZOOM;
  }
  return Math.min(
    MAX_PANORAMA_ZOOM,
    Math.max(MIN_PANORAMA_ZOOM, Math.round(zoom))
  );
}

/**
 * Computes the next discrete zoom level after applying a +/- step delta.
 */
export function getNextZoomLevel(currentZoom: number, delta: number): number {
  const safeCurrent = clampPanoramaZoom(currentZoom);
  return clampPanoramaZoom(safeCurrent + delta);
}

/**
 * Clamps vertical pitch angle inside safe indoor viewing limits to avoid
 * ceiling/floor gimbal disorientation during hover or pointer-lock movement.
 */
export function clampSafePitch(pitch: number): number {
  if (typeof pitch !== "number" || !Number.isFinite(pitch)) {
    return 0;
  }
  return Math.min(MAX_SAFE_PITCH, Math.max(MIN_SAFE_PITCH, pitch));
}

/**
 * Clamps configurable mouse-look sensitivity into a predictable comfort range.
 */
export function clampHoverSensitivity(sensitivity?: number): number {
  if (typeof sensitivity !== "number" || !Number.isFinite(sensitivity)) {
    return DEFAULT_HOVER_SENSITIVITY;
  }
  return Math.min(
    MAX_HOVER_SENSITIVITY,
    Math.max(MIN_HOVER_SENSITIVITY, sensitivity)
  );
}

/**
 * Prevents sudden camera jumps caused by erratic browser pointer jumps or
 * cursor re-entry across window boundaries.
 */
export function clampPointerDelta(deltaPx: number): number {
  if (typeof deltaPx !== "number" || !Number.isFinite(deltaPx)) {
    return 0;
  }
  return Math.min(
    MAX_POINTER_DELTA_PX,
    Math.max(-MAX_POINTER_DELTA_PX, deltaPx)
  );
}

/**
 * Converts pointer pixel movement (dx right+, dy down+) into spherical camera
 * angle deltas where moving mouse right rotates yaw right (+) and moving mouse
 * up rotates pitch up (+).
 */
export function pointerDeltaToCameraDelta(
  deltaX: number,
  deltaY: number,
  options?: {
    sensitivity?: number;
    pointerLocked?: boolean;
  }
): { yaw: number; pitch: number } {
  const sensitivity = clampHoverSensitivity(options?.sensitivity);
  const scale =
    (options?.pointerLocked
      ? POINTER_LOCK_RADIANS_PER_PIXEL
      : HOVER_RADIANS_PER_PIXEL) * sensitivity;

  const safeDx = clampPointerDelta(deltaX);
  const safeDy = clampPointerDelta(deltaY);

  return {
    yaw: safeDx * scale,
    pitch: -safeDy * scale,
  };
}

export interface SmoothCameraStepInput {
  pendingYaw: number;
  pendingPitch: number;
  currentYaw: number;
  currentPitch: number;
  elapsedMs: number;
}

export interface SmoothCameraStepResult {
  nextYaw: number;
  nextPitch: number;
  nextPendingYaw: number;
  nextPendingPitch: number;
  hasMovement: boolean;
}

/**
 * Applies frame-rate-independent exponential damping over pending camera
 * deltas so mouse hover and pointer lock motion feel smooth with zero drift
 * or oscillation.
 */
export function stepSmoothCameraDelta({
  pendingYaw,
  pendingPitch,
  currentYaw,
  currentPitch,
  elapsedMs,
}: SmoothCameraStepInput): SmoothCameraStepResult {
  const safeElapsed = Math.min(Math.max(elapsedMs || 0, 1), 64) / 1000;
  const blend = 1 - Math.exp(-HOVER_DAMPING_PER_SEC * safeElapsed);

  const stepYaw = pendingYaw * blend;
  const stepPitch = pendingPitch * blend;

  const nextYaw = currentYaw + stepYaw;
  const clampedPitch = clampSafePitch(currentPitch + stepPitch);
  const hitPitchLimit =
    (clampedPitch === MAX_SAFE_PITCH && stepPitch > 0) ||
    (clampedPitch === MIN_SAFE_PITCH && stepPitch < 0);

  const remYawRaw = pendingYaw - stepYaw;
  const remPitchRaw = hitPitchLimit ? 0 : pendingPitch - stepPitch;

  const nextPendingYaw =
    Math.abs(remYawRaw) < CAMERA_DELTA_EPSILON ? 0 : remYawRaw;
  const nextPendingPitch =
    Math.abs(remPitchRaw) < CAMERA_DELTA_EPSILON ? 0 : remPitchRaw;

  const hasMovement =
    Math.abs(stepYaw) >= CAMERA_DELTA_EPSILON ||
    Math.abs(clampedPitch - currentPitch) >= CAMERA_DELTA_EPSILON;

  return {
    nextYaw,
    nextPitch: clampedPitch,
    nextPendingYaw,
    nextPendingPitch,
    hasMovement,
  };
}

export interface PanoramaViewerOptionInput {
  initialYaw?: number | string;
  initialPitch?: number | string;
  initialZoom?: number;
}

/**
 * Builds consistent, reusable Photo Sphere Viewer options for equirectangular
 * interior room panoramas while disabling PSV's built-in dark navbar.
 */
export function buildPanoramaViewerConfig(options: PanoramaViewerOptionInput) {
  return {
    defaultYaw: options.initialYaw ?? 0,
    defaultPitch: options.initialPitch ?? 0,
    defaultZoomLvl: clampPanoramaZoom(options.initialZoom),
    minFov: 30,
    maxFov: 95,
    moveSpeed: 1.15,
    zoomSpeed: 1.2,
    moveInertia: 0.85,
    mousewheel: true,
    mousewheelCtrlKey: false,
    mousemove: true,
    touchmoveTwoFingers: false,
    fisheye: false,
    canvasBackground: "#161B18",
    loadingTxt: "",
    navbar: false as const,
    keyboard: "fullscreen" as const,
  };
}

/**
 * Maps internal WebGL or network failures to a helpful visitor-facing message.
 */
export function normalizePanoramaError(error: unknown): string {
  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    if (msg.includes("webgl")) {
      return "360° interactive rendering requires WebGL, which is unavailable on this browser or device.";
    }
    if (msg.includes("abort")) {
      return "Panorama loading was interrupted. Please try again.";
    }
  }
  return "We couldn't load the 360° room view right now. Please check your connection and try again.";
}
