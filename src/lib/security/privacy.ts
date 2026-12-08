import type { PublicAuthor, UserProfile } from "@/types/civic";

/**
 * Rounds coordinates to ~1.1 km precision (2 decimal places) so public reports
 * do not expose a reporter's exact doorstep or private residence.
 */
export function obfuscateCoordinates(
  lat: number | null,
  lng: number | null,
  shareExact: boolean
): { lat: number | null; lng: number | null } {
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return { lat: null, lng: null };
  }
  if (shareExact) {
    return {
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
    };
  }
  return {
    lat: Number(lat.toFixed(2)),
    lng: Number(lng.toFixed(2)),
  };
}

export function maskPhoneNumber(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.length < 6) return "****";
  return `${digits.slice(0, 3)}••••${digits.slice(-2)}`;
}

export function toPublicAuthor(profile: UserProfile): PublicAuthor {
  return {
    id: profile.id,
    displayName: profile.displayName,
    avatarUrl: profile.avatarUrl,
    homeCity: profile.homeCity,
    role: profile.role,
  };
}

export function sanitizeUserProfileForSelf(profile: UserProfile): UserProfile {
  return {
    ...profile,
    phone: profile.phone,
  };
}
