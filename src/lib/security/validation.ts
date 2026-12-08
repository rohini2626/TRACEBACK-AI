export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_VIDEO_BYTES = 45 * 1024 * 1024; // 45 MB

export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);

export const ALLOWED_VIDEO_MIME_TYPES = new Set([
  "video/mp4",
  "video/webm",
  "video/quicktime",
]);

export interface ValidatedMediaFile {
  mediaType: "image" | "video";
  mime: string;
  extension: string;
  size: number;
}

function detectMagicMime(buffer: Buffer): string | null {
  if (buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  // WebP: RIFF .... WEBP
  if (
    buffer.subarray(0, 4).toString("ascii") === "RIFF" &&
    buffer.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  // WebM: 1A 45 DF A3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    return "video/webm";
  }
  // MP4 / QuickTime / HEIC: ftyp box at offset 4
  if (buffer.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = buffer.subarray(8, 12).toString("ascii").toLowerCase();
    if (brand.startsWith("heic") || brand.startsWith("heix") || brand.startsWith("mif1")) {
      return "image/heic";
    }
    if (brand.startsWith("qt")) {
      return "video/quicktime";
    }
    return "video/mp4";
  }
  return null;
}

export function validateUploadedMedia(
  buffer: Buffer,
  declaredMime: string,
  originalFilename: string
): { ok: true; value: ValidatedMediaFile } | { ok: false; error: string } {
  if (!buffer || buffer.length === 0) {
    return { ok: false, error: "Uploaded file is empty." };
  }

  const normalizedDeclared = declaredMime.toLowerCase().trim();
  const magicMime = detectMagicMime(buffer);
  const effectiveMime = magicMime ?? normalizedDeclared;

  if (ALLOWED_IMAGE_MIME_TYPES.has(effectiveMime)) {
    if (buffer.length > MAX_IMAGE_BYTES) {
      return {
        ok: false,
        error: `Image exceeds maximum allowed size of ${Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.`,
      };
    }
    const ext =
      effectiveMime === "image/png"
        ? "png"
        : effectiveMime === "image/webp"
        ? "webp"
        : effectiveMime === "image/heic" || effectiveMime === "image/heif"
        ? "heic"
        : "jpg";
    return {
      ok: true,
      value: {
        mediaType: "image",
        mime: effectiveMime,
        extension: ext,
        size: buffer.length,
      },
    };
  }

  if (ALLOWED_VIDEO_MIME_TYPES.has(effectiveMime)) {
    if (buffer.length > MAX_VIDEO_BYTES) {
      return {
        ok: false,
        error: `Video exceeds maximum allowed size of ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MB.`,
      };
    }
    const ext =
      effectiveMime === "video/webm"
        ? "webm"
        : effectiveMime === "video/quicktime"
        ? "mov"
        : "mp4";
    return {
      ok: true,
      value: {
        mediaType: "video",
        mime: effectiveMime,
        extension: ext,
        size: buffer.length,
      },
    };
  }

  return {
    ok: false,
    error: `Unsupported file format (${originalFilename || declaredMime}). Upload JPEG, PNG, WebP, HEIC images or MP4/WebM/MOV videos.`,
  };
}

export function normalizePhoneNumber(
  raw: string,
  defaultCountryCode = "+91"
): string | null {
  const cleaned = raw.trim().replace(/[\s\-().]/g, "");
  // Already full E.164 like +919876543210 or +14155550199
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  // Indian/local 0-prefixed 10-digit number -> prepend default country code (+91)
  if (/^0[6-9]\d{9}$/.test(cleaned) && defaultCountryCode === "+91") {
    return `+91${cleaned.slice(1)}`;
  }
  // Bare 10-digit local number -> prepend default country code (+91 by default)
  if (/^[1-9]\d{9}$/.test(cleaned)) {
    const dialPrefix = /^\+\d{1,4}$/.test(defaultCountryCode) ? defaultCountryCode : "+91";
    return `${dialPrefix}${cleaned}`;
  }
  // 11-15 digits already containing country code (e.g. 919876543210 or 14155550199)
  if (/^[1-9]\d{10,14}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return null;
}

export function containsBasicSpam(text: string): boolean {
  const lower = text.toLowerCase();
  const spamPatterns = [
    /(https?:\/\/\S+){3,}/i, // excessive links
    /(.)\1{12,}/, // repeated single character spam
  ];
  return spamPatterns.some((pattern) => pattern.test(lower));
}
