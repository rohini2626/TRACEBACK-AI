import crypto from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";

function formatSupabaseOtpError(rawMessage: string, channel: "email" | "phone"): string {
  const lower = rawMessage.toLowerCase();
  if (channel === "phone") {
    if (
      lower.includes("unsupported phone provider") ||
      lower.includes("phone logins are disabled") ||
      lower.includes("sms")
    ) {
      return `Phone SMS login is unavailable because no SMS provider is configured in Supabase Auth (${rawMessage}). Please sign in with Email OTP instead.`;
    }
    return rawMessage;
  }

  if (
    lower.includes("rate limit") ||
    lower.includes("security purposes") ||
    lower.includes("too many requests")
  ) {
    return `Email sending rate limit reached (${rawMessage}). Supabase's built-in emailer limits hourly sends—wait briefly or configure Custom SMTP in Supabase Auth.`;
  }
  if (
    lower.includes("error sending confirmation") ||
    lower.includes("smtp") ||
    lower.includes("mail")
  ) {
    return `Supabase could not send the verification email (${rawMessage}). Check Supabase Dashboard -> Authentication -> Emails / SMTP settings.`;
  }
  if (
    lower.includes("email logins are disabled") ||
    lower.includes("signups not allowed")
  ) {
    return `Email login or signup is disabled in Supabase Auth (${rawMessage}). Enable the Email provider and signups in Supabase Dashboard -> Authentication.`;
  }
  return rawMessage;
}
import { z } from "zod";
import { getRuntimeConfig } from "@/lib/env";
import { getRepository } from "@/lib/db";
import { hashOtpCode } from "@/lib/auth/session";
import { normalizePhoneNumber } from "@/lib/security/validation";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

const RequestOtpSchema = z.object({
  channel: z.enum(["phone", "email"]).default("phone"),
  phone: z.string().optional(),
  countryCode: z.string().regex(/^\+\d{1,4}$/).optional(),
  email: z.string().email().optional(),
});

export async function POST(req: Request) {
  try {
    const ip = getClientIp(req.headers);
    const ipLimit = checkRateLimit(`otp:ip:${ip}`, 15, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: "Too many verification requests. Please wait before trying again." },
        { status: 429, headers: { "Retry-After": String(ipLimit.retryAfterSeconds) } }
      );
    }

    const body = await req.json();
    const parsed = RequestOtpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification request." }, { status: 400 });
    }

    const { channel } = parsed.data;
    let identifier: string | null = null;

    if (channel === "email") {
      if (!parsed.data.email) {
        return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
      }
      identifier = parsed.data.email.trim().toLowerCase();
    } else {
      if (!parsed.data.phone) {
        return NextResponse.json({ error: "Please enter a phone number." }, { status: 400 });
      }
      identifier = normalizePhoneNumber(
        parsed.data.phone,
        parsed.data.countryCode ?? "+91"
      );
      if (!identifier) {
        return NextResponse.json(
          {
            error:
              "Enter a valid 10-digit Indian mobile number or international E.164 number (e.g. +919876543210).",
          },
          { status: 400 }
        );
      }
    }

    const targetLimit = checkRateLimit(`otp:id:${identifier}`, 5, 10 * 60 * 1000);
    if (!targetLimit.allowed) {
      return NextResponse.json(
        { error: "Too many verification codes sent to this address. Try again shortly." },
        { status: 429, headers: { "Retry-After": String(targetLimit.retryAfterSeconds) } }
      );
    }

    const cfg = getRuntimeConfig();

    if (cfg.isSupabaseConfigured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
      if (channel === "phone" && !cfg.phoneOtpEnabled) {
        return NextResponse.json(
          {
            error:
              "Phone SMS login is unavailable until an SMS provider (Twilio, MessageBird, or Vonage) is configured in Supabase Auth and NEXT_PUBLIC_ENABLE_PHONE_OTP=true is set. Please sign in with Email OTP instead.",
            code: "phone_provider_unconfigured",
          },
          { status: 503 }
        );
      }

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

      if (channel === "email") {
        const origin = new URL(req.url).origin;
        const callbackBase =
          cfg.appUrl !== "http://localhost:3000" ? cfg.appUrl : origin;
        const { error } = await supabase.auth.signInWithOtp({
          email: identifier,
          options: {
            shouldCreateUser: true,
            emailRedirectTo: `${callbackBase}/auth/callback`,
          },
        });
        if (error) {
          return NextResponse.json(
            { error: formatSupabaseOtpError(error.message, "email") },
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

      const { error } = await supabase.auth.signInWithOtp({
        phone: identifier,
      });
      if (error) {
        const lower = error.message.toLowerCase();
        const isUnconfigured =
          lower.includes("unsupported phone provider") ||
          lower.includes("phone logins are disabled");
        return NextResponse.json(
          {
            error: formatSupabaseOtpError(error.message, "phone"),
            ...(isUnconfigured ? { code: "phone_provider_unconfigured" } : {}),
          },
          { status: isUnconfigured ? 503 : 400 }
        );
      }
      const res = NextResponse.json({
        ok: true,
        mode: "supabase",
        channel: "phone",
        phone: identifier,
        message: "Verification code sent via SMS.",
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
      channel,
      ...(channel === "email" ? { email: identifier } : { phone: identifier }),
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
