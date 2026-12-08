import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getRuntimeConfig } from "@/lib/env";
import { getRepository } from "@/lib/db";
import { hashOtpCode } from "@/lib/auth/session";
import { normalizePhoneNumber } from "@/lib/security/validation";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";

const RequestOtpSchema = z.object({
  channel: z.enum(["phone", "email"]).default("phone"),
  phone: z.string().optional(),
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
      identifier = normalizePhoneNumber(parsed.data.phone);
      if (!identifier) {
        return NextResponse.json(
          { error: "Enter a valid phone number with country code (e.g. +14155551234)." },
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
      const supabase = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: { persistSession: false },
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
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        return NextResponse.json({
          ok: true,
          mode: "supabase",
          channel: "email",
          email: identifier,
          message:
            "Verification email sent. Enter the 6-digit code from your email or click the verification link inside.",
        });
      }

      const { error } = await supabase.auth.signInWithOtp({
        phone: identifier,
      });
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
      return NextResponse.json({
        ok: true,
        mode: "supabase",
        channel: "phone",
        phone: identifier,
        message: "Verification code sent via SMS.",
      });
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
