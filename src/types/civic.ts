import { z } from "zod";

export const CIVIC_CATEGORIES = [
  "road_damage",
  "garbage",
  "water_leakage",
  "broken_streetlight",
  "drainage_flooding",
  "damaged_infrastructure",
  "traffic_issue",
  "other",
] as const;

export type CivicCategory = (typeof CIVIC_CATEGORIES)[number];

export const CATEGORY_META: Record<
  CivicCategory,
  { label: string; shortLabel: string; description: string; badgeClass: string }
> = {
  road_damage: {
    label: "Potholes & Road Damage",
    shortLabel: "Road Damage",
    description: "Potholes, cracked asphalt, sunken manholes, or broken pavements",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  },
  garbage: {
    label: "Garbage & Waste",
    shortLabel: "Garbage",
    description: "Overflowing bins, illegal dumping, or uncollected street waste",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  },
  water_leakage: {
    label: "Water Leakage",
    shortLabel: "Water Leak",
    description: "Burst pipes, leaking mains, or continuous clean water wastage",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
  },
  broken_streetlight: {
    label: "Broken Streetlight",
    shortLabel: "Streetlight",
    description: "Dark streets, flickering poles, or exposed electrical wiring",
    badgeClass: "bg-yellow-50 text-yellow-800 border-yellow-200 dark:bg-yellow-950/40 dark:text-yellow-300 dark:border-yellow-800/60",
  },
  drainage_flooding: {
    label: "Drainage & Flooding",
    shortLabel: "Drainage",
    description: "Clogged storm drains, waterlogging, or sewage overflow",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60",
  },
  damaged_infrastructure: {
    label: "Damaged Infrastructure",
    shortLabel: "Infrastructure",
    description: "Broken benches, railings, bus shelters, bridges, or public walls",
    badgeClass: "bg-stone-100 text-stone-800 border-stone-200 dark:bg-stone-800/60 dark:text-stone-300 dark:border-stone-700",
  },
  traffic_issue: {
    label: "Traffic & Signage",
    shortLabel: "Traffic",
    description: "Broken traffic signals, missing signs, or hazardous intersections",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60",
  },
  other: {
    label: "Other Public Issue",
    shortLabel: "Other",
    description: "Other civic hazards affecting community safety or accessibility",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/60 dark:text-slate-300 dark:border-slate-700",
  },
};

export const ISSUE_STATUSES = [
  "reported",
  "under_review",
  "acknowledged",
  "in_progress",
  "resolved",
] as const;

export type IssueStatus = (typeof ISSUE_STATUSES)[number];

export const STATUS_META: Record<
  IssueStatus,
  { label: string; dotClass: string; badgeClass: string }
> = {
  reported: {
    label: "Submitted",
    dotClass: "bg-slate-500",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
  under_review: {
    label: "Under review",
    dotClass: "bg-amber-500",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60",
  },
  acknowledged: {
    label: "Acknowledged",
    dotClass: "bg-sky-600",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/60",
  },
  in_progress: {
    label: "In progress",
    dotClass: "bg-indigo-600",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60",
  },
  resolved: {
    label: "Resolved",
    dotClass: "bg-emerald-600",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60",
  },
};

export const SEVERITY_LEVELS = ["low", "moderate", "high", "critical"] as const;
export type SeverityLevel = (typeof SEVERITY_LEVELS)[number];

export type UserRole = "citizen" | "moderator" | "admin";

export interface UserProfile {
  id: string;
  phone: string | null;
  email: string | null;
  displayName: string;
  avatarUrl: string | null;
  homeCity: string;
  preferredArea: string;
  preferredLat: number | null;
  preferredLng: number | null;
  shareLocationPublicly: boolean;
  role: UserRole;
  isSuspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicAuthor {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  homeCity: string;
  role: UserRole;
}

export interface AIAnalysisResult {
  status: "analyzed" | "unconfigured" | "error";
  provider: "gemini" | "openai" | "none";
  model: string | null;
  category: CivicCategory | null;
  issueLabel: string | null;
  description: string | null;
  isCivicRelevant: boolean | null;
  severity: SeverityLevel | null;
  confidence: number | null;
  tooUnclear: boolean;
  message: string;
  analyzedAt: string;
}

export interface DuplicateSignals {
  exactHashMatch: boolean;
  perceptualSimilarity: number;
  histogramSimilarity: number;
  geoDistanceKm: number | null;
  categoryMatch: boolean;
  textSimilarity: number;
  timeDeltaHours: number | null;
}

export interface DuplicateCandidate {
  issueId: string;
  reportId: string;
  issueTitle: string;
  issueStatus: IssueStatus;
  category: CivicCategory;
  approximateArea: string;
  coverMediaUrl: string | null;
  uniqueReporterCount: number;
  matchType: "exact_duplicate" | "visual_similar" | "related_issue";
  confidence: number;
  decision: "auto_connect" | "suggest_connect" | "distinct";
  reason: string;
  signals: DuplicateSignals;
}

export interface PriorityFactors {
  reporterCount: number;
  severityWeight: number;
  ageDays: number;
  recentUpdateCount: number;
  formulaNote: string;
}

export interface CivicIssue {
  id: string;
  title: string;
  summary: string;
  aiSummary: string | null;
  category: CivicCategory;
  status: IssueStatus;
  severity: SeverityLevel;
  priorityScore: number;
  priorityFactors: PriorityFactors;
  approximateArea: string;
  city: string;
  lat: number | null;
  lng: number | null;
  uniqueReporterCount: number;
  reportCount: number;
  followerCount: number;
  coverMediaUrl: string | null;
  createdBy: string;
  verifiedAuthorityNote: string | null;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  isFollowing?: boolean;
  distanceKm?: number | null;
  approximateDistance?: string | null;
}

export interface CivicReport {
  id: string;
  issueId: string;
  authorId: string;
  author: PublicAuthor;
  caption: string;
  category: CivicCategory;
  mediaUrl: string;
  mediaType: "image" | "video";
  mediaMime: string;
  mediaSize: number;
  sha256Hash: string | null;
  perceptualHash: string | null;
  colorHistogram: number[] | null;
  aiAnalysis: AIAnalysisResult | null;
  textEmbedding: number[] | null;
  approximateArea: string;
  city: string;
  lat: number | null;
  lng: number | null;
  shareExactLocation: boolean;
  matchType: "original" | "exact_duplicate" | "visual_similar" | "related_issue";
  matchConfidence: number;
  matchSignals: DuplicateSignals | Record<string, never>;
  likeCount: number;
  commentCount: number;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
  // Hydrated per-request state
  issue?: Pick<
    CivicIssue,
    "id" | "title" | "status" | "severity" | "uniqueReporterCount" | "reportCount" | "followerCount" | "priorityScore"
  >;
  viewerHasLiked?: boolean;
  viewerHasBookmarked?: boolean;
  viewerIsFollowingIssue?: boolean;
  distanceKm?: number | null;
  approximateDistance?: string | null;
}

export interface IssueUpdateItem {
  id: string;
  issueId: string;
  authorId: string;
  author: PublicAuthor;
  updateType:
    | "community_update"
    | "status_change"
    | "resolution_evidence"
    | "duplicate_link"
    | "moderator_note";
  content: string;
  mediaUrl: string | null;
  mediaType: "image" | "video" | null;
  previousStatus: IssueStatus | null;
  newStatus: IssueStatus | null;
  createdAt: string;
}

export interface ReportComment {
  id: string;
  reportId: string;
  issueId: string;
  authorId: string;
  author: PublicAuthor;
  parentId: string | null;
  content: string;
  isHidden: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  actorId: string | null;
  actorName: string | null;
  type: "comment" | "reply" | "linked_report" | "status_change" | "community_update";
  title: string;
  body: string;
  linkUrl: string;
  isRead: boolean;
  createdAt: string;
}

export interface ModerationFlag {
  id: string;
  reporterId: string;
  reporterName: string;
  targetType: "report" | "issue" | "comment" | "duplicate_match" | "user";
  targetId: string;
  reason: string;
  details: string;
  status: "pending" | "reviewed" | "resolved" | "dismissed";
  reviewedBy: string | null;
  resolutionNote: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export const CreateReportSchema = z.object({
  caption: z.string().trim().min(5, "Please add a short description (at least 5 characters)").max(2000),
  category: z.enum(CIVIC_CATEGORIES),
  approximateArea: z.string().trim().min(2, "Please specify the area or neighborhood").max(160),
  city: z.string().trim().max(100).default(""),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  shareExactLocation: z.boolean().default(false),
  linkedIssueId: z.string().uuid().nullable().optional(),
  linkAction: z.enum(["auto", "connect", "new_issue"]).default("auto"),
  title: z.string().trim().max(160).optional(),
  severity: z.enum(SEVERITY_LEVELS).optional(),
});

export const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  homeCity: z.string().trim().max(100).default(""),
  preferredArea: z.string().trim().max(160).default(""),
  preferredLat: z.number().min(-90).max(90).nullable().optional(),
  preferredLng: z.number().min(-180).max(180).nullable().optional(),
  shareLocationPublicly: z.boolean().default(false),
});
