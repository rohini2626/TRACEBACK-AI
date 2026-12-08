import type { CivicCategory, SeverityLevel } from "@/types/civic";

export interface CivicRoutingSuggestion {
  category: CivicCategory;
  suggestedDepartment: string;
  authorityScope: string;
  routingReason: string;
  dispatchedToAuthority: boolean;
  deliveryStatusLabel: string;
  deliveryDisclaimer: string;
}

const DEPARTMENT_DIRECTORY: Record<
  CivicCategory,
  { department: string; scope: string; keywords: string }
> = {
  road_damage: {
    department: "Public Works & Roads Department (PWD / Municipal Engineering)",
    scope: "Carriageway patching, footpaths, potholes, and sunken manholes",
    keywords: "road surface, asphalt, pothole, pavement, or manhole hazards",
  },
  garbage: {
    department: "Solid Waste Management & Public Sanitation Wing",
    scope: "Waste collection, overflowing bins, and street sweeping",
    keywords: "uncollected garbage, overflowing bins, or illegal dumping",
  },
  water_leakage: {
    department: "Municipal Water Supply & Pipeline Maintenance Board",
    scope: "Potable water mains, valve leaks, and street pipeline bursts",
    keywords: "leaking water mains, burst pipes, or clean water wastage",
  },
  broken_streetlight: {
    department: "Street Lighting & Municipal Electrical Cell",
    scope: "Streetlight poles, luminaire outages, and public lighting wiring",
    keywords: "non-working streetlights, dark corridors, or exposed wiring",
  },
  drainage_flooding: {
    department: "Stormwater Drainage & Flood Control Division",
    scope: "Blocked storm drains, waterlogging, and sewage overflow mitigation",
    keywords: "clogged drains, waterlogging, or overflow hazards",
  },
  damaged_infrastructure: {
    department: "Civic Infrastructure & Public Facilities Wing",
    scope: "Public benches, bus shelters, railings, culverts, and civic structures",
    keywords: "damaged civic structures, railings, or public amenities",
  },
  traffic_issue: {
    department: "Traffic Engineering & Road Safety Cell",
    scope: "Traffic signals, road signage, markings, and intersection safety",
    keywords: "signal faults, missing signage, or intersection hazards",
  },
  other: {
    department: "General Municipal Public Grievance Cell",
    scope: "Cross-departmental civic maintenance and neighbourhood issues",
    keywords: "general public safety or municipal maintenance concerns",
  },
};

/**
 * Generates an honest, transparent civic department routing suggestion.
 * Never claims a municipality or cooperative received the report unless an
 * explicit verified integration or authority note confirms delivery.
 */
export function buildCivicRoutingSuggestion(params: {
  category: CivicCategory;
  city?: string | null;
  approximateArea?: string | null;
  severity?: SeverityLevel | null;
  aiConfidence?: number | null;
  verifiedAuthorityNote?: string | null;
}): CivicRoutingSuggestion {
  const entry = DEPARTMENT_DIRECTORY[params.category] ?? DEPARTMENT_DIRECTORY.other;
  const locationParts = [params.approximateArea?.trim(), params.city?.trim()].filter(Boolean);
  const locationContext = locationParts.length > 0 ? locationParts.join(", ") : "the reported area";
  const severityContext = params.severity ? ` (${params.severity} severity)` : "";
  const aiNote =
    typeof params.aiConfidence === "number"
      ? ` Classified with ${Math.round(params.aiConfidence * 100)}% AI confidence.`
      : "";

  const hasVerifiedResponse = Boolean(params.verifiedAuthorityNote?.trim());

  return {
    category: params.category,
    suggestedDepartment: entry.department,
    authorityScope: entry.scope,
    routingReason: `Matched "${params.category.replace(/_/g, " ")}"${severityContext} near ${locationContext} to ${entry.department} because this wing typically handles ${entry.keywords}.${aiNote}`,
    dispatchedToAuthority: false,
    deliveryStatusLabel: hasVerifiedResponse
      ? "Verified authority response recorded"
      : "Advisory only — not submitted to municipal portal",
    deliveryDisclaimer: hasVerifiedResponse
      ? "An official moderator or authority note is attached below, but automated municipal portal integration is not connected."
      : "Traceback AI has NOT automatically transmitted this report to any municipal office or cooperative. Share the public issue link or use verified local channels when available.",
  };
}
