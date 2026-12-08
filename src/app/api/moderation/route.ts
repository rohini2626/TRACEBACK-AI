import { NextResponse } from "next/server";
import { z } from "zod";
import { requireModeratorUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { CIVIC_CATEGORIES, ISSUE_STATUSES } from "@/types/civic";

const ModerationActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("resolve_flag"),
    flagId: z.string().uuid(),
    status: z.enum(["reviewed", "resolved", "dismissed"]),
    resolutionNote: z.string().trim().max(500).default(""),
  }),
  z.object({
    action: z.literal("hide_report"),
    reportId: z.string().uuid(),
    isHidden: z.boolean(),
  }),
  z.object({
    action: z.literal("update_issue"),
    issueId: z.string().uuid(),
    status: z.enum(ISSUE_STATUSES).optional(),
    category: z.enum(CIVIC_CATEGORIES).optional(),
    note: z.string().trim().max(500).optional(),
    verifiedAuthorityNote: z.string().trim().max(500).nullable().optional(),
  }),
  z.object({
    action: z.literal("reassign_report"),
    reportId: z.string().uuid(),
    newIssueId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("suspend_user"),
    userId: z.string().uuid(),
    isSuspended: z.boolean(),
  }),
]);

export async function GET() {
  try {
    await requireModeratorUser();
    const repo = getRepository();
    const [flags, issues, reports, users] = await Promise.all([
      repo.listFlags(),
      repo.listIssues({}),
      repo.listReports({ limit: 50, includeHidden: true }),
      repo.listProfiles(),
    ]);
    return NextResponse.json({ flags, issues, reports, users });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to load moderation queue." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const moderator = await requireModeratorUser();
    const body = await req.json();
    const parsed = ModerationActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid moderation action." }, { status: 400 });
    }

    const repo = getRepository();
    const data = parsed.data;

    if (data.action === "resolve_flag") {
      const flag = await repo.resolveFlag(
        data.flagId,
        moderator.id,
        data.status,
        data.resolutionNote
      );
      return NextResponse.json({ ok: true, flag });
    }

    if (data.action === "hide_report") {
      const report = await repo.updateReport(data.reportId, moderator.id, true, {
        isHidden: data.isHidden,
      });
      return NextResponse.json({ ok: true, report });
    }

    if (data.action === "update_issue") {
      const issue = await repo.updateIssueCategoryOrStatus(data.issueId, moderator.id, {
        status: data.status,
        category: data.category,
        note: data.note,
        verifiedAuthorityNote: data.verifiedAuthorityNote,
      });
      return NextResponse.json({ ok: true, issue });
    }

    if (data.action === "reassign_report") {
      await repo.reassignReportIssue(data.reportId, data.newIssueId, moderator.id);
      return NextResponse.json({ ok: true });
    }

    if (data.action === "suspend_user") {
      const user = await repo.setUserRoleOrSuspension(data.userId, {
        isSuspended: data.isSuspended,
      });
      return NextResponse.json({ ok: true, user });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Moderation update failed." },
      { status: 500 }
    );
  }
}
