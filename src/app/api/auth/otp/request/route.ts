import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { z } from "zod";
import { getRuntimeConfig, resolvePublicOrigin } from "@/lib/env";
import { getRepository } from "@/lib/db";
import { hashOtpCode } from "@/lib/auth/session";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

function formatSupabaseOtpError(rawMessage: string): string {
  const lower = rawMessage.toLowerCase();
  if (
    lower.includes("rate limit") ||
    lower.includes("security purposes") ||
    lower.includes("too many requests")
  ) {
    return `Email sending rate limit exceeded (${rawMessage}). Supabase's default built-in email service only allows a few emails per hour. Configure Custom SMTP (e.g. Resend) in Supabase Auth and wait before requesting another code.`;
  }
  if (
    lower.includes("error sending confirmation") ||
    lower.includes("smtp") ||
    lower.includes("mail")
  ) {
    return `Supabase could not send the verification email (${rawMessage}). Verify your Custom SMTP host, port, credentials, and sender address in Supabase Dashboard -> Authentication -> SMTP Settings.`;
  }
  if (
    lower.includes("email logins are disabled") ||
    lower.includes("signups not allowed")
  ) {
    return `Email login or signup is disabled in Supabase Auth (${rawMessage}). Enable the Email provider and signups in Supabase Dashboard -> Authentication -> Sign In / Providers.`;
  }
  return rawMessage;
}

const RequestOtpSchema = z.object({
  channel: z.string().optional(),
  email: z.string().trim().email().optional(),
  next: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers);
    const ipLimit = checkRateLimit(`otp:ip:${ip}`, 15, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: "Too many verification requests. Please wait before trying again.",
          retryAfterSeconds: ipLimit.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = RequestOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification request." }, { status: 400 });
    }

    if (parsed.data.channel === "phone") {
      return NextResponse.json(
        { error: "Phone authentication is disabled. Please sign in or sign up using Email OTP." },
        { status: 403 }
      );
    }

    if (!parsed.data.email) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    const identifier = parsed.data.email.trim().toLowerCase();

    const cooldownLimit = checkRateLimit(`otp:cooldown:${identifier}`, 1, 60 * 1000);
    if (!cooldownLimit.allowed) {
      return NextResponse.json(
        {
          error: `Please wait ${cooldownLimit.retryAfterSeconds}s before requesting another verification email.`,
          retryAfterSeconds: cooldownLimit.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(cooldownLimit.retryAfterSeconds) } }
      );
    }

    const targetLimit = checkRateLimit(`otp:id:${identifier}`, 5, 15 * 60 * 1000);
    if (!targetLimit.allowed) {
      return NextResponse.json(
        {
          error: "Too many verification codes sent to this email. Try again in a few minutes.",
          retryAfterSeconds: targetLimit.retryAfterSeconds,
        },
        { status: 429, headers: { "Retry-After": String(targetLimit.retryAfterSeconds) } }
      );
    }

    const cfg = getRuntimeConfig();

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

      const callbackBase = resolvePublicOrigin(req);
      const rawNext = parsed.data.next?.trim();
      const safeNext =
        rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")
          ? rawNext
          : null;
      const emailRedirectTo = safeNext
        ? `${callbackBase}/auth/callback?next=${encodeURIComponent(safeNext)}`
        : `${callbackBase}/auth/callback`;
      const { error } = await supabase.auth.signInWithOtp({
        email: identifier,
        options: {
          shouldCreateUser: true,
          emailRedirectTo,
        },
      });
      if (error) {
        const secMatch = error.message.match(/after\s+(\d+)\s+seconds/i);
        const retryAfterSeconds = secMatch ? Number(secMatch[1]) : undefined;
        return NextResponse.json(
          {
            error: formatSupabaseOtpError(error.message),
            ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
          },
          { status: error.status && error.status >= 400 ? error.status : 400 }
        );
      }
      const res = NextResponse.json({
        ok: true,
        mode: "supabase",
        channel: "email",
        email: identifier,
        message:
          "Verification email sent. Enter the 6-digit code from your email or click the verification link inside.",
      });
      for (const { name, value, options } of pendingCookies) {
        res.cookies.set(name, value, options);
      }
      return res;
    }

    if (!cfg.isDevModeEnabled || cfg.isDeployedProduction) {
      return NextResponse.json(
        {
          error:
            "Authentication provider is not configured for production. Configure Supabase Auth environment variables before accepting logins.",
        },
        { status: 503 }
      );
    }

    // Development-only OTP mode (disabled when ENABLE_DEV_MODE=false or Supabase is configured)
    const devCode = String(crypto.randomInt(100000, 999999));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    const repo = getRepository();
    await repo.saveOtpChallenge(identifier, hashOtpCode(identifier, devCode), expiresAt);

    return NextResponse.json({
      ok: true,
      mode: "development",
      channel: "email",
      email: identifier,
      devOtpPreview: devCode,
      message:
        "DEVELOPMENT MODE ONLY: External auth provider not configured. Use the preview OTP shown below to test locally.",
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to request verification code." },
      { status: 500 }
    );
  }
}
