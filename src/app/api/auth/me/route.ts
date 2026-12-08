import { NextResponse } from "next/server";
import { getAuthenticatedUser, requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { getRuntimeConfig } from "@/lib/env";
import { UpdateProfileSchema } from "@/types/civic";

export async function GET() {
  const cfg = getRuntimeConfig();
  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({
      user: null,
      unreadNotifications: 0,
      authMode: cfg.isSupabaseConfigured ? "supabase" : cfg.isDevModeEnabled ? "development" : "unconfigured",
      phoneOtpEnabled: cfg.phoneOtpEnabled,
      aiConfigured: cfg.isAIConfigured,
    });
  }

  const repo = getRepository();
  const notifications = await repo.listNotifications(user.id);
  const unreadNotifications = notifications.filter((n) => !n.isRead).length;

  return NextResponse.json({
    user,
    unreadNotifications,
    authMode: cfg.isSupabaseConfigured ? "supabase" : "development",
    phoneOtpEnabled: cfg.phoneOtpEnabled,
    aiConfigured: cfg.isAIConfigured,
  });
}

export async function PATCH(req: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json();
    const parsed = UpdateProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid profile data." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const updated = await repo.updateProfile(user.id, {
      displayName: parsed.data.displayName,
      homeCity: parsed.data.homeCity,
      preferredArea: parsed.data.preferredArea,
      preferredLat: parsed.data.preferredLat ?? null,
      preferredLng: parsed.data.preferredLng ?? null,
      shareLocationPublicly: parsed.data.shareLocationPublicly,
    });

    return NextResponse.json({ user: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update profile." },
      { status: 500 }
    );
  }
}
