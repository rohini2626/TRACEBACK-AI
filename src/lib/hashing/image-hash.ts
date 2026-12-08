import crypto from "node:crypto";
import sharp from "sharp";

export interface ImageFingerprints {
  sha256: string;
  perceptualHash: string; // "<16-hex-dHash>:<16-hex-aHash>"
  colorHistogram: number[]; // 24-element normalized RGB histogram
}

export function computeSha256(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function bitsToHex64(bits: number[]): string {
  let hex = "";
  for (let i = 0; i < 64; i += 4) {
    const nibble =
      ((bits[i] ?? 0) << 3) |
      ((bits[i + 1] ?? 0) << 2) |
      ((bits[i + 2] ?? 0) << 1) |
      (bits[i + 3] ?? 0);
    hex += nibble.toString(16);
  }
  return hex;
}

/**
 * Computes exact SHA-256, 64-bit dHash + 64-bit aHash perceptual hashes,
 * and a 24-bin normalized RGB histogram. Resilient to resizing, re-encoding,
 * JPEG/PNG/WebP conversion, and mild brightness/contrast adjustments.
 */
export async function computeImageFingerprints(buffer: Buffer): Promise<ImageFingerprints> {
  const sha256 = computeSha256(buffer);

  // Normalize orientation and flatten transparency for consistent cross-format hashing
  const base = sharp(buffer).rotate().flatten({ background: { r: 245, g: 245, b: 245 } });

  // 1. dHash (9x8 grayscale -> 8x8 horizontal gradient bits)
  const dHashRaw = await base
    .clone()
    .grayscale()
    .resize(9, 8, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();

  const dBits: number[] = [];
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = dHashRaw[y * 9 + x] ?? 0;
      const right = dHashRaw[y * 9 + x + 1] ?? 0;
      dBits.push(left > right ? 1 : 0);
    }
  }
  const dHash = bitsToHex64(dBits);

  // 2. aHash (8x8 grayscale -> above/below mean bits)
  const aHashRaw = await base
    .clone()
    .grayscale()
    .resize(8, 8, { fit: "fill", kernel: "lanczos3" })
    .raw()
    .toBuffer();

  let sum = 0;
  for (let i = 0; i < 64; i++) {
    sum += aHashRaw[i] ?? 0;
  }
  const mean = sum / 64;
  const aBits: number[] = [];
  for (let i = 0; i < 64; i++) {
    aBits.push((aHashRaw[i] ?? 0) >= mean ? 1 : 0);
  }
  const aHash = bitsToHex64(aBits);

  // 3. 24-bin RGB color histogram (8 bins per channel) on 32x32 sample
  const rgbRaw = await base
    .clone()
    .removeAlpha()
    .resize(32, 32, { fit: "fill" })
    .raw()
    .toBuffer();

  const hist = new Array<number>(24).fill(0);
  const pixelCount = Math.floor(rgbRaw.length / 3) || 1;
  for (let i = 0; i + 2 < rgbRaw.length; i += 3) {
    const rBin = Math.min(7, Math.floor(((rgbRaw[i] ?? 0) / 256) * 8));
    const gBin = Math.min(7, Math.floor(((rgbRaw[i + 1] ?? 0) / 256) * 8));
    const bBin = Math.min(7, Math.floor(((rgbRaw[i + 2] ?? 0) / 256) * 8));
    hist[rBin] += 1 / pixelCount;
    hist[8 + gBin] += 1 / pixelCount;
    hist[16 + bBin] += 1 / pixelCount;
  }

  return {
    sha256,
    perceptualHash: `${dHash}:${aHash}`,
    colorHistogram: hist.map((v) => Number(v.toFixed(5))),
  };
}

export function hammingDistanceHex(hexA: string, hexB: string): number {
  if (hexA.length !== hexB.length) return 64;
  let dist = 0;
  for (let i = 0; i < hexA.length; i++) {
    const xor = parseInt(hexA[i] ?? "0", 16) ^ parseInt(hexB[i] ?? "0", 16);
    dist +=
      (xor & 1) +
      ((xor >> 1) & 1) +
      ((xor >> 2) & 1) +
      ((xor >> 3) & 1);
  }
  return dist;
}

export function computePerceptualSimilarity(
  combinedHashA: string | null,
  combinedHashB: string | null
): number {
  if (!combinedHashA || !combinedHashB) return 0;
  const [dA, aA] = combinedHashA.split(":");
  const [dB, aB] = combinedHashB.split(":");
  if (!dA || !dB) return 0;

  const dSim = 1 - hammingDistanceHex(dA, dB) / 64;
  if (aA && aB) {
    const aSim = 1 - hammingDistanceHex(aA, aB) / 64;
    return Number((0.6 * dSim + 0.4 * aSim).toFixed(4));
  }
  return Number(dSim.toFixed(4));
}

export function cosineSimilarity(vecA: number[] | null, vecB: number[] | null): number {
  if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i] ?? 0;
    const b = vecB[i] ?? 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  return Number(Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB)))).toFixed(4));
}
