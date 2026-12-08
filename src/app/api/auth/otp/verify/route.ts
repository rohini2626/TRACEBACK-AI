import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { z } from "zod";
import { getRuntimeConfig } from "@/lib/env";
import { getRepository } from "@/lib/db";
import {
  createDevSessionToken,
  DEV_SESSION_COOKIE,
  hashOtpCode,
} from "@/lib/auth/session";
import { normalizePhoneNumber } from "@/lib/security/validation";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

function formatVerifyOtpError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (lower.includes("expired")) {
    return `This verification code has expired (${rawMessage}). Request a fresh code and try again.`;
  }
  if (lower.includes("invalid") || lower.includes("token")) {
    return `Invalid verification code (${rawMessage}). Double-check the 6-digit code and try again.`;
  }
  return rawMessage;
}

const VerifyOtpSchema = z.object({
  channel: z.enum(["phone", "email"]).default("phone"),
  phone: z.string().optional(),
  countryCode: z.string().regex(/^\+\d{1,4}$/).optional(),
  email: z.string().email().optional(),
  code: z.string().trim().min(4).max(12),
  displayName: z.string().trim().min(2).max(80).optional(),
  homeCity: z.string().trim().max(100).optional(),
  preferredArea: z.string().trim().max(160).optional(),
  preferredLat: z.number().min(-90).max(90).nullable().optional(),
  preferredLng: z.number().min(-180).max(180).nullable().optional(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers);
    const rate = checkRateLimit(`otp:verify:${ip}`, 20, 15 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: "Too many verification attempts. Please wait before trying again." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const parsed = VerifyOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification details." }, { status: 400 });
    }

    const { channel } = parsed.data;
    let identifier: string | null = null;
    if (channel === "email") {
      if (!parsed.data.email) {
        return NextResponse.json({ error: "Email address required." }, { status: 400 });
      }
      identifier = parsed.data.email.trim().toLowerCase();
    } else {
      if (!parsed.data.phone) {
        return NextResponse.json({ error: "Phone number required." }, { status: 400 });
      }
      identifier = normalizePhoneNumber(
        parsed.data.phone,
        parsed.data.countryCode ?? "+91"
      );
      if (!identifier) {
        return NextResponse.json({ error: "Invalid phone number." }, { status: 400 });
      }
    }

    const cfg = getRuntimeConfig();
    const repo = getRepository();

    if (cfg.isSupabaseConfigured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
      const cookieStore = await cookies();
      const pendingCookies: Array<{ name: string; value: string; options: CookieOptions }> = [];
      const supabase = createServerClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        cookies: {
          getAll() {
            return cookieStore.getAll();
          },
          setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
            pendingCookies.push(...cookiesToSet);
          },
        },
      });

      const verifyRes =
        channel === "email"
          ? await supabase.auth.verifyOtp({
              email: identifier,
              token: parsed.data.code,
              type: "email",
            })
          : await supabase.auth.verifyOtp({
              phone: identifier,
              token: parsed.data.code,
              type: "sms",
            });

      if (verifyRes.error || !verifyRes.data.user) {
        const msg = verifyRes.error?.message
          ? formatVerifyOtpError(verifyRes.error.message)
          : "Invalid or expired verification code.";
        return NextResponse.json(
          { error: msg },
          { status: 401 }
        );
      }

      const existing = await repo.getProfileById(verifyRes.data.user.id);
      const fallbackName =
        channel === "email"
          ? identifier.split("@")[0]?.replace(/[^a-zA-Z0-9 _.-]/g, "") || "Community Member"
          : "Community Member";
      const safeDefaultName = fallbackName.length >= 2 ? fallbackName.slice(0, 80) : "Community Member";

      const profile = await repo.upsertProfile({
        id: verifyRes.data.user.id,
        phone: channel === "phone" ? identifier : existing?.phone ?? null,
        email: channel === "email" ? identifier : existing?.email ?? null,
        displayName: parsed.data.displayName ?? existing?.displayName ?? safeDefaultName,
        homeCity: parsed.data.homeCity ?? existing?.homeCity ?? "",
        preferredArea: parsed.data.preferredArea ?? existing?.preferredArea ?? "",
        preferredLat: parsed.data.preferredLat ?? existing?.preferredLat ?? null,
        preferredLng: parsed.data.preferredLng ?? existing?.preferredLng ?? null,
      });

      if (profile.isSuspended) {
        return NextResponse.json({ error: "This account has been suspended." }, { status: 403 });
      }

      const finalResponse = NextResponse.json({
        ok: true,
        profile,
        needsProfileCompletion: !existing && !parsed.data.displayName,
      });
      for (const { name, value, options } of pendingCookies) {
        finalResponse.cookies.set(name, value, options);
      }
      return finalResponse;
    }

    if (!cfg.isDevModeEnabled || cfg.isDeployedProduction) {
      return NextResponse.json(
        { error: "Authentication provider is not configured." },
        { status: 503 }
      );
    }

    const valid = await repo.verifyOtpChallenge(identifier, hashOtpCode(identifier, parsed.data.code));
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid or expired verification code." },
        { status: 401 }
      );
    }

    const existing =
      channel === "email"
        ? await repo.getProfileByEmail(identifier)
        : await repo.getProfileByPhone(identifier);

    const devFallbackName =
      channel === "email"
        ? identifier.split("@")[0]?.replace(/[^a-zA-Z0-9 _.-]/g, "") || "Community Member"
        : "Community Member";
    const safeDevName = devFallbackName.length >= 2 ? devFallbackName.slice(0, 80) : "Community Member";

    const profile = await repo.upsertProfile({
      phone: channel === "phone" ? identifier : existing?.phone ?? null,
      email: channel === "email" ? identifier : existing?.email ?? null,
      displayName: parsed.data.displayName ?? existing?.displayName ?? safeDevName,
      homeCity: parsed.data.homeCity ?? existing?.homeCity ?? "",
      preferredArea: parsed.data.preferredArea ?? existing?.preferredArea ?? "",
      preferredLat: parsed.data.preferredLat ?? existing?.preferredLat ?? null,
      preferredLng: parsed.data.preferredLng ?? existing?.preferredLng ?? null,
    });

    if (profile.isSuspended) {
      return NextResponse.json({ error: "This account has been suspended." }, { status: 403 });
    }

    const token = createDevSessionToken(profile.id);
    const isHttps =
      req.url.startsWith("https://") || req.headers.get("x-forwarded-proto") === "https";
    const res = NextResponse.json({
      ok: true,
      mode: "development",
      profile,
      needsProfileCompletion: !existing && !parsed.data.displayName,
    });
    res.cookies.set(DEV_SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
    return res;
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Verification failed." },
      { status: 500 }
    );
  }
}
