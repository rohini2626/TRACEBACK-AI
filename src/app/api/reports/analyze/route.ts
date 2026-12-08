import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { validateUploadedMedia } from "@/lib/security/validation";
import { stripMediaLocationMetadata } from "@/lib/security/media-sanitizer";
import { computeImageFingerprints, computeSha256 } from "@/lib/hashing/image-hash";
import { analyzeCivicImage, computeTextEmbedding } from "@/lib/ai/vision";
import { buildCivicRoutingSuggestion } from "@/lib/ai/civic-routing";
import { getRepository } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { CIVIC_CATEGORIES, type CivicCategory } from "@/types/civic";

export async function POST(req: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const rate = checkRateLimit(`analyze:${user.id}`, 30, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Rate limit exceeded for analysis." }, { status: 429 });
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please attach an image or video file." }, { status: 400 });
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const validation = validateUploadedMedia(rawBuffer, file.type, file.name);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }
    const buffer = await stripMediaLocationMetadata(rawBuffer, validation.value);

    const caption = String(formData.get("caption") ?? "").trim();
    const rawCat = String(formData.get("category") ?? "other").trim();
    const requestedCategory: CivicCategory = (CIVIC_CATEGORIES as readonly string[]).includes(rawCat)
      ? (rawCat as CivicCategory)
      : "other";
    const approximateArea = String(formData.get("approximateArea") ?? "").trim();
    const latRaw = formData.get("lat");
    const lngRaw = formData.get("lng");
    const lat = latRaw && String(latRaw) !== "" ? Number(latRaw) : null;
    const lng = lngRaw && String(lngRaw) !== "" ? Number(lngRaw) : null;

    let sha256 = computeSha256(buffer);
    let perceptualHash: string | null = null;
    let colorHistogram: number[] | null = null;
    let aiAnalysis = null;

    if (validation.value.mediaType === "image") {
      try {
        const fp = await computeImageFingerprints(buffer);
        sha256 = fp.sha256;
        perceptualHash = fp.perceptualHash;
        colorHistogram = fp.colorHistogram;
      } catch {
        // Unsupported/corrupt raster for sharp; keep sha256
      }
      aiAnalysis = await analyzeCivicImage(buffer, validation.value.mime);
    }

    const effectiveCategory =
      aiAnalysis?.status === "analyzed" && aiAnalysis.category ? aiAnalysis.category : requestedCategory;
    const effectiveCaption = caption || aiAnalysis?.description || "";
    const textEmbedding = effectiveCaption
      ? await computeTextEmbedding(effectiveCaption)
      : null;

    const repo = getRepository();
    const duplicateCandidates = await repo.findMatchesForCandidate({
      sha256Hash: sha256,
      perceptualHash,
      colorHistogram,
      category: effectiveCategory,
      caption: effectiveCaption,
      textEmbedding,
      approximateArea,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
    });

    const civicRouting = buildCivicRoutingSuggestion({
      category: effectiveCategory,
      approximateArea,
      severity: aiAnalysis?.severity ?? null,
      aiConfidence: aiAnalysis?.confidence ?? null,
    });

    return NextResponse.json({
      ok: true,
      media: validation.value,
      fingerprints: {
        sha256,
        perceptualHash,
      },
      aiAnalysis,
      civicRouting,
      duplicateCandidates,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to analyze media." },
      { status: 500 }
    );
  }
}
