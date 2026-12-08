import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const repo = getRepository();
    const reports = await repo.listBookmarkedReports(user.id);
    return NextResponse.json({ reports });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to load bookmarks." }, { status: 500 });
  }
}
