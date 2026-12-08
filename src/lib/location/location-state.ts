export type LocationPermissionChoice = "unset" | "granted" | "not_now" | "denied" | "unavailable";

export interface SavedLocationState {
  choice: LocationPermissionChoice;
  lat: number | null;
  lng: number | null;
  neighbourhood: string;
  city: string;
  displayName: string;
  updatedAt: string;
}

const STORAGE_KEY = "traceback_location_state_v1";

export const DEFAULT_LOCATION_STATE: SavedLocationState = {
  choice: "unset",
  lat: null,
  lng: null,
  neighbourhood: "",
  city: "",
  displayName: "",
  updatedAt: "",
};

export function loadSavedLocationState(): SavedLocationState {
  if (typeof window === "undefined") return DEFAULT_LOCATION_STATE;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_LOCATION_STATE;
    const parsed = JSON.parse(raw) as Partial<SavedLocationState>;
    return {
      choice: parsed.choice ?? "unset",
      lat: typeof parsed.lat === "number" ? parsed.lat : null,
      lng: typeof parsed.lng === "number" ? parsed.lng : null,
      neighbourhood: parsed.neighbourhood ?? "",
      city: parsed.city ?? "",
      displayName: parsed.displayName ?? "",
      updatedAt: parsed.updatedAt ?? "",
    };
  } catch {
    return DEFAULT_LOCATION_STATE;
  }
}

export function saveLocationState(next: SavedLocationState): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Only prompt automatically if the user has never answered the permission dialog yet.
 * Never repeatedly re-prompt after "Not now" or device denial.
 */
export function shouldShowLocationPrompt(choice: LocationPermissionChoice): boolean {
  return choice === "unset";
}
