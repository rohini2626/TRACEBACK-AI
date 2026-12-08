import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const viewer = await getAuthenticatedUser();
  const repo = getRepository();
  const detail = await repo.getIssueDetail(id, viewer?.id ?? null);
  if (!detail) {
    return NextResponse.json({ error: "Civic issue not found." }, { status: 404 });
  }
  return NextResponse.json(detail);
}
