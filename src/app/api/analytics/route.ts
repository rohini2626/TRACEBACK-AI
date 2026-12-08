import { NextResponse } from "next/server";
import { getRepository } from "@/lib/db";

export async function GET() {
  const repo = getRepository();
  const analytics = await repo.getAnalytics();
  return NextResponse.json({ analytics });
}
