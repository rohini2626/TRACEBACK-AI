import type {
  CivicCategory,
  CivicIssue,
  CivicReport,
  DuplicateCandidate,
  DuplicateSignals,
} from "@/types/civic";
import {
  computePerceptualSimilarity,
  cosineSimilarity,
} from "@/lib/hashing/image-hash";

export interface CandidateMatchInput {
  sha256Hash: string | null;
  perceptualHash: string | null;
  colorHistogram: number[] | null;
  category: CivicCategory;
  caption: string;
  textEmbedding: number[] | null;
  approximateArea: string;
  lat: number | null;
  lng: number | null;
  createdAt?: string;
}

export function haversineDistanceKm(
  lat1: number | null,
  lng1: number | null,
  lat2: number | null,
  lng2: number | null
): number | null {
  if (
    lat1 === null ||
    lng1 === null ||
    lat2 === null ||
    lng2 === null ||
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return null;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(3));
}

function normalizeTokens(text: string): Set<string> {
  const stopWords = new Set([
    "the", "and", "for", "with", "this", "that", "near", "from", "here", "there",
    "has", "have", "been", "very", "issue", "problem", "report", "reported", "visible",
  ]);
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !stopWords.has(t));
  return new Set(tokens);
}

export function computeTextSimilarity(
  textA: string,
  textB: string,
  embA: number[] | null,
  embB: number[] | null
): number {
  const embSim = embA && embB ? cosineSimilarity(embA, embB) : 0;
  const tokA = normalizeTokens(textA);
  const tokB = normalizeTokens(textB);
  let jaccard = 0;
  if (tokA.size > 0 && tokB.size > 0) {
    let intersection = 0;
    for (const t of tokA) {
      if (tokB.has(t)) intersection++;
    }
    jaccard = intersection / (tokA.size + tokB.size - intersection);
  }
  if (embSim > 0) {
    return Number((0.65 * embSim + 0.35 * jaccard).toFixed(4));
  }
  return Number(jaccard.toFixed(4));
}

function normalizeAreaString(area: string): string {
  return area.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
}

function computeAreaOverlap(areaA: string, areaB: string): number {
  const a = normalizeAreaString(areaA);
  const b = normalizeAreaString(areaB);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  const setA = new Set(a.split(" ").filter((t) => t.length >= 3));
  const setB = new Set(b.split(" ").filter((t) => t.length >= 3));
  if (setA.size === 0 || setB.size === 0) return 0;
  let overlap = 0;
  for (const token of setA) {
    if (setB.has(token)) overlap++;
  }
  return overlap / Math.max(setA.size, setB.size);
}

/**
 * Multi-signal duplicate & related-issue matching engine.
 * Combines:
 *  A. Exact SHA-256 cryptographic match
 *  B. Perceptual visual similarity (dHash + aHash + RGB histogram)
 *  C. Multi-signal same-issue match (geo proximity + category + description/embedding + time)
 * Never merges reports solely because they share a category.
 */
export function findDuplicateCandidates(
  incoming: CandidateMatchInput,
  existingReports: CivicReport[],
  issuesById: Map<string, CivicIssue>
): DuplicateCandidate[] {
  const nowMs = incoming.createdAt ? new Date(incoming.createdAt).getTime() : Date.now();
  const candidatesByIssue = new Map<string, DuplicateCandidate>();

  for (const existing of existingReports) {
    if (existing.isHidden) continue;
    const issue = issuesById.get(existing.issueId);
    if (!issue) continue;

    const exactHashMatch = Boolean(
      incoming.sha256Hash && existing.sha256Hash && incoming.sha256Hash === existing.sha256Hash
    );
    const perceptualSimilarity = computePerceptualSimilarity(
      incoming.perceptualHash,
      existing.perceptualHash
    );
    const histogramSimilarity = cosineSimilarity(
      incoming.colorHistogram,
      existing.colorHistogram
    );
    const geoDistanceKm = haversineDistanceKm(
      incoming.lat,
      incoming.lng,
      existing.lat ?? issue.lat,
      existing.lng ?? issue.lng
    );
    const categoryMatch = incoming.category === existing.category || incoming.category === issue.category;
    const textSimilarity = computeTextSimilarity(
      incoming.caption,
      `${issue.title} ${existing.caption}`,
      incoming.textEmbedding,
      existing.textEmbedding
    );
    const areaOverlap = computeAreaOverlap(
      incoming.approximateArea,
      existing.approximateArea || issue.approximateArea
    );
    const timeDeltaHours = Number(
      Math.max(0, Math.abs(nowMs - new Date(existing.createdAt).getTime()) / 3_600_000).toFixed(2)
    );

    const signals: DuplicateSignals = {
      exactHashMatch,
      perceptualSimilarity,
      histogramSimilarity,
      geoDistanceKm,
      categoryMatch,
      textSimilarity,
      timeDeltaHours,
    };

    let matchType: DuplicateCandidate["matchType"] = "related_issue";
    let confidence = 0;
    let decision: DuplicateCandidate["decision"] = "distinct";
    let reason = "";

    // A. Exact cryptographic image match
    if (exactHashMatch) {
      matchType = "exact_duplicate";
      confidence = 1.0;
      decision = "auto_connect";
      reason = "Exact cryptographic image match (identical file content).";
    }
    // B. Visually similar image (resized, recompressed, cropped, or format converted)
    else if (
      perceptualSimilarity >= 0.84 ||
      (perceptualSimilarity >= 0.74 && histogramSimilarity >= 0.88)
    ) {
      matchType = "visual_similar";
      const combinedVisual = 0.75 * perceptualSimilarity + 0.25 * histogramSimilarity;
      const geoPenalty = geoDistanceKm !== null && geoDistanceKm > 25 ? 0.18 : 0;
      confidence = Number(Math.max(0, Math.min(0.99, combinedVisual - geoPenalty)).toFixed(3));
      decision = confidence >= 0.85 ? "auto_connect" : confidence >= 0.65 ? "suggest_connect" : "distinct";
      reason = `Visually similar photograph (${Math.round(perceptualSimilarity * 100)}% structural hash match, ${Math.round(histogramSimilarity * 100)}% color profile match).`;
    }
    // C. Different photograph of the same civic issue (multi-signal only; never category alone)
    else if (categoryMatch) {
      // Score geo proximity (or area overlap if GPS omitted)
      let locationScore = 0;
      if (geoDistanceKm !== null) {
        if (geoDistanceKm <= 0.08) locationScore = 1.0;
        else if (geoDistanceKm <= 0.25) locationScore = 0.85;
        else if (geoDistanceKm <= 0.6) locationScore = 0.62;
        else if (geoDistanceKm <= 1.5) locationScore = 0.35;
        else locationScore = 0;
      } else {
        locationScore = areaOverlap >= 0.8 ? 0.75 : areaOverlap >= 0.45 ? 0.45 : 0;
      }

      // Must have meaningful location proximity OR strong area + text match
      if (locationScore >= 0.35 || (areaOverlap >= 0.6 && textSimilarity >= 0.3)) {
        const timeScore =
          timeDeltaHours <= 72 ? 1.0 : timeDeltaHours <= 336 ? 0.75 : timeDeltaHours <= 720 ? 0.45 : 0.2;
        const visualBonus = perceptualSimilarity >= 0.62 ? 0.12 : 0;

        confidence = Number(
          Math.min(
            0.94,
            0.44 * locationScore +
              0.24 * Math.min(1, textSimilarity * 1.6) +
              0.18 * (categoryMatch ? 1 : 0) +
              0.14 * timeScore +
              visualBonus
          ).toFixed(3)
        );

        // Require at least two independent corroborating signals besides category
        const hasLocationEvidence = locationScore >= 0.5;
        const hasDescriptionOrVisualEvidence = textSimilarity >= 0.18 || areaOverlap >= 0.6 || visualBonus > 0;

        if (hasLocationEvidence && hasDescriptionOrVisualEvidence && confidence >= 0.56) {
          matchType = "related_issue";
          decision = confidence >= 0.86 ? "auto_connect" : "suggest_connect";
          const distLabel =
            geoDistanceKm !== null
              ? `${Math.round(geoDistanceKm * 1000)}m away`
              : `same area (${existing.approximateArea})`;
          reason = `Same category near ${distLabel} with ${Math.round(textSimilarity * 100)}% description overlap.`;
        }
      }
    }

    if (decision !== "distinct") {
      const candidate: DuplicateCandidate = {
        issueId: issue.id,
        reportId: existing.id,
        issueTitle: issue.title,
        issueStatus: issue.status,
        category: issue.category,
        approximateArea: issue.approximateArea,
        coverMediaUrl: issue.coverMediaUrl,
        uniqueReporterCount: issue.uniqueReporterCount,
        matchType,
        confidence,
        decision,
        reason,
        signals,
      };

      const prev = candidatesByIssue.get(issue.id);
      if (!prev || candidate.confidence > prev.confidence) {
        candidatesByIssue.set(issue.id, candidate);
      }
    }
  }

  return Array.from(candidatesByIssue.values())
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 5);
}
