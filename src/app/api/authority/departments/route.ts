import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthorityUser, AuthError } from "@/lib/auth/session";
import { getRepository } from "@/lib/db";

const DepartmentSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().min(2).max(32),
  description: z.string().trim().max(300).optional(),
  isDemo: z.boolean().optional(),
});

export async function GET() {
  try {
    await requireAuthorityUser();
    const repo = getRepository();
    const departments = await repo.listDepartments();
    return NextResponse.json({ departments });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "Failed to load departments." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    await requireAuthorityUser();
    const body = await req.json();
    const parsed = DepartmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid department data." },
        { status: 400 }
      );
    }
    const repo = getRepository();
    const department = await repo.upsertDepartment(parsed.data);
    return NextResponse.json({ ok: true, department }, { status: 201 });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to save department." },
      { status: 500 }
    );
  }
}
