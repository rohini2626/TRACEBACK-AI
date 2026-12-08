import crypto from "node:crypto";
import { z } from "zod";
import { getRuntimeConfig } from "@/lib/env";
import {
  CIVIC_CATEGORIES,
  SEVERITY_LEVELS,
  type AIAnalysisResult,
  type CivicCategory,
  type CivicIssue,
  type PriorityFactors,
  type SeverityLevel,
} from "@/types/civic";

const VisionPayloadSchema = z.object({
  category: z.enum(CIVIC_CATEGORIES),
  issueLabel: z.string().min(2).max(100),
  description: z.string().min(5).max(500),
  isCivicRelevant: z.boolean(),
  severity: z.enum(SEVERITY_LEVELS),
  confidence: z.number().min(0).max(1),
  tooUnclear: z.boolean(),
});

const VISION_SYSTEM_PROMPT = `You are a civic infrastructure inspection AI for Traceback AI.
Analyze the uploaded photo and return ONLY valid JSON with these exact keys:
{
  "category": one of ["road_damage","garbage","water_leakage","broken_streetlight","drainage_flooding","damaged_infrastructure","traffic_issue","other"],
  "issueLabel": short 2-4 word label (e.g. "Pothole", "Overflowing garbage bin", "Burst water pipe"),
  "description": 1-2 concise factual sentences describing only what is visibly present. Do NOT invent or claim any geographic location from the image unless readable street signage explicitly shows it,
  "isCivicRelevant": boolean (true if it shows a public/civic infrastructure, sanitation, road, utility, drainage, or traffic problem),
  "severity": one of ["low","moderate","high","critical"],
  "confidence": number between 0 and 1,
  "tooUnclear": boolean (true if blurry, dark, obstructed, or impossible to classify reliably)
}`;

export function parseStructuredVisionResponse(
  rawText: string,
  provider: "gemini" | "openai",
  model: string
): AIAnalysisResult {
  const cleaned = rawText
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const parsedJson = JSON.parse(cleaned) as unknown;
  const validated = VisionPayloadSchema.parse(parsedJson);

  return {
    status: "analyzed",
    provider,
    model,
    category: validated.category,
    issueLabel: validated.issueLabel,
    description: validated.description,
    isCivicRelevant: validated.isCivicRelevant,
    severity: validated.severity,
    confidence: Number(validated.confidence.toFixed(2)),
    tooUnclear: validated.tooUnclear,
    message: validated.tooUnclear
      ? "The image appears unclear. Please review the suggested category carefully or upload a clearer photo."
      : "AI vision analysis complete. Please review and adjust the category if needed before publishing.",
    analyzedAt: new Date().toISOString(),
  };
}

export async function analyzeCivicImage(
  buffer: Buffer,
  mimeType: string
): Promise<AIAnalysisResult> {
  const cfg = getRuntimeConfig();
  const now = new Date().toISOString();

  if (!cfg.isAIConfigured) {
    return {
      status: "unconfigured",
      provider: "none",
      model: null,
      category: null,
      issueLabel: null,
      description: null,
      isCivicRelevant: null,
      severity: null,
      confidence: null,
      tooUnclear: false,
      message:
        "AI vision API key is not configured (set GEMINI_API_KEY or OPENAI_API_KEY in your environment). Please select the civic issue category and description manually.",
      analyzedAt: now,
    };
  }

  const base64 = buffer.toString("base64");

  if (cfg.geminiApiKey) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        cfg.geminiVisionModel
      )}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: VISION_SYSTEM_PROMPT },
                { inline_data: { mime_type: mimeType, data: base64 } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini API ${res.status}: ${errText.slice(0, 200)}`);
      }

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        throw new Error("Empty response from Gemini Vision API");
      }
      return parseStructuredVisionResponse(text, "gemini", cfg.geminiVisionModel);
    } catch (error) {
      return {
        status: "error",
        provider: "gemini",
        model: cfg.geminiVisionModel,
        category: null,
        issueLabel: null,
        description: null,
        isCivicRelevant: null,
        severity: null,
        confidence: null,
        tooUnclear: false,
        message: `AI vision analysis could not complete (${
          error instanceof Error ? error.message : "unknown error"
        }). You can continue by selecting the category manually.`,
        analyzedAt: now,
      };
    }
  }

  if (cfg.openaiApiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: cfg.openaiVisionModel,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: VISION_SYSTEM_PROMPT },
            {
              role: "user",
              content: [
                { type: "text", text: "Analyze this civic issue photograph." },
                {
                  type: "image_url",
                  image_url: { url: `data:${mimeType};base64,${base64}`, detail: "low" },
                },
              ],
            },
          ],
        }),
      });

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`OpenAI API ${res.status}: ${errText.slice(0, 200)}`);
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = json.choices?.[0]?.message?.content;
      if (!text) {
        throw new Error("Empty response from OpenAI Vision API");
      }
      return parseStructuredVisionResponse(text, "openai", cfg.openaiVisionModel);
    } catch (error) {
      return {
        status: "error",
        provider: "openai",
        model: cfg.openaiVisionModel,
        category: null,
        issueLabel: null,
        description: null,
        isCivicRelevant: null,
        severity: null,
        confidence: null,
        tooUnclear: false,
        message: `AI vision analysis could not complete (${
          error instanceof Error ? error.message : "unknown error"
        }). You can continue by selecting the category manually.`,
        analyzedAt: now,
      };
    }
  }

  return {
    status: "unconfigured",
    provider: "none",
    model: null,
    category: null,
    issueLabel: null,
    description: null,
    isCivicRelevant: null,
    severity: null,
    confidence: null,
    tooUnclear: false,
    message: "No AI vision provider configured.",
    analyzedAt: now,
  };
}

/**
 * Generates a normalized 64-dimension semantic/lexical embedding vector.
 * Uses OpenAI embeddings if configured, falling back to deterministic
 * hashed character-trigram + word-token projection so text matching always functions.
 */
export async function computeTextEmbedding(text: string): Promise<number[]> {
  const cfg = getRuntimeConfig();
  const cleaned = text.trim();
  if (!cleaned) return new Array<number>(64).fill(0);

  if (cfg.openaiApiKey) {
    try {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: cfg.openaiEmbeddingModel,
          input: cleaned.slice(0, 1000),
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { data?: Array<{ embedding?: number[] }> };
        const emb = data.data?.[0]?.embedding;
        if (emb && emb.length > 0) {
          return emb.slice(0, 128).map((v) => Number(v.toFixed(5)));
        }
      }
    } catch {
      // Fall through to deterministic lexical vector
    }
  }

  // Deterministic 64-dim hashed token + trigram projection
  const vec = new Array<number>(64).fill(0);
  const normalized = cleaned.toLowerCase().replace(/[^a-z0-9\s]/g, " ");
  const words = normalized.split(/\s+/).filter((w) => w.length >= 2);
  for (const w of words) {
    const h = crypto.createHash("sha256").update(`w:${w}`).digest();
    const idx = (h[0] ?? 0) % 64;
    const sign = (h[1] ?? 0) % 2 === 0 ? 1 : -1;
    vec[idx] += sign * 1.5;

    for (let i = 0; i <= w.length - 3; i++) {
      const tri = w.slice(i, i + 3);
      const th = crypto.createHash("sha256").update(`t:${tri}`).digest();
      const tIdx = (th[0] ?? 0) % 64;
      const tSign = (th[1] ?? 0) % 2 === 0 ? 1 : -1;
      vec[tIdx] += tSign * 0.5;
    }
  }

  const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0)) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

const SEVERITY_WEIGHTS: Record<SeverityLevel, number> = {
  low: 15,
  moderate: 30,
  high: 50,
  critical: 70,
};

export function computeIssuePriority(params: {
  uniqueReporterCount: number;
  severity: SeverityLevel;
  createdAt: string;
  recentUpdateCount: number;
  status: CivicIssue["status"];
}): { score: number; factors: PriorityFactors } {
  const ageDays = Math.max(
    0,
    Math.floor((Date.now() - new Date(params.createdAt).getTime()) / 86_400_000)
  );
  const severityWeight = SEVERITY_WEIGHTS[params.severity] ?? 30;
  const reporterBonus = Math.min(30, (params.uniqueReporterCount - 1) * 7);
  const ageBonus = params.status === "resolved" ? 0 : Math.min(15, ageDays * 2);
  const activityBonus = Math.min(10, params.recentUpdateCount * 2);
  const rawScore = severityWeight + reporterBonus + ageBonus + activityBonus;
  const score = params.status === "resolved" ? 10 : Math.max(10, Math.min(100, rawScore));

  return {
    score,
    factors: {
      reporterCount: params.uniqueReporterCount,
      severityWeight,
      ageDays,
      recentUpdateCount: params.recentUpdateCount,
      formulaNote:
        "Transparent priority score combines severity weight, unique reporter count, unresolved age, and recent community updates.",
    },
  };
}

export function buildAISystemSummary(params: {
  category: CivicCategory;
  approximateArea: string;
  uniqueReporterCount: number;
  reportCount: number;
  status: CivicIssue["status"];
  severity: SeverityLevel;
}): string {
  const categoryLabel = params.category.replace(/_/g, " ");
  const reporterPhrase =
    params.uniqueReporterCount === 1
      ? "1 community member has reported"
      : `${params.uniqueReporterCount} unique community members have reported`;
  return `Automated summary: ${reporterPhrase} a ${params.severity}-severity ${categoryLabel} issue near ${params.approximateArea} (${params.reportCount} total submission${
    params.reportCount === 1 ? "" : "s"
  }). Current tracking status: ${params.status.replace(/_/g, " ")}.`;
}
