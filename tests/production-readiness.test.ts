import { describe, expect, it, afterEach } from "vitest";
import { getProductionReadiness, getRuntimeConfig, resolvePublicOrigin } from "@/lib/env";
import { POST as otpRequestPost } from "@/app/api/auth/otp/request/route";
import { POST as otpVerifyPost } from "@/app/api/auth/otp/verify/route";
import { POST as devModPost } from "@/app/api/auth/dev-moderator/route";

const ORIGINAL_ENV = { ...process.env };

function restoreEnv() {
  for (const key of Object.keys(process.env)) {
    if (!(key in ORIGINAL_ENV)) {
      delete process.env[key];
    }
  }
  Object.assign(process.env, ORIGINAL_ENV);
}

describe("Production readiness & dev-bypass lockout checks", () => {
  afterEach(() => {
    restoreEnv();
  });

  it("locks out dev mode on Vercel production deployments even if ENABLE_DEV_MODE=true", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.VERCEL_ENV = "production";
    process.env.ENABLE_DEV_MODE = "true";

    const cfg = getRuntimeConfig();
    expect(cfg.isDeployedProduction).toBe(true);
    expect(cfg.isDevModeEnabled).toBe(false);

    const readiness = getProductionReadiness();
    expect(readiness.productionReady).toBe(false);
    expect(readiness.missingRequiredForProduction).toContain("NEXT_PUBLIC_SUPABASE_URL");
    expect(readiness.missingRequiredForProduction).toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("disables dev mode automatically once Supabase credentials are configured", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcxyz.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-example";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-example";
    process.env.APP_SESSION_SECRET = "a-very-long-random-production-secret-at-least-32-chars";
    process.env.ENABLE_DEV_MODE = "true";

    const cfg = getRuntimeConfig();
    expect(cfg.isSupabaseConfigured).toBe(true);
    expect(cfg.isDevModeEnabled).toBe(false);

    const readiness = getProductionReadiness();
    expect(readiness.productionReady).toBe(true);
    expect(readiness.databaseReady).toBe(true);
    expect(readiness.authReady).toBe(true);
    expect(readiness.storageReady).toBe(true);
    expect(readiness.sessionSecretReady).toBe(true);
    expect(readiness.missingRequiredForProduction).toEqual([]);
  });

  it("reports weak or missing APP_SESSION_SECRET", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcxyz.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-example";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-example";
    process.env.APP_SESSION_SECRET = "too-short";

    const readiness = getProductionReadiness();
    expect(readiness.productionReady).toBe(false);
    expect(readiness.sessionSecretReady).toBe(false);
    expect(readiness.missingRequiredForProduction).toContain("APP_SESSION_SECRET (32+ chars)");
  });

  it("blocks dev OTP and dev-moderator routes when VERCEL_ENV=production", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.VERCEL_ENV = "production";
    process.env.ENABLE_DEV_MODE = "true";

    const otpReq = await otpRequestPost(
      new Request("https://traceback.example.com/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: "prodcheck@example.com" }),
      })
    );
    expect(otpReq.status).toBe(503);

    const modReq = await devModPost();
    expect(modReq.status).toBe(403);
  });

  it("completes Email OTP signup cleanly in dev mode even when displayName is omitted", async () => {
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.ENABLE_DEV_MODE = "true";

    const uniquePrefix = `newcitizen${Date.now()}`;
    const testEmail = `${uniquePrefix}@example.com`;

    const reqRes = await otpRequestPost(
      new Request("http://localhost:3106/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: testEmail }),
      })
    );
    expect(reqRes.status).toBe(200);
    const reqJson = (await reqRes.json()) as { devOtpPreview?: string };
    expect(reqJson.devOtpPreview).toMatch(/^\d{6}$/);

    const verifyRes = await otpVerifyPost(
      new Request("http://localhost:3106/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "email",
          email: testEmail,
          code: reqJson.devOtpPreview,
        }),
      })
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as {
      ok: boolean;
      needsProfileCompletion?: boolean;
      profile?: { displayName: string; email: string | null };
    };
    expect(verifyJson.ok).toBe(true);
    expect(verifyJson.needsProfileCompletion).toBe(true);
    expect(verifyJson.profile?.displayName).toBe(uniquePrefix);
    expect(verifyJson.profile?.email).toBe(testEmail);
  });

  it("supports NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY and rejects disabled phone OTP requests", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_ENABLE_PHONE_OTP;
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://abcxyz.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY = "sb_publishable_example";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-example";

    const cfg = getRuntimeConfig();
    expect(cfg.isSupabaseConfigured).toBe(true);
    expect(cfg.supabaseAnonKey).toBe("sb_publishable_example");

    const phoneRes = await otpRequestPost(
      new Request("https://traceback.example.com/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "phone", phone: "+919876543210" }),
      })
    );
    expect(phoneRes.status).toBe(403);
    const phoneJson = (await phoneRes.json()) as { error?: string };
    expect(phoneJson.error).toContain("Email OTP");
  });

  it("assigns separate user IDs and profiles for multiple independent users in dev mode", async () => {
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.ENABLE_DEV_MODE = "true";

    const ts = Date.now();
    const userAEmail = `citizena${ts}@example.com`;
    const userBEmail = `citizenb${ts}@example.com`;

    const reqA = await otpRequestPost(
      new Request("http://localhost:3106/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: userAEmail }),
      })
    );
    const codeA = ((await reqA.json()) as { devOtpPreview: string }).devOtpPreview;
    const verifyA = await otpVerifyPost(
      new Request("http://localhost:3106/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: userAEmail, code: codeA }),
      })
    );
    const profileA = ((await verifyA.json()) as { profile: { id: string; email: string } }).profile;

    const reqB = await otpRequestPost(
      new Request("http://localhost:3106/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: userBEmail }),
      })
    );
    const codeB = ((await reqB.json()) as { devOtpPreview: string }).devOtpPreview;
    const verifyB = await otpVerifyPost(
      new Request("http://localhost:3106/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: userBEmail, code: codeB }),
      })
    );
    const profileB = ((await verifyB.json()) as { profile: { id: string; email: string } }).profile;

    expect(profileA.id).not.toBe(profileB.id);
    expect(profileA.email).toBe(userAEmail);
    expect(profileB.email).toBe(userBEmail);
  });

  it("enforces per-email resend cooldown and returns retryAfterSeconds", async () => {
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    process.env.ENABLE_DEV_MODE = "true";

    const testEmail = `cooldown${Date.now()}@example.com`;
    const first = await otpRequestPost(
      new Request("http://localhost:3106/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: testEmail }),
      })
    );
    expect(first.status).toBe(200);

    const second = await otpRequestPost(
      new Request("http://localhost:3106/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email: testEmail }),
      })
    );
    expect(second.status).toBe(429);
    const secondJson = (await second.json()) as { error?: string; retryAfterSeconds?: number };
    expect(secondJson.retryAfterSeconds).toBeGreaterThanOrEqual(1);
    expect(secondJson.error).toContain("wait");
  });

  it("never enables dev mode on Vercel preview or leaks localhost in resolvePublicOrigin", () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.VERCEL = "1";
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "traceback-ai-agnes-ai1.vercel.app";
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3106";
    process.env.ENABLE_DEV_MODE = "true";

    const cfg = getRuntimeConfig();
    expect(cfg.isVercelDeployment).toBe(true);
    expect(cfg.isDevModeEnabled).toBe(false);
    expect(cfg.appUrl).toBe("https://traceback-ai-agnes-ai1.vercel.app");

    const resolvedFromProxy = resolvePublicOrigin(
      new Request("http://internal-runtime/api/auth/otp/request", {
        headers: {
          "x-forwarded-host": "traceback-ai-agnes-ai1.vercel.app",
          "x-forwarded-proto": "https",
        },
      })
    );
    expect(resolvedFromProxy).toBe("https://traceback-ai-agnes-ai1.vercel.app");

    delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
    delete process.env.VERCEL_URL;
    const resolvedFallback = resolvePublicOrigin(
      new Request("https://traceback-ai-agnes-ai1.vercel.app/auth/callback")
    );
    expect(resolvedFallback).toBe("https://traceback-ai-agnes-ai1.vercel.app");
  });
});
