import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

export async function POST(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const { id } = await context.params;
    const isMod = user.role === "moderator" || user.role === "admin";
    const repo = getRepository();
    const result = await repo.unlinkReportToNewIssue(id, user.id, isMod);
    if (!result) {
      return NextResponse.json({ error: "Report not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof Error && error.message === "Forbidden") {
      return NextResponse.json(
        { error: "Only the report author or a moderator can split a duplicate link." },
        { status: 403 }
      );
    }
    if (
      error instanceof Error &&
      error.message.includes("already in its own standalone civic issue")
    ) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json(
      { error: "Failed to split report into a separate civic issue." },
      { status: 500 }
    );
  }
}
