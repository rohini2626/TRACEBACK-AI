import { getRuntimeConfig } from "@/lib/env";
import type { CivicRepository } from "@/lib/db/types";
import { SqliteCivicRepository } from "@/lib/db/sqlite-store";
import { SupabaseCivicRepository } from "@/lib/db/supabase-store";

const globalForRepo = globalThis as unknown as {
  __tracebackRepo?: CivicRepository;
};

export function getRepository(): CivicRepository {
  if (globalForRepo.__tracebackRepo) {
    return globalForRepo.__tracebackRepo;
  }

  const cfg = getRuntimeConfig();

  if (cfg.isSupabaseConfigured && cfg.supabaseUrl && cfg.supabaseServiceRoleKey) {
    globalForRepo.__tracebackRepo = new SupabaseCivicRepository(
      cfg.supabaseUrl,
      cfg.supabaseServiceRoleKey
    );
    return globalForRepo.__tracebackRepo;
  }

  if (!cfg.isDevModeEnabled) {
    throw new Error(
      "Database is not configured. Provide NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY (or set ENABLE_DEV_MODE=true for local development)."
    );
  }

  globalForRepo.__tracebackRepo = new SqliteCivicRepository();
  return globalForRepo.__tracebackRepo;
}
