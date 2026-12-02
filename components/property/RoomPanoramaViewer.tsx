"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

const RoomPanoramaCanvas = dynamic(() => import("./RoomPanoramaCanvas"), {
  ssr: false,
  loading: () => (
    <div
      role="status"
      aria-live="polite"
      className="flex h-full w-full flex-col items-center justify-center bg-[#FAF7F2] px-6 text-center"
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[#DCE6DF] bg-white shadow-[0_12px_30px_rgba(15,61,41,0.12)]">
        <Loader2
          size={26}
          className="animate-spin text-[#0F3D29]"
          aria-hidden="true"
        />
      </div>
      <p className="mt-4 text-[15px] font-semibold text-[#17231C]">
        Opening 360° Room Viewer
      </p>
      <p className="mt-1 text-[12.5px] text-[#5E574F]">
        Preparing panorama engine...
      </p>
    </div>
  ),
});

export interface RoomPanoramaViewerProps {
  panoramaUrl: string;
  title: string;
  subtitle?: string;
  initialYaw?: number | string;
  initialPitch?: number | string;
  initialZoom?: number;
  hoverSensitivity?: number;
  isOpen: boolean;
  onClose: () => void;
}

export default function RoomPanoramaViewer({
  panoramaUrl,
  title,
  subtitle,
  initialYaw = 0,
  initialPitch = 0,
  initialZoom,
  hoverSensitivity,
  isOpen,
  onClose,
}: RoomPanoramaViewerProps) {
  const modalFrameRef = useRef<HTMLDivElement>(null);
  const pointerLockExitedAtRef = useRef(0);
  const wasPointerLockedRef = useRef(false);
  const [nativeFullscreen, setNativeFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);

  const isFullscreen = nativeFullscreen || pseudoFullscreen;

  const handleClose = useCallback(() => {
    setPseudoFullscreen(false);
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    onClose();
  }, [onClose]);

  const handleToggleFullscreen = useCallback(async () => {
    const frameEl = modalFrameRef.current;
    if (!frameEl) return;

    if (document.fullscreenElement === frameEl) {
      setPseudoFullscreen(false);
      await document.exitFullscreen().catch(() => {});
      return;
    }

    if (pseudoFullscreen) {
      setPseudoFullscreen(false);
      return;
    }

    if (typeof frameEl.requestFullscreen === "function") {
      try {
        await frameEl.requestFullscreen();
        return;
      } catch {
        // Fallback for environments blocking native fullscreen requests (e.g. iOS Safari)
      }
    }

    setPseudoFullscreen(true);
  }, [pseudoFullscreen]);

  // Sync native fullscreen changes and clean up on close
  useEffect(() => {
    if (!isOpen) return;

    const frameEl = modalFrameRef.current;

    const handleFullscreenChange = () => {
      setNativeFullscreen(document.fullscreenElement === frameEl);
    };

    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      if (frameEl && document.fullscreenElement === frameEl) {
        void document.exitFullscreen().catch(() => {});
      }
      setNativeFullscreen(false);
      setPseudoFullscreen(false);
    };
  }, [isOpen]);

  // Track pointer lock exit transitions so pressing Esc to leave Explore Freely doesn't close the modal
  useEffect(() => {
    if (!isOpen) return;

    const handlePointerLockChange = () => {
      const locked = Boolean(document.pointerLockElement);
      if (wasPointerLockedRef.current && !locked) {
        pointerLockExitedAtRef.current = performance.now();
      }
      wasPointerLockedRef.current = locked;
    };

    document.addEventListener("pointerlockchange", handlePointerLockChange);
    return () => {
      document.removeEventListener("pointerlockchange", handlePointerLockChange);
      if (document.pointerLockElement && typeof document.exitPointerLock === "function") {
        document.exitPointerLock();
      }
      wasPointerLockedRef.current = false;
    };
  }, [isOpen]);

  // Lock page scrolling behind modal and bind Escape key
  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (
        document.pointerLockElement ||
        performance.now() - pointerLockExitedAtRef.current < 180
      ) {
        return;
      }
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
        return;
      }
      handleClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, handleClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title} 360° Room Panorama`}
      onClick={handleClose}
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#121D17]/75 backdrop-blur-sm animate-[panoBackdropIn_200ms_ease-out] ${
        isFullscreen ? "p-0" : "p-3 sm:p-6"
      }`}
    >
      <style>{`
        @keyframes panoBackdropIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes panoModalIn {
          from { opacity: 0; transform: scale(0.97) translateY(8px); }
          to { opacity: 1; transform: scale(1) translateY(0); }
        }
      `}</style>

      <div
        ref={modalFrameRef}
        onClick={(e) => e.stopPropagation()}
        className={`relative overflow-hidden border border-[#E2D9CB]/60 bg-[#FAF7F2] shadow-[0_28px_80px_rgba(12,24,18,0.42)] animate-[panoModalIn_240ms_cubic-bezier(0.22,1,0.36,1)] ${
          isFullscreen
            ? "h-dvh w-screen rounded-none border-none"
            : "h-[74dvh] min-h-[360px] max-h-[820px] w-full max-w-[1220px] rounded-[24px] sm:h-[80dvh] sm:rounded-[28px]"
        }`}
      >
        <RoomPanoramaCanvas
          panoramaUrl={panoramaUrl}
          title={title}
          subtitle={subtitle}
          initialYaw={initialYaw}
          initialPitch={initialPitch}
          initialZoom={initialZoom}
          hoverSensitivity={hoverSensitivity}
          isFullscreen={isFullscreen}
          onToggleFullscreen={handleToggleFullscreen}
          onClose={handleClose}
        />
      </div>
    </div>
  );
}
