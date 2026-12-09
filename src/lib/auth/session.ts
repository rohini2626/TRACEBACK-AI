import crypto from "node:crypto";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { getRuntimeConfig } from "@/lib/env";
import type { UserProfile } from "@/types/civic";
import { getRepository } from "@/lib/db";

export const DEV_SESSION_COOKIE = "traceback_dev_session";

interface DevSessionPayload {
  userId: string;
  exp: number;
}

function signPayload(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

export function createDevSessionToken(userId: string, ttlSeconds = 60 * 60 * 24 * 14): string {
  const cfg = getRuntimeConfig();
  const payload: DevSessionPayload = {
    userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded, cfg.sessionSecret);
  return `${encoded}.${sig}`;
}

export function verifyDevSessionToken(token: string | undefined): DevSessionPayload | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const cfg = getRuntimeConfig();
  const expectedSig = signPayload(encoded, cfg.sessionSecret);
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as DevSessionPayload;
    if (!parsed.userId || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function hashOtpCode(phone: string, code: string): string {
  const cfg = getRuntimeConfig();
  return crypto
    .createHmac("sha256", cfg.sessionSecret)
    .update(`${phone}:${code.trim()}`)
    .digest("hex");
}

export async function getAuthenticatedUser(): Promise<UserProfile | null> {
  const cfg = getRuntimeConfig();
  const cookieStore = await cookies();

  if (cfg.isSupabaseConfigured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
    const supabase = createServerClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll() {
          // Read-only in server helpers; route handlers handle cookie mutation
        },
      },
    });
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return null;
    const repo = getRepository();
    let profile = await repo.getProfileById(user.id);
    if (!profile) {
      profile = await repo.upsertProfile({
        id: user.id,
        email: user.email ?? null,
        phone: user.phone ?? null,
        displayName:
          (user.user_metadata?.display_name as string | undefined) ||
          user.email?.split("@")[0] ||
          "Citizen",
      });
    }
    if (profile.isSuspended) return null;
    return profile;
  }

  if (!cfg.isDevModeEnabled) {
    return null;
  }

  const token = cookieStore.get(DEV_SESSION_COOKIE)?.value;
  const payload = verifyDevSessionToken(token);
  if (!payload) return null;
  const repo = getRepository();
  const profile = await repo.getProfileById(payload.userId);
  if (!profile || profile.isSuspended) return null;
  return profile;
}

export async function requireAuthenticatedUser(): Promise<UserProfile> {
  const user = await getAuthenticatedUser();
  if (!user) {
    throw new AuthError("Authentication required. Please sign in to continue.", 401);
  }
  return user;
}

export function isAuthorityRole(role: UserProfile["role"] | undefined): boolean {
  return role === "authority" || role === "moderator" || role === "admin";
}

export async function requireAuthorityUser(): Promise<UserProfile> {
  const user = await requireAuthenticatedUser();
  if (!isAuthorityRole(user.role)) {
    throw new AuthError("Authority or moderator permissions required.", 403);
  }
  return user;
}

export async function requireModeratorUser(): Promise<UserProfile> {
  return requireAuthorityUser();
}

export async function requireAdminUser(): Promise<UserProfile> {
  const user = await requireAuthenticatedUser();
  if (user.role !== "admin") {
    throw new AuthError("Administrator permissions required.", 403);
  }
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
