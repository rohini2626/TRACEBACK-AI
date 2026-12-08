import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { getRuntimeConfig } from "@/lib/env";
import { DEV_SESSION_COOKIE } from "@/lib/auth/session";

export async function POST() {
  const cfg = getRuntimeConfig();
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(DEV_SESSION_COOKIE);

  if (cfg.isSupabaseConfigured && cfg.supabaseUrl && cfg.supabaseAnonKey) {
    const cookieStore = await cookies();
    const supabase = createServerClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
          for (const { name, value, options } of cookiesToSet) {
            res.cookies.set(name, value, options);
          }
        },
      },
    });
    await supabase.auth.signOut();
  }

  return res;
}
