import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { searchAddressSuggestions } from "@/lib/location/geocoding";

export async function GET(req: Request) {
  const ip = getClientIp(req.headers);
  const rate = checkRateLimit(`loc:search:${ip}`, 40, 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many location searches." }, { status: 429 });
  }

  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 140) {
    return NextResponse.json({ suggestions: [] });
  }

  const suggestions = await searchAddressSuggestions(q);
  return NextResponse.json({ suggestions });
}
