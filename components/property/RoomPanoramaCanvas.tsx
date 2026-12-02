"use client";

import "@photo-sphere-viewer/core/index.css";
import { Cache, events, Viewer } from "@photo-sphere-viewer/core";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Gauge,
  Loader2,
  Maximize2,
  Minimize2,
  MousePointerClick,
  RefreshCw,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import {
  buildPanoramaViewerConfig,
  clampHoverSensitivity,
  clampPanoramaZoom,
  getNextZoomLevel,
  MAX_PANORAMA_ZOOM,
  MIN_PANORAMA_ZOOM,
  normalizePanoramaError,
  PANORAMA_SENSITIVITY_PRESETS,
  PANORAMA_ZOOM_STEP,
  pointerDeltaToCameraDelta,
  stepSmoothCameraDelta,
} from "@/lib/utils/panorama-viewer";

export interface RoomPanoramaCanvasProps {
  panoramaUrl: string;
  title: string;
  subtitle?: string;
  initialYaw?: number | string;
  initialPitch?: number | string;
  initialZoom?: number;
  hoverSensitivity?: number;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onClose: () => void;
}

const MAX_ACCUMULATED_RAD = 1.25;
const JUMP_GUARD_PX = 160;

export default function RoomPanoramaCanvas({
  panoramaUrl,
  title,
  subtitle,
  initialYaw = 0,
  initialPitch = 0,
  initialZoom,
  hoverSensitivity,
  isFullscreen,
  onToggleFullscreen,
  onClose,
}: RoomPanoramaCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);
  const isReadyRef = useRef(false);

  // Interaction refs avoid React re-renders during 60-120fps mouse movement & rendering
  const pendingDeltaRef = useRef({ yaw: 0, pitch: 0 });
  const lastHoverCoordsRef = useRef<{ x: number; y: number } | null>(null);
  const isPointerInsideRef = useRef(false);
  const isDraggingRef = useRef(false);
  const isPointerLockedRef = useRef(false);
  const isResettingRef = useRef(false);

  const defaultZoom = clampPanoramaZoom(initialZoom);
  const initialSensitivityValue = clampHoverSensitivity(hoverSensitivity);

  const [sensitivityIndex, setSensitivityIndex] = useState<number>(() => {
    const matchedIdx = PANORAMA_SENSITIVITY_PRESETS.findIndex(
      (preset) => Math.abs(preset.value - initialSensitivityValue) < 0.08
    );
    return matchedIdx >= 0 ? matchedIdx : 1; // Default: Medium (0.75)
  });

  const activeSensitivityValue =
    hoverSensitivity !== undefined &&
    Math.abs(
      PANORAMA_SENSITIVITY_PRESETS[sensitivityIndex].value -
        initialSensitivityValue
    ) > 0.01 &&
    sensitivityIndex === 1
      ? initialSensitivityValue
      : PANORAMA_SENSITIVITY_PRESETS[sensitivityIndex].value;

  const sensitivityRef = useRef(activeSensitivityValue);
  useEffect(() => {
    sensitivityRef.current = activeSensitivityValue;
  }, [activeSensitivityValue]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState(defaultZoom);
  const [isDragging, setIsDragging] = useState(false);
  const [isPointerLocked, setIsPointerLocked] = useState(false);
  const [pointerLockNotice, setPointerLockNotice] = useState<string | null>(
    null
  );
  const [showFirstUseHint, setShowFirstUseHint] = useState(true);
  const [supportsPointerLock, setSupportsPointerLock] = useState(false);
  const [isTouchPrimary, setIsTouchPrimary] = useState(false);
  const [retryToken, setRetryToken] = useState(0);

  // Detect pointer capabilities safely on client mount
  useEffect(() => {
    const hasPointerLock =
      typeof HTMLElement !== "undefined" &&
      typeof HTMLElement.prototype.requestPointerLock === "function";
    const mq = window.matchMedia("(pointer: coarse)");
    const updateCoarse = () => {
      setIsTouchPrimary(mq.matches);
      setSupportsPointerLock(hasPointerLock && !mq.matches);
    };
    updateCoarse();
    mq.addEventListener("change", updateCoarse);
    return () => mq.removeEventListener("change", updateCoarse);
  }, []);

  // Auto-fade the subtle first-use hint after initial orientation
  useEffect(() => {
    if (isLoading || errorMessage || !showFirstUseHint) return;
    const timer = window.setTimeout(() => {
      setShowFirstUseHint(false);
    }, 6500);
    return () => window.clearTimeout(timer);
  }, [isLoading, errorMessage, showFirstUseHint]);

  // Release dragging state safely if pointer leaves window
  useEffect(() => {
    if (!isDragging) return;
    const stopDrag = () => {
      isDraggingRef.current = false;
      lastHoverCoordsRef.current = null;
      setIsDragging(false);
    };
    window.addEventListener("pointerup", stopDrag);
    window.addEventListener("pointercancel", stopDrag);
    window.addEventListener("blur", stopDrag);
    return () => {
      window.removeEventListener("pointerup", stopDrag);
      window.removeEventListener("pointercancel", stopDrag);
      window.removeEventListener("blur", stopDrag);
    };
  }, [isDragging]);

  // Trigger resize recalculation whenever fullscreen layout changes
  useEffect(() => {
    const rafId = window.requestAnimationFrame(() => {
      viewerRef.current?.autoSize();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isFullscreen]);

  // Create at most one Viewer instance per open session / retry, bind Hover-to-Look &
  // Pointer Lock without competing with drag/touch/wheel controls, and dispose cleanly.
  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) return;

    let disposed = false;
    let viewer: Viewer | null = null;
    let activeObjectUrl: string | null = null;
    const abortController = new AbortController();

    isReadyRef.current = false;
    pendingDeltaRef.current = { yaw: 0, pitch: 0 };
    lastHoverCoordsRef.current = null;
    isPointerInsideRef.current = false;
    isDraggingRef.current = false;
    isPointerLockedRef.current = false;
    isResettingRef.current = false;

    const addPendingDelta = (
      dx: number,
      dy: number,
      pointerLocked: boolean
    ) => {
      const { yaw, pitch } = pointerDeltaToCameraDelta(dx, dy, {
        sensitivity: sensitivityRef.current,
        pointerLocked,
      });

      const nextYaw = Math.max(
        -MAX_ACCUMULATED_RAD,
        Math.min(MAX_ACCUMULATED_RAD, pendingDeltaRef.current.yaw + yaw)
      );
      const nextPitch = Math.max(
        -MAX_ACCUMULATED_RAD,
        Math.min(MAX_ACCUMULATED_RAD, pendingDeltaRef.current.pitch + pitch)
      );

      pendingDeltaRef.current = { yaw: nextYaw, pitch: nextPitch };
    };

    const handleReady = () => {
      if (disposed || !viewer) return;
      isReadyRef.current = true;
      setIsLoading(false);
      setLoadProgress(100);
      setZoomLevel(clampPanoramaZoom(viewer.getZoomLevel()));
    };

    const handleZoomUpdated = (event: events.ViewerEvents) => {
      if (disposed || !(event instanceof events.ZoomUpdatedEvent)) return;
      setZoomLevel(clampPanoramaZoom(event.zoomLevel));
    };

    const handlePanoramaError = (event: events.ViewerEvents) => {
      if (disposed || !(event instanceof events.PanoramaErrorEvent)) return;
      isReadyRef.current = false;
      setIsLoading(false);
      setErrorMessage(normalizePanoramaError(event.error));
    };

    const handleBeforeRender = (event: events.ViewerEvents) => {
      if (
        disposed ||
        !viewer ||
        !isReadyRef.current ||
        isDraggingRef.current ||
        isResettingRef.current ||
        !(event instanceof events.BeforeRenderEvent)
      ) {
        return;
      }

      const { yaw: pendingYaw, pitch: pendingPitch } = pendingDeltaRef.current;
      if (pendingYaw === 0 && pendingPitch === 0) return;

      const currentPos = viewer.getPosition();
      const step = stepSmoothCameraDelta({
        pendingYaw,
        pendingPitch,
        currentYaw: currentPos.yaw,
        currentPitch: currentPos.pitch,
        elapsedMs: event.elapsed,
      });

      pendingDeltaRef.current = {
        yaw: step.nextPendingYaw,
        pitch: step.nextPendingPitch,
      };

      if (step.hasMovement) {
        viewer.rotate({
          yaw: step.nextYaw,
          pitch: step.nextPitch,
        });
      }
    };

    const handleContainerPointerEnter = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      isPointerInsideRef.current = true;
      lastHoverCoordsRef.current = { x: event.clientX, y: event.clientY };
    };

    const handleContainerPointerLeave = () => {
      isPointerInsideRef.current = false;
      lastHoverCoordsRef.current = null;
    };

    const handleContainerPointerMove = (event: PointerEvent) => {
      if (
        disposed ||
        !isReadyRef.current ||
        event.pointerType !== "mouse" ||
        isPointerLockedRef.current ||
        isDraggingRef.current ||
        event.buttons !== 0
      ) {
        lastHoverCoordsRef.current = null;
        return;
      }

      // Cancel reset glide smoothly if user takes manual control
      isResettingRef.current = false;

      if (!isPointerInsideRef.current || !lastHoverCoordsRef.current) {
        isPointerInsideRef.current = true;
        lastHoverCoordsRef.current = { x: event.clientX, y: event.clientY };
        return;
      }

      const dx = event.clientX - lastHoverCoordsRef.current.x;
      const dy = event.clientY - lastHoverCoordsRef.current.y;
      lastHoverCoordsRef.current = { x: event.clientX, y: event.clientY };

      // Skip erratic leaps (e.g., cursor re-entering browser from outside OS screen)
      if (Math.abs(dx) > JUMP_GUARD_PX || Math.abs(dy) > JUMP_GUARD_PX) {
        return;
      }

      if (dx === 0 && dy === 0) return;
      addPendingDelta(dx, dy, false);
    };

    const handleContainerPointerDown = (event: PointerEvent) => {
      pendingDeltaRef.current = { yaw: 0, pitch: 0 };
      lastHoverCoordsRef.current = null;
      isResettingRef.current = false;

      if (
        event.pointerType === "mouse" &&
        !isPointerLockedRef.current &&
        isReadyRef.current
      ) {
        isDraggingRef.current = true;
        setIsDragging(true);
      }
    };

    const handleLockedMouseMove = (event: MouseEvent) => {
      if (disposed || !isReadyRef.current || !isPointerLockedRef.current) {
        return;
      }
      isResettingRef.current = false;
      if (event.movementX === 0 && event.movementY === 0) return;
      addPendingDelta(event.movementX, event.movementY, true);
    };

    const handlePointerLockChange = () => {
      const locked = document.pointerLockElement === containerEl;
      isPointerLockedRef.current = locked;
      isDraggingRef.current = false;
      pendingDeltaRef.current = { yaw: 0, pitch: 0 };
      lastHoverCoordsRef.current = null;
      setIsDragging(false);
      setIsPointerLocked(locked);
      if (locked) {
        setPointerLockNotice(null);
        setShowFirstUseHint(false);
      }
    };

    const handlePointerLockError = () => {
      isPointerLockedRef.current = false;
      setIsPointerLocked(false);
      setPointerLockNotice(
        "Browser declined mouse lock. Move your mouse or drag to look around."
      );
    };

    containerEl.addEventListener("pointerenter", handleContainerPointerEnter);
    containerEl.addEventListener("pointerleave", handleContainerPointerLeave);
    containerEl.addEventListener("pointermove", handleContainerPointerMove);
    containerEl.addEventListener("pointerdown", handleContainerPointerDown);
    document.addEventListener("mousemove", handleLockedMouseMove);
    document.addEventListener("pointerlockchange", handlePointerLockChange);
    document.addEventListener("pointerlockerror", handlePointerLockError);

    const rafId = window.requestAnimationFrame(async () => {
      if (disposed) return;

      if (viewerRef.current) {
        viewerRef.current.destroy();
        viewerRef.current = null;
      }

      setIsLoading(true);
      setLoadProgress(null);
      setErrorMessage(null);
      setPointerLockNotice(null);
      setZoomLevel(defaultZoom);

      try {
        const response = await fetch(panoramaUrl, {
          signal: abortController.signal,
          cache: "force-cache",
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status} loading panorama`);
        }

        let blob: Blob;
        const contentLengthHeader = response.headers.get("content-length");
        const totalBytes = contentLengthHeader
          ? Number.parseInt(contentLengthHeader, 10)
          : 0;

        if (response.body && totalBytes > 0) {
          const reader = response.body.getReader();
          const chunks: BlobPart[] = [];
          let receivedBytes = 0;

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (disposed) {
              await reader.cancel().catch(() => {});
              return;
            }
            if (value) {
              chunks.push(new Uint8Array(value));
              receivedBytes += value.byteLength;
              setLoadProgress(
                Math.min(100, Math.round((receivedBytes / totalBytes) * 100))
              );
            }
          }

          blob = new Blob(chunks, {
            type: response.headers.get("content-type") || "image/webp",
          });
        } else {
          blob = await response.blob();
        }

        if (disposed) return;

        activeObjectUrl = URL.createObjectURL(blob);

        viewer = new Viewer({
          container: containerEl,
          ...buildPanoramaViewerConfig({
            initialYaw,
            initialPitch,
            initialZoom: defaultZoom,
          }),
        });

        if (!viewer.renderer) {
          viewer.destroy();
          viewer = null;
          setIsLoading(false);
          setErrorMessage(
            "360° interactive viewing requires WebGL, which is unavailable on this browser or device."
          );
          return;
        }

        viewerRef.current = viewer;

        viewer.addEventListener("ready", handleReady, { once: true });
        viewer.addEventListener("zoom-updated", handleZoomUpdated);
        viewer.addEventListener("panorama-error", handlePanoramaError);
        viewer.addEventListener("before-render", handleBeforeRender);

        const loaded = await viewer.setPanorama(activeObjectUrl, {
          position: { yaw: initialYaw, pitch: initialPitch },
          zoom: defaultZoom,
          showLoader: false,
          transition: false,
        });

        if (!disposed) {
          if (loaded) {
            isReadyRef.current = true;
            setIsLoading(false);
            setErrorMessage(null);
          } else {
            isReadyRef.current = false;
            setIsLoading(false);
            setErrorMessage(
              "Panorama initialization was interrupted. Please click Retry."
            );
          }
        }
      } catch (err) {
        if (disposed || (err instanceof Error && err.name === "AbortError")) {
          return;
        }
        isReadyRef.current = false;
        setIsLoading(false);
        setErrorMessage(normalizePanoramaError(err));
      } finally {
        if (activeObjectUrl) {
          Cache.remove(activeObjectUrl, activeObjectUrl);
          URL.revokeObjectURL(activeObjectUrl);
          activeObjectUrl = null;
        }
      }
    });

    return () => {
      disposed = true;
      isReadyRef.current = false;
      window.cancelAnimationFrame(rafId);
      abortController.abort();

      containerEl.removeEventListener(
        "pointerenter",
        handleContainerPointerEnter
      );
      containerEl.removeEventListener(
        "pointerleave",
        handleContainerPointerLeave
      );
      containerEl.removeEventListener("pointermove", handleContainerPointerMove);
      containerEl.removeEventListener("pointerdown", handleContainerPointerDown);
      document.removeEventListener("mousemove", handleLockedMouseMove);
      document.removeEventListener(
        "pointerlockchange",
        handlePointerLockChange
      );
      document.removeEventListener("pointerlockerror", handlePointerLockError);

      if (
        document.pointerLockElement === containerEl &&
        typeof document.exitPointerLock === "function"
      ) {
        document.exitPointerLock();
      }

      if (activeObjectUrl) {
        Cache.remove(activeObjectUrl, activeObjectUrl);
        URL.revokeObjectURL(activeObjectUrl);
        activeObjectUrl = null;
      }

      if (viewer) {
        viewer.removeEventListener("ready", handleReady);
        viewer.removeEventListener("zoom-updated", handleZoomUpdated);
        viewer.removeEventListener("panorama-error", handlePanoramaError);
        viewer.removeEventListener("before-render", handleBeforeRender);
        viewer.destroy();
        if (viewerRef.current === viewer) {
          viewerRef.current = null;
        }
      }
    };
  }, [panoramaUrl, initialYaw, initialPitch, defaultZoom, retryToken]);

  const handleZoomIn = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer || isLoading || errorMessage) return;
    const nextZoom = getNextZoomLevel(viewer.getZoomLevel(), PANORAMA_ZOOM_STEP);
    viewer.zoom(nextZoom);
    setZoomLevel(nextZoom);
  }, [isLoading, errorMessage]);

  const handleZoomOut = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer || isLoading || errorMessage) return;
    const nextZoom = getNextZoomLevel(viewer.getZoomLevel(), -PANORAMA_ZOOM_STEP);
    viewer.zoom(nextZoom);
    setZoomLevel(nextZoom);
  }, [isLoading, errorMessage]);

  const handleResetView = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer || isLoading || errorMessage) return;
    pendingDeltaRef.current = { yaw: 0, pitch: 0 };
    isResettingRef.current = true;
    viewer
      .animate({
        yaw: initialYaw,
        pitch: initialPitch,
        zoom: defaultZoom,
        speed: 550,
      })
      .then(() => {
        isResettingRef.current = false;
      });
    setZoomLevel(defaultZoom);
  }, [initialYaw, initialPitch, defaultZoom, isLoading, errorMessage]);

  const handleCycleSensitivity = useCallback(() => {
    setSensitivityIndex(
      (prev) => (prev + 1) % PANORAMA_SENSITIVITY_PRESETS.length
    );
  }, []);

  const handleTogglePointerLock = useCallback(() => {
    const containerEl = containerRef.current;
    if (!containerEl || isLoading || errorMessage) return;

    if (document.pointerLockElement === containerEl) {
      if (typeof document.exitPointerLock === "function") {
        document.exitPointerLock();
      }
      return;
    }

    if (typeof containerEl.requestPointerLock === "function") {
      try {
        containerEl.requestPointerLock();
      } catch {
        setPointerLockNotice(
          "Pointer lock is unavailable here. Move your cursor or drag to look around."
        );
      }
    }
  }, [isLoading, errorMessage]);

  const handleRetry = useCallback(() => {
    setRetryToken((prev) => prev + 1);
  }, []);

  const activePreset = PANORAMA_SENSITIVITY_PRESETS[sensitivityIndex];

  return (
    <div className="tripleone-pano-stage relative flex h-full w-full flex-col overflow-hidden bg-[#141A16]">
      <style>{`
        .tripleone-pano-stage .psv-loader-container,
        .tripleone-pano-stage .psv-overlay {
          display: none !important;
        }
        .tripleone-pano-stage .psv-container,
        .tripleone-pano-stage .psv-canvas-container,
        .tripleone-pano-stage canvas {
          touch-action: none !important;
        }
      `}</style>

      {/* Interactive WebGL Viewport */}
      <div
        ref={containerRef}
        className={`relative h-full w-full select-none overscroll-contain ${
          isPointerLocked
            ? "cursor-none"
            : isDragging
              ? "cursor-grabbing"
              : "cursor-grab"
        }`}
        aria-label={`${title} 360 degree interactive room panorama`}
      />

      {/* Top Overlay Header Bar (Excluded from Hover-to-Look tracking) */}
      <div
        data-pano-ui="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 bg-gradient-to-b from-black/55 via-black/20 to-transparent px-4 py-4 sm:px-6 sm:py-5"
      >
        <div className="pointer-events-auto flex max-w-[calc(100%-56px)] flex-wrap items-center gap-2.5 rounded-2xl border border-white/20 bg-[#FAF7F2]/92 px-3.5 py-2 shadow-[0_10px_28px_rgba(17,36,25,0.22)] backdrop-blur-md">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0F3D29] px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF7F2]">
            <span
              className="h-1.5 w-1.5 rounded-full bg-[#9FE0B8]"
              aria-hidden="true"
            />
            360° View
          </span>
          <div className="min-w-0">
            <h2
              className="truncate text-[14.5px] font-semibold leading-tight text-[#17231C] sm:text-[15.5px]"
              style={{
                fontFamily:
                  "var(--font-display), 'Cormorant Garamond', Georgia, serif",
              }}
            >
              {title}
            </h2>
            {subtitle && (
              <p className="truncate text-[11px] font-medium text-[#5A544C]">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close 360° viewer"
          className="pointer-events-auto flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-[#FAF7F2]/92 text-[#17231C] shadow-[0_8px_24px_rgba(17,36,25,0.25)] backdrop-blur-md transition-all hover:scale-105 hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FAF7F2]"
        >
          <X size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      {/* Subtle Center Reticle During Immersive Pointer Lock */}
      {isPointerLocked && !isLoading && !errorMessage && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/80 bg-[#0F3D29]/45 shadow-[0_0_8px_rgba(0,0,0,0.45)]"
        />
      )}

      {/* Loading Indicator */}
      {isLoading && !errorMessage && (
        <div
          role="status"
          aria-live="polite"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#FAF7F2] px-6 text-center"
        >
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DCE6DF] bg-white shadow-[0_12px_30px_rgba(15,61,41,0.12)]">
            <Loader2
              size={26}
              className="animate-spin text-[#0F3D29]"
              aria-hidden="true"
            />
          </div>
          <p className="mt-4 text-[15px] font-semibold text-[#17231C]">
            Initializing 360° Panorama
          </p>
          <p className="mt-1 text-[12.5px] text-[#5E574F]">
            {loadProgress !== null && loadProgress > 0 && loadProgress < 100
              ? `Loading high-resolution room view (${loadProgress}%)...`
              : "Preparing interactive room view..."}
          </p>
        </div>
      )}

      {/* Error State with Retry */}
      {errorMessage && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#FAF7F2] px-6 text-center"
        >
          <div className="max-w-md rounded-3xl border border-[#E5DDD0] bg-white p-6 shadow-[0_18px_48px_rgba(23,35,28,0.1)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FBF2EC] text-[#B54B2A]">
              <AlertTriangle size={22} aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-[17px] font-semibold text-[#17231C]">
              Unable to Open 360° View
            </h3>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#57514A]">
              {errorMessage}
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={handleRetry}
                className="inline-flex items-center gap-2 rounded-full bg-[#0F3D29] px-5 py-2.5 text-[13px] font-semibold text-[#FAF7F2] shadow-sm transition-colors hover:bg-[#165439]"
              >
                <RefreshCw size={14} aria-hidden="true" />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center rounded-full border border-[#DFD7CA] bg-[#FAF7F2] px-5 py-2.5 text-[13px] font-medium text-[#17231C] transition-colors hover:bg-[#F0E9DC]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Minimal Control Bar & Subtle Hints (Excluded from Hover-to-Look tracking) */}
      {!errorMessage && (
        <div
          data-pano-ui="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2.5 bg-gradient-to-t from-black/50 via-black/15 to-transparent px-4 pb-4 pt-8 sm:pb-5"
        >
          {!isLoading && isPointerLocked && (
            <p className="rounded-full border border-white/20 bg-[#0F3D29]/90 px-3.5 py-1 text-[11.5px] font-medium text-[#FAF7F2] shadow-md backdrop-blur-md">
              Exploring freely · Move mouse to look around · Press Esc to restore cursor
            </p>
          )}

          {!isLoading && !isPointerLocked && pointerLockNotice && (
            <p className="rounded-full bg-black/55 px-3.5 py-1 text-[11px] font-medium text-white backdrop-blur-sm">
              {pointerLockNotice}
            </p>
          )}

          {!isLoading &&
            !isPointerLocked &&
            !pointerLockNotice &&
            showFirstUseHint && (
              <p className="rounded-full bg-black/45 px-3.5 py-1 text-[11px] font-medium text-white/95 backdrop-blur-sm">
                {isTouchPrimary
                  ? "Swipe to look around · Pinch to zoom"
                  : supportsPointerLock
                    ? "Move mouse or drag to look around · Click Explore Freely for full mouse lock"
                    : "Move mouse or drag to look around · Scroll to zoom"}
              </p>
            )}

          <div
            role="toolbar"
            aria-label="360° panorama controls"
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-full border border-white/25 bg-[#FAF7F2]/94 p-1.5 shadow-[0_12px_32px_rgba(17,36,25,0.28)] backdrop-blur-md"
          >
            <button
              type="button"
              onClick={handleZoomOut}
              disabled={isLoading || zoomLevel <= MIN_PANORAMA_ZOOM}
              aria-label="Zoom out"
              title="Zoom out"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#17231C] transition-colors hover:bg-[#E7EFEA] hover:text-[#0F3D29] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomOut size={17} strokeWidth={2} aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={handleZoomIn}
              disabled={isLoading || zoomLevel >= MAX_PANORAMA_ZOOM}
              aria-label="Zoom in"
              title="Zoom in"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#17231C] transition-colors hover:bg-[#E7EFEA] hover:text-[#0F3D29] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ZoomIn size={17} strokeWidth={2} aria-hidden="true" />
            </button>

            {!isTouchPrimary && (
              <>
                <span
                  className="mx-0.5 h-5 w-px bg-[#DFD7CA]"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={handleCycleSensitivity}
                  disabled={isLoading}
                  aria-label={`Mouse look sensitivity: ${activePreset.label}. Click to adjust.`}
                  title={`Look sensitivity: ${activePreset.label}`}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium text-[#17231C] transition-colors hover:bg-[#E7EFEA] hover:text-[#0F3D29] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Gauge size={14} strokeWidth={2} aria-hidden="true" />
                  <span className="hidden md:inline">{activePreset.label}</span>
                </button>
              </>
            )}

            {supportsPointerLock && (
              <button
                type="button"
                onClick={handleTogglePointerLock}
                disabled={isLoading}
                aria-pressed={isPointerLocked}
                aria-label={
                  isPointerLocked
                    ? "Exit free mouse look"
                    : "Explore freely with locked mouse look"
                }
                title="Explore Freely (Esc to exit)"
                className={`inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  isPointerLocked
                    ? "bg-[#0F3D29] text-[#FAF7F2]"
                    : "text-[#0F3D29] hover:bg-[#E7EFEA]"
                }`}
              >
                <MousePointerClick
                  size={15}
                  strokeWidth={2}
                  aria-hidden="true"
                />
                <span className="hidden sm:inline">Explore Freely</span>
              </button>
            )}

            <span
              className="mx-0.5 h-5 w-px bg-[#DFD7CA]"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={handleResetView}
              disabled={isLoading}
              aria-label="Reset view"
              title="Reset view"
              className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-[#17231C] transition-colors hover:bg-[#E7EFEA] hover:text-[#0F3D29] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw size={15} strokeWidth={2} aria-hidden="true" />
              <span className="hidden sm:inline">Reset</span>
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              disabled={isLoading}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={isFullscreen ? "Exit fullscreen" : "Fullscreen"}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#17231C] transition-colors hover:bg-[#E7EFEA] hover:text-[#0F3D29] disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isFullscreen ? (
                <Minimize2 size={16} strokeWidth={2} aria-hidden="true" />
              ) : (
                <Maximize2 size={16} strokeWidth={2} aria-hidden="true" />
              )}
            </button>

            <span
              className="mx-0.5 h-5 w-px bg-[#DFD7CA]"
              aria-hidden="true"
            />

            <button
              type="button"
              onClick={onClose}
              aria-label="Exit 360° viewer"
              title="Exit"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0F3D29] px-3.5 text-[12px] font-semibold text-[#FAF7F2] transition-colors hover:bg-[#165439]"
            >
              <X size={14} strokeWidth={2.3} aria-hidden="true" />
              <span>Exit</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
