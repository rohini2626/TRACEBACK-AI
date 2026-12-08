/**
 * External service & readiness verification script for Traceback AI.
 * NEVER prints secret values, tokens, or API keys.
 *
 * Checks:
 *  1. Environment variable presence (boolean SET/MISSING only)
 *  2. Supabase PostgreSQL tables (migrations 001-005) & public_profiles view
 *  3. RLS policy enforcement (anon/publishable client cannot read private profiles rows)
 *  4. Supabase Auth reachability & Storage `civic-media` bucket
 *  5. Google Gemini Vision API live test (if GEMINI_API_KEY is configured)
 *
 * Run: npm run verify:services
 */

import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";

function loadDotEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, "utf8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key] && val) {
      process.env[key] = val;
    }
  }
  return true;
}

function isConfigured(val) {
  if (!val) return false;
  const t = val.trim();
  return (
    t.length > 0 &&
    !t.includes("your-project-ref") &&
    !t.includes("your-supabase-") &&
    t !== "replace-with-a-long-random-32-char-secret-in-production"
  );
}

const hasEnvLocal = loadDotEnvLocal();
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const bucket = process.env.SUPABASE_STORAGE_BUCKET || "civic-media";
const geminiKey = process.env.GEMINI_API_KEY;
const geminiModel = process.env.GEMINI_VISION_MODEL || "gemini-2.5-flash";
const sessionSecret = process.env.APP_SESSION_SECRET;

function printEnvPresence() {
  console.log("=== Environment Configuration Check (Values Redacted) ===");
  console.log(`.env.local present: ${hasEnvLocal}`);
  console.log(`NEXT_PUBLIC_SUPABASE_URL: ${isConfigured(supabaseUrl) ? "SET" : "MISSING"}`);
  console.log(`NEXT_PUBLIC_SUPABASE_ANON_KEY / PUBLISHABLE: ${isConfigured(supabaseAnonKey) ? "SET" : "MISSING"}`);
  console.log(`SUPABASE_SERVICE_ROLE_KEY: ${isConfigured(supabaseServiceKey) ? "SET" : "MISSING"}`);
  console.log(
    `APP_SESSION_SECRET (>=32 chars): ${
      isConfigured(sessionSecret) && sessionSecret.trim().length >= 32 ? "SET" : "MISSING_OR_WEAK"
    }`
  );
  console.log(`GEMINI_API_KEY: ${isConfigured(geminiKey) ? "SET" : "MISSING (optional)"}`);
  console.log(`ENABLE_DEV_MODE: ${process.env.ENABLE_DEV_MODE || "unset"}`);
  console.log(
    `SUPABASE_ACCESS_TOKEN / SUPABASE_DB_URL (for CLI migrations): ${
      isConfigured(process.env.SUPABASE_ACCESS_TOKEN) || isConfigured(process.env.SUPABASE_DB_URL)
        ? "SET"
        : "MISSING"
    }`
  );
}

async function checkSupabase() {
  if (!isConfigured(supabaseUrl) || !isConfigured(supabaseServiceKey)) {
    console.log(
      "[SKIP] Supabase DB/Storage/Auth checks require NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
    );
    return false;
  }

  const admin = createClient(supabaseUrl, supabaseServiceKey, {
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
    const { error } = await admin.from(table).select("*", { head: true, count: "exact" }).limit(1);
    if (error) {
      console.error(`[FAIL] Supabase relation '${table}':`, error.message);
      return false;
    }
  }
  console.log(`[OK] All ${requiredTables.length} Supabase tables/views verified.`);

  // Verify RLS protection using publishable/anon key if present
  if (isConfigured(supabaseAnonKey)) {
    const anonClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false },
    });
    const { data: privateRows, error: rlsErr } = await anonClient
      .from("profiles")
      .select("id")
      .limit(1);
    if (!rlsErr && Array.isArray(privateRows) && privateRows.length > 0) {
      console.error("[FAIL] RLS check: anonymous client was able to read private profiles table!");
      return false;
    }
    const { error: pubViewErr } = await anonClient
      .from("public_profiles")
      .select("id")
      .limit(1);
    if (pubViewErr) {
      console.error("[FAIL] public_profiles view check:", pubViewErr.message);
      return false;
    }
    console.log("[OK] RLS check passed: private `profiles` is protected; `public_profiles` view is accessible.");
  }

  // Verify Auth admin API
  const { error: authErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1 });
  if (authErr) {
    console.error("[FAIL] Supabase Auth check:", authErr.message);
    return false;
  }
  console.log("[OK] Supabase Auth admin API reachable.");

  // Verify Storage bucket
  const { data: buckets, error: bucketErr } = await admin.storage.listBuckets();
  if (bucketErr) {
    console.error("[FAIL] Supabase storage check:", bucketErr.message);
    return false;
  }
  const found = (buckets || []).some((b) => b.id === bucket || b.name === bucket);
  if (!found) {
    console.error(`[FAIL] Storage bucket '${bucket}' not found (run 002_storage_and_realtime.sql).`);
    return false;
  }
  console.log(`[OK] Supabase storage bucket '${bucket}' verified.`);
  return true;
}

async function checkGeminiVision() {
  if (!isConfigured(geminiKey)) {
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
    console.error("[FAIL] Gemini Vision API:", res.status);
    return false;
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  console.log("[OK] Gemini Vision live response:", text?.slice(0, 140));
  return true;
}

async function main() {
  printEnvPresence();
  const sbOk = await checkSupabase();
  const aiOk = await checkGeminiVision();
  console.log("Summary -> Supabase:", sbOk, "| Gemini Vision:", aiOk);
}

main().catch((err) => {
  console.error("Verification error:", err instanceof Error ? err.message : "unknown");
  process.exit(1);
});
