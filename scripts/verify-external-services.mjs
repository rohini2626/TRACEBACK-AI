/**
 * Live external service verification script for Traceback AI.
 * Checks:
 *  1. Supabase DB connectivity & required tables
 *  2. Supabase Storage `civic-media` bucket existence
 *  3. Google Gemini (or OpenAI) Vision API live image analysis on a synthetic test image
 *
 * Run: node scripts/verify-external-services.mjs
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

function loadDotEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

loadDotEnvLocal();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_STORAGE_BUCKET || "civic-media";
const geminiKey = process.env.GEMINI_API_KEY;
const geminiModel = process.env.GEMINI_VISION_MODEL || "gemini-2.5-flash";

async function checkSupabase() {
  if (!supabaseUrl || !supabaseServiceKey || supabaseUrl.includes("your-project-ref")) {
    console.log("[SKIP] Supabase credentials not configured.");
    return false;
  }

  const supabase = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false },
  });

  const requiredTables = [
    "profiles",
    "civic_issues",
    "reports",
    "issue_updates",
    "report_likes",
    "report_bookmarks",
    "issue_followers",
    "comments",
    "notifications",
    "moderation_flags",
    "user_blocks",
    "public_profiles",
  ];

  for (const table of requiredTables) {
    const { error } = await supabase.from(table).select("id", { head: true, count: "exact" }).limit(1);
    if (error && !error.message.includes("column")) {
      // Tables without `id` (composite PK) check with `*`
      const { error: fallbackErr } = await supabase.from(table).select("*", { head: true, count: "exact" }).limit(1);
      if (fallbackErr) {
        console.error(`[FAIL] Supabase table '${table}':`, fallbackErr.message);
        return false;
      }
    }
  }
  console.log(`[OK] All ${requiredTables.length} Supabase tables verified.`);

  const { data: buckets, error: bucketErr } = await supabase.storage.listBuckets();
  if (bucketErr) {
    console.error("[FAIL] Supabase storage check:", bucketErr.message);
    return false;
  }
  const found = (buckets || []).some((b) => b.id === bucket || b.name === bucket);
  if (!found) {
    console.error(`[FAIL] Storage bucket '${bucket}' not found.`);
    return false;
  }
  console.log(`[OK] Supabase storage bucket '${bucket}' verified.`);
  return true;
}

async function checkGeminiVision() {
  if (!geminiKey) {
    console.log("[SKIP] GEMINI_API_KEY not configured.");
    return false;
  }

  const testImg = await sharp({
    create: { width: 128, height: 128, channels: 3, background: { r: 95, g: 95, b: 95 } },
  })
    .jpeg()
    .toBuffer();

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    geminiModel
  )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            {
              text: 'Return JSON: {"category":"other","issueLabel":"string","description":"string","isCivicRelevant":false,"severity":"low","confidence":0.5,"tooUnclear":true}',
            },
            { inline_data: { mime_type: "image/jpeg", data: testImg.toString("base64") } },
          ],
        },
      ],
      generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
    }),
  });

  if (!res.ok) {
    console.error("[FAIL] Gemini Vision API:", res.status, await res.text());
    return false;
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  console.log("[OK] Gemini Vision live response:", text?.slice(0, 140));
  return true;
}

async function main() {
  const sbOk = await checkSupabase();
  const aiOk = await checkGeminiVision();
  console.log("Summary -> Supabase:", sbOk, "| Gemini Vision:", aiOk);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
