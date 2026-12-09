import type {
  AIAnalysisResult,
  AppNotification,
  CivicCategory,
  CivicDepartment,
  CivicIssue,
  CivicReport,
  DuplicateCandidate,
  IssueAuditLogItem,
  IssueStatus,
  IssueUpdateItem,
  LocationSource,
  ModerationFlag,
  PriorityLevel,
  ReportComment,
  SeverityLevel,
  UserProfile,
  UserRole,
} from "@/types/civic";

export interface FeedQuery {
  tab?: "recent" | "nearby" | "trending" | "resolved";
  category?: CivicCategory | "all";
  status?: IssueStatus | "all";
  search?: string;
  area?: string;
  dateFrom?: string;
  lat?: number | null;
  lng?: number | null;
  maxDistanceKm?: number | null;
  includeHidden?: boolean;
  viewerId?: string | null;
  authorId?: string;
  limit?: number;
}

export interface CreateReportInput {
  authorId: string;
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
  locationSource?: LocationSource;
  locationAccuracyMeters?: number | null;
  formattedAddress?: string | null;
  linkedIssueId?: string | null;
  linkAction?: "auto" | "connect" | "new_issue";
  title?: string;
  severity?: SeverityLevel;
}

export interface CreateReportResult {
  report: CivicReport;
  issue: CivicIssue;
  matchedExistingIssue: boolean;
  matchType: CivicReport["matchType"];
  matchConfidence: number;
  suggestions: DuplicateCandidate[];
}

export interface AuthorityOverviewSummary {
  totalReports: number;
  totalIssues: number;
  newSubmitted: number;
  underReview: number;
  approved: number;
  assigned: number;
  inProgress: number;
  verificationPending: number;
  resolved: number;
  reopened: number;
  rejected: number;
  duplicate: number;
  byCategory: Array<{ category: CivicCategory; count: number }>;
  byArea: Array<{ area: string; count: number }>;
  byDepartment: Array<{ department: string; count: number }>;
  byPriority: Array<{ priority: PriorityLevel; count: number }>;
  recentAuditLogs: IssueAuditLogItem[];
  departments: CivicDepartment[];
  officers: UserProfile[];
}

export interface AuthorityCasePatch {
  status?: IssueStatus;
  category?: CivicCategory;
  priorityLevel?: PriorityLevel;
  departmentId?: string | null;
  departmentName?: string | null;
  assignedTo?: string | null;
  expectedCompletionDate?: string | null;
  rejectionReason?: string | null;
  duplicateOfIssueId?: string | null;
  resolutionSummary?: string | null;
  verifiedAuthorityNote?: string | null;
  publicUpdate?: string;
  internalNote?: string;
}

export interface AnalyticsSummary {
  totalReports: number;
  uniqueIssues: number;
  resolvedIssues: number;
  unresolvedIssues: number;
  recurringIssuesCount: number;
  categoryBreakdown: Array<{ category: CivicCategory; count: number }>;
  statusBreakdown: Array<{ status: IssueStatus; count: number }>;
  topAreas: Array<{ area: string; reportCount: number; issueCount: number }>;
  reportsOverTime: Array<{ date: string; count: number }>;
  recurringHotspots: CivicIssue[];
}

export interface CivicRepository {
  // Profiles & Auth
  getProfileById(id: string): Promise<UserProfile | null>;
  getProfileByPhone(phone: string): Promise<UserProfile | null>;
  getProfileByEmail(email: string): Promise<UserProfile | null>;
  upsertProfile(input: {
    id?: string;
    phone?: string | null;
    email?: string | null;
    displayName: string;
    homeCity?: string;
    preferredArea?: string;
    preferredLat?: number | null;
    preferredLng?: number | null;
    role?: UserRole;
  }): Promise<UserProfile>;
  updateProfile(
    userId: string,
    patch: Partial<{
      displayName: string;
      homeCity: string;
      preferredArea: string;
      preferredLat: number | null;
      preferredLng: number | null;
      shareLocationPublicly: boolean;
      avatarUrl: string | null;
    }>
  ): Promise<UserProfile | null>;
  setUserRoleOrSuspension(
    userId: string,
    patch: { role?: UserRole; isSuspended?: boolean }
  ): Promise<UserProfile | null>;
  listProfiles(): Promise<UserProfile[]>;

  // Dev OTP Challenges (hashed only)
  saveOtpChallenge(phone: string, codeHash: string, expiresAtIso: string): Promise<void>;
  verifyOtpChallenge(phone: string, codeHash: string): Promise<boolean>;

  // Feed & Reports
  listReports(query: FeedQuery): Promise<CivicReport[]>;
  getReportById(id: string, viewerId?: string | null): Promise<CivicReport | null>;
  findMatchesForCandidate(input: {
    sha256Hash: string | null;
    perceptualHash: string | null;
    colorHistogram: number[] | null;
    category: CivicCategory;
    caption: string;
    textEmbedding: number[] | null;
    approximateArea: string;
    lat: number | null;
    lng: number | null;
  }): Promise<DuplicateCandidate[]>;
  createReport(input: CreateReportInput): Promise<CreateReportResult>;
  updateReport(
    reportId: string,
    actorId: string,
    isModerator: boolean,
    patch: {
      caption?: string;
      category?: CivicCategory;
      approximateArea?: string;
      city?: string;
      lat?: number | null;
      lng?: number | null;
      shareExactLocation?: boolean;
      isHidden?: boolean;
    }
  ): Promise<CivicReport | null>;
  deleteReport(reportId: string, actorId: string, isModerator: boolean): Promise<boolean>;

  // Shared Civic Issues
  listIssues(params?: {
    status?: IssueStatus | "all";
    category?: CivicCategory | "all";
    lat?: number | null;
    lng?: number | null;
    maxDistanceKm?: number | null;
    viewerId?: string | null;
  }): Promise<CivicIssue[]>;
  getIssueDetail(
    issueId: string,
    viewerId?: string | null,
    options?: { includeInternal?: boolean; includeExactCoords?: boolean }
  ): Promise<{
    issue: CivicIssue;
    reports: CivicReport[];
    updates: IssueUpdateItem[];
    auditLogs: IssueAuditLogItem[];
  } | null>;
  addIssueUpdate(input: {
    issueId: string;
    authorId: string;
    updateType: IssueUpdateItem["updateType"];
    content: string;
    mediaUrl?: string | null;
    mediaType?: "image" | "video" | null;
    newStatus?: IssueStatus | null;
    verifiedAuthorityNote?: string | null;
    isInternal?: boolean;
  }): Promise<IssueUpdateItem>;
  reassignReportIssue(reportId: string, newIssueId: string, moderatorId: string): Promise<void>;
  unlinkReportToNewIssue(
    reportId: string,
    actorId: string,
    isModerator: boolean
  ): Promise<{ issue: CivicIssue; report: CivicReport } | null>;
  updateIssueCategoryOrStatus(
    issueId: string,
    moderatorId: string,
    patch: { category?: CivicCategory; status?: IssueStatus; note?: string; verifiedAuthorityNote?: string | null }
  ): Promise<CivicIssue | null>;

  // Authority Case Management & Resolution Verification
  getAuthorityOverview(): Promise<AuthorityOverviewSummary>;
  listAuthorityIssues(filters?: {
    search?: string;
    category?: CivicCategory | "all";
    status?: IssueStatus | "all";
    priority?: PriorityLevel | "all";
    departmentId?: string | "all";
    area?: string;
    dateFrom?: string;
  }): Promise<CivicIssue[]>;
  updateAuthorityIssueCase(
    issueId: string,
    actorId: string,
    patch: AuthorityCasePatch
  ): Promise<CivicIssue | null>;
  verifyIssueResolution(
    issueId: string,
    actorId: string,
    action: "confirm_fixed" | "reopen",
    reason?: string
  ): Promise<CivicIssue | null>;
  listDepartments(): Promise<CivicDepartment[]>;
  upsertDepartment(input: {
    id?: string;
    name: string;
    code: string;
    description?: string;
    isDemo?: boolean;
  }): Promise<CivicDepartment>;

  // Community Engagement
  toggleReportLike(reportId: string, userId: string): Promise<{ liked: boolean; likeCount: number }>;
  toggleReportBookmark(reportId: string, userId: string): Promise<{ bookmarked: boolean }>;
  listBookmarkedReports(userId: string): Promise<CivicReport[]>;
  toggleIssueFollow(issueId: string, userId: string): Promise<{ following: boolean; followerCount: number }>;
  listComments(reportId: string, viewerId?: string | null): Promise<ReportComment[]>;
  addComment(input: {
    reportId: string;
    authorId: string;
    content: string;
    parentId?: string | null;
  }): Promise<ReportComment>;

  // Notifications
  listNotifications(userId: string): Promise<AppNotification[]>;
  markNotificationsRead(userId: string, notificationIds?: string[]): Promise<void>;

  // Moderation & Safety
  createFlag(input: {
    reporterId: string;
    targetType: ModerationFlag["targetType"];
    targetId: string;
    reason: string;
    details?: string;
  }): Promise<ModerationFlag>;
  listFlags(): Promise<ModerationFlag[]>;
  resolveFlag(
    flagId: string,
    moderatorId: string,
    status: "reviewed" | "resolved" | "dismissed",
    resolutionNote: string
  ): Promise<ModerationFlag | null>;
  toggleUserBlock(blockerId: string, blockedId: string, mode: "mute" | "block"): Promise<{ active: boolean }>;
  listBlockedUserIds(blockerId: string): Promise<string[]>;

  // Live & Analytics
  listRecentUpdates(limit?: number): Promise<Array<IssueUpdateItem & { issueTitle: string; issueStatus: IssueStatus }>>;
  getAnalytics(): Promise<AnalyticsSummary>;
}
