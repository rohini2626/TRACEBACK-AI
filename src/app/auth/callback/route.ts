import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { getRuntimeConfig, resolvePublicOrigin } from "@/lib/env";
import { getRepository } from "@/lib/db";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type") ?? "email";
  const rawNext = url.searchParams.get("next") ?? "/";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  const cfg = getRuntimeConfig();
  const publicOrigin = resolvePublicOrigin(req);
  if (!cfg.isSupabaseConfigured || !cfg.supabaseUrl || !cfg.supabaseAnonKey) {
    return NextResponse.redirect(`${publicOrigin}/auth`);
  }

  const cookieStore = await cookies();
  const redirectRes = NextResponse.redirect(`${publicOrigin}${next}`);

  const supabase = createServerClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        for (const { name, value, options } of cookiesToSet) {
          redirectRes.cookies.set(name, value, options);
        }
      },
    },
  });

  if (code) {
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      const repo = getRepository();
      const existing = await repo.getProfileById(data.user.id);
      if (!existing) {
        await repo.upsertProfile({
          id: data.user.id,
          email: data.user.email ?? null,
          phone: data.user.phone ?? null,
          displayName:
            (data.user.user_metadata?.display_name as string | undefined) ||
            data.user.email?.split("@")[0] ||
            "Citizen",
        });
      }
      return redirectRes;
    }
  } else if (tokenHash) {
    const otpType =
      type === "recovery"
        ? "recovery"
        : type === "signup"
        ? "signup"
        : type === "magiclink"
        ? "magiclink"
        : "email";
    const { data, error } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: otpType,
    });
    if (!error && data.user) {
      const repo = getRepository();
      const existing = await repo.getProfileById(data.user.id);
      if (!existing) {
        await repo.upsertProfile({
          id: data.user.id,
          email: data.user.email ?? null,
          phone: data.user.phone ?? null,
          displayName: data.user.email?.split("@")[0] || "Citizen",
        });
      }
      return redirectRes;
    }
  }

  return NextResponse.redirect(`${publicOrigin}/auth?error=verification_failed`);
}
