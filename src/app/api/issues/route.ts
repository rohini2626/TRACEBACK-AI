import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { CIVIC_CATEGORIES, ISSUE_STATUSES, type CivicCategory, type IssueStatus } from "@/types/civic";

export async function GET(req: Request) {
  const viewer = await getAuthenticatedUser();
  const url = new URL(req.url);
  const statusParam = url.searchParams.get("status") ?? "all";
  const categoryParam = url.searchParams.get("category") ?? "all";
  const latParam = url.searchParams.get("lat");
  const lngParam = url.searchParams.get("lng");
  const maxDistParam = url.searchParams.get("maxDistanceKm");

  const status: IssueStatus | "all" =
    statusParam !== "all" && (ISSUE_STATUSES as readonly string[]).includes(statusParam)
      ? (statusParam as IssueStatus)
      : "all";
  const category: CivicCategory | "all" =
    categoryParam !== "all" && (CIVIC_CATEGORIES as readonly string[]).includes(categoryParam)
      ? (categoryParam as CivicCategory)
      : "all";

  const repo = getRepository();
  const issues = await repo.listIssues({
    status,
    category,
    lat: latParam ? Number(latParam) : viewer?.preferredLat ?? null,
    lng: lngParam ? Number(lngParam) : viewer?.preferredLng ?? null,
    maxDistanceKm: maxDistParam && Number(maxDistParam) > 0 ? Number(maxDistParam) : null,
    viewerId: viewer?.id ?? null,
  });
  return NextResponse.json({ issues });
}
