import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthorityUser, requireAdminUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

const PatchUserRoleSchema = z.object({
  userId: z.string().uuid(),
  role: z.enum(["citizen", "authority", "moderator", "admin"]).optional(),
  isSuspended: z.boolean().optional(),
});

export async function GET() {
  try {
    await requireAuthorityUser();
    const repo = getRepository();
    const rawUsers = await repo.listProfiles();
    const users = rawUsers.map((u) => ({
      id: u.id,
      displayName: u.displayName,
      avatarUrl: u.avatarUrl,
      homeCity: u.homeCity,
      preferredArea: u.preferredArea,
      role: u.role,
      isSuspended: u.isSuspended,
      createdAt: u.createdAt,
    }));
    return NextResponse.json({ users });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to list users." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    await requireAdminUser();
    const body = await req.json();
    const parsed = PatchUserRoleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid user role update." }, { status: 400 });
    }
    const repo = getRepository();
    const updated = await repo.setUserRoleOrSuspension(parsed.data.userId, {
      role: parsed.data.role,
      isSuspended: parsed.data.isSuspended,
    });
    if (!updated) {
      return NextResponse.json({ error: "User not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true, user: updated });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to update user role." }, { status: 500 });
  }
}
