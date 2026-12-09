import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AnalyticsSummary,
  AuthorityCasePatch,
  AuthorityOverviewSummary,
  CivicRepository,
  CreateReportInput,
  CreateReportResult,
  FeedQuery,
} from "@/lib/db/types";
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
  UserProfile,
  UserRole,
} from "@/types/civic";
import { findDuplicateCandidates, haversineDistanceKm } from "@/lib/matching/duplicate-detector";
import { buildAISystemSummary, computeIssuePriority } from "@/lib/ai/vision";
import { obfuscateCoordinates } from "@/lib/security/privacy";
import { publishRealtimeEvent } from "@/lib/realtime/bus";
import { formatApproximateDistance } from "@/lib/location/geocoding";
import {
  buildAuthorityOverviewSummary,
  filterAuthorityIssuesList,
} from "@/lib/db/authority-metrics";

export class SupabaseCivicRepository implements CivicRepository {
  private admin: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false },
    });
  }

  private mapProfile(row: Record<string, unknown>): UserProfile {
    return {
      id: String(row.id),
      phone: row.phone ? String(row.phone) : null,
      email: row.email ? String(row.email) : null,
      displayName: String(row.display_name),
      avatarUrl: row.avatar_url ? String(row.avatar_url) : null,
      homeCity: String(row.home_city ?? ""),
      preferredArea: String(row.preferred_area ?? ""),
      preferredLat: typeof row.preferred_lat === "number" ? row.preferred_lat : null,
      preferredLng: typeof row.preferred_lng === "number" ? row.preferred_lng : null,
      shareLocationPublicly: Boolean(row.share_location_publicly),
      role: (row.role as UserRole) ?? "citizen",
      isSuspended: Boolean(row.is_suspended),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapIssue(
    row: Record<string, unknown>,
    followingSet?: Set<string>,
    refLat?: number | null,
    refLng?: number | null,
    includeExactCoords = false,
    assigneeMap?: Map<string, string>
  ): CivicIssue {
    const id = String(row.id);
    const rawLat = typeof row.lat === "number" ? row.lat : null;
    const rawLng = typeof row.lng === "number" ? row.lng : null;
    const coords = obfuscateCoordinates(rawLat, rawLng, includeExactCoords);
    let distanceKm: number | null = null;
    if (refLat !== undefined && refLat !== null && refLng !== undefined && refLng !== null) {
      const rawDist = haversineDistanceKm(refLat, refLng, rawLat, rawLng);
      distanceKm = rawDist !== null ? Number(rawDist.toFixed(1)) : null;
    }
    const assignedTo = row.assigned_to ? String(row.assigned_to) : null;

    return {
      id,
      title: String(row.title),
      summary: String(row.summary ?? ""),
      aiSummary: row.ai_summary ? String(row.ai_summary) : null,
      category: row.category as CivicCategory,
      status: row.status as IssueStatus,
      severity: row.severity as CivicIssue["severity"],
      priorityScore: Number(row.priority_score ?? 50),
      priorityFactors: (row.priority_factors as CivicIssue["priorityFactors"]) ?? {
        reporterCount: Number(row.unique_reporter_count ?? 1),
        severityWeight: 30,
        ageDays: 0,
        recentUpdateCount: 0,
        formulaNote: "",
      },
      approximateArea: String(row.approximate_area),
      city: String(row.city ?? ""),
      lat: coords.lat,
      lng: coords.lng,
      uniqueReporterCount: Number(row.unique_reporter_count ?? 1),
      reportCount: Number(row.report_count ?? 1),
      followerCount: Number(row.follower_count ?? 0),
      coverMediaUrl: row.cover_media_url ? String(row.cover_media_url) : null,
      createdBy: String(row.created_by),
      verifiedAuthorityNote: row.verified_authority_note ? String(row.verified_authority_note) : null,
      priorityLevel: (row.priority_level as PriorityLevel) || "medium",
      departmentId: row.department_id ? String(row.department_id) : null,
      departmentName: row.department_name ? String(row.department_name) : null,
      assignedTo,
      assignedToName: assignedTo && assigneeMap ? assigneeMap.get(assignedTo) ?? null : null,
      expectedCompletionDate: row.expected_completion_date ? String(row.expected_completion_date) : null,
      rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
      duplicateOfIssueId: row.duplicate_of_issue_id ? String(row.duplicate_of_issue_id) : null,
      resolutionSummary: row.resolution_summary ? String(row.resolution_summary) : null,
      resolvedBy: row.resolved_by ? String(row.resolved_by) : null,
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      lastActivityAt: String(row.last_activity_at),
      isFollowing: followingSet ? followingSet.has(id) : false,
      distanceKm,
      approximateDistance: formatApproximateDistance(distanceKm),
    };
  }

  private mapReport(
    row: Record<string, unknown>,
    viewerState?: {
      liked: Set<string>;
      bookmarked: Set<string>;
      followingIssues: Set<string>;
    },
    includeExactCoords = false
  ): CivicReport {
    const profile = (row.profiles as Record<string, unknown> | undefined) ?? {};
    const issueRow = row.civic_issues as Record<string, unknown> | undefined;
    const shareExact = Boolean(row.share_exact_location) || includeExactCoords;
    const coords = obfuscateCoordinates(
      typeof row.lat === "number" ? row.lat : null,
      typeof row.lng === "number" ? row.lng : null,
      shareExact
    );
    const origCoords = obfuscateCoordinates(
      typeof row.original_lat === "number" ? row.original_lat : (typeof row.lat === "number" ? row.lat : null),
      typeof row.original_lng === "number" ? row.original_lng : (typeof row.lng === "number" ? row.lng : null),
      shareExact
    );
    const id = String(row.id);
    const issueId = String(row.issue_id);

    return {
      id,
      issueId,
      authorId: String(row.author_id),
      author: {
        id: String(profile.id ?? row.author_id),
        displayName: String(profile.display_name ?? "Community Member"),
        avatarUrl: profile.avatar_url ? String(profile.avatar_url) : null,
        homeCity: String(profile.home_city ?? ""),
        role: (profile.role as UserRole) ?? "citizen",
      },
      caption: String(row.caption),
      category: row.category as CivicCategory,
      mediaUrl: String(row.media_url),
      mediaType: row.media_type as "image" | "video",
      mediaMime: String(row.media_mime),
      mediaSize: Number(row.media_size ?? 0),
      sha256Hash: row.sha256_hash ? String(row.sha256_hash) : null,
      perceptualHash: row.perceptual_hash ? String(row.perceptual_hash) : null,
      colorHistogram: (row.color_histogram as number[] | null) ?? null,
      aiAnalysis: (row.ai_analysis as AIAnalysisResult | null) ?? null,
      textEmbedding: (row.text_embedding as number[] | null) ?? null,
      approximateArea: String(row.approximate_area),
      city: String(row.city ?? ""),
      lat: coords.lat,
      lng: coords.lng,
      shareExactLocation: Boolean(row.share_exact_location),
      locationSource: (row.location_source as LocationSource) || "manual_text",
      locationAccuracyMeters:
        typeof row.location_accuracy_meters === "number" ? row.location_accuracy_meters : null,
      formattedAddress: row.formatted_address ? String(row.formatted_address) : null,
      originalLat: origCoords.lat,
      originalLng: origCoords.lng,
      originalArea: row.original_area ? String(row.original_area) : String(row.approximate_area),
      matchType: (row.match_type as CivicReport["matchType"]) ?? "original",
      matchConfidence: Number(row.match_confidence ?? 1.0),
      matchSignals: (row.match_signals as CivicReport["matchSignals"]) ?? {},
      likeCount: Number(row.like_count ?? 0),
      commentCount: Number(row.comment_count ?? 0),
      isHidden: Boolean(row.is_hidden),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      issue: issueRow
        ? {
            id: issueId,
            title: String(issueRow.title),
            status: issueRow.status as IssueStatus,
            severity: issueRow.severity as CivicIssue["severity"],
            uniqueReporterCount: Number(issueRow.unique_reporter_count ?? 1),
            reportCount: Number(issueRow.report_count ?? 1),
            followerCount: Number(issueRow.follower_count ?? 0),
            priorityScore: Number(issueRow.priority_score ?? 50),
          }
        : undefined,
      viewerHasLiked: viewerState ? viewerState.liked.has(id) : false,
      viewerHasBookmarked: viewerState ? viewerState.bookmarked.has(id) : false,
      viewerIsFollowingIssue: viewerState ? viewerState.followingIssues.has(issueId) : false,
    };
  }

  private async getViewerState(viewerId?: string | null) {
    const liked = new Set<string>();
    const bookmarked = new Set<string>();
    const followingIssues = new Set<string>();
    if (!viewerId) return { liked, bookmarked, followingIssues };

    const [lRes, bRes, fRes] = await Promise.all([
      this.admin.from("report_likes").select("report_id").eq("user_id", viewerId),
      this.admin.from("report_bookmarks").select("report_id").eq("user_id", viewerId),
      this.admin.from("issue_followers").select("issue_id").eq("user_id", viewerId),
    ]);
    for (const r of lRes.data ?? []) liked.add(String(r.report_id));
    for (const r of bRes.data ?? []) bookmarked.add(String(r.report_id));
    for (const r of fRes.data ?? []) followingIssues.add(String(r.issue_id));
    return { liked, bookmarked, followingIssues };
  }

  async getProfileById(id: string): Promise<UserProfile | null> {
    const { data } = await this.admin.from("profiles").select("*").eq("id", id).maybeSingle();
    return data ? this.mapProfile(data) : null;
  }

  async getProfileByPhone(phone: string): Promise<UserProfile | null> {
    const { data } = await this.admin.from("profiles").select("*").eq("phone", phone).maybeSingle();
    return data ? this.mapProfile(data) : null;
  }

  async getProfileByEmail(email: string): Promise<UserProfile | null> {
    const { data } = await this.admin.from("profiles").select("*").ilike("email", email).maybeSingle();
    return data ? this.mapProfile(data) : null;
  }

  async upsertProfile(input: {
    id?: string;
    phone?: string | null;
    email?: string | null;
    displayName: string;
    homeCity?: string;
    preferredArea?: string;
    preferredLat?: number | null;
    preferredLng?: number | null;
    role?: UserRole;
  }): Promise<UserProfile> {
    if (!input.id) {
      throw new Error("Supabase user ID is required to create or update a profile.");
    }
    const existing = await this.getProfileById(input.id);
    if (existing) {
      const updatePayload: Record<string, unknown> = {
        display_name: input.displayName || existing.displayName,
        updated_at: new Date().toISOString(),
      };
      if (input.phone !== undefined) updatePayload.phone = input.phone ?? existing.phone;
      if (input.email !== undefined) updatePayload.email = input.email ?? existing.email;
      if (input.homeCity !== undefined && input.homeCity !== "") {
        updatePayload.home_city = input.homeCity;
      }
      if (input.preferredArea !== undefined && input.preferredArea !== "") {
        updatePayload.preferred_area = input.preferredArea;
      }
      if (input.preferredLat !== undefined) updatePayload.preferred_lat = input.preferredLat;
      if (input.preferredLng !== undefined) updatePayload.preferred_lng = input.preferredLng;
      // Only overwrite role if caller explicitly passed one (preserve moderator/admin roles across logins)
      if (input.role !== undefined) updatePayload.role = input.role;

      const { data, error } = await this.admin
        .from("profiles")
        .update(updatePayload)
        .eq("id", input.id)
        .select()
        .single();
      if (error || !data) throw new Error(error?.message ?? "Failed to update profile");
      return this.mapProfile(data);
    }

    const { data, error } = await this.admin
      .from("profiles")
      .insert({
        id: input.id,
        phone: input.phone ?? null,
        email: input.email ?? null,
        display_name: input.displayName,
        home_city: input.homeCity ?? "",
        preferred_area: input.preferredArea ?? "",
        preferred_lat: input.preferredLat ?? null,
        preferred_lng: input.preferredLng ?? null,
        role: input.role ?? "citizen",
        updated_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error || !data) throw new Error(error?.message ?? "Failed to save profile");
    return this.mapProfile(data);
  }

  async updateProfile(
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
  ): Promise<UserProfile | null> {
    const updatePayload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.displayName !== undefined) updatePayload.display_name = patch.displayName;
    if (patch.homeCity !== undefined) updatePayload.home_city = patch.homeCity;
    if (patch.preferredArea !== undefined) updatePayload.preferred_area = patch.preferredArea;
    if (patch.preferredLat !== undefined) updatePayload.preferred_lat = patch.preferredLat;
    if (patch.preferredLng !== undefined) updatePayload.preferred_lng = patch.preferredLng;
    if (patch.shareLocationPublicly !== undefined) {
      updatePayload.share_location_publicly = patch.shareLocationPublicly;
    }
    if (patch.avatarUrl !== undefined) updatePayload.avatar_url = patch.avatarUrl;

    const { data } = await this.admin
      .from("profiles")
      .update(updatePayload)
      .eq("id", userId)
      .select()
      .maybeSingle();
    return data ? this.mapProfile(data) : null;
  }

  async setUserRoleOrSuspension(
    userId: string,
    patch: { role?: UserRole; isSuspended?: boolean }
  ): Promise<UserProfile | null> {
    const { data } = await this.admin
      .from("profiles")
      .update({
        ...(patch.role ? { role: patch.role } : {}),
        ...(patch.isSuspended !== undefined ? { is_suspended: patch.isSuspended } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", userId)
      .select()
      .maybeSingle();
    return data ? this.mapProfile(data) : null;
  }

  async listProfiles(): Promise<UserProfile[]> {
    const { data } = await this.admin
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false });
    return (data ?? []).map((r) => this.mapProfile(r));
  }

  async saveOtpChallenge(): Promise<void> {
    // Handled natively by Supabase Auth phone OTP in production
  }

  async verifyOtpChallenge(): Promise<boolean> {
    // Handled natively by Supabase Auth phone OTP in production
    return false;
  }

  async listReports(query: FeedQuery): Promise<CivicReport[]> {
    const [viewerState, blockedIds] = await Promise.all([
      this.getViewerState(query.viewerId),
      query.viewerId ? this.listBlockedUserIds(query.viewerId) : Promise.resolve([]),
    ]);
    const blockedSet = new Set(blockedIds);

    let reportQuery = this.admin
      .from("reports")
      .select(
        "*, profiles(id, display_name, avatar_url, home_city, role), civic_issues(id, title, status, severity, unique_reporter_count, report_count, follower_count, priority_score)"
      )
      .order("created_at", { ascending: false })
      .limit(200);
    if (!query.includeHidden) {
      reportQuery = reportQuery.eq("is_hidden", false);
    }
    if (query.authorId) {
      reportQuery = reportQuery.eq("author_id", query.authorId);
    }
    const { data } = await reportQuery;

    let items = (data ?? [])
      .filter((r) => !blockedSet.has(String(r.author_id)))
      .map((r) => ({
        report: this.mapReport(r, viewerState),
        rawLat: typeof r.lat === "number" ? r.lat : null,
        rawLng: typeof r.lng === "number" ? r.lng : null,
      }));

    if (query.category && query.category !== "all") {
      items = items.filter((i) => i.report.category === query.category);
    }
    if (query.status && query.status !== "all") {
      items = items.filter((i) => i.report.issue?.status === query.status);
    }
    if (query.tab === "resolved") {
      items = items.filter((i) => i.report.issue?.status === "resolved");
    }
    if (query.area?.trim()) {
      const a = query.area.toLowerCase().trim();
      items = items.filter(
        (i) => i.report.approximateArea.toLowerCase().includes(a) || i.report.city.toLowerCase().includes(a)
      );
    }
    if (query.dateFrom) {
      const ms = new Date(query.dateFrom).getTime();
      if (Number.isFinite(ms)) {
        items = items.filter((i) => new Date(i.report.createdAt).getTime() >= ms);
      }
    }
    if (query.search?.trim()) {
      const q = query.search.toLowerCase().trim();
      items = items.filter(
        (i) =>
          i.report.caption.toLowerCase().includes(q) ||
          i.report.approximateArea.toLowerCase().includes(q) ||
          (i.report.issue?.title.toLowerCase().includes(q) ?? false)
      );
    }
    if (query.lat !== undefined && query.lat !== null && query.lng !== undefined && query.lng !== null) {
      items = items.map((item) => {
        const rawDist = haversineDistanceKm(query.lat!, query.lng!, item.rawLat, item.rawLng);
        const distanceKm = rawDist !== null ? Number(rawDist.toFixed(1)) : null;
        return {
          ...item,
          report: {
            ...item.report,
            distanceKm,
            approximateDistance: formatApproximateDistance(distanceKm),
          },
        };
      });
      if (query.maxDistanceKm !== undefined && query.maxDistanceKm !== null && query.maxDistanceKm > 0) {
        items = items.filter(
          (i) =>
            i.report.distanceKm !== null &&
            i.report.distanceKm !== undefined &&
            i.report.distanceKm <= query.maxDistanceKm!
        );
      }
    }
    if (query.tab === "trending") {
      items.sort(
        (a, b) =>
          (b.report.issue?.uniqueReporterCount ?? 1) * 10 +
          b.report.likeCount * 2 -
          ((a.report.issue?.uniqueReporterCount ?? 1) * 10 + a.report.likeCount * 2)
      );
    } else if (query.tab === "nearby" && query.lat != null && query.lng != null) {
      items.sort((a, b) => {
        const dA = haversineDistanceKm(query.lat!, query.lng!, a.rawLat, a.rawLng) ?? 99999;
        const dB = haversineDistanceKm(query.lat!, query.lng!, b.rawLat, b.rawLng) ?? 99999;
        return dA - dB;
      });
    }

    return items.slice(0, query.limit ?? 60).map((i) => i.report);
  }

  async getReportById(id: string, viewerId?: string | null): Promise<CivicReport | null> {
    const viewerState = await this.getViewerState(viewerId);
    const { data } = await this.admin
      .from("reports")
      .select(
        "*, profiles(id, display_name, avatar_url, home_city, role), civic_issues(id, title, status, severity, unique_reporter_count, report_count, follower_count, priority_score)"
      )
      .eq("id", id)
      .maybeSingle();

    return data ? this.mapReport(data, viewerState) : null;
  }

  async findMatchesForCandidate(input: {
    sha256Hash: string | null;
    perceptualHash: string | null;
    colorHistogram: number[] | null;
    category: CivicCategory;
    caption: string;
    textEmbedding: number[] | null;
    approximateArea: string;
    lat: number | null;
    lng: number | null;
  }): Promise<DuplicateCandidate[]> {
    const [{ data: repRows }, { data: issueRows }] = await Promise.all([
      this.admin
        .from("reports")
        .select("*, profiles(id, display_name, avatar_url, home_city, role)")
        .eq("is_hidden", false)
        .order("created_at", { ascending: false })
        .limit(300),
      this.admin.from("civic_issues").select("*"),
    ]);

    const issuesMap = new Map<string, CivicIssue>();
    for (const r of issueRows ?? []) issuesMap.set(String(r.id), this.mapIssue(r));

    const reportsForMatching: CivicReport[] = (repRows ?? []).map((r) => ({
      ...this.mapReport(r),
      lat: typeof r.lat === "number" ? r.lat : null,
      lng: typeof r.lng === "number" ? r.lng : null,
    }));

    return findDuplicateCandidates(input, reportsForMatching, issuesMap);
  }

  private async recomputeIssueStats(issueId: string): Promise<CivicIssue | null> {
    await this.admin.rpc("recompute_issue_counts", { target_issue_id: issueId });
    const { data: issueRow } = await this.admin
      .from("civic_issues")
      .select("*")
      .eq("id", issueId)
      .maybeSingle();
    if (!issueRow) return null;

    const { count: updateCount } = await this.admin
      .from("issue_updates")
      .select("id", { count: "exact", head: true })
      .eq("issue_id", issueId);

    const priority = computeIssuePriority({
      uniqueReporterCount: Number(issueRow.unique_reporter_count ?? 1),
      severity: issueRow.severity as CivicIssue["severity"],
      createdAt: String(issueRow.created_at),
      recentUpdateCount: updateCount ?? 0,
      status: issueRow.status as IssueStatus,
    });

    const aiSummary = buildAISystemSummary({
      category: issueRow.category as CivicCategory,
      approximateArea: String(issueRow.approximate_area),
      uniqueReporterCount: Number(issueRow.unique_reporter_count ?? 1),
      reportCount: Number(issueRow.report_count ?? 1),
      status: issueRow.status as IssueStatus,
      severity: issueRow.severity as CivicIssue["severity"],
    });

    const { data: updated } = await this.admin
      .from("civic_issues")
      .update({
        priority_score: priority.score,
        priority_factors: priority.factors,
        ai_summary: aiSummary,
        updated_at: new Date().toISOString(),
      })
      .eq("id", issueId)
      .select()
      .single();

    return updated ? this.mapIssue(updated) : null;
  }

  async createReport(input: CreateReportInput): Promise<CreateReportResult> {
    const now = new Date().toISOString();
    const suggestions = await this.findMatchesForCandidate({
      sha256Hash: input.sha256Hash,
      perceptualHash: input.perceptualHash,
      colorHistogram: input.colorHistogram,
      category: input.category,
      caption: input.caption,
      textEmbedding: input.textEmbedding,
      approximateArea: input.approximateArea,
      lat: input.lat,
      lng: input.lng,
    });

    let targetIssueId: string | null = null;
    let matchType: CivicReport["matchType"] = "original";
    let matchConfidence = 1.0;
    let matchSignals: CivicReport["matchSignals"] = {};
    let matchedExistingIssue = false;
    const top = suggestions[0];

    if (input.linkAction === "connect" && input.linkedIssueId) {
      targetIssueId = input.linkedIssueId;
      matchedExistingIssue = true;
      const found = suggestions.find((s) => s.issueId === input.linkedIssueId);
      matchType = found?.matchType ?? "related_issue";
      matchConfidence = found?.confidence ?? 0.8;
      matchSignals = found?.signals ?? {};
    } else if (input.linkAction !== "new_issue" && top && top.decision === "auto_connect") {
      targetIssueId = top.issueId;
      matchedExistingIssue = true;
      matchType = top.matchType;
      matchConfidence = top.confidence;
      matchSignals = top.signals;
    }

    if (!targetIssueId) {
      const severity = input.severity ?? input.aiAnalysis?.severity ?? "moderate";
      const issueTitle =
        input.title?.trim() ||
        input.aiAnalysis?.issueLabel ||
        `${input.category.replace(/_/g, " ")} near ${input.approximateArea}`;

      const { data: newIssue, error: issueErr } = await this.admin
        .from("civic_issues")
        .insert({
          title: issueTitle.slice(0, 160),
          summary: input.caption.slice(0, 400),
          category: input.category,
          status: "reported",
          severity,
          approximate_area: input.approximateArea,
          city: input.city,
          lat: input.lat,
          lng: input.lng,
          cover_media_url: input.mediaUrl,
          created_by: input.authorId,
          created_at: now,
          updated_at: now,
          last_activity_at: now,
        })
        .select()
        .single();

      if (issueErr || !newIssue) {
        throw new Error(issueErr?.message ?? "Failed to create shared civic issue");
      }
      targetIssueId = String(newIssue.id);
      await this.admin
        .from("issue_followers")
        .upsert({ issue_id: targetIssueId, user_id: input.authorId }, { onConflict: "issue_id,user_id" });
    }

    const { data: reportRow, error: repErr } = await this.admin
      .from("reports")
      .insert({
        issue_id: targetIssueId,
        author_id: input.authorId,
        caption: input.caption,
        category: input.category,
        media_url: input.mediaUrl,
        media_type: input.mediaType,
        media_mime: input.mediaMime,
        media_size: input.mediaSize,
        sha256_hash: input.sha256Hash,
        perceptual_hash: input.perceptualHash,
        color_histogram: input.colorHistogram,
        ai_analysis: input.aiAnalysis,
        text_embedding: input.textEmbedding,
        approximate_area: input.approximateArea,
        city: input.city,
        lat: input.lat,
        lng: input.lng,
        share_exact_location: input.shareExactLocation,
        location_source: input.locationSource ?? "manual_text",
        location_accuracy_meters: input.locationAccuracyMeters ?? null,
        formatted_address: input.formattedAddress ?? null,
        original_lat: input.lat,
        original_lng: input.lng,
        original_area: input.approximateArea,
        match_type: matchType,
        match_confidence: matchConfidence,
        match_signals: matchSignals,
      })
      .select()
      .single();

    if (repErr || !reportRow) {
      throw new Error(repErr?.message ?? "Failed to create report");
    }

    await this.recordAuditLog({
      issueId: targetIssueId,
      actorId: input.authorId,
      action: matchedExistingIssue ? "report_linked" : "report_submitted",
      newValue: "reported",
      note: matchedExistingIssue
        ? `Linked report ${String(reportRow.id).slice(0, 8)} (${matchType.replace(/_/g, " ")}) near ${input.approximateArea}`
        : `Citizen submitted report ${String(reportRow.id).slice(0, 8)} (${input.category.replace(/_/g, " ")})`,
    });

    if (matchedExistingIssue) {
      await this.admin
        .from("civic_issues")
        .update({ last_activity_at: now })
        .eq("id", targetIssueId);
      await this.admin
        .from("issue_followers")
        .upsert({ issue_id: targetIssueId, user_id: input.authorId }, { onConflict: "issue_id,user_id" });
      await this.admin.from("issue_updates").insert({
        issue_id: targetIssueId,
        author_id: input.authorId,
        update_type: "duplicate_link",
        content: `Connected new community report (${matchType.replace(/_/g, " ")}, ${Math.round(
          matchConfidence * 100
        )}% match): ${input.caption.slice(0, 140)}`,
        media_url: input.mediaUrl,
        media_type: input.mediaType,
      });

      const { data: followers } = await this.admin
        .from("issue_followers")
        .select("user_id")
        .eq("issue_id", targetIssueId);

      const notifRows = (followers ?? [])
        .filter((f) => String(f.user_id) !== input.authorId)
        .map((f) => ({
          user_id: String(f.user_id),
          actor_id: input.authorId,
          type: "linked_report",
          title: "New report linked to a civic issue you follow",
          body: `Another community member reported the same issue near ${input.approximateArea}.`,
          link_url: `/issues/${targetIssueId}`,
        }));
      if (notifRows.length > 0) {
        await this.admin.from("notifications").insert(notifRows);
      }
    }

    const updatedIssue = (await this.recomputeIssueStats(targetIssueId))!;
    const createdReport = (await this.getReportById(String(reportRow.id), input.authorId))!;

    publishRealtimeEvent({
      type: "report:created",
      issueId: updatedIssue.id,
      reportId: createdReport.id,
      payload: { report: createdReport, issue: updatedIssue, matchedExistingIssue },
    });

    return {
      report: createdReport,
      issue: updatedIssue,
      matchedExistingIssue,
      matchType,
      matchConfidence,
      suggestions,
    };
  }

  async updateReport(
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
  ): Promise<CivicReport | null> {
    const { data: existing } = await this.admin
      .from("reports")
      .select("author_id, issue_id")
      .eq("id", reportId)
      .maybeSingle();
    if (!existing) return null;
    if (String(existing.author_id) !== actorId && !isModerator) throw new Error("Forbidden");

    await this.admin
      .from("reports")
      .update({
        ...(patch.caption !== undefined ? { caption: patch.caption } : {}),
        ...(patch.category !== undefined ? { category: patch.category } : {}),
        ...(patch.approximateArea !== undefined ? { approximate_area: patch.approximateArea } : {}),
        ...(patch.city !== undefined ? { city: patch.city } : {}),
        ...(patch.lat !== undefined ? { lat: patch.lat } : {}),
        ...(patch.lng !== undefined ? { lng: patch.lng } : {}),
        ...(patch.shareExactLocation !== undefined
          ? { share_exact_location: patch.shareExactLocation }
          : {}),
        ...(patch.isHidden !== undefined ? { is_hidden: patch.isHidden } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", reportId);

    await this.recomputeIssueStats(String(existing.issue_id));
    return this.getReportById(reportId, actorId);
  }

  async deleteReport(reportId: string, actorId: string, isModerator: boolean): Promise<boolean> {
    const { data: existing } = await this.admin
      .from("reports")
      .select("author_id, issue_id")
      .eq("id", reportId)
      .maybeSingle();
    if (!existing) return false;
    if (String(existing.author_id) !== actorId && !isModerator) throw new Error("Forbidden");

    await this.admin.from("reports").delete().eq("id", reportId);
    const { count } = await this.admin
      .from("reports")
      .select("id", { count: "exact", head: true })
      .eq("issue_id", String(existing.issue_id));
    if (!count) {
      await this.admin.from("civic_issues").delete().eq("id", String(existing.issue_id));
    } else {
      await this.recomputeIssueStats(String(existing.issue_id));
    }
    return true;
  }

  async listIssues(params?: {
    status?: IssueStatus | "all";
    category?: CivicCategory | "all";
    lat?: number | null;
    lng?: number | null;
    maxDistanceKm?: number | null;
    viewerId?: string | null;
  }): Promise<CivicIssue[]> {
    const viewerState = await this.getViewerState(params?.viewerId);
    let q = this.admin.from("civic_issues").select("*").order("last_activity_at", { ascending: false });
    if (params?.status && params.status !== "all") q = q.eq("status", params.status);
    if (params?.category && params.category !== "all") q = q.eq("category", params.category);
    const { data } = await q;
    let issues = (data ?? []).map((r) =>
      this.mapIssue(r, viewerState.followingIssues, params?.lat ?? null, params?.lng ?? null)
    );
    if (params?.lat != null && params?.lng != null) {
      if (params.maxDistanceKm != null && params.maxDistanceKm > 0) {
        issues = issues.filter(
          (i) => i.distanceKm !== null && i.distanceKm !== undefined && i.distanceKm <= params.maxDistanceKm!
        );
      }
      issues.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    }
    return issues;
  }

  private async recordAuditLog(params: {
    issueId: string;
    actorId: string | null;
    action: string;
    previousValue?: string | null;
    newValue?: string | null;
    note?: string;
  }): Promise<void> {
    const actor = params.actorId ? await this.getProfileById(params.actorId) : null;
    await this.admin.from("issue_audit_logs").insert({
      issue_id: params.issueId,
      actor_id: params.actorId,
      actor_name: actor?.displayName ?? "System",
      actor_role: actor?.role ?? "citizen",
      action: params.action,
      previous_value: params.previousValue ?? null,
      new_value: params.newValue ?? null,
      note: params.note ?? "",
    });
  }

  async getIssueDetail(
    issueId: string,
    viewerId?: string | null,
    options?: { includeInternal?: boolean; includeExactCoords?: boolean }
  ) {
    const includeInternal = Boolean(options?.includeInternal);
    const includeExactCoords = Boolean(options?.includeExactCoords);
    const viewerState = await this.getViewerState(viewerId);
    const { data: issueRow } = await this.admin
      .from("civic_issues")
      .select("*")
      .eq("id", issueId)
      .maybeSingle();
    if (!issueRow) return null;

    let reportQ = this.admin
      .from("reports")
      .select("*, profiles(id, display_name, avatar_url, home_city, role)")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: true });
    if (!includeInternal) reportQ = reportQ.eq("is_hidden", false);

    let updateQ = this.admin
      .from("issue_updates")
      .select("*, profiles(id, display_name, avatar_url, home_city, role)")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false });
    if (!includeInternal) updateQ = updateQ.eq("is_internal", false);

    let auditQ = this.admin
      .from("issue_audit_logs")
      .select("*")
      .eq("issue_id", issueId)
      .order("created_at", { ascending: false });
    if (!includeInternal) auditQ = auditQ.neq("action", "internal_note");

    const [{ data: reportRows }, { data: updateRows }, { data: auditRows }] = await Promise.all([
      reportQ,
      updateQ,
      auditQ,
    ]);

    const assigneeMap = new Map<string, string>();
    if (issueRow.assigned_to) {
      const p = await this.getProfileById(String(issueRow.assigned_to));
      if (p) assigneeMap.set(p.id, p.displayName);
    }

    return {
      issue: this.mapIssue(
        issueRow,
        viewerState.followingIssues,
        null,
        null,
        includeExactCoords,
        assigneeMap
      ),
      reports: (reportRows ?? []).map((r) => this.mapReport(r, viewerState, includeExactCoords)),
      updates: (updateRows ?? []).map((u) => {
        const p = (u.profiles as Record<string, unknown> | undefined) ?? {};
        return {
          id: String(u.id),
          issueId: String(u.issue_id),
          authorId: String(u.author_id),
          author: {
            id: String(p.id ?? u.author_id),
            displayName: String(p.display_name ?? "Member"),
            avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
            homeCity: String(p.home_city ?? ""),
            role: (p.role as UserRole) ?? "citizen",
          },
          updateType: u.update_type as IssueUpdateItem["updateType"],
          content: String(u.content),
          mediaUrl: u.media_url ? String(u.media_url) : null,
          mediaType: (u.media_type as "image" | "video" | null) ?? null,
          previousStatus: (u.previous_status as IssueStatus | null) ?? null,
          newStatus: (u.new_status as IssueStatus | null) ?? null,
          isInternal: Boolean(u.is_internal),
          createdAt: String(u.created_at),
        };
      }),
      auditLogs: (auditRows ?? []).map((a) => ({
        id: String(a.id),
        issueId: String(a.issue_id),
        actorId: a.actor_id ? String(a.actor_id) : null,
        actorName: String(a.actor_name ?? "System"),
        actorRole: (a.actor_role as UserRole) ?? "citizen",
        action: String(a.action),
        previousValue: a.previous_value ? String(a.previous_value) : null,
        newValue: a.new_value ? String(a.new_value) : null,
        note: String(a.note ?? ""),
        createdAt: String(a.created_at),
      })),
    };
  }

  async addIssueUpdate(input: {
    issueId: string;
    authorId: string;
    updateType: IssueUpdateItem["updateType"];
    content: string;
    mediaUrl?: string | null;
    mediaType?: "image" | "video" | null;
    newStatus?: IssueStatus | null;
    verifiedAuthorityNote?: string | null;
    isInternal?: boolean;
  }): Promise<IssueUpdateItem> {
    const { data: issueRow } = await this.admin
      .from("civic_issues")
      .select("status, title")
      .eq("id", input.issueId)
      .single();
    if (!issueRow) throw new Error("Issue not found");

    const prevStatus = issueRow.status as IssueStatus;
    const isInternal = Boolean(input.isInternal);
    const nextStatus = isInternal ? null : (input.newStatus ?? null);
    const now = new Date().toISOString();

    const { data: uRow, error } = await this.admin
      .from("issue_updates")
      .insert({
        issue_id: input.issueId,
        author_id: input.authorId,
        update_type: input.updateType,
        content: input.content,
        media_url: input.mediaUrl ?? null,
        media_type: input.mediaType ?? null,
        previous_status: nextStatus ? prevStatus : null,
        new_status: nextStatus,
        is_internal: isInternal,
      })
      .select("*, profiles(id, display_name, avatar_url, home_city, role)")
      .single();

    if (error || !uRow) throw new Error(error?.message ?? "Failed to post update");

    if (nextStatus && nextStatus !== prevStatus) {
      await this.admin
        .from("civic_issues")
        .update({
          status: nextStatus,
          ...(input.verifiedAuthorityNote !== undefined
            ? { verified_authority_note: input.verifiedAuthorityNote }
            : {}),
          ...(nextStatus === "resolved" || nextStatus === "verification_pending"
            ? { resolved_by: input.authorId, resolved_at: now }
            : {}),
          last_activity_at: now,
        })
        .eq("id", input.issueId);
    } else if (!isInternal) {
      await this.admin.from("civic_issues").update({ last_activity_at: now }).eq("id", input.issueId);
    }

    await this.recordAuditLog({
      issueId: input.issueId,
      actorId: input.authorId,
      action: isInternal
        ? "internal_note"
        : nextStatus
        ? "status_change"
        : input.updateType === "resolution_evidence"
        ? "resolution_evidence"
        : "public_update",
      previousValue: nextStatus ? prevStatus : null,
      newValue: nextStatus ?? null,
      note: input.content.slice(0, 200),
    });

    const updatedIssue = await this.recomputeIssueStats(input.issueId);
    if (!isInternal) {
      const { data: followers } = await this.admin
        .from("issue_followers")
        .select("user_id")
        .eq("issue_id", input.issueId);

      const notifs = (followers ?? [])
        .filter((f) => String(f.user_id) !== input.authorId)
        .map((f) => ({
          user_id: String(f.user_id),
          actor_id: input.authorId,
          type: nextStatus ? "status_change" : "community_update",
          title: nextStatus
            ? `Issue status changed to ${nextStatus.replace(/_/g, " ")}`
            : `New update on ${String(issueRow.title)}`,
          body: input.content.slice(0, 140),
          link_url: `/issues/${input.issueId}`,
        }));
      if (notifs.length > 0) await this.admin.from("notifications").insert(notifs);
    }

    const p = (uRow.profiles as Record<string, unknown> | undefined) ?? {};
    const item: IssueUpdateItem = {
      id: String(uRow.id),
      issueId: String(uRow.issue_id),
      authorId: String(uRow.author_id),
      author: {
        id: String(p.id ?? uRow.author_id),
        displayName: String(p.display_name ?? "Member"),
        avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
        homeCity: String(p.home_city ?? ""),
        role: (p.role as UserRole) ?? "citizen",
      },
      updateType: uRow.update_type as IssueUpdateItem["updateType"],
      content: String(uRow.content),
      mediaUrl: uRow.media_url ? String(uRow.media_url) : null,
      mediaType: (uRow.media_type as "image" | "video" | null) ?? null,
      previousStatus: (uRow.previous_status as IssueStatus | null) ?? null,
      newStatus: (uRow.new_status as IssueStatus | null) ?? null,
      isInternal: Boolean(uRow.is_internal),
      createdAt: String(uRow.created_at),
    };

    if (!isInternal) {
      publishRealtimeEvent({
        type: "update:created",
        issueId: input.issueId,
        payload: { update: item, issue: updatedIssue },
      });
    }

    return item;
  }

  async reassignReportIssue(reportId: string, newIssueId: string, moderatorId: string): Promise<void> {
    const { data: rep } = await this.admin
      .from("reports")
      .select("issue_id")
      .eq("id", reportId)
      .single();
    if (!rep) throw new Error("Report not found");

    await this.admin
      .from("reports")
      .update({ issue_id: newIssueId, updated_at: new Date().toISOString() })
      .eq("id", reportId);

    await this.admin.from("issue_updates").insert({
      issue_id: newIssueId,
      author_id: moderatorId,
      update_type: "moderator_note",
      content: `Moderator linked report ${reportId.slice(0, 8)} to this issue.`,
    });

    await this.recomputeIssueStats(String(rep.issue_id));
    await this.recomputeIssueStats(newIssueId);
  }

  async unlinkReportToNewIssue(
    reportId: string,
    actorId: string,
    isModerator: boolean
  ): Promise<{ issue: CivicIssue; report: CivicReport } | null> {
    const { data: rep } = await this.admin
      .from("reports")
      .select("*")
      .eq("id", reportId)
      .maybeSingle();
    if (!rep) return null;
    if (String(rep.author_id) !== actorId && !isModerator) {
      throw new Error("Forbidden");
    }

    const oldIssueId = String(rep.issue_id);
    const { count } = await this.admin
      .from("reports")
      .select("id", { count: "exact", head: true })
      .eq("issue_id", oldIssueId);
    if ((count ?? 0) <= 1) {
      throw new Error("This report is already in its own standalone civic issue.");
    }

    const now = new Date().toISOString();
    const aiAnalysis = (rep.ai_analysis as AIAnalysisResult | null) ?? null;
    const category = rep.category as CivicCategory;
    const area = String(rep.approximate_area);
    const issueTitle =
      aiAnalysis?.issueLabel || `${category.replace(/_/g, " ")} near ${area}`;

    const { data: newIssue, error: issueErr } = await this.admin
      .from("civic_issues")
      .insert({
        title: issueTitle.slice(0, 160),
        summary: String(rep.caption).slice(0, 400),
        category,
        status: "reported",
        severity: aiAnalysis?.severity ?? "moderate",
        approximate_area: area,
        city: String(rep.city ?? ""),
        lat: typeof rep.lat === "number" ? rep.lat : null,
        lng: typeof rep.lng === "number" ? rep.lng : null,
        cover_media_url: String(rep.media_url),
        created_by: String(rep.author_id),
        created_at: now,
        updated_at: now,
        last_activity_at: now,
      })
      .select()
      .single();

    if (issueErr || !newIssue) {
      throw new Error(issueErr?.message ?? "Failed to split into separate issue");
    }

    const newIssueId = String(newIssue.id);
    await this.admin
      .from("issue_followers")
      .upsert(
        { issue_id: newIssueId, user_id: String(rep.author_id) },
        { onConflict: "issue_id,user_id" }
      );

    await this.admin
      .from("reports")
      .update({
        issue_id: newIssueId,
        match_type: "original",
        match_confidence: 1.0,
        match_signals: {},
        updated_at: now,
      })
      .eq("id", reportId);

    await this.admin.from("issue_updates").insert({
      issue_id: oldIssueId,
      author_id: actorId,
      update_type: "community_update",
      content: `Report ${reportId.slice(0, 8)} was unlinked into its own separate civic issue after duplicate match review.`,
    });

    await this.recomputeIssueStats(oldIssueId);
    const createdIssue = (await this.recomputeIssueStats(newIssueId))!;
    const updatedReport = (await this.getReportById(reportId, actorId))!;

    publishRealtimeEvent({
      type: "issue:updated",
      issueId: oldIssueId,
      reportId,
      payload: { unlinkedToIssueId: newIssueId },
    });

    return { issue: createdIssue, report: updatedReport };
  }

  async updateIssueCategoryOrStatus(
    issueId: string,
    moderatorId: string,
    patch: {
      category?: CivicCategory;
      status?: IssueStatus;
      note?: string;
      verifiedAuthorityNote?: string | null;
    }
  ): Promise<CivicIssue | null> {
    await this.admin
      .from("civic_issues")
      .update({
        ...(patch.category ? { category: patch.category } : {}),
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.verifiedAuthorityNote !== undefined
          ? { verified_authority_note: patch.verifiedAuthorityNote }
          : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", issueId);

    if (patch.status || patch.note || patch.category) {
      await this.addIssueUpdate({
        issueId,
        authorId: moderatorId,
        updateType: patch.status ? "status_change" : "moderator_note",
        content: patch.note?.trim() || "Moderator updated issue details.",
        newStatus: patch.status ?? null,
        verifiedAuthorityNote: patch.verifiedAuthorityNote,
      });
    }
    return this.recomputeIssueStats(issueId);
  }

  async listDepartments(): Promise<CivicDepartment[]> {
    const { data } = await this.admin
      .from("departments")
      .select("*")
      .order("name", { ascending: true });
    return (data ?? []).map((d) => ({
      id: String(d.id),
      name: String(d.name),
      code: String(d.code),
      description: String(d.description ?? ""),
      isDemo: Boolean(d.is_demo),
      createdAt: String(d.created_at),
    }));
  }

  async upsertDepartment(input: {
    id?: string;
    name: string;
    code: string;
    description?: string;
    isDemo?: boolean;
  }): Promise<CivicDepartment> {
    const cleanCode = input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_");
    const payload = {
      ...(input.id ? { id: input.id } : {}),
      name: input.name.trim(),
      code: cleanCode,
      description: input.description?.trim() ?? "",
      is_demo: Boolean(input.isDemo),
    };
    const { data, error } = await this.admin
      .from("departments")
      .upsert(payload, { onConflict: "code" })
      .select()
      .single();
    if (error || !data) throw new Error(error?.message ?? "Failed to save department");
    return {
      id: String(data.id),
      name: String(data.name),
      code: String(data.code),
      description: String(data.description ?? ""),
      isDemo: Boolean(data.is_demo),
      createdAt: String(data.created_at),
    };
  }

  async listAuthorityIssues(filters?: {
    search?: string;
    category?: CivicCategory | "all";
    status?: IssueStatus | "all";
    priority?: PriorityLevel | "all";
    departmentId?: string | "all";
    area?: string;
    dateFrom?: string;
  }): Promise<CivicIssue[]> {
    const [{ data: issueRows }, { data: profileRows }] = await Promise.all([
      this.admin.from("civic_issues").select("*").order("last_activity_at", { ascending: false }),
      this.admin.from("profiles").select("id, display_name"),
    ]);
    const assigneeMap = new Map<string, string>();
    for (const p of profileRows ?? []) {
      assigneeMap.set(String(p.id), String(p.display_name));
    }
    const all = (issueRows ?? []).map((r) =>
      this.mapIssue(r, undefined, null, null, true, assigneeMap)
    );
    return filterAuthorityIssuesList(all, filters);
  }

  async getAuthorityOverview(): Promise<AuthorityOverviewSummary> {
    const [issues, { count }, departments, profiles, { data: auditRows }] = await Promise.all([
      this.listAuthorityIssues(),
      this.admin.from("reports").select("id", { count: "exact", head: true }),
      this.listDepartments(),
      this.listProfiles(),
      this.admin
        .from("issue_audit_logs")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(25),
    ]);
    const officers = profiles.filter(
      (p) => !p.isSuspended && (p.role === "authority" || p.role === "moderator" || p.role === "admin")
    );
    const recentAuditLogs: IssueAuditLogItem[] = (auditRows ?? []).map((a) => ({
      id: String(a.id),
      issueId: String(a.issue_id),
      actorId: a.actor_id ? String(a.actor_id) : null,
      actorName: String(a.actor_name ?? "System"),
      actorRole: (a.actor_role as UserRole) ?? "citizen",
      action: String(a.action),
      previousValue: a.previous_value ? String(a.previous_value) : null,
      newValue: a.new_value ? String(a.new_value) : null,
      note: String(a.note ?? ""),
      createdAt: String(a.created_at),
    }));
    return buildAuthorityOverviewSummary({
      issues,
      totalReports: count ?? 0,
      departments,
      officers,
      recentAuditLogs,
    });
  }

  async updateAuthorityIssueCase(
    issueId: string,
    actorId: string,
    patch: AuthorityCasePatch
  ): Promise<CivicIssue | null> {
    const { data: existing } = await this.admin
      .from("civic_issues")
      .select("*")
      .eq("id", issueId)
      .maybeSingle();
    if (!existing) return null;

    if (patch.status === "rejected" && !patch.rejectionReason?.trim()) {
      throw new Error("Rejection reason is required when rejecting an issue.");
    }
    if (patch.status === "duplicate" && !patch.duplicateOfIssueId) {
      throw new Error("Primary issue ID is required when marking an issue as duplicate.");
    }

    const now = new Date().toISOString();
    const prevStatus = existing.status as IssueStatus;
    const prevPriority = (existing.priority_level as PriorityLevel) ?? "medium";
    const prevDept = existing.department_name ? String(existing.department_name) : null;
    const prevAssigned = existing.assigned_to ? String(existing.assigned_to) : null;

    let resolvedDeptName = patch.departmentName !== undefined ? patch.departmentName : prevDept;
    if (patch.departmentId) {
      const { data: d } = await this.admin
        .from("departments")
        .select("name")
        .eq("id", patch.departmentId)
        .maybeSingle();
      if (d?.name) resolvedDeptName = String(d.name);
    } else if (patch.departmentId === null) {
      resolvedDeptName = null;
    }

    const nextStatus = patch.status ?? prevStatus;
    const nextPriority = patch.priorityLevel ?? prevPriority;
    const nextAssigned = patch.assignedTo !== undefined ? patch.assignedTo : prevAssigned;
    const isResolution = nextStatus === "resolved" || nextStatus === "verification_pending";

    await this.admin
      .from("civic_issues")
      .update({
        status: nextStatus,
        ...(patch.category ? { category: patch.category } : {}),
        priority_level: nextPriority,
        ...(patch.departmentId !== undefined ? { department_id: patch.departmentId } : {}),
        department_name: resolvedDeptName,
        ...(patch.assignedTo !== undefined ? { assigned_to: nextAssigned } : {}),
        ...(patch.expectedCompletionDate !== undefined
          ? { expected_completion_date: patch.expectedCompletionDate }
          : {}),
        ...(patch.rejectionReason !== undefined ? { rejection_reason: patch.rejectionReason } : {}),
        ...(patch.duplicateOfIssueId !== undefined
          ? { duplicate_of_issue_id: patch.duplicateOfIssueId }
          : {}),
        ...(patch.resolutionSummary !== undefined
          ? { resolution_summary: patch.resolutionSummary }
          : {}),
        ...(patch.verifiedAuthorityNote !== undefined
          ? { verified_authority_note: patch.verifiedAuthorityNote }
          : {}),
        ...(isResolution && !existing.resolved_by ? { resolved_by: actorId, resolved_at: now } : {}),
        last_activity_at: now,
        updated_at: now,
      })
      .eq("id", issueId);

    if (patch.priorityLevel && patch.priorityLevel !== prevPriority) {
      await this.recordAuditLog({
        issueId,
        actorId,
        action: "priority_change",
        previousValue: prevPriority,
        newValue: patch.priorityLevel,
        note: `Priority changed from ${prevPriority} to ${patch.priorityLevel}.`,
      });
    }
    if (patch.departmentId !== undefined || patch.departmentName !== undefined || patch.assignedTo !== undefined) {
      await this.recordAuditLog({
        issueId,
        actorId,
        action: "assignment_change",
        previousValue: prevDept ?? prevAssigned ?? "Unassigned",
        newValue: resolvedDeptName ?? nextAssigned ?? "Unassigned",
        note: `Assigned to ${resolvedDeptName ?? "Unassigned"}${nextAssigned ? ` (officer ${nextAssigned.slice(0, 8)})` : ""}.`,
      });
    }
    if (patch.status && patch.status !== prevStatus) {
      const statusMsg =
        patch.publicUpdate?.trim() ||
        patch.resolutionSummary?.trim() ||
        patch.rejectionReason?.trim() ||
        `Official case status updated from ${prevStatus.replace(/_/g, " ")} to ${patch.status.replace(/_/g, " ")}.`;
      await this.admin.from("issue_updates").insert({
        issue_id: issueId,
        author_id: actorId,
        update_type: "status_change",
        content: statusMsg,
        previous_status: prevStatus,
        new_status: patch.status,
        is_internal: false,
      });
      await this.recordAuditLog({
        issueId,
        actorId,
        action: "status_change",
        previousValue: prevStatus,
        newValue: patch.status,
        note: statusMsg,
      });

      const { data: followers } = await this.admin
        .from("issue_followers")
        .select("user_id")
        .eq("issue_id", issueId);
      const notifRows = (followers ?? []).map((f) => ({
        user_id: String(f.user_id),
        actor_id: actorId,
        type: "status_change",
        title: `Issue status changed to ${patch.status!.replace(/_/g, " ")}`,
        body: statusMsg.slice(0, 140),
        link_url: `/issues/${issueId}`,
      }));
      if (notifRows.length > 0) await this.admin.from("notifications").insert(notifRows);
    } else if (patch.publicUpdate?.trim()) {
      await this.addIssueUpdate({
        issueId,
        authorId: actorId,
        updateType: "community_update",
        content: patch.publicUpdate.trim(),
        verifiedAuthorityNote: patch.verifiedAuthorityNote ?? null,
        isInternal: false,
      });
    }

    if (patch.internalNote?.trim()) {
      await this.addIssueUpdate({
        issueId,
        authorId: actorId,
        updateType: "moderator_note",
        content: patch.internalNote.trim(),
        isInternal: true,
      });
    }

    const updated = (await this.recomputeIssueStats(issueId))!;
    publishRealtimeEvent({
      type: "issue:updated",
      issueId,
      payload: { issue: updated },
    });
    return updated;
  }

  async verifyIssueResolution(
    issueId: string,
    actorId: string,
    action: "confirm_fixed" | "reopen",
    reason?: string
  ): Promise<CivicIssue | null> {
    const { data: existing } = await this.admin
      .from("civic_issues")
      .select("status")
      .eq("id", issueId)
      .maybeSingle();
    if (!existing) return null;

    const prevStatus = existing.status as IssueStatus;
    if (prevStatus !== "verification_pending" && prevStatus !== "resolved") {
      throw new Error("Resolution verification is only available for resolved or pending-verification issues.");
    }

    const nextStatus: IssueStatus = action === "confirm_fixed" ? "resolved" : "reopened";
    const now = new Date().toISOString();
    const msg =
      action === "confirm_fixed"
        ? reason?.trim() || "Reporting citizen confirmed this issue is resolved."
        : reason?.trim() || "Citizen reported that the issue still persists and reopened the case.";

    await this.admin
      .from("civic_issues")
      .update({ status: nextStatus, last_activity_at: now, updated_at: now })
      .eq("id", issueId);

    await this.admin.from("issue_updates").insert({
      issue_id: issueId,
      author_id: actorId,
      update_type: "status_change",
      content: msg,
      previous_status: prevStatus,
      new_status: nextStatus,
      is_internal: false,
    });

    await this.recordAuditLog({
      issueId,
      actorId,
      action: action === "confirm_fixed" ? "citizen_confirmed_fix" : "citizen_reopened",
      previousValue: prevStatus,
      newValue: nextStatus,
      note: msg,
    });

    const updated = (await this.recomputeIssueStats(issueId))!;
    publishRealtimeEvent({
      type: "issue:updated",
      issueId,
      payload: { issue: updated },
    });
    return updated;
  }

  async toggleReportLike(reportId: string, userId: string): Promise<{ liked: boolean; likeCount: number }> {
    const { data: existing } = await this.admin
      .from("report_likes")
      .select("report_id")
      .eq("report_id", reportId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existing) {
      await this.admin
        .from("report_likes")
        .delete()
        .eq("report_id", reportId)
        .eq("user_id", userId);
    } else {
      await this.admin.from("report_likes").insert({ report_id: reportId, user_id: userId });
    }

    const { count } = await this.admin
      .from("report_likes")
      .select("report_id", { count: "exact", head: true })
      .eq("report_id", reportId);
    const likeCount = count ?? 0;
    await this.admin.from("reports").update({ like_count: likeCount }).eq("id", reportId);
    publishRealtimeEvent({
      type: "like:updated",
      reportId,
      payload: { reportId, likeCount },
    });
    return { liked: !existing, likeCount };
  }

  async toggleReportBookmark(reportId: string, userId: string): Promise<{ bookmarked: boolean }> {
    const { data: existing } = await this.admin
      .from("report_bookmarks")
      .select("report_id")
      .eq("report_id", reportId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existing) {
      await this.admin
        .from("report_bookmarks")
        .delete()
        .eq("report_id", reportId)
        .eq("user_id", userId);
      return { bookmarked: false };
    }
    await this.admin.from("report_bookmarks").insert({ report_id: reportId, user_id: userId });
    return { bookmarked: true };
  }

  async listBookmarkedReports(userId: string): Promise<CivicReport[]> {
    const viewerState = await this.getViewerState(userId);
    const ids = Array.from(viewerState.bookmarked);
    if (ids.length === 0) return [];
    const { data } = await this.admin
      .from("reports")
      .select(
        "*, profiles(id, display_name, avatar_url, home_city, role), civic_issues(id, title, status, severity, unique_reporter_count, report_count, follower_count, priority_score)"
      )
      .in("id", ids)
      .eq("is_hidden", false);
    return (data ?? []).map((r) => this.mapReport(r, viewerState));
  }

  async toggleIssueFollow(issueId: string, userId: string): Promise<{ following: boolean; followerCount: number }> {
    const { data: existing } = await this.admin
      .from("issue_followers")
      .select("issue_id")
      .eq("issue_id", issueId)
      .eq("user_id", userId)
      .maybeSingle();

    if (existing) {
      await this.admin
        .from("issue_followers")
        .delete()
        .eq("issue_id", issueId)
        .eq("user_id", userId);
    } else {
      await this.admin.from("issue_followers").insert({ issue_id: issueId, user_id: userId });
    }
    const updated = await this.recomputeIssueStats(issueId);
    return { following: !existing, followerCount: updated?.followerCount ?? 0 };
  }

  async listComments(reportId: string, viewerId?: string | null): Promise<ReportComment[]> {
    const blocked = viewerId ? new Set(await this.listBlockedUserIds(viewerId)) : new Set<string>();
    const { data } = await this.admin
      .from("comments")
      .select("*, profiles(id, display_name, avatar_url, home_city, role)")
      .eq("report_id", reportId)
      .eq("is_hidden", false)
      .order("created_at", { ascending: true });

    return (data ?? [])
      .filter((r) => !blocked.has(String(r.author_id)))
      .map((r) => {
        const p = (r.profiles as Record<string, unknown> | undefined) ?? {};
        return {
          id: String(r.id),
          reportId: String(r.report_id),
          issueId: String(r.issue_id),
          authorId: String(r.author_id),
          author: {
            id: String(p.id ?? r.author_id),
            displayName: String(p.display_name ?? "Member"),
            avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
            homeCity: String(p.home_city ?? ""),
            role: (p.role as UserRole) ?? "citizen",
          },
          parentId: r.parent_id ? String(r.parent_id) : null,
          content: String(r.content),
          isHidden: Boolean(r.is_hidden),
          createdAt: String(r.created_at),
          updatedAt: String(r.updated_at),
        };
      });
  }

  async addComment(input: {
    reportId: string;
    authorId: string;
    content: string;
    parentId?: string | null;
  }): Promise<ReportComment> {
    const { data: rep } = await this.admin
      .from("reports")
      .select("issue_id, author_id")
      .eq("id", input.reportId)
      .single();
    if (!rep) throw new Error("Report not found");

    const { data: cRow, error } = await this.admin
      .from("comments")
      .insert({
        report_id: input.reportId,
        issue_id: String(rep.issue_id),
        author_id: input.authorId,
        parent_id: input.parentId ?? null,
        content: input.content,
      })
      .select("*, profiles(id, display_name, avatar_url, home_city, role)")
      .single();

    if (error || !cRow) throw new Error(error?.message ?? "Failed to post comment");

    const { count } = await this.admin
      .from("comments")
      .select("id", { count: "exact", head: true })
      .eq("report_id", input.reportId)
      .eq("is_hidden", false);
    await this.admin.from("reports").update({ comment_count: count ?? 0 }).eq("id", input.reportId);

    const p = (cRow.profiles as Record<string, unknown> | undefined) ?? {};
    const displayName = String(p.display_name ?? "Member");
    if (String(rep.author_id) !== input.authorId) {
      await this.admin.from("notifications").insert({
        user_id: String(rep.author_id),
        actor_id: input.authorId,
        type: "comment",
        title: `${displayName} commented on your report`,
        body: input.content.slice(0, 140),
        link_url: `/issues/${String(rep.issue_id)}`,
      });
    }

    if (input.parentId) {
      const { data: parentRow } = await this.admin
        .from("comments")
        .select("author_id")
        .eq("id", input.parentId)
        .maybeSingle();
      if (
        parentRow &&
        String(parentRow.author_id) !== input.authorId &&
        String(parentRow.author_id) !== String(rep.author_id)
      ) {
        await this.admin.from("notifications").insert({
          user_id: String(parentRow.author_id),
          actor_id: input.authorId,
          type: "reply",
          title: `${displayName} replied to your comment`,
          body: input.content.slice(0, 140),
          link_url: `/issues/${String(rep.issue_id)}`,
        });
      }
    }

    const comment: ReportComment = {
      id: String(cRow.id),
      reportId: String(cRow.report_id),
      issueId: String(cRow.issue_id),
      authorId: String(cRow.author_id),
      author: {
        id: String(p.id ?? cRow.author_id),
        displayName,
        avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
        homeCity: String(p.home_city ?? ""),
        role: (p.role as UserRole) ?? "citizen",
      },
      parentId: cRow.parent_id ? String(cRow.parent_id) : null,
      content: String(cRow.content),
      isHidden: false,
      createdAt: String(cRow.created_at),
      updatedAt: String(cRow.updated_at),
    };

    publishRealtimeEvent({
      type: "comment:created",
      issueId: String(rep.issue_id),
      reportId: input.reportId,
      payload: { comment, commentCount: count ?? 0 },
    });

    return comment;
  }

  async listNotifications(userId: string): Promise<AppNotification[]> {
    const { data } = await this.admin
      .from("notifications")
      .select("*, profiles!notifications_actor_id_fkey(display_name)")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50);

    return (data ?? []).map((n) => {
      const actor = n.profiles as { display_name?: string } | null;
      return {
        id: String(n.id),
        userId: String(n.user_id),
        actorId: n.actor_id ? String(n.actor_id) : null,
        actorName: actor?.display_name ?? null,
        type: n.type as AppNotification["type"],
        title: String(n.title),
        body: String(n.body),
        linkUrl: String(n.link_url),
        isRead: Boolean(n.is_read),
        createdAt: String(n.created_at),
      };
    });
  }

  async markNotificationsRead(userId: string, notificationIds?: string[]): Promise<void> {
    let q = this.admin.from("notifications").update({ is_read: true }).eq("user_id", userId);
    if (notificationIds && notificationIds.length > 0) q = q.in("id", notificationIds);
    await q;
  }

  async createFlag(input: {
    reporterId: string;
    targetType: ModerationFlag["targetType"];
    targetId: string;
    reason: string;
    details?: string;
  }): Promise<ModerationFlag> {
    const { data, error } = await this.admin
      .from("moderation_flags")
      .insert({
        reporter_id: input.reporterId,
        target_type: input.targetType,
        target_id: input.targetId,
        reason: input.reason,
        details: input.details ?? "",
      })
      .select("*, profiles!moderation_flags_reporter_id_fkey(display_name)")
      .single();

    if (error || !data) throw new Error(error?.message ?? "Failed to create flag");
    const p = data.profiles as { display_name?: string } | null;
    return {
      id: String(data.id),
      reporterId: String(data.reporter_id),
      reporterName: p?.display_name ?? "Citizen",
      targetType: data.target_type as ModerationFlag["targetType"],
      targetId: String(data.target_id),
      reason: String(data.reason),
      details: String(data.details ?? ""),
      status: data.status as ModerationFlag["status"],
      reviewedBy: null,
      resolutionNote: null,
      createdAt: String(data.created_at),
      resolvedAt: null,
    };
  }

  async listFlags(): Promise<ModerationFlag[]> {
    const { data } = await this.admin
      .from("moderation_flags")
      .select("*, profiles!moderation_flags_reporter_id_fkey(display_name)")
      .order("created_at", { ascending: false });

    return (data ?? []).map((f) => {
      const p = f.profiles as { display_name?: string } | null;
      return {
        id: String(f.id),
        reporterId: String(f.reporter_id),
        reporterName: p?.display_name ?? "Citizen",
        targetType: f.target_type as ModerationFlag["targetType"],
        targetId: String(f.target_id),
        reason: String(f.reason),
        details: String(f.details ?? ""),
        status: f.status as ModerationFlag["status"],
        reviewedBy: f.reviewed_by ? String(f.reviewed_by) : null,
        resolutionNote: f.resolution_note ? String(f.resolution_note) : null,
        createdAt: String(f.created_at),
        resolvedAt: f.resolved_at ? String(f.resolved_at) : null,
      };
    });
  }

  async resolveFlag(
    flagId: string,
    moderatorId: string,
    status: "reviewed" | "resolved" | "dismissed",
    resolutionNote: string
  ): Promise<ModerationFlag | null> {
    const { data } = await this.admin
      .from("moderation_flags")
      .update({
        status,
        reviewed_by: moderatorId,
        resolution_note: resolutionNote,
        resolved_at: new Date().toISOString(),
      })
      .eq("id", flagId)
      .select("*, profiles!moderation_flags_reporter_id_fkey(display_name)")
      .maybeSingle();

    if (!data) return null;
    const p = data.profiles as { display_name?: string } | null;
    return {
      id: String(data.id),
      reporterId: String(data.reporter_id),
      reporterName: p?.display_name ?? "Citizen",
      targetType: data.target_type as ModerationFlag["targetType"],
      targetId: String(data.target_id),
      reason: String(data.reason),
      details: String(data.details ?? ""),
      status: data.status as ModerationFlag["status"],
      reviewedBy: data.reviewed_by ? String(data.reviewed_by) : null,
      resolutionNote: data.resolution_note ? String(data.resolution_note) : null,
      createdAt: String(data.created_at),
      resolvedAt: data.resolved_at ? String(data.resolved_at) : null,
    };
  }

  async toggleUserBlock(
    blockerId: string,
    blockedId: string,
    mode: "mute" | "block"
  ): Promise<{ active: boolean }> {
    const { data: existing } = await this.admin
      .from("user_blocks")
      .select("blocked_id")
      .eq("blocker_id", blockerId)
      .eq("blocked_id", blockedId)
      .maybeSingle();

    if (existing) {
      await this.admin
        .from("user_blocks")
        .delete()
        .eq("blocker_id", blockerId)
        .eq("blocked_id", blockedId);
      return { active: false };
    }
    await this.admin
      .from("user_blocks")
      .insert({ blocker_id: blockerId, blocked_id: blockedId, mode });
    return { active: true };
  }

  async listBlockedUserIds(blockerId: string): Promise<string[]> {
    const { data } = await this.admin
      .from("user_blocks")
      .select("blocked_id")
      .eq("blocker_id", blockerId);
    return (data ?? []).map((r) => String(r.blocked_id));
  }

  async listRecentUpdates(
    limit = 30
  ): Promise<Array<IssueUpdateItem & { issueTitle: string; issueStatus: IssueStatus }>> {
    const { data } = await this.admin
      .from("issue_updates")
      .select(
        "*, profiles(id, display_name, avatar_url, home_city, role), civic_issues(title, status)"
      )
      .eq("is_internal", false)
      .order("created_at", { ascending: false })
      .limit(limit);

    return (data ?? []).map((u) => {
      const p = (u.profiles as Record<string, unknown> | undefined) ?? {};
      const i = (u.civic_issues as Record<string, unknown> | undefined) ?? {};
      return {
        id: String(u.id),
        issueId: String(u.issue_id),
        issueTitle: String(i.title ?? "Civic Issue"),
        issueStatus: (i.status as IssueStatus) ?? "reported",
        authorId: String(u.author_id),
        author: {
          id: String(p.id ?? u.author_id),
          displayName: String(p.display_name ?? "Member"),
          avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
          homeCity: String(p.home_city ?? ""),
          role: (p.role as UserRole) ?? "citizen",
        },
        updateType: u.update_type as IssueUpdateItem["updateType"],
        content: String(u.content),
        mediaUrl: u.media_url ? String(u.media_url) : null,
        mediaType: (u.media_type as "image" | "video" | null) ?? null,
        previousStatus: (u.previous_status as IssueStatus | null) ?? null,
        newStatus: (u.new_status as IssueStatus | null) ?? null,
        isInternal: Boolean(u.is_internal),
        createdAt: String(u.created_at),
      };
    });
  }

  async getAnalytics(): Promise<AnalyticsSummary> {
    const [{ data: repRows }, { data: issueRows }] = await Promise.all([
      this.admin.from("reports").select("category, approximate_area, created_at").eq("is_hidden", false),
      this.admin
        .from("civic_issues")
        .select("*")
        .order("unique_reporter_count", { ascending: false }),
    ]);

    const issues = (issueRows ?? []).map((r) => this.mapIssue(r));
    const reports = repRows ?? [];

    const categoryMap = new Map<CivicCategory, number>();
    const dateMap = new Map<string, number>();
    for (const r of reports) {
      const cat = r.category as CivicCategory;
      categoryMap.set(cat, (categoryMap.get(cat) ?? 0) + 1);
      const day = String(r.created_at).slice(0, 10);
      dateMap.set(day, (dateMap.get(day) ?? 0) + 1);
    }

    const statusMap = new Map<IssueStatus, number>();
    const areaMap = new Map<string, { reportCount: number; issueIds: Set<string> }>();
    for (const issue of issues) {
      statusMap.set(issue.status, (statusMap.get(issue.status) ?? 0) + 1);
      const areaKey = issue.approximateArea || "Unspecified area";
      const entry = areaMap.get(areaKey) ?? { reportCount: 0, issueIds: new Set<string>() };
      entry.reportCount += issue.reportCount;
      entry.issueIds.add(issue.id);
      areaMap.set(areaKey, entry);
    }

    const resolvedIssues = statusMap.get("resolved") ?? 0;

    return {
      totalReports: reports.length,
      uniqueIssues: issues.length,
      resolvedIssues,
      unresolvedIssues: Math.max(0, issues.length - resolvedIssues),
      recurringIssuesCount: issues.filter((i) => i.uniqueReporterCount >= 2).length,
      categoryBreakdown: Array.from(categoryMap.entries())
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
      statusBreakdown: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
      topAreas: Array.from(areaMap.entries())
        .map(([area, v]) => ({ area, reportCount: v.reportCount, issueCount: v.issueIds.size }))
        .sort((a, b) => b.reportCount - a.reportCount)
        .slice(0, 8),
      reportsOverTime: Array.from(dateMap.entries())
        .map(([date, count]) => ({ date, count }))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-14),
      recurringHotspots: issues.filter((i) => i.uniqueReporterCount >= 2).slice(0, 6),
    };
  }
}
