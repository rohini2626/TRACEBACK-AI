import { NextResponse } from "next/server";
import { getRepository } from "@/lib/db";

export async function GET() {
  const repo = getRepository();
  const [updates, activeIssues] = await Promise.all([
    repo.listRecentUpdates(35),
    repo.listIssues({}),
  ]);
  return NextResponse.json({
    updates,
    activeIssues: activeIssues.slice(0, 12),
  });
}
