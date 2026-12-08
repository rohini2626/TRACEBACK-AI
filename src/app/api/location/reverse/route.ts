import { NextResponse } from "next/server";
import { checkRateLimit, getClientIp } from "@/lib/security/rate-limit";
import { reverseGeocodeCoordinates } from "@/lib/location/geocoding";

export async function GET(req: Request) {
  const ip = getClientIp(req.headers);
  const rate = checkRateLimit(`loc:reverse:${ip}`, 40, 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Too many reverse geocoding requests." }, { status: 429 });
  }

  const url = new URL(req.url);
  const lat = Number(url.searchParams.get("lat"));
  const lng = Number(url.searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return NextResponse.json({ error: "Valid latitude and longitude required." }, { status: 400 });
  }

  const location = await reverseGeocodeCoordinates(lat, lng);
  return NextResponse.json({ location });
}
