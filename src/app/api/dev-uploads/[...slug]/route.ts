import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { getRuntimeConfig } from "@/lib/env";

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string[] }> }
) {
  const cfg = getRuntimeConfig();
  if (!cfg.isDevModeEnabled) {
    return NextResponse.json({ error: "Disabled outside development mode." }, { status: 403 });
  }

  const { slug } = await context.params;
  if (!Array.isArray(slug) || slug.length !== 2) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  const [userSeg, fileSeg] = slug;
  const safeUser = (userSeg ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  const safeFile = (fileSeg ?? "").replace(/[^a-zA-Z0-9._-]/g, "");
  if (!safeUser || !safeFile || safeUser !== userSeg || safeFile !== fileSeg) {
    return NextResponse.json({ error: "Invalid media path." }, { status: 400 });
  }

  const root = path.resolve(process.cwd(), ".traceback-dev", "uploads");
  const target = path.resolve(root, safeUser, safeFile);
  if (!target.startsWith(root + path.sep)) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  try {
    const data = await fs.readFile(target);
    const ext = path.extname(safeFile).slice(1).toLowerCase();
    const contentType = MIME_BY_EXT[ext] ?? "application/octet-stream";
    return new Response(data, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return NextResponse.json({ error: "File not found." }, { status: 404 });
  }
}
