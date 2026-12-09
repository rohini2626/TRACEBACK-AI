import { NextResponse } from "next/server";
import { getAuthenticatedUser, requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { validateUploadedMedia, containsBasicSpam } from "@/lib/security/validation";
import { stripMediaLocationMetadata } from "@/lib/security/media-sanitizer";
import { computeImageFingerprints, computeSha256 } from "@/lib/hashing/image-hash";
import { analyzeCivicImage, computeTextEmbedding } from "@/lib/ai/vision";
import { storeCivicMedia } from "@/lib/storage/media-storage";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  CIVIC_CATEGORIES,
  CreateReportSchema,
  ISSUE_STATUSES,
  type AIAnalysisResult,
  type CivicCategory,
  type IssueStatus,
} from "@/types/civic";

export async function GET(req: Request) {
  try {
    const viewer = await getAuthenticatedUser();
    const url = new URL(req.url);
    const tab = (url.searchParams.get("tab") ?? "recent") as "recent" | "nearby" | "trending" | "resolved";
    const categoryParam = url.searchParams.get("category") ?? "all";
    const statusParam = url.searchParams.get("status") ?? "all";
    const search = url.searchParams.get("search") ?? "";
    const area = url.searchParams.get("area") ?? "";
    const dateFrom = url.searchParams.get("dateFrom") ?? "";
    const mine = url.searchParams.get("mine") === "1";
    const latParam = url.searchParams.get("lat");
    const lngParam = url.searchParams.get("lng");
    const maxDistParam = url.searchParams.get("maxDistanceKm");

    const category: CivicCategory | "all" =
      categoryParam !== "all" && (CIVIC_CATEGORIES as readonly string[]).includes(categoryParam)
        ? (categoryParam as CivicCategory)
        : "all";
    const status: IssueStatus | "all" =
      statusParam !== "all" && (ISSUE_STATUSES as readonly string[]).includes(statusParam)
        ? (statusParam as IssueStatus)
        : "all";

    if (mine && !viewer) {
      return NextResponse.json(
        { error: "Sign in to view your submitted reports." },
        { status: 401 }
      );
    }

    const repo = getRepository();
    const reports = await repo.listReports({
      tab,
      category,
      status,
      search,
      area,
      dateFrom,
      lat: latParam ? Number(latParam) : viewer?.preferredLat ?? null,
      lng: lngParam ? Number(lngParam) : viewer?.preferredLng ?? null,
      maxDistanceKm: maxDistParam && Number(maxDistParam) > 0 ? Number(maxDistParam) : null,
      viewerId: viewer?.id ?? null,
      ...(mine && viewer ? { authorId: viewer.id, includeHidden: true } : {}),
    });

    return NextResponse.json({ reports });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to load feed." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const rate = checkRateLimit(`report:create:${user.id}`, 12, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many reports submitted recently. Please wait a few minutes." },
        { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Please attach a photo or video." }, { status: 400 });
    }

    const rawBuffer = Buffer.from(await file.arrayBuffer());
    const validatedFile = validateUploadedMedia(rawBuffer, file.type, file.name);
    if (!validatedFile.ok) {
      return NextResponse.json({ error: validatedFile.error }, { status: 400 });
    }
    // Strip EXIF/GPS metadata from uploaded photos and videos before hashing & storage
    const buffer = await stripMediaLocationMetadata(rawBuffer, validatedFile.value);

    const latRaw = formData.get("lat");
    const lngRaw = formData.get("lng");
    const accuracyRaw = formData.get("locationAccuracyMeters");
    const payload = {
      caption: String(formData.get("caption") ?? ""),
      category: String(formData.get("category") ?? "other"),
      approximateArea: String(formData.get("approximateArea") ?? ""),
      city: String(formData.get("city") ?? user.homeCity ?? ""),
      lat: latRaw && String(latRaw) !== "" ? Number(latRaw) : null,
      lng: lngRaw && String(lngRaw) !== "" ? Number(lngRaw) : null,
      shareExactLocation: String(formData.get("shareExactLocation") ?? "false") === "true",
      locationSource: String(formData.get("locationSource") ?? "manual_text"),
      locationAccuracyMeters:
        accuracyRaw && String(accuracyRaw) !== "" ? Number(accuracyRaw) : null,
      formattedAddress: formData.get("formattedAddress")
        ? String(formData.get("formattedAddress"))
        : null,
      linkedIssueId: formData.get("linkedIssueId") ? String(formData.get("linkedIssueId")) : null,
      linkAction: String(formData.get("linkAction") ?? "auto") as "auto" | "connect" | "new_issue",
      title: formData.get("title") ? String(formData.get("title")) : undefined,
      severity: formData.get("severity") ? String(formData.get("severity")) : undefined,
    };

    const parsed = CreateReportSchema.safeParse(payload);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid report fields." },
        { status: 400 }
      );
    }

    if (containsBasicSpam(parsed.data.caption)) {
      return NextResponse.json(
        { error: "Your description triggered spam protection. Please write a clear civic description." },
        { status: 400 }
      );
    }

    // Parse pre-computed client-passed AI analysis only if valid, otherwise run server-side analysis
    let aiAnalysis: AIAnalysisResult | null = null;
    const rawAi = formData.get("aiAnalysis");
    if (typeof rawAi === "string" && rawAi.trim()) {
      try {
        aiAnalysis = JSON.parse(rawAi) as AIAnalysisResult;
      } catch {
        aiAnalysis = null;
      }
    }

    let sha256Hash = computeSha256(buffer);
    let perceptualHash: string | null = null;
    let colorHistogram: number[] | null = null;

    if (validatedFile.value.mediaType === "image") {
      try {
        const fp = await computeImageFingerprints(buffer);
        sha256Hash = fp.sha256;
        perceptualHash = fp.perceptualHash;
        colorHistogram = fp.colorHistogram;
      } catch {
        // Fallback to SHA-256 only if sharp cannot decode container
      }
      if (!aiAnalysis) {
        aiAnalysis = await analyzeCivicImage(buffer, validatedFile.value.mime);
      }
    }

    const textEmbedding = await computeTextEmbedding(
      `${parsed.data.category} ${parsed.data.approximateArea} ${parsed.data.caption}`
    );

    // 1. Upload media to cloud storage (or dev folder) BEFORE creating the database record
    const stored = await storeCivicMedia(
      buffer,
      user.id,
      validatedFile.value.extension,
      validatedFile.value.mime
    );

    // 2. Persist report & shared civic issue
    const repo = getRepository();
    const result = await repo.createReport({
      authorId: user.id,
      caption: parsed.data.caption,
      category: parsed.data.category,
      mediaUrl: stored.url,
      mediaType: validatedFile.value.mediaType,
      mediaMime: validatedFile.value.mime,
      mediaSize: validatedFile.value.size,
      sha256Hash,
      perceptualHash,
      colorHistogram,
      aiAnalysis,
      textEmbedding,
      approximateArea: parsed.data.approximateArea,
      city: parsed.data.city,
      lat: parsed.data.lat ?? null,
      lng: parsed.data.lng ?? null,
      shareExactLocation: parsed.data.shareExactLocation,
      locationSource: parsed.data.locationSource,
      locationAccuracyMeters: parsed.data.locationAccuracyMeters ?? null,
      formattedAddress: parsed.data.formattedAddress ?? null,
      linkedIssueId: parsed.data.linkedIssueId ?? null,
      linkAction: parsed.data.linkAction,
      title: parsed.data.title,
      severity: parsed.data.severity,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to publish report." },
      { status: 500 }
    );
  }
}
