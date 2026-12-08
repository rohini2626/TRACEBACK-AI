import sharp from "sharp";
import type { ValidatedMediaFile } from "@/lib/security/validation";

/**
 * Strips EXIF, GPS, IPTC, and XMP metadata from uploaded images before storage
 * or public display while preserving visual orientation.
 * For video containers (MP4/MOV), scrubs common GPS location atoms (©xyz / loci).
 */
export async function stripMediaLocationMetadata(
  buffer: Buffer,
  media: ValidatedMediaFile
): Promise<Buffer> {
  if (media.mediaType === "image") {
    try {
      // .rotate() applies EXIF orientation to pixels; omitting .keepMetadata() strips all EXIF/GPS/IPTC/XMP
      const pipeline = sharp(buffer).rotate();
      if (media.mime === "image/png") {
        return await pipeline.png({ compressionLevel: 9 }).toBuffer();
      }
      if (media.mime === "image/webp") {
        return await pipeline.webp({ quality: 90 }).toBuffer();
      }
      return await pipeline.jpeg({ quality: 90, mozjpeg: false }).toBuffer();
    } catch {
      // Fallback: if container cannot be re-encoded (e.g. unsupported HEIC build), strip raw APP1/EXIF segment from JPEG if present
      return stripRawJpegExifSegments(buffer);
    }
  }

  if (media.mediaType === "video") {
    return scrubVideoLocationAtoms(buffer);
  }

  return buffer;
}

function stripRawJpegExifSegments(buffer: Buffer): Buffer {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return buffer;
  }
  const chunks: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) {
      chunks.push(buffer.subarray(offset));
      break;
    }
    const marker = buffer[offset + 1] ?? 0;
    // SOS (Start of Scan) or EOI
    if (marker === 0xda || marker === 0xd9) {
      chunks.push(buffer.subarray(offset));
      break;
    }
    const segLen = buffer.readUInt16BE(offset + 2);
    const nextOffset = offset + 2 + segLen;
    if (segLen < 2 || nextOffset > buffer.length) {
      chunks.push(buffer.subarray(offset));
      break;
    }
    // Drop APP1 (EXIF/XMP, 0xE1) and APP13 (IPTC, 0xED)
    if (marker !== 0xe1 && marker !== 0xed) {
      chunks.push(buffer.subarray(offset, nextOffset));
    }
    offset = nextOffset;
  }
  return Buffer.concat(chunks);
}

/**
 * Neutralizes GPS location metadata tags inside MP4/QuickTime containers (e.g. ©xyz, loci, GPS coordinates)
 * by overwriting payload bytes of location-bearing metadata boxes while keeping box lengths intact.
 */
function scrubVideoLocationAtoms(buffer: Buffer): Buffer {
  const copy = Buffer.from(buffer);
  const locationBoxSignatures = [
    Buffer.from([0xa9, 0x78, 0x79, 0x7a]), // ©xyz (QuickTime/iOS GPS coordinates)
    Buffer.from("loci", "ascii"), // 3GPP location information box
  ];

  for (const sig of locationBoxSignatures) {
    let idx = copy.indexOf(sig);
    while (idx !== -1) {
      if (idx >= 4) {
        const boxSize = copy.readUInt32BE(idx - 4);
        if (boxSize >= 8 && boxSize <= 512 && idx - 4 + boxSize <= copy.length) {
          // Overwrite payload after 4-byte size + 4-byte fourcc with spaces
          copy.fill(0x20, idx + 4, idx - 4 + boxSize);
        }
      }
      idx = copy.indexOf(sig, idx + 4);
    }
  }
  return copy;
}
