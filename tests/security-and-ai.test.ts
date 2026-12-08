import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { validateUploadedMedia, normalizePhoneNumber } from "@/lib/security/validation";
import { checkRateLimit, resetRateLimitsForTest } from "@/lib/security/rate-limit";
import { analyzeCivicImage, parseStructuredVisionResponse } from "@/lib/ai/vision";
import { buildCivicRoutingSuggestion } from "@/lib/ai/civic-routing";
import { createDevSessionToken, verifyDevSessionToken } from "@/lib/auth/session";

describe("Security, media validation, rate limiting, and AI vision parsing", () => {
  it("validates image magic bytes and rejects spoofed or empty files", async () => {
    const validPng = await sharp({
      create: { width: 16, height: 16, channels: 3, background: { r: 20, g: 80, b: 160 } },
    })
      .png()
      .toBuffer();

    const ok = validateUploadedMedia(validPng, "image/png", "photo.png");
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.mediaType).toBe("image");
      expect(ok.value.extension).toBe("png");
    }

    const spoofed = Buffer.from("not actually a jpeg", "utf8");
    const bad = validateUploadedMedia(spoofed, "application/x-msdownload", "evil.exe");
    expect(bad.ok).toBe(false);

    const empty = validateUploadedMedia(Buffer.alloc(0), "image/jpeg", "empty.jpg");
    expect(empty.ok).toBe(false);
  });

  it("normalizes Indian 10-digit and international phone numbers to E.164 and rejects invalid ones", () => {
    expect(normalizePhoneNumber("9876543210")).toBe("+919876543210");
    expect(normalizePhoneNumber("09876543210")).toBe("+919876543210");
    expect(normalizePhoneNumber("+91 98765-43210")).toBe("+919876543210");
    expect(normalizePhoneNumber("+1 (415) 555-0199")).toBe("+14155550199");
    expect(normalizePhoneNumber("14155550199")).toBe("+14155550199");
    expect(normalizePhoneNumber("123")).toBeNull();
  });

  it("suggests responsible civic department transparently without claiming external municipal delivery", () => {
    const routing = buildCivicRoutingSuggestion({
      category: "water_leakage",
      city: "Bengaluru",
      approximateArea: "Indiranagar",
      severity: "high",
      aiConfidence: 0.91,
    });
    expect(routing.suggestedDepartment).toContain("Water Supply");
    expect(routing.dispatchedToAuthority).toBe(false);
    expect(routing.deliveryStatusLabel).toContain("Advisory only");
    expect(routing.routingReason).toContain("Indiranagar");
    expect(routing.routingReason).toContain("91%");
  });

  it("enforces sliding-window rate limits", () => {
    resetRateLimitsForTest();
    expect(checkRateLimit("test-key", 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit("test-key", 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit("test-key", 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("parses structured AI vision JSON and never fakes AI analysis when unconfigured", async () => {
    const parsed = parseStructuredVisionResponse(
      '```json\n{"category":"road_damage","issueLabel":"Pothole","description":"A pothole is visible on the asphalt surface.","isCivicRelevant":true,"severity":"moderate","confidence":0.89,"tooUnclear":false}\n```',
      "gemini",
      "gemini-2.5-flash"
    );
    expect(parsed.status).toBe("analyzed");
    expect(parsed.category).toBe("road_damage");
    expect(parsed.severity).toBe("moderate");
    expect(parsed.confidence).toBe(0.89);

    const origGemini = process.env.GEMINI_API_KEY;
    const origOpenai = process.env.OPENAI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;

    const unconfigured = await analyzeCivicImage(Buffer.from("1234"), "image/jpeg");
    expect(unconfigured.status).toBe("unconfigured");
    expect(unconfigured.category).toBeNull();

    if (origGemini) process.env.GEMINI_API_KEY = origGemini;
    if (origOpenai) process.env.OPENAI_API_KEY = origOpenai;
  });

  it("rejects tampered HMAC session tokens", () => {
    const token = createDevSessionToken("user-123");
    expect(verifyDevSessionToken(token)?.userId).toBe("user-123");
    const tampered = `${token.slice(0, -2)}xx`;
    expect(verifyDevSessionToken(tampered)).toBeNull();
  });
});
