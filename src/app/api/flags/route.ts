import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

const CreateFlagSchema = z.object({
  targetType: z.enum(["report", "issue", "comment", "duplicate_match", "user"]),
  targetId: z.string().uuid(),
  reason: z.string().trim().min(3).max(160),
  details: z.string().trim().max(1000).optional(),
});

export async function POST(req: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json();
    const parsed = CreateFlagSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid flag submission." }, { status: 400 });
    }

    const repo = getRepository();
    const flag = await repo.createFlag({
      reporterId: user.id,
      targetType: parsed.data.targetType,
      targetId: parsed.data.targetId,
      reason: parsed.data.reason,
      details: parsed.data.details,
    });
    return NextResponse.json({ flag }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to submit flag." }, { status: 500 });
  }
}
