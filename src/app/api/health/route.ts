import { NextResponse } from "next/server";
import { getProductionReadiness, getRuntimeConfig } from "@/lib/env";

export async function GET() {
  const cfg = getRuntimeConfig();
  const readiness = getProductionReadiness();

  const status = readiness.productionReady
    ? "production_ready"
    : cfg.isDevModeEnabled
    ? "development_mode"
    : "misconfigured";

  return NextResponse.json(
    {
      ok: readiness.productionReady || cfg.isDevModeEnabled,
      status,
      service: "Traceback AI",
      authMode: cfg.isSupabaseConfigured
        ? "supabase"
        : cfg.isDevModeEnabled
        ? "development"
        : "unconfigured",
      phoneOtpEnabled: cfg.phoneOtpEnabled,
      storageMode: cfg.isSupabaseConfigured
        ? "supabase"
        : cfg.isDevModeEnabled
        ? "local-dev"
        : "unconfigured",
      realtimeMode: cfg.isSupabaseConfigured ? "supabase+sse" : "sse",
      aiConfigured: cfg.isAIConfigured,
      aiProvider: cfg.geminiApiKey ? "gemini" : cfg.openaiApiKey ? "openai" : "none",
      readiness,
    },
    { status: status === "misconfigured" ? 503 : 200 }
  );
}
