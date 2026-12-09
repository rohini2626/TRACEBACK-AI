import { NextResponse } from "next/server";
import { requireAuthorityUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import {
  CIVIC_CATEGORIES,
  ISSUE_STATUSES,
  PRIORITY_LEVELS,
  type CivicCategory,
  type IssueStatus,
  type PriorityLevel,
} from "@/types/civic";

export async function GET(req: Request) {
  try {
    await requireAuthorityUser();
    const url = new URL(req.url);
    const search = url.searchParams.get("search") ?? "";
    const catParam = url.searchParams.get("category") ?? "all";
    const statusParam = url.searchParams.get("status") ?? "all";
    const priorityParam = url.searchParams.get("priority") ?? "all";
    const departmentId = url.searchParams.get("departmentId") ?? "all";
    const area = url.searchParams.get("area") ?? "";
    const dateFrom = url.searchParams.get("dateFrom") ?? "";

    const category: CivicCategory | "all" =
      catParam !== "all" && (CIVIC_CATEGORIES as readonly string[]).includes(catParam)
        ? (catParam as CivicCategory)
        : "all";
    const status: IssueStatus | "all" =
      statusParam !== "all" && (ISSUE_STATUSES as readonly string[]).includes(statusParam)
        ? (statusParam as IssueStatus)
        : "all";
    const priority: PriorityLevel | "all" =
      priorityParam !== "all" && (PRIORITY_LEVELS as readonly string[]).includes(priorityParam)
        ? (priorityParam as PriorityLevel)
        : "all";

    const repo = getRepository();
    const issues = await repo.listAuthorityIssues({
      search,
      category,
      status,
      priority,
      departmentId,
      area,
      dateFrom,
    });

    return NextResponse.json({ issues });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to load authority case queue." },
      { status: 500 }
    );
  }
}
