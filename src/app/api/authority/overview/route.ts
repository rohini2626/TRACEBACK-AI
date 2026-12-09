import { NextResponse } from "next/server";
import { requireAuthorityUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

export async function GET() {
  try {
    await requireAuthorityUser();
    const repo = getRepository();
    const [overview, flags] = await Promise.all([
      repo.getAuthorityOverview(),
      repo.listFlags(),
    ]);
    return NextResponse.json({
      ...overview,
      pendingFlagsCount: flags.filter((f) => f.status === "pending").length,
      flags,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: "Failed to load authority overview." },
      { status: 500 }
    );
  }
}
