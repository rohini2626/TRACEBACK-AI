import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, isAuthorityRole, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

const VerifyResolutionSchema = z.object({
  action: z.enum(["confirm_fixed", "reopen"]),
  reason: z.string().trim().max(500).optional(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = VerifyResolutionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid verification action." }, { status: 400 });
    }

    const repo = getRepository();
    const detail = await repo.getIssueDetail(id, user.id);
    if (!detail) {
      return NextResponse.json({ error: "Civic issue not found." }, { status: 404 });
    }

    const isContributor = detail.reports.some((r) => r.authorId === user.id);
    const isCreator = detail.issue.createdBy === user.id;
    const isFollower = Boolean(detail.issue.isFollowing);
    if (!isContributor && !isCreator && !isFollower && !isAuthorityRole(user.role)) {
      return NextResponse.json(
        { error: "Only a reporting or following citizen can confirm or reopen resolution." },
        { status: 403 }
      );
    }

    const updated = await repo.verifyIssueResolution(
      id,
      user.id,
      parsed.data.action,
      parsed.data.reason
    );
    return NextResponse.json({ ok: true, issue: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Resolution verification failed." },
      { status: 400 }
    );
  }
}
