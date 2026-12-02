import { ServiceError } from "@/lib/services/errors";

export const MAX_STORAGE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB bucket cap
export const DEFAULT_MAX_IMAGE_DIMENSION = 1600;
export const DEFAULT_WEBP_QUALITY = 0.82;

export const ALLOWED_INPUT_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

export type SupportedOutputMimeType = "image/webp" | "image/jpeg" | "image/png";
export type SupportedImageExtension = "webp" | "jpg" | "png";

export interface OptimizeImageOptions {
  maxWidth?: number;
  maxHeight?: number;
  quality?: number;
  maxSizeBytes?: number;
}

export interface OptimizedImageResult {
  blob: Blob;
  contentType: SupportedOutputMimeType;
  extension: SupportedImageExtension;
  width: number;
  height: number;
  originalSize: number;
  optimizedSize: number;
}

export interface SniffedImageFormat {
  mimeType: "image/jpeg" | "image/png" | "image/webp";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeValidationError(userMessage: string, detail?: string): ServiceError {
  return new ServiceError({
    code: "VALIDATION",
    status: 400,
    userMessage,
    message: detail ?? userMessage,
  });
}

/**
 * Computes resized dimensions preserving aspect ratio without ever upscaling.
 */
export function calculateContainedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number = DEFAULT_MAX_IMAGE_DIMENSION,
  maxHeight: number = DEFAULT_MAX_IMAGE_DIMENSION
): { width: number; height: number } {
  if (
    !Number.isFinite(srcWidth) ||
    !Number.isFinite(srcHeight) ||
    srcWidth <= 0 ||
    srcHeight <= 0
  ) {
    throw makeValidationError("Invalid image dimensions.");
  }

  const safeMaxW = Math.max(1, Math.floor(maxWidth));
  const safeMaxH = Math.max(1, Math.floor(maxHeight));
  const scale = Math.min(1, safeMaxW / srcWidth, safeMaxH / srcHeight);

  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

/**
 * Validates actual image magic bytes from the file header instead of trusting
 * filename extensions alone. Rejects SVG, GIF, HTML, executables, and random data.
 */
export function detectSupportedImageBytes(
  bytes: Uint8Array
): SniffedImageFormat | null {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg" };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mimeType: "image/png" };
  }

  // WebP: "RIFF" [4 bytes] "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp" };
  }

  return null;
}

/**
 * Maps an actual encoded Blob MIME type to the matching file extension.
 */
export function resolveOutputFormatFromMime(mimeType: string): {
  contentType: SupportedOutputMimeType;
  extension: SupportedImageExtension;
} {
  const normalized = mimeType.toLowerCase().trim();
  if (normalized === "image/webp") {
    return { contentType: "image/webp", extension: "webp" };
  }
  if (normalized === "image/jpeg" || normalized === "image/jpg") {
    return { contentType: "image/jpeg", extension: "jpg" };
  }
  if (normalized === "image/png") {
    return { contentType: "image/png", extension: "png" };
  }

  throw makeValidationError(
    "Unsupported encoded image format.",
    `Unexpected canvas output MIME type: ${mimeType || "empty"}`
  );
}

/**
 * Validates file presence, declared MIME type (if provided), and magic bytes.
 */
export async function validateImageInputFile(
  file: Blob
): Promise<SniffedImageFormat> {
  if (!file || typeof file.size !== "number" || file.size <= 0) {
    throw makeValidationError("Selected image file is empty.");
  }

  const declaredType = (file.type || "").toLowerCase().trim();
  if (declaredType && !ALLOWED_INPUT_MIME_TYPES.has(declaredType)) {
    throw makeValidationError(
      "Unsupported image format. Please upload a WebP, JPEG, or PNG image.",
      `Rejected declared MIME type: ${declaredType}`
    );
  }

  const headerBuffer = await file.slice(0, 16).arrayBuffer();
  const sniffed = detectSupportedImageBytes(new Uint8Array(headerBuffer));

  if (!sniffed) {
    throw makeValidationError(
      "Invalid or unsupported image file. Only valid WebP, JPEG, and PNG images are allowed."
    );
  }

  return sniffed;
}

interface DecodedSource {
  width: number;
  height: number;
  drawTo: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  cleanup: () => void;
}

async function decodeWithImageElement(file: Blob): Promise<DecodedSource> {
  if (typeof URL === "undefined" || typeof Image === "undefined") {
    throw new ServiceError({
      code: "UNKNOWN",
      status: 500,
      userMessage: "Image processing is only supported in a browser environment.",
    });
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.decoding = "async";
      element.onload = () => resolve(element);
      element.onerror = () =>
        reject(makeValidationError("Unable to decode image file. It may be corrupted."));
      element.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (!width || !height) {
      throw makeValidationError("Decoded image has invalid dimensions.");
    }

    return {
      width,
      height,
      drawTo: (ctx, targetW, targetH) => {
        ctx.drawImage(img, 0, 0, targetW, targetH);
      },
      cleanup: () => {
        URL.revokeObjectURL(objectUrl);
      },
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

async function decodeImageSource(file: Blob): Promise<DecodedSource> {
  if (typeof createImageBitmap === "function") {
    let bitmap: ImageBitmap | null = null;
    try {
      try {
        bitmap = await createImageBitmap(file, {
          imageOrientation: "from-image",
        });
      } catch {
        bitmap = await createImageBitmap(file);
      }

      const activeBitmap = bitmap;
      if (!activeBitmap.width || !activeBitmap.height) {
        activeBitmap.close?.();
        throw makeValidationError("Decoded image has invalid dimensions.");
      }

      return {
        width: activeBitmap.width,
        height: activeBitmap.height,
        drawTo: (ctx, targetW, targetH) => {
          ctx.drawImage(activeBitmap, 0, 0, targetW, targetH);
        },
        cleanup: () => {
          activeBitmap.close?.();
        },
      };
    } catch (err) {
      bitmap?.close?.();
      if (err instanceof ServiceError) throw err;
      // Fallback to HTMLImageElement if ImageBitmap fails on this browser
      return decodeWithImageElement(file);
    }
  }

  return decodeWithImageElement(file);
}

function encodeCanvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: SupportedOutputMimeType,
  quality?: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(
              new ServiceError({
                code: "UNKNOWN",
                status: 500,
                userMessage: "Failed to encode optimized image.",
              })
            );
            return;
          }
          resolve(blob);
        },
        mimeType,
        quality
      );
    } catch (err) {
      reject(
        new ServiceError({
          code: "UNKNOWN",
          status: 500,
          userMessage: "Browser failed while encoding image.",
          message: err instanceof Error ? err.message : "canvas.toBlob failed",
        })
      );
    }
  });
}

async function encodeWithWebpFallback(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<{
  blob: Blob;
  contentType: SupportedOutputMimeType;
  extension: SupportedImageExtension;
}> {
  const firstBlob = await encodeCanvasToBlob(canvas, "image/webp", quality);
  const resolved = resolveOutputFormatFromMime(firstBlob.type);

  // If browser ignored image/webp and emitted PNG, try lossy JPEG for smaller footprint
  if (resolved.contentType === "image/png") {
    try {
      const jpegBlob = await encodeCanvasToBlob(canvas, "image/jpeg", quality);
      const jpegResolved = resolveOutputFormatFromMime(jpegBlob.type);
      if (jpegBlob.size < firstBlob.size) {
        return {
          blob: jpegBlob,
          contentType: jpegResolved.contentType,
          extension: jpegResolved.extension,
        };
      }
    } catch {
      // Keep valid PNG fallback if JPEG encoding is unavailable
    }
  }

  return {
    blob: firstBlob,
    contentType: resolved.contentType,
    extension: resolved.extension,
  };
}

/**
 * Optimizes a JPEG, PNG, or WebP image in the browser before Storage upload:
 * - Validates declared MIME type, magic bytes, and real image decoding
 * - Preserves aspect ratio & EXIF orientation without upscaling
 * - Encodes to WebP (with honest JPEG/PNG fallback matching actual Blob MIME)
 * - Guarantees final size <= maxSizeBytes (default 5 MB bucket cap)
 */
export async function optimizeImage(
  file: Blob,
  options: OptimizeImageOptions = {}
): Promise<OptimizedImageResult> {
  await validateImageInputFile(file);

  const maxWidth = options.maxWidth ?? DEFAULT_MAX_IMAGE_DIMENSION;
  const maxHeight = options.maxHeight ?? DEFAULT_MAX_IMAGE_DIMENSION;
  const initialQuality = Math.min(
    0.95,
    Math.max(0.1, options.quality ?? DEFAULT_WEBP_QUALITY)
  );
  const maxSizeBytes = Math.min(
    MAX_STORAGE_FILE_BYTES,
    Math.max(1024, options.maxSizeBytes ?? MAX_STORAGE_FILE_BYTES)
  );

  if (typeof document === "undefined") {
    throw new ServiceError({
      code: "UNKNOWN",
      status: 500,
      userMessage: "Image optimization requires a browser DOM environment.",
    });
  }

  const decoded = await decodeImageSource(file);
  let canvas: HTMLCanvasElement | null = null;

  try {
    canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      throw new ServiceError({
        code: "UNKNOWN",
        status: 500,
        userMessage: "Could not initialize browser canvas for image optimization.",
      });
    }

    const baseBounds = Array.from(
      new Set([
        Math.min(maxWidth, maxHeight),
        1280,
        960,
        720,
      ])
    ).filter((bound) => bound <= Math.max(maxWidth, maxHeight) || bound === Math.min(maxWidth, maxHeight));

    const qualitySteps = Array.from(
      new Set([initialQuality, 0.72, 0.58, 0.45, 0.32].filter((q) => q <= initialQuality))
    );

    let lastEncoded: {
      blob: Blob;
      contentType: SupportedOutputMimeType;
      extension: SupportedImageExtension;
      width: number;
      height: number;
    } | null = null;

    for (let stepIdx = 0; stepIdx < baseBounds.length; stepIdx += 1) {
      const boundW = stepIdx === 0 ? maxWidth : Math.min(maxWidth, baseBounds[stepIdx]);
      const boundH = stepIdx === 0 ? maxHeight : Math.min(maxHeight, baseBounds[stepIdx]);
      const target = calculateContainedDimensions(
        decoded.width,
        decoded.height,
        boundW,
        boundH
      );

      canvas.width = target.width;
      canvas.height = target.height;
      ctx.clearRect(0, 0, target.width, target.height);
      decoded.drawTo(ctx, target.width, target.height);

      for (const quality of qualitySteps) {
        const encoded = await encodeWithWebpFallback(canvas, quality);
        lastEncoded = {
          ...encoded,
          width: target.width,
          height: target.height,
        };

        if (encoded.blob.size <= maxSizeBytes) {
          return {
            blob: encoded.blob,
            contentType: encoded.contentType,
            extension: encoded.extension,
            width: target.width,
            height: target.height,
            originalSize: file.size,
            optimizedSize: encoded.blob.size,
          };
        }
      }
    }

    throw makeValidationError(
      "Optimized image still exceeds the 5 MB upload limit. Please use a smaller image.",
      `Image exceeded ${maxSizeBytes} bytes even after downscaling (last size: ${lastEncoded?.blob.size ?? "unknown"}).`
    );
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    decoded.cleanup();
  }
}
