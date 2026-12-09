export interface RuntimeConfig {
  appUrl: string;
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  supabaseServiceRoleKey: string | null;
  supabaseBucket: string;
  isSupabaseConfigured: boolean;
  phoneOtpEnabled: boolean;
  geminiApiKey: string | null;
  geminiVisionModel: string;
  openaiApiKey: string | null;
  openaiVisionModel: string;
  openaiEmbeddingModel: string;
  isAIConfigured: boolean;
  sessionSecret: string;
  hasStrongSessionSecret: boolean;
  isDevModeEnabled: boolean;
  isProduction: boolean;
  isDeployedProduction: boolean;
  isVercelDeployment: boolean;
}

export interface ProductionReadinessReport {
  productionReady: boolean;
  databaseReady: boolean;
  authReady: boolean;
  storageReady: boolean;
  aiReady: boolean;
  sessionSecretReady: boolean;
  devModeActive: boolean;
  missingRequiredForProduction: string[];
  missingOptionalRecommended: string[];
}

export function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(url.trim());
}

function cleanEnv(value: string | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.includes("your-project-ref") ||
    trimmed.includes("your-supabase-") ||
    trimmed === "replace-with-a-long-random-32-char-secret-in-production"
  ) {
    return null;
  }
  return trimmed;
}

export function getRuntimeConfig(): RuntimeConfig {
  const supabaseUrl = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const supabaseAnonKey =
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ??
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ??
    cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY);
  const supabaseServiceRoleKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey && supabaseServiceRoleKey);

  const geminiApiKey = cleanEnv(process.env.GEMINI_API_KEY);
  const openaiApiKey = cleanEnv(process.env.OPENAI_API_KEY);
  const isAIConfigured = Boolean(geminiApiKey || openaiApiKey);

  const isProduction = process.env.NODE_ENV === "production";
  const isDeployedProduction = process.env.VERCEL_ENV === "production";
  const isVercelDeployment = Boolean(
    process.env.VERCEL === "1" || process.env.VERCEL_ENV || process.env.VERCEL_URL
  );
  const explicitDevFlag = process.env.ENABLE_DEV_MODE === "true";

  // Development mode is strictly impossible when Supabase is configured,
  // on any Vercel deployment (production or preview), or when ENABLE_DEV_MODE is disabled in production.
  const isDevModeEnabled =
    !isSupabaseConfigured &&
    !isDeployedProduction &&
    !isVercelDeployment &&
    (explicitDevFlag || !isProduction);
  const phoneOtpEnabled =
    process.env.NEXT_PUBLIC_ENABLE_PHONE_OTP === "true" || isDevModeEnabled;

  const rawSecret = cleanEnv(process.env.APP_SESSION_SECRET);
  const hasStrongSessionSecret = Boolean(rawSecret && rawSecret.length >= 32);
  const sessionSecret =
    rawSecret ?? "traceback-ai-dev-only-ephemeral-secret-change-in-production";

  const vercelProdHost = cleanEnv(process.env.VERCEL_PROJECT_PRODUCTION_URL);
  const vercelHost = cleanEnv(process.env.VERCEL_URL);
  const vercelOrigin = vercelProdHost
    ? `https://${vercelProdHost}`
    : vercelHost
    ? `https://${vercelHost}`
    : null;
  const configuredAppUrl = cleanEnv(process.env.NEXT_PUBLIC_APP_URL);
  const safeAppUrl =
    configuredAppUrl && !((isVercelDeployment || isProduction) && isLocalhostUrl(configuredAppUrl))
      ? configuredAppUrl
      : vercelOrigin ?? (isVercelDeployment || isProduction ? "" : "http://localhost:3106");

  return {
    appUrl: safeAppUrl,
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceRoleKey,
    supabaseBucket: cleanEnv(process.env.SUPABASE_STORAGE_BUCKET) ?? "civic-media",
    isSupabaseConfigured,
    phoneOtpEnabled,
    geminiApiKey,
    geminiVisionModel: cleanEnv(process.env.GEMINI_VISION_MODEL) ?? "gemini-2.5-flash",
    openaiApiKey,
    openaiVisionModel: cleanEnv(process.env.OPENAI_VISION_MODEL) ?? "gpt-4o-mini",
    openaiEmbeddingModel: cleanEnv(process.env.OPENAI_EMBEDDING_MODEL) ?? "text-embedding-3-small",
    isAIConfigured,
    sessionSecret,
    hasStrongSessionSecret,
    isDevModeEnabled,
    isProduction,
    isDeployedProduction,
    isVercelDeployment,
  };
}

/**
 * Resolves the canonical public origin for auth redirects and callbacks.
 * Never returns a localhost origin when the incoming request is on a deployed domain.
 */
export function resolvePublicOrigin(req: Request): string {
  const cfg = getRuntimeConfig();
  const forwardedHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || "https";
  const reqOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : new URL(req.url).origin;

  if (cfg.appUrl && /^https?:\/\//i.test(cfg.appUrl)) {
    if (!isLocalhostUrl(cfg.appUrl) || isLocalhostUrl(reqOrigin)) {
      return cfg.appUrl.replace(/\/+$/, "");
    }
  }
  return reqOrigin.replace(/\/+$/, "");
}

export function getProductionReadiness(): ProductionReadinessReport {
  const cfg = getRuntimeConfig();
  const missingRequired: string[] = [];
  const missingOptional: string[] = [];

  if (!cfg.supabaseUrl) missingRequired.push("NEXT_PUBLIC_SUPABASE_URL");
  if (!cfg.supabaseAnonKey) {
    missingRequired.push("NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)");
  }
  if (!cfg.supabaseServiceRoleKey) missingRequired.push("SUPABASE_SERVICE_ROLE_KEY");
  if (!cfg.hasStrongSessionSecret) missingRequired.push("APP_SESSION_SECRET (32+ chars)");
  if (cfg.isDevModeEnabled && (cfg.isDeployedProduction || cfg.isProduction)) {
    missingRequired.push("ENABLE_DEV_MODE=false");
  }

  if (!cfg.isAIConfigured) {
    missingOptional.push("GEMINI_API_KEY (or OPENAI_API_KEY)");
  }
  if (!cleanEnv(process.env.NEXT_PUBLIC_APP_URL) || isLocalhostUrl(cfg.appUrl)) {
    missingOptional.push("NEXT_PUBLIC_APP_URL");
  }

  return {
    productionReady: missingRequired.length === 0,
    databaseReady: cfg.isSupabaseConfigured,
    authReady: cfg.isSupabaseConfigured,
    storageReady: cfg.isSupabaseConfigured,
    aiReady: cfg.isAIConfigured,
    sessionSecretReady: cfg.hasStrongSessionSecret,
    devModeActive: cfg.isDevModeEnabled,
    missingRequiredForProduction: missingRequired,
    missingOptionalRecommended: missingOptional,
  };
}
