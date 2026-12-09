import { NextResponse } from "next/server";
import { getRuntimeConfig } from "@/lib/env";
import { getRepository } from "@/lib/db";
import { createDevSessionToken, DEV_SESSION_COOKIE } from "@/lib/auth/session";

/**
 * Strictly development-only endpoint for testing moderator/admin workflows
 * when Supabase is not configured. Always returns 403 in production or when dev mode is off.
 */
export async function POST() {
  const cfg = getRuntimeConfig();
  if (!cfg.isDevModeEnabled || cfg.isDeployedProduction) {
    return NextResponse.json(
      { error: "This endpoint is disabled outside local development mode." },
      { status: 403 }
    );
  }

  const repo = getRepository();
  const profile = await repo.upsertProfile({
    email: "authority-dev@traceback.local",
    displayName: "Civic Authority Officer (Dev)",
    homeCity: "Civic Center",
    preferredArea: "Downtown",
    role: "authority",
  });

  if (profile.role !== "authority" && profile.role !== "admin" && profile.role !== "moderator") {
    await repo.setUserRoleOrSuspension(profile.id, { role: "authority" });
  }
  const updated = (await repo.getProfileById(profile.id))!;

  const token = createDevSessionToken(updated.id);
  const res = NextResponse.json({ ok: true, mode: "development", profile: updated });
  res.cookies.set(DEV_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: 60 * 60 * 24 * 14,
  });
  return res;
}
