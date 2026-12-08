import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

const BlockSchema = z.object({
  blockedId: z.string().uuid(),
  mode: z.enum(["mute", "block"]).default("mute"),
});

export async function POST(req: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json();
    const parsed = BlockSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid user identifier." }, { status: 400 });
    }
    if (parsed.data.blockedId === user.id) {
      return NextResponse.json({ error: "You cannot mute or block yourself." }, { status: 400 });
    }
    const repo = getRepository();
    const result = await repo.toggleUserBlock(user.id, parsed.data.blockedId, parsed.data.mode);
    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to update mute/block setting." }, { status: 500 });
  }
}
