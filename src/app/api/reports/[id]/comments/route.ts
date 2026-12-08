import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser, requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { containsBasicSpam } from "@/lib/security/validation";

const CommentSchema = z.object({
  content: z.string().trim().min(1).max(1200),
  parentId: z.string().uuid().nullable().optional(),
});

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const viewer = await getAuthenticatedUser();
  const repo = getRepository();
  const comments = await repo.listComments(id, viewer?.id ?? null);
  return NextResponse.json({ comments });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const user = await requireAuthenticatedUser();
    const rate = checkRateLimit(`comment:${user.id}`, 30, 10 * 60 * 1000);
    if (!rate.allowed) {
      return NextResponse.json({ error: "Slow down on commenting." }, { status: 429 });
    }

    const { id } = await context.params;
    const body = await req.json();
    const parsed = CommentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Comment cannot be empty." }, { status: 400 });
    }
    if (containsBasicSpam(parsed.data.content)) {
      return NextResponse.json({ error: "Comment triggered spam protection." }, { status: 400 });
    }

    const repo = getRepository();
    const comment = await repo.addComment({
      reportId: id,
      authorId: user.id,
      content: parsed.data.content,
      parentId: parsed.data.parentId ?? null,
    });
    return NextResponse.json({ comment }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to post comment." }, { status: 500 });
  }
}
