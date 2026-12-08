import { NextResponse } from "next/server";
import { requireAuthenticatedUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const repo = getRepository();
    const notifications = await repo.listNotifications(user.id);
    return NextResponse.json({ notifications });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to load notifications." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  try {
    const user = await requireAuthenticatedUser();
    const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
    const repo = getRepository();
    await repo.markNotificationsRead(user.id, Array.isArray(body.ids) ? body.ids : undefined);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to update notifications." }, { status: 500 });
  }
}
