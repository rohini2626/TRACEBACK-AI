import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthorityUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { CIVIC_CATEGORIES, ISSUE_STATUSES, PRIORITY_LEVELS } from "@/types/civic";

const AuthorityCasePatchSchema = z.object({
  status: z.enum(ISSUE_STATUSES).optional(),
  category: z.enum(CIVIC_CATEGORIES).optional(),
  priorityLevel: z.enum(PRIORITY_LEVELS).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  departmentName: z.string().trim().max(120).nullable().optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  expectedCompletionDate: z.string().trim().max(32).nullable().optional(),
  rejectionReason: z.string().trim().max(500).nullable().optional(),
  duplicateOfIssueId: z.string().uuid().nullable().optional(),
  resolutionSummary: z.string().trim().max(1000).nullable().optional(),
  verifiedAuthorityNote: z.string().trim().max(500).nullable().optional(),
  publicUpdate: z.string().trim().max(1500).optional(),
  internalNote: z.string().trim().max(1500).optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const officer = await requireAuthorityUser();
    const { id } = await context.params;
    const repo = getRepository();
    const detail = await repo.getIssueDetail(id, officer.id, {
      includeInternal: true,
      includeExactCoords: true,
    });
    if (!detail) {
      return NextResponse.json({ error: "Civic case not found." }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to load case details." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const officer = await requireAuthorityUser();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = AuthorityCasePatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid case update fields." },
        { status: 400 }
      );
    }

    const repo = getRepository();
    const updated = await repo.updateAuthorityIssueCase(id, officer.id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Civic case not found." }, { status: 404 });
    }

    const detail = await repo.getIssueDetail(id, officer.id, {
      includeInternal: true,
      includeExactCoords: true,
    });
    return NextResponse.json({ ok: true, issue: updated, detail });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to update civic case." },
      { status: 400 }
    );
  }
}
