export interface LocationSuggestion {
  id: string;
  displayName: string;
  neighbourhood: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  source: "nominatim" | "fallback";
}

const FALLBACK_PLACES: LocationSuggestion[] = [
  {
    id: "fb-sf-mission",
    displayName: "Mission District, San Francisco, CA, USA",
    neighbourhood: "Mission District",
    city: "San Francisco",
    country: "United States",
    lat: 37.7599,
    lng: -122.4148,
    source: "fallback",
  },
  {
    id: "fb-sf-soma",
    displayName: "SoMa, San Francisco, CA, USA",
    neighbourhood: "SoMa",
    city: "San Francisco",
    country: "United States",
    lat: 37.7785,
    lng: -122.4056,
    source: "fallback",
  },
  {
    id: "fb-nyc-brooklyn",
    displayName: "Downtown Brooklyn, New York, NY, USA",
    neighbourhood: "Downtown Brooklyn",
    city: "New York",
    country: "United States",
    lat: 40.6925,
    lng: -73.9875,
    source: "fallback",
  },
  {
    id: "fb-nyc-midtown",
    displayName: "Midtown Manhattan, New York, NY, USA",
    neighbourhood: "Midtown",
    city: "New York",
    country: "United States",
    lat: 40.7549,
    lng: -73.984,
    source: "fallback",
  },
  {
    id: "fb-blr-indiranagar",
    displayName: "Indiranagar, Bengaluru, Karnataka, India",
    neighbourhood: "Indiranagar",
    city: "Bengaluru",
    country: "India",
    lat: 12.9784,
    lng: 77.6408,
    source: "fallback",
  },
  {
    id: "fb-blr-koramangala",
    displayName: "Koramangala, Bengaluru, Karnataka, India",
    neighbourhood: "Koramangala",
    city: "Bengaluru",
    country: "India",
    lat: 12.9352,
    lng: 77.6245,
    source: "fallback",
  },
  {
    id: "fb-bom-bandra",
    displayName: "Bandra West, Mumbai, Maharashtra, India",
    neighbourhood: "Bandra West",
    city: "Mumbai",
    country: "India",
    lat: 19.0596,
    lng: 72.8295,
    source: "fallback",
  },
  {
    id: "fb-del-connaught",
    displayName: "Connaught Place, New Delhi, India",
    neighbourhood: "Connaught Place",
    city: "New Delhi",
    country: "India",
    lat: 28.6315,
    lng: 77.2167,
    source: "fallback",
  },
  {
    id: "fb-lon-camden",
    displayName: "Camden Town, London, UK",
    neighbourhood: "Camden Town",
    city: "London",
    country: "United Kingdom",
    lat: 51.539,
    lng: -0.1426,
    source: "fallback",
  },
  {
    id: "fb-sea-capitol",
    displayName: "Capitol Hill, Seattle, WA, USA",
    neighbourhood: "Capitol Hill",
    city: "Seattle",
    country: "United States",
    lat: 47.6253,
    lng: -122.3222,
    source: "fallback",
  },
  {
    id: "fb-chi-loop",
    displayName: "The Loop, Chicago, IL, USA",
    neighbourhood: "The Loop",
    city: "Chicago",
    country: "United States",
    lat: 41.8819,
    lng: -87.6278,
    source: "fallback",
  },
  {
    id: "fb-aus-downtown",
    displayName: "Downtown Austin, Austin, TX, USA",
    neighbourhood: "Downtown Austin",
    city: "Austin",
    country: "United States",
    lat: 30.2672,
    lng: -97.7431,
    source: "fallback",
  },
];

interface NominatimAddress {
  neighbourhood?: string;
  suburb?: string;
  quarter?: string;
  road?: string;
  city_district?: string;
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  county?: string;
  country?: string;
}

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  address?: NominatimAddress;
}

function extractNeighbourhood(addr?: NominatimAddress, displayName?: string): string {
  if (addr) {
    const candidate =
      addr.neighbourhood ||
      addr.suburb ||
      addr.quarter ||
      addr.city_district ||
      addr.road ||
      addr.town ||
      addr.city;
    if (candidate) return candidate;
  }
  return displayName?.split(",")[0]?.trim() || "Local Area";
}

function extractCity(addr?: NominatimAddress, displayName?: string): string {
  if (addr) {
    const candidate = addr.city || addr.town || addr.village || addr.municipality || addr.county;
    if (candidate) return candidate;
  }
  const parts = displayName?.split(",").map((p) => p.trim()) ?? [];
  return parts[1] ?? parts[0] ?? "";
}

export async function searchAddressSuggestions(query: string): Promise<LocationSuggestion[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(
      q
    )}`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "TracebackAI-CivicPlatform/1.0 (civic-issue-tracker)",
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const items = (await res.json()) as NominatimItem[];
      if (Array.isArray(items) && items.length > 0) {
        return items.map((item) => ({
          id: `nom-${item.place_id}`,
          displayName: item.display_name,
          neighbourhood: extractNeighbourhood(item.address, item.display_name),
          city: extractCity(item.address, item.display_name),
          country: item.address?.country ?? "",
          lat: Number(Number(item.lat).toFixed(5)),
          lng: Number(Number(item.lon).toFixed(5)),
          source: "nominatim" as const,
        }));
      }
    }
  } catch {
    // Fall back gracefully when offline or rate-limited
  }

  const lower = q.toLowerCase();
  return FALLBACK_PLACES.filter(
    (p) =>
      p.displayName.toLowerCase().includes(lower) ||
      p.neighbourhood.toLowerCase().includes(lower) ||
      p.city.toLowerCase().includes(lower)
  ).slice(0, 6);
}

export async function reverseGeocodeCoordinates(
  lat: number,
  lng: number
): Promise<LocationSuggestion> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=16&lat=${encodeURIComponent(
      lat
    )}&lon=${encodeURIComponent(lng)}`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": "TracebackAI-CivicPlatform/1.0 (civic-issue-tracker)",
        Accept: "application/json",
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.ok) {
      const item = (await res.json()) as NominatimItem;
      if (item && item.display_name) {
        return {
          id: `rev-${item.place_id ?? "pin"}`,
          displayName: item.display_name,
          neighbourhood: extractNeighbourhood(item.address, item.display_name),
          city: extractCity(item.address, item.display_name),
          country: item.address?.country ?? "",
          lat: Number(lat.toFixed(5)),
          lng: Number(lng.toFixed(5)),
          source: "nominatim",
        };
      }
    }
  } catch {
    // Graceful offline fallback
  }

  // Find closest curated fallback place if within 50 km, else return generic rounded pin
  let nearest: LocationSuggestion | null = null;
  let minDist = Infinity;
  for (const place of FALLBACK_PLACES) {
    const d = Math.hypot(place.lat - lat, place.lng - lng);
    if (d < minDist) {
      minDist = d;
      nearest = place;
    }
  }

  if (nearest && minDist < 0.4) {
    return {
      ...nearest,
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
      source: "fallback",
    };
  }

  return {
    id: "custom-pin",
    displayName: `Selected area (${lat.toFixed(2)}, ${lng.toFixed(2)})`,
    neighbourhood: `Area near ${lat.toFixed(2)}, ${lng.toFixed(2)}`,
    city: "",
    country: "",
    lat: Number(lat.toFixed(5)),
    lng: Number(lng.toFixed(5)),
    source: "fallback",
  };
}

/**
 * Formats an approximate civic-friendly distance string rounded to protect privacy.
 */
export function formatApproximateDistance(distanceKm: number | null | undefined): string | null {
  if (distanceKm === null || distanceKm === undefined || !Number.isFinite(distanceKm)) {
    return null;
  }
  if (distanceKm < 0.15) return "Within ~100 m";
  if (distanceKm < 1) {
    const roundedMeters = Math.max(100, Math.round((distanceKm * 1000) / 50) * 50);
    return `~${roundedMeters} m away`;
  }
  if (distanceKm < 10) {
    return `~${distanceKm.toFixed(1)} km away`;
  }
  return `~${Math.round(distanceKm)} km away`;
}
