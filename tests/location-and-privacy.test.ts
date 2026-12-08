import { describe, expect, it, beforeEach } from "vitest";
import sharp from "sharp";
import { SqliteCivicRepository } from "@/lib/db/sqlite-store";
import { shouldShowLocationPrompt } from "@/lib/location/location-state";
import {
  formatApproximateDistance,
  reverseGeocodeCoordinates,
  searchAddressSuggestions,
} from "@/lib/location/geocoding";
import { stripMediaLocationMetadata } from "@/lib/security/media-sanitizer";
import { toPublicAuthor } from "@/lib/security/privacy";
import { computeImageFingerprints } from "@/lib/hashing/image-hash";
import { computeTextEmbedding } from "@/lib/ai/vision";

describe("Location permission flow, map/geocoding, nearby filtering, and privacy", () => {
  let repo: SqliteCivicRepository;

  beforeEach(() => {
    repo = new SqliteCivicRepository(":memory:");
  });

  it("handles permission flow states without repeated prompts after Not now, denied, or unavailable", () => {
    expect(shouldShowLocationPrompt("unset")).toBe(true);
    expect(shouldShowLocationPrompt("granted")).toBe(false);
    expect(shouldShowLocationPrompt("not_now")).toBe(false);
    expect(shouldShowLocationPrompt("denied")).toBe(false);
    expect(shouldShowLocationPrompt("unavailable")).toBe(false);
  });

  it("supports address search, reverse geocoding fallback, and approximate distance formatting", async () => {
    const suggestions = await searchAddressSuggestions("Mission District, San Francisco");
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].city.toLowerCase()).toContain("san francisco");

    const rev = await reverseGeocodeCoordinates(37.7599, -122.4148);
    expect(rev.neighbourhood.length).toBeGreaterThan(0);

    expect(formatApproximateDistance(0.05)).toBe("Within ~100 m");
    expect(formatApproximateDistance(0.37)).toBe("~350 m away");
    expect(formatApproximateDistance(2.43)).toBe("~2.4 km away");
    expect(formatApproximateDistance(null)).toBeNull();
  });

  it("filters nearby issues and computes approximate distances for both GPS and manual locations, and supports location editing", async () => {
    const alice = await repo.upsertProfile({
      phone: "+14155550701",
      displayName: "Alice",
      homeCity: "San Francisco",
      preferredArea: "Mission District",
      preferredLat: 37.7599,
      preferredLng: -122.4148,
    });

    // Near Mission District (~0.2 km from 37.7599, -122.4148)
    const nearReport = await repo.createReport({
      authorId: alice.id,
      caption: "Deep pothole near Mission & 22nd",
      category: "road_damage",
      mediaUrl: "/dev-uploads/near.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: 500,
      sha256Hash: "hash-near",
      perceptualHash: null,
      colorHistogram: null,
      aiAnalysis: null,
      textEmbedding: null,
      approximateArea: "Mission District",
      city: "San Francisco",
      lat: 37.76151,
      lng: -122.41521,
      shareExactLocation: false,
    });

    // Far away in Oakland (~14 km away)
    await repo.createReport({
      authorId: alice.id,
      caption: "Broken streetlight in Oakland",
      category: "broken_streetlight",
      mediaUrl: "/dev-uploads/far.jpg",
      mediaType: "image",
      mediaMime: "image/jpeg",
      mediaSize: 500,
      sha256Hash: "hash-far",
      perceptualHash: null,
      colorHistogram: null,
      aiAnalysis: null,
      textEmbedding: null,
      approximateArea: "Downtown Oakland",
      city: "Oakland",
      lat: 37.8044,
      lng: -122.2712,
      shareExactLocation: false,
    });

    // Public coordinates on both report and shared issue are obfuscated (~1.1 km precision)
    expect(nearReport.report.lat).toBe(37.76);
    expect(nearReport.report.lng).toBe(-122.42);
    expect(nearReport.issue.lat).toBe(37.76);
    expect(nearReport.issue.lng).toBe(-122.42);

    // Public author profile never leaks private home coordinates or phone
    const publicAuthor = toPublicAuthor(alice);
    expect(Object.keys(publicAuthor)).not.toContain("phone");
    expect(Object.keys(publicAuthor)).not.toContain("preferredLat");
    expect(Object.keys(publicAuthor)).not.toContain("preferredLng");

    // Nearby feed with GPS/manual center + 3km radius returns only Mission report with approximate distance
    const nearby3km = await repo.listReports({
      tab: "nearby",
      lat: 37.7599,
      lng: -122.4148,
      maxDistanceKm: 3,
    });
    expect(nearby3km.length).toBe(1);
    expect(nearby3km[0].approximateArea).toBe("Mission District");
    expect(nearby3km[0].approximateDistance).toBeTruthy();

    // Nearby issues list also computes distance & filters by radius
    const nearbyIssues25km = await repo.listIssues({
      lat: 37.7599,
      lng: -122.4148,
      maxDistanceKm: 25,
    });
    expect(nearbyIssues25km.length).toBe(2);
    expect((nearbyIssues25km[0].distanceKm ?? 99) < (nearbyIssues25km[1].distanceKm ?? 0)).toBe(true);

    // Report location editing updates area, city, and coordinates
    const edited = await repo.updateReport(nearReport.report.id, alice.id, false, {
      approximateArea: "SoMa",
      city: "San Francisco",
      lat: 37.7785,
      lng: -122.4056,
    });
    expect(edited?.approximateArea).toBe("SoMa");
    expect(edited?.lat).toBe(37.78);
    expect(edited?.lng).toBe(-122.41);
  });

  it("uses location as one duplicate signal but never merges unrelated reports solely because coordinates are nearby", async () => {
    const userA = await repo.upsertProfile({ phone: "+14155550801", displayName: "User A" });
    const userB = await repo.upsertProfile({ phone: "+14155550802", displayName: "User B" });

    const imgA = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 200, g: 50, b: 50 } },
    })
      .png()
      .toBuffer();
    const imgB = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 20, g: 180, b: 90 } },
    })
      .png()
      .toBuffer();
    const fpA = await computeImageFingerprints(imgA);
    const fpB = await computeImageFingerprints(imgB);

    const first = await repo.createReport({
      authorId: userA.id,
      caption: "Large pothole on 18th Street",
      category: "road_damage",
      mediaUrl: "/dev-uploads/pothole.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgA.length,
      sha256Hash: fpA.sha256,
      perceptualHash: fpA.perceptualHash,
      colorHistogram: fpA.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Large pothole on 18th Street"),
      approximateArea: "18th Street",
      city: "San Francisco",
      lat: 37.7615,
      lng: -122.4152,
      shareExactLocation: false,
    });

    // Same exact coordinates (10m away!), but different category (garbage vs road_damage) -> MUST NOT merge
    const unrelatedNearby = await repo.createReport({
      authorId: userB.id,
      caption: "Overflowing trash bin on corner",
      category: "garbage",
      mediaUrl: "/dev-uploads/trash.png",
      mediaType: "image",
      mediaMime: "image/png",
      mediaSize: imgB.length,
      sha256Hash: fpB.sha256,
      perceptualHash: fpB.perceptualHash,
      colorHistogram: fpB.colorHistogram,
      aiAnalysis: null,
      textEmbedding: await computeTextEmbedding("Overflowing trash bin on corner"),
      approximateArea: "18th Street",
      city: "San Francisco",
      lat: 37.76155,
      lng: -122.41525,
      shareExactLocation: false,
    });

    expect(unrelatedNearby.matchedExistingIssue).toBe(false);
    expect(unrelatedNearby.issue.id).not.toBe(first.issue.id);
  });

  it("strips EXIF/GPS metadata from uploaded images and scrubs MP4 location atoms", async () => {
    // Create a JPEG with embedded EXIF metadata
    const jpegWithExif = await sharp({
      create: { width: 40, height: 40, channels: 3, background: { r: 100, g: 120, b: 140 } },
    })
      .jpeg()
      .withExif({
        IFD0: { ImageDescription: "Private GPS Photo" },
        IFD3: { GPSLatitudeRef: "N", GPSLongitudeRef: "W" },
      })
      .toBuffer();

    const beforeMeta = await sharp(jpegWithExif).metadata();
    expect(beforeMeta.exif).toBeDefined();

    const sanitizedImage = await stripMediaLocationMetadata(jpegWithExif, {
      mediaType: "image",
      mime: "image/jpeg",
      extension: "jpg",
      size: jpegWithExif.length,
    });

    const afterMeta = await sharp(sanitizedImage).metadata();
    expect(afterMeta.exif).toBeUndefined();

    // Verify MP4 ©xyz GPS tag scrubbing
    const fakeMp4 = Buffer.concat([
      Buffer.from([0x00, 0x00, 0x00, 0x18]), // ftyp size
      Buffer.from("ftypmp42", "ascii"),
      Buffer.alloc(12),
      Buffer.from([0x00, 0x00, 0x00, 0x1a]), // box size 26
      Buffer.from([0xa9, 0x78, 0x79, 0x7a]), // ©xyz
      Buffer.from("+37.7749-122.4194/", "ascii"),
    ]);

    const scrubbedVideo = await stripMediaLocationMetadata(fakeMp4, {
      mediaType: "video",
      mime: "video/mp4",
      extension: "mp4",
      size: fakeMp4.length,
    });
    expect(scrubbedVideo.toString("ascii")).not.toContain("+37.7749");
  });
});
