import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser, requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { CIVIC_CATEGORIES } from "@/types/civic";

const PatchReportSchema = z.object({
  caption: z.string().trim().min(5).max(2000).optional(),
  category: z.enum(CIVIC_CATEGORIES).optional(),
  approximateArea: z.string().trim().min(2).max(160).optional(),
  city: z.string().trim().max(100).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  shareExactLocation: z.boolean().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const viewer = await getAuthenticatedUser();
  const repo = getRepository();
  const report = await repo.getReportById(id, viewer?.id ?? null);
  if (!report || (report.isHidden && viewer?.id !== report.authorId && viewer?.role !== "moderator" && viewer?.role !== "admin")) {
    return NextResponse.json({ error: "Report not found." }, { status: 404 });
  }
  return NextResponse.json({ report });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const body = await req.json();
    const parsed = PatchReportSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid report updates." }, { status: 400 });
    }
    const repo = getRepository();
    const isMod = user.role === "moderator" || user.role === "admin";
    const updated = await repo.updateReport(id, user.id, isMod, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    return NextResponse.json({ report: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message === "Forbidden") {
      return NextResponse.json({ error: "You cannot edit someone else's report." }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to update report." }, { status: 500 });
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const repo = getRepository();
    const isMod = user.role === "moderator" || user.role === "admin";
    const deleted = await repo.deleteReport(id, user.id, isMod);
    if (!deleted) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message === "Forbidden") {
      return NextResponse.json({ error: "You cannot delete someone else's report." }, { status: 403 });
    }
    return NextResponse.json({ error: "Failed to delete report." }, { status: 500 });
  }
}
