import { describe, expect, it, beforeEach } from "vitest";
import sharp from "sharp";
import { SqliteCivicRepository } from "@/lib/db/sqlite-store";
import { computeImageFingerprints } from "@/lib/hashing/image-hash";
import { computeTextEmbedding } from "@/lib/ai/vision";

async function createPatternImagePng(seed: number, width = 320, height = 240): Promise<Buffer> {
  // Generate a structured asymmetric visual scene (stripes + diagonal gradient + block)
  // so perceptual dHash/aHash can uniquely fingerprint structure.
  const raw = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      const inBox = x > width * 0.25 && x < width * 0.65 && y > height * 0.3 && y < height * 0.75;
      const wave = Math.sin((x + seed * 37) / 18) * 55 + Math.cos((y + seed * 19) / 14) * 55;
      raw[idx] = Math.max(0, Math.min(255, Math.round((inBox ? 40 : 170) + wave)));
      raw[idx + 1] = Math.max(0, Math.min(255, Math.round((x / width) * 200 + (inBox ? 30 : 0))));
      raw[idx + 2] = Math.max(0, Math.min(255, Math.round((y / height) * 210 - (inBox ? 50 : 0))));
    }
  }
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer();
}

describe("Traceback AI duplicate & multi-signal detection", () => {
  let repo: SqliteCivicRepository;

  beforeEach(() => {
    repo = new SqliteCivicRepository(":memory:");
  });

  it("detects exact duplicate images across two different users and counts unique reporters accurately", async () => {
    const userA = await repo.upsertProfile({ phone: "+14155550101", displayName: "Alice" });
    const userB = await repo.upsertProfile({ phone: "+14155550102", displayName: "Bob" });

    const imgBuf = await createPatternImagePng(1);
    const fp = await computeImageFingerprints(imgBuf);
    const emb = await computeTextEmbedding("Large pothole on Oak Street near 4th");

    const first = await repo.createReport({
      authorId: userA.id,
      caption: "Large pothole on Oak Street near 4th",
      category: "road_damage",
      mediaUrl: "/dev-uploads/a.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgBuf.length,
      sha256Hash: fp.sha256,
      perceptualHash: fp.perceptualHash,
      colorHistogram: fp.colorHistogram,
      aiAnalysis: null,
      textEmbedding: emb,
      approximateArea: "Oak Street",
      city: "Metro",
      lat: 37.7749,
      lng: -122.4194,
      shareExactLocation: false,
    });

    expect(first.matchedExistingIssue).toBe(false);
    expect(first.issue.uniqueReporterCount).toBe(1);

    // User B uploads the exact same image bytes with a different caption
    const second = await repo.createReport({
      authorId: userB.id,
      caption: "Dangerous crater in road surface",
      category: "road_damage",
      mediaUrl: "/dev-uploads/b.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgBuf.length,
      sha256Hash: fp.sha256,
      perceptualHash: fp.perceptualHash,
      colorHistogram: fp.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Dangerous crater in road surface"),
      approximateArea: "Oak Street",
      city: "Metro",
      lat: 37.775,
      lng: -122.4195,
      shareExactLocation: false,
    });

    expect(second.matchedExistingIssue).toBe(true);
    expect(second.matchType).toBe("exact_duplicate");
    expect(second.matchConfidence).toBe(1.0);
    expect(second.issue.id).toBe(first.issue.id);
    expect(second.issue.uniqueReporterCount).toBe(2);
    expect(second.issue.reportCount).toBe(2);

    // User A submits again -> reportCount becomes 3, uniqueReporterCount MUST remain 2
    const repeatByA = await repo.createReport({
      authorId: userA.id,
      caption: "Still not fixed today",
      category: "road_damage",
      mediaUrl: "/dev-uploads/a2.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgBuf.length,
      sha256Hash: fp.sha256,
      perceptualHash: fp.perceptualHash,
      colorHistogram: fp.colorHistogram,
      aiAnalysis: null,
      textEmbedding: emb,
      approximateArea: "Oak Street",
      city: "Metro",
      lat: 37.7749,
      lng: -122.4194,
      shareExactLocation: false,
    });

    expect(repeatByA.issue.reportCount).toBe(3);
    expect(repeatByA.issue.uniqueReporterCount).toBe(2);
  });

  it("detects visually similar images after resizing, JPEG compression, and format conversion", async () => {
    const userA = await repo.upsertProfile({ phone: "+14155550201", displayName: "Clara" });
    const userB = await repo.upsertProfile({ phone: "+14155550202", displayName: "Devon" });

    const originalPng = await createPatternImagePng(7, 480, 360);
    const resizedCompressedJpg = await sharp(originalPng)
      .resize(200, 150)
      .jpeg({ quality: 55 })
      .toBuffer();

    const fpA = await computeImageFingerprints(originalPng);
    const fpB = await computeImageFingerprints(resizedCompressedJpg);

    expect(fpA.sha256).not.toBe(fpB.sha256);

    const first = await repo.createReport({
      authorId: userA.id,
      caption: "Overflowing garbage dump behind market",
      category: "garbage",
      mediaUrl: "/dev-uploads/orig.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: originalPng.length,
      sha256Hash: fpA.sha256,
      perceptualHash: fpA.perceptualHash,
      colorHistogram: fpA.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Overflowing garbage dump behind market"),
      approximateArea: "Central Market",
      city: "Metro",
      lat: 37.78,
      lng: -122.41,
      shareExactLocation: false,
    });

    const matches = await repo.findMatchesForCandidate({
      sha256Hash: fpB.sha256,
      perceptualHash: fpB.perceptualHash,
      colorHistogram: fpB.colorHistogram,
      category: "garbage",
      caption: "Trash piling up near market",
      textEmbedding: await computeTextEmbedding("Trash piling up near market"),
      approximateArea: "Central Market",
      lat: 37.7801,
      lng: -122.4101,
    });

    expect(matches.length).toBeGreaterThan(0);
    expect(matches[0].issueId).toBe(first.issue.id);
    expect(matches[0].matchType).toBe("visual_similar");
    expect(matches[0].confidence).toBeGreaterThanOrEqual(0.85);

    const second = await repo.createReport({
      authorId: userB.id,
      caption: "Trash piling up near market",
      category: "garbage",
      mediaUrl: "/dev-uploads/recompressed.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: resizedCompressedJpg.length,
      sha256Hash: fpB.sha256,
      perceptualHash: fpB.perceptualHash,
      colorHistogram: fpB.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Trash piling up near market"),
      approximateArea: "Central Market",
      city: "Metro",
      lat: 37.7801,
      lng: -122.4101,
      shareExactLocation: false,
    });

    expect(second.matchedExistingIssue).toBe(true);
    expect(second.matchType).toBe("visual_similar");
    expect(second.issue.id).toBe(first.issue.id);
  });

  it("never merges unrelated reports solely because they have the same category", async () => {
    const userA = await repo.upsertProfile({ phone: "+14155550301", displayName: "Elena" });
    const userB = await repo.upsertProfile({ phone: "+14155550302", displayName: "Frank" });

    const imgA = await createPatternImagePng(12);
    const imgB = await createPatternImagePng(99);
    const fpA = await computeImageFingerprints(imgA);
    const fpB = await computeImageFingerprints(imgB);

    const first = await repo.createReport({
      authorId: userA.id,
      caption: "Broken pavement on North Bridge",
      category: "road_damage",
      mediaUrl: "/dev-uploads/north.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgA.length,
      sha256Hash: fpA.sha256,
      perceptualHash: fpA.perceptualHash,
      colorHistogram: fpA.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Broken pavement on North Bridge"),
      approximateArea: "North Bridge",
      city: "Metro",
      lat: 37.77,
      lng: -122.42,
      shareExactLocation: false,
    });

    // 25km away, completely different photo & area, same category
    const second = await repo.createReport({
      authorId: userB.id,
      caption: "Sunken asphalt near South Harbor Pier",
      category: "road_damage",
      mediaUrl: "/dev-uploads/south.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgB.length,
      sha256Hash: fpB.sha256,
      perceptualHash: fpB.perceptualHash,
      colorHistogram: fpB.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Sunken asphalt near South Harbor Pier"),
      approximateArea: "South Harbor Pier",
      city: "Metro",
      lat: 37.55,
      lng: -122.25,
      shareExactLocation: false,
    });

    expect(second.matchedExistingIssue).toBe(false);
    expect(second.issue.id).not.toBe(first.issue.id);
  });
});
