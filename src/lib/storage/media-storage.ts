import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { getRuntimeConfig } from "@/lib/env";

export interface StoredMediaResult {
  url: string;
  storageKey: string;
  provider: "supabase" | "local-dev";
}

export async function storeCivicMedia(
  buffer: Buffer,
  userId: string,
  extension: string,
  mime: string
): Promise<StoredMediaResult> {
  const cfg = getRuntimeConfig();
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeExt = extension.replace(/[^a-zA-Z0-9]/g, "") || "bin";
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${safeExt}`;
  const storageKey = `${safeUser}/${filename}`;

  if (cfg.isSupabaseConfigured && cfg.supabaseUrl && cfg.supabaseServiceRoleKey) {
    const supabase = createClient(cfg.supabaseUrl, cfg.supabaseServiceRoleKey, {
      auth: { persistSession: false },
    });

    const { error } = await supabase.storage
      .from(cfg.supabaseBucket)
      .upload(storageKey, buffer, {
        contentType: mime,
        upsert: false,
      });

    if (error) {
      throw new Error(`Cloud storage upload failed: ${error.message}`);
    }

    const { data: publicUrlData } = supabase.storage
      .from(cfg.supabaseBucket)
      .getPublicUrl(storageKey);

    return {
      url: publicUrlData.publicUrl,
      storageKey,
      provider: "supabase",
    };
  }

  if (!cfg.isDevModeEnabled) {
    throw new Error(
      "Cloud storage is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for production media storage."
    );
  }

  // Development-only persistent local media folder served via /api/dev-uploads/
  const uploadRoot = path.join(process.cwd(), ".traceback-dev", "uploads", safeUser);
  await fs.mkdir(uploadRoot, { recursive: true });
  const filePath = path.join(uploadRoot, filename);
  await fs.writeFile(filePath, buffer);

  return {
    url: `/api/dev-uploads/${safeUser}/${filename}`,
    storageKey,
    provider: "local-dev",
  };
}
