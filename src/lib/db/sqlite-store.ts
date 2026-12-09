import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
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
  PublicAuthor,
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

const DEFAULT_DB_PATH = path.join(process.cwd(), ".traceback-dev", "traceback.db");

function parseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToProfile(row: Record<string, unknown>): UserProfile {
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

function rowToAuthor(row: Record<string, unknown>): PublicAuthor {
  return {
    id: String(row.author_id ?? row.id),
    displayName: String(row.author_name ?? row.display_name ?? "Community Member"),
    avatarUrl: row.author_avatar ? String(row.author_avatar) : null,
    homeCity: String(row.author_city ?? row.home_city ?? ""),
    role: ((row.author_role ?? row.role) as UserRole) ?? "citizen",
  };
}

export class SqliteCivicRepository implements CivicRepository {
  private db: DatabaseSync;

  constructor(dbPath: string = DEFAULT_DB_PATH) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA foreign_keys = ON;");
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS profiles (
        id TEXT PRIMARY KEY,
        phone TEXT UNIQUE,
        email TEXT UNIQUE,
        display_name TEXT NOT NULL,
        avatar_url TEXT,
        home_city TEXT NOT NULL DEFAULT '',
        preferred_area TEXT NOT NULL DEFAULT '',
        preferred_lat REAL,
        preferred_lng REAL,
        share_location_publicly INTEGER NOT NULL DEFAULT 0,
        role TEXT NOT NULL DEFAULT 'citizen',
        is_suspended INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS otp_challenges (
        phone TEXT PRIMARY KEY,
        code_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS civic_issues (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        summary TEXT NOT NULL DEFAULT '',
        ai_summary TEXT,
        category TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'reported',
        severity TEXT NOT NULL DEFAULT 'moderate',
        priority_score INTEGER NOT NULL DEFAULT 50,
        priority_factors TEXT NOT NULL DEFAULT '{}',
        approximate_area TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT '',
        lat REAL,
        lng REAL,
        unique_reporter_count INTEGER NOT NULL DEFAULT 1,
        report_count INTEGER NOT NULL DEFAULT 1,
        follower_count INTEGER NOT NULL DEFAULT 0,
        cover_media_url TEXT,
        created_by TEXT NOT NULL REFERENCES profiles(id),
        verified_authority_note TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        last_activity_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        issue_id TEXT NOT NULL REFERENCES civic_issues(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        caption TEXT NOT NULL,
        category TEXT NOT NULL,
        media_url TEXT NOT NULL,
        media_type TEXT NOT NULL,
        media_mime TEXT NOT NULL,
        media_size INTEGER NOT NULL DEFAULT 0,
        sha256_hash TEXT,
        perceptual_hash TEXT,
        color_histogram TEXT,
        ai_analysis TEXT,
        text_embedding TEXT,
        approximate_area TEXT NOT NULL,
        city TEXT NOT NULL DEFAULT '',
        lat REAL,
        lng REAL,
        share_exact_location INTEGER NOT NULL DEFAULT 0,
        match_type TEXT NOT NULL DEFAULT 'original',
        match_confidence REAL NOT NULL DEFAULT 1.0,
        match_signals TEXT NOT NULL DEFAULT '{}',
        like_count INTEGER NOT NULL DEFAULT 0,
        comment_count INTEGER NOT NULL DEFAULT 0,
        is_hidden INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_reports_sha256 ON reports(sha256_hash);
      CREATE INDEX IF NOT EXISTS idx_reports_issue_id ON reports(issue_id);

      CREATE TABLE IF NOT EXISTS issue_updates (
        id TEXT PRIMARY KEY,
        issue_id TEXT NOT NULL REFERENCES civic_issues(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        update_type TEXT NOT NULL,
        content TEXT NOT NULL,
        media_url TEXT,
        media_type TEXT,
        previous_status TEXT,
        new_status TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS report_likes (
        report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (report_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS report_bookmarks (
        report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (report_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS issue_followers (
        issue_id TEXT NOT NULL REFERENCES civic_issues(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL,
        PRIMARY KEY (issue_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS comments (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
        issue_id TEXT NOT NULL REFERENCES civic_issues(id) ON DELETE CASCADE,
        author_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        parent_id TEXT REFERENCES comments(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        is_hidden INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS notifications (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        link_url TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS moderation_flags (
        id TEXT PRIMARY KEY,
        reporter_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        reviewed_by TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        resolution_note TEXT,
        created_at TEXT NOT NULL,
        resolved_at TEXT
      );

      CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        blocked_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        mode TEXT NOT NULL DEFAULT 'mute',
        created_at TEXT NOT NULL,
        PRIMARY KEY (blocker_id, blocked_id)
      );

      CREATE TABLE IF NOT EXISTS departments (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL UNIQUE,
        code TEXT NOT NULL UNIQUE,
        description TEXT NOT NULL DEFAULT '',
        is_demo INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS issue_audit_logs (
        id TEXT PRIMARY KEY,
        issue_id TEXT NOT NULL REFERENCES civic_issues(id) ON DELETE CASCADE,
        actor_id TEXT REFERENCES profiles(id) ON DELETE SET NULL,
        actor_name TEXT NOT NULL DEFAULT 'System',
        actor_role TEXT NOT NULL DEFAULT 'citizen',
        action TEXT NOT NULL,
        previous_value TEXT,
        new_value TEXT,
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
    `);

    const ensureCol = (table: string, col: string, ddl: string) => {
      const existingCols = this.db
        .prepare(`PRAGMA table_info(${table})`)
        .all() as Array<{ name: string }>;
      if (!existingCols.some((c) => c.name === col)) {
        this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl};`);
      }
    };

    ensureCol("profiles", "email", "email TEXT");
    this.db.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email ON profiles(email) WHERE email IS NOT NULL;"
    );

    ensureCol("civic_issues", "priority_level", "priority_level TEXT NOT NULL DEFAULT 'medium'");
    ensureCol("civic_issues", "department_id", "department_id TEXT");
    ensureCol("civic_issues", "department_name", "department_name TEXT");
    ensureCol("civic_issues", "assigned_to", "assigned_to TEXT");
    ensureCol("civic_issues", "expected_completion_date", "expected_completion_date TEXT");
    ensureCol("civic_issues", "rejection_reason", "rejection_reason TEXT");
    ensureCol("civic_issues", "duplicate_of_issue_id", "duplicate_of_issue_id TEXT");
    ensureCol("civic_issues", "resolution_summary", "resolution_summary TEXT");
    ensureCol("civic_issues", "resolved_by", "resolved_by TEXT");
    ensureCol("civic_issues", "resolved_at", "resolved_at TEXT");

    ensureCol("reports", "location_source", "location_source TEXT NOT NULL DEFAULT 'manual_text'");
    ensureCol("reports", "location_accuracy_meters", "location_accuracy_meters REAL");
    ensureCol("reports", "formatted_address", "formatted_address TEXT");
    ensureCol("reports", "original_lat", "original_lat REAL");
    ensureCol("reports", "original_lng", "original_lng REAL");
    ensureCol("reports", "original_area", "original_area TEXT");

    ensureCol("issue_updates", "is_internal", "is_internal INTEGER NOT NULL DEFAULT 0");
  }

  private recordAuditLog(params: {
    issueId: string;
    actorId: string | null;
    action: string;
    previousValue?: string | null;
    newValue?: string | null;
    note?: string;
    createdAt?: string;
  }): void {
    const actor = params.actorId
      ? (this.db
          .prepare("SELECT display_name, role FROM profiles WHERE id = ?")
          .get(params.actorId) as { display_name?: string; role?: string } | undefined)
      : undefined;
    this.db
      .prepare(
        `INSERT INTO issue_audit_logs (
          id, issue_id, actor_id, actor_name, actor_role, action,
          previous_value, new_value, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        params.issueId,
        params.actorId,
        actor?.display_name ?? "System",
        actor?.role ?? "citizen",
        params.action,
        params.previousValue ?? null,
        params.newValue ?? null,
        params.note ?? "",
        params.createdAt ?? new Date().toISOString()
      );
  }

  private rowToIssue(
    row: Record<string, unknown>,
    viewerId?: string | null,
    refLat?: number | null,
    refLng?: number | null,
    includeExactCoords = false
  ): CivicIssue {
    const issueId = String(row.id);
    let isFollowing = false;
    if (viewerId) {
      const f = this.db
        .prepare("SELECT 1 FROM issue_followers WHERE issue_id = ? AND user_id = ?")
        .get(issueId, viewerId);
      isFollowing = Boolean(f);
    }

    const rawLat = typeof row.lat === "number" ? row.lat : null;
    const rawLng = typeof row.lng === "number" ? row.lng : null;
    const exactShared =
      includeExactCoords ||
      Boolean(
        this.db
          .prepare(
            "SELECT 1 FROM reports WHERE issue_id = ? AND share_exact_location = 1 AND is_hidden = 0 LIMIT 1"
          )
          .get(issueId)
      );
    const coords = obfuscateCoordinates(rawLat, rawLng, exactShared);

    let distanceKm: number | null = null;
    if (refLat !== undefined && refLat !== null && refLng !== undefined && refLng !== null) {
      const rawDist = haversineDistanceKm(refLat, refLng, rawLat, rawLng);
      distanceKm = rawDist !== null ? Number(rawDist.toFixed(1)) : null;
    }

    let assignedToName: string | null = null;
    if (row.assigned_to) {
      const assignee = this.db
        .prepare("SELECT display_name FROM profiles WHERE id = ?")
        .get(String(row.assigned_to)) as { display_name?: string } | undefined;
      assignedToName = assignee?.display_name ?? null;
    }

    return {
      id: issueId,
      title: String(row.title),
      summary: String(row.summary ?? ""),
      aiSummary: row.ai_summary ? String(row.ai_summary) : null,
      category: row.category as CivicCategory,
      status: row.status as IssueStatus,
      severity: row.severity as CivicIssue["severity"],
      priorityScore: Number(row.priority_score ?? 50),
      priorityFactors: parseJson(String(row.priority_factors ?? "{}"), {
        reporterCount: Number(row.unique_reporter_count ?? 1),
        severityWeight: 30,
        ageDays: 0,
        recentUpdateCount: 0,
        formulaNote: "",
      }),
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
      assignedTo: row.assigned_to ? String(row.assigned_to) : null,
      assignedToName,
      expectedCompletionDate: row.expected_completion_date ? String(row.expected_completion_date) : null,
      rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
      duplicateOfIssueId: row.duplicate_of_issue_id ? String(row.duplicate_of_issue_id) : null,
      resolutionSummary: row.resolution_summary ? String(row.resolution_summary) : null,
      resolvedBy: row.resolved_by ? String(row.resolved_by) : null,
      resolvedAt: row.resolved_at ? String(row.resolved_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      lastActivityAt: String(row.last_activity_at),
      isFollowing,
      distanceKm,
      approximateDistance: formatApproximateDistance(distanceKm),
    };
  }

  private rowToReport(
    row: Record<string, unknown>,
    viewerId?: string | null,
    includeExactCoords = false
  ): CivicReport {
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

    let viewerHasLiked = false;
    let viewerHasBookmarked = false;
    let viewerIsFollowingIssue = false;

    if (viewerId) {
      const reportId = String(row.id);
      const issueId = String(row.issue_id);
      viewerHasLiked = Boolean(
        this.db.prepare("SELECT 1 FROM report_likes WHERE report_id = ? AND user_id = ?").get(reportId, viewerId)
      );
      viewerHasBookmarked = Boolean(
        this.db
          .prepare("SELECT 1 FROM report_bookmarks WHERE report_id = ? AND user_id = ?")
          .get(reportId, viewerId)
      );
      viewerIsFollowingIssue = Boolean(
        this.db.prepare("SELECT 1 FROM issue_followers WHERE issue_id = ? AND user_id = ?").get(issueId, viewerId)
      );
    }

    const report: CivicReport = {
      id: String(row.id),
      issueId: String(row.issue_id),
      authorId: String(row.author_id),
      author: rowToAuthor(row),
      caption: String(row.caption),
      category: row.category as CivicCategory,
      mediaUrl: String(row.media_url),
      mediaType: row.media_type as "image" | "video",
      mediaMime: String(row.media_mime),
      mediaSize: Number(row.media_size ?? 0),
      sha256Hash: row.sha256_hash ? String(row.sha256_hash) : null,
      perceptualHash: row.perceptual_hash ? String(row.perceptual_hash) : null,
      colorHistogram: parseJson<number[] | null>(row.color_histogram as string | null, null),
      aiAnalysis: parseJson<AIAnalysisResult | null>(row.ai_analysis as string | null, null),
      textEmbedding: parseJson<number[] | null>(row.text_embedding as string | null, null),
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
      matchSignals: parseJson(String(row.match_signals ?? "{}"), {}),
      likeCount: Number(row.like_count ?? 0),
      commentCount: Number(row.comment_count ?? 0),
      isHidden: Boolean(row.is_hidden),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      viewerHasLiked,
      viewerHasBookmarked,
      viewerIsFollowingIssue,
    };

    if (row.issue_title) {
      report.issue = {
        id: String(row.issue_id),
        title: String(row.issue_title),
        status: row.issue_status as IssueStatus,
        severity: row.issue_severity as CivicIssue["severity"],
        uniqueReporterCount: Number(row.issue_unique_reporters ?? 1),
        reportCount: Number(row.issue_report_count ?? 1),
        followerCount: Number(row.issue_follower_count ?? 0),
        priorityScore: Number(row.issue_priority_score ?? 50),
      };
    }

    return report;
  }

  private recomputeIssueStats(issueId: string): CivicIssue | null {
    const issueRow = this.db
      .prepare("SELECT * FROM civic_issues WHERE id = ?")
      .get(issueId) as Record<string, unknown> | undefined;
    if (!issueRow) return null;

    const counts = this.db
      .prepare(
        `SELECT COUNT(*) AS total_reports, COUNT(DISTINCT author_id) AS unique_reporters
         FROM reports WHERE issue_id = ? AND is_hidden = 0`
      )
      .get(issueId) as { total_reports: number; unique_reporters: number };

    const followerCountRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM issue_followers WHERE issue_id = ?")
      .get(issueId) as { cnt: number };

    const updateCountRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM issue_updates WHERE issue_id = ?")
      .get(issueId) as { cnt: number };

    const uniqueReporters = Math.max(1, Number(counts.unique_reporters ?? 0));
    const totalReports = Math.max(0, Number(counts.total_reports ?? 0));
    const followerCount = Number(followerCountRow.cnt ?? 0);
    const recentUpdates = Number(updateCountRow.cnt ?? 0);

    const priority = computeIssuePriority({
      uniqueReporterCount: uniqueReporters,
      severity: issueRow.severity as CivicIssue["severity"],
      createdAt: String(issueRow.created_at),
      recentUpdateCount: recentUpdates,
      status: issueRow.status as IssueStatus,
    });

    const aiSummary = buildAISystemSummary({
      category: issueRow.category as CivicCategory,
      approximateArea: String(issueRow.approximate_area),
      uniqueReporterCount: uniqueReporters,
      reportCount: totalReports,
      status: issueRow.status as IssueStatus,
      severity: issueRow.severity as CivicIssue["severity"],
    });

    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE civic_issues
         SET report_count = ?, unique_reporter_count = ?, follower_count = ?,
             priority_score = ?, priority_factors = ?, ai_summary = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        totalReports,
        uniqueReporters,
        followerCount,
        priority.score,
        JSON.stringify(priority.factors),
        aiSummary,
        now,
        issueId
      );

    const updated = this.db
      .prepare("SELECT * FROM civic_issues WHERE id = ?")
      .get(issueId) as Record<string, unknown>;
    return this.rowToIssue(updated);
  }

  private createNotification(input: {
    userId: string;
    actorId: string | null;
    type: AppNotification["type"];
    title: string;
    body: string;
    linkUrl: string;
  }): void {
    if (input.actorId && input.actorId === input.userId) return;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO notifications (id, user_id, actor_id, type, title, body, link_url, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      )
      .run(id, input.userId, input.actorId, input.type, input.title, input.body, input.linkUrl, now);

    publishRealtimeEvent({
      type: "notification:created",
      userId: input.userId,
      payload: { id, title: input.title, body: input.body, linkUrl: input.linkUrl },
    });
  }

  async getProfileById(id: string): Promise<UserProfile | null> {
    const row = this.db.prepare("SELECT * FROM profiles WHERE id = ?").get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToProfile(row) : null;
  }

  async getProfileByPhone(phone: string): Promise<UserProfile | null> {
    const row = this.db.prepare("SELECT * FROM profiles WHERE phone = ?").get(phone) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToProfile(row) : null;
  }

  async getProfileByEmail(email: string): Promise<UserProfile | null> {
    const row = this.db.prepare("SELECT * FROM profiles WHERE lower(email) = lower(?)").get(email) as
      | Record<string, unknown>
      | undefined;
    return row ? rowToProfile(row) : null;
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
    const existing = input.id
      ? await this.getProfileById(input.id)
      : input.phone
      ? await this.getProfileByPhone(input.phone)
      : input.email
      ? await this.getProfileByEmail(input.email)
      : null;
    const now = new Date().toISOString();
    if (existing) {
      this.db
        .prepare(
          `UPDATE profiles SET display_name = ?,
           phone = COALESCE(?, phone),
           email = COALESCE(?, email),
           home_city = COALESCE(NULLIF(?, ''), home_city),
           preferred_area = COALESCE(NULLIF(?, ''), preferred_area),
           preferred_lat = COALESCE(?, preferred_lat),
           preferred_lng = COALESCE(?, preferred_lng),
           updated_at = ? WHERE id = ?`
        )
        .run(
          input.displayName || existing.displayName,
          input.phone ?? null,
          input.email ?? null,
          input.homeCity ?? "",
          input.preferredArea ?? "",
          input.preferredLat ?? null,
          input.preferredLng ?? null,
          now,
          existing.id
        );
      return (await this.getProfileById(existing.id))!;
    }

    const id = input.id ?? crypto.randomUUID();
    const role: UserRole = input.role ?? "citizen";
    this.db
      .prepare(
        `INSERT INTO profiles (id, phone, email, display_name, home_city, preferred_area, preferred_lat, preferred_lng, role, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.phone ?? null,
        input.email ?? null,
        input.displayName,
        input.homeCity ?? "",
        input.preferredArea ?? "",
        input.preferredLat ?? null,
        input.preferredLng ?? null,
        role,
        now,
        now
      );
    return (await this.getProfileById(id))!;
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
    const existing = await this.getProfileById(userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE profiles
         SET display_name = ?, home_city = ?, preferred_area = ?,
             preferred_lat = ?, preferred_lng = ?, share_location_publicly = ?,
             avatar_url = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.displayName ?? existing.displayName,
        patch.homeCity ?? existing.homeCity,
        patch.preferredArea ?? existing.preferredArea,
        patch.preferredLat !== undefined ? patch.preferredLat : existing.preferredLat,
        patch.preferredLng !== undefined ? patch.preferredLng : existing.preferredLng,
        patch.shareLocationPublicly !== undefined
          ? Number(patch.shareLocationPublicly)
          : Number(existing.shareLocationPublicly),
        patch.avatarUrl !== undefined ? patch.avatarUrl : existing.avatarUrl,
        now,
        userId
      );
    return this.getProfileById(userId);
  }

  async setUserRoleOrSuspension(
    userId: string,
    patch: { role?: UserRole; isSuspended?: boolean }
  ): Promise<UserProfile | null> {
    const existing = await this.getProfileById(userId);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE profiles SET role = ?, is_suspended = ?, updated_at = ? WHERE id = ?")
      .run(
        patch.role ?? existing.role,
        patch.isSuspended !== undefined ? Number(patch.isSuspended) : Number(existing.isSuspended),
        now,
        userId
      );
    return this.getProfileById(userId);
  }

  async listProfiles(): Promise<UserProfile[]> {
    const rows = this.db.prepare("SELECT * FROM profiles ORDER BY created_at DESC").all() as Array<
      Record<string, unknown>
    >;
    return rows.map(rowToProfile);
  }

  async saveOtpChallenge(phone: string, codeHash: string, expiresAtIso: string): Promise<void> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO otp_challenges (phone, code_hash, expires_at, attempts, created_at)
         VALUES (?, ?, ?, 0, ?)
         ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash,
         expires_at = excluded.expires_at, attempts = 0, created_at = excluded.created_at`
      )
      .run(phone, codeHash, expiresAtIso, now);
  }

  async verifyOtpChallenge(phone: string, codeHash: string): Promise<boolean> {
    const row = this.db
      .prepare("SELECT * FROM otp_challenges WHERE phone = ?")
      .get(phone) as
      | { phone: string; code_hash: string; expires_at: string; attempts: number }
      | undefined;

    if (!row) return false;
    if (row.attempts >= 5) return false;
    if (new Date(row.expires_at).getTime() < Date.now()) return false;

    const a = Buffer.from(row.code_hash);
    const b = Buffer.from(codeHash);
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!valid) {
      this.db.prepare("UPDATE otp_challenges SET attempts = attempts + 1 WHERE phone = ?").run(phone);
      return false;
    }

    this.db.prepare("DELETE FROM otp_challenges WHERE phone = ?").run(phone);
    return true;
  }

  private getAllRawReportsWithIssues(includeHidden = false): Array<{
    report: CivicReport;
    rawLat: number | null;
    rawLng: number | null;
  }> {
    const where = includeHidden ? "" : "WHERE r.is_hidden = 0";
    const rows = this.db
      .prepare(
        `SELECT r.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role,
                i.title AS issue_title, i.status AS issue_status, i.severity AS issue_severity,
                i.unique_reporter_count AS issue_unique_reporters, i.report_count AS issue_report_count,
                i.follower_count AS issue_follower_count, i.priority_score AS issue_priority_score
         FROM reports r
         JOIN profiles p ON p.id = r.author_id
         JOIN civic_issues i ON i.id = r.issue_id
         ${where}
         ORDER BY r.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      report: this.rowToReport(row, null),
      rawLat: typeof row.lat === "number" ? row.lat : null,
      rawLng: typeof row.lng === "number" ? row.lng : null,
    }));
  }

  async listReports(query: FeedQuery): Promise<CivicReport[]> {
    const blockedIds = query.viewerId ? await this.listBlockedUserIds(query.viewerId) : [];
    const blockedSet = new Set(blockedIds);

    const whereClause = query.includeHidden ? "" : "WHERE r.is_hidden = 0";
    const rows = this.db
      .prepare(
        `SELECT r.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role,
                i.title AS issue_title, i.status AS issue_status, i.severity AS issue_severity,
                i.unique_reporter_count AS issue_unique_reporters, i.report_count AS issue_report_count,
                i.follower_count AS issue_follower_count, i.priority_score AS issue_priority_score
         FROM reports r
         JOIN profiles p ON p.id = r.author_id
         JOIN civic_issues i ON i.id = r.issue_id
         ${whereClause}
         ORDER BY r.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    let results = rows
      .filter((r) => !blockedSet.has(String(r.author_id)))
      .map((r) => ({
        report: this.rowToReport(r, query.viewerId),
        rawLat: typeof r.lat === "number" ? r.lat : null,
        rawLng: typeof r.lng === "number" ? r.lng : null,
      }));

    if (query.authorId) {
      results = results.filter((item) => item.report.authorId === query.authorId);
    }

    if (query.category && query.category !== "all") {
      results = results.filter((item) => item.report.category === query.category);
    }

    if (query.status && query.status !== "all") {
      results = results.filter((item) => item.report.issue?.status === query.status);
    }

    if (query.tab === "resolved") {
      results = results.filter((item) => item.report.issue?.status === "resolved");
    }

    if (query.area && query.area.trim()) {
      const qArea = query.area.toLowerCase().trim();
      results = results.filter(
        (item) =>
          item.report.approximateArea.toLowerCase().includes(qArea) ||
          item.report.city.toLowerCase().includes(qArea)
      );
    }

    if (query.dateFrom) {
      const minMs = new Date(query.dateFrom).getTime();
      if (Number.isFinite(minMs)) {
        results = results.filter((item) => new Date(item.report.createdAt).getTime() >= minMs);
      }
    }

    if (query.search && query.search.trim()) {
      const q = query.search.toLowerCase().trim();
      results = results.filter(
        (item) =>
          item.report.caption.toLowerCase().includes(q) ||
          item.report.approximateArea.toLowerCase().includes(q) ||
          item.report.city.toLowerCase().includes(q) ||
          (item.report.issue?.title.toLowerCase().includes(q) ?? false) ||
          item.report.category.replace(/_/g, " ").includes(q)
      );
    }

    if (query.lat !== undefined && query.lat !== null && query.lng !== undefined && query.lng !== null) {
      results = results.map((item) => {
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
        results = results.filter(
          (item) =>
            item.report.distanceKm !== null &&
            item.report.distanceKm !== undefined &&
            item.report.distanceKm <= query.maxDistanceKm!
        );
      }
    }

    if (query.tab === "trending") {
      results.sort((a, b) => {
        const scoreA =
          (a.report.issue?.uniqueReporterCount ?? 1) * 10 +
          a.report.likeCount * 2 +
          a.report.commentCount * 3;
        const scoreB =
          (b.report.issue?.uniqueReporterCount ?? 1) * 10 +
          b.report.likeCount * 2 +
          b.report.commentCount * 3;
        return scoreB - scoreA;
      });
    } else if (
      query.tab === "nearby" &&
      query.lat !== undefined &&
      query.lat !== null &&
      query.lng !== undefined &&
      query.lng !== null
    ) {
      results.sort((a, b) => {
        const dA = haversineDistanceKm(query.lat!, query.lng!, a.rawLat, a.rawLng) ?? 99999;
        const dB = haversineDistanceKm(query.lat!, query.lng!, b.rawLat, b.rawLng) ?? 99999;
        return dA - dB;
      });
    }

    const limit = query.limit ?? 60;
    return results.slice(0, limit).map((item) => item.report);
  }

  async getReportById(id: string, viewerId?: string | null): Promise<CivicReport | null> {
    const row = this.db
      .prepare(
        `SELECT r.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role,
                i.title AS issue_title, i.status AS issue_status, i.severity AS issue_severity,
                i.unique_reporter_count AS issue_unique_reporters, i.report_count AS issue_report_count,
                i.follower_count AS issue_follower_count, i.priority_score AS issue_priority_score
         FROM reports r
         JOIN profiles p ON p.id = r.author_id
         JOIN civic_issues i ON i.id = r.issue_id
         WHERE r.id = ?`
      )
      .get(id) as Record<string, unknown> | undefined;

    if (!row) return null;
    return this.rowToReport(row, viewerId);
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
    const rawItems = this.getAllRawReportsWithIssues(false);
    // Use un-obfuscated coordinates internally for matching accuracy
    const reportsForMatching = rawItems.map((item) => ({
      ...item.report,
      lat: item.rawLat,
      lng: item.rawLng,
    }));
    const issueRows = this.db.prepare("SELECT * FROM civic_issues").all() as Array<
      Record<string, unknown>
    >;
    const issuesMap = new Map<string, CivicIssue>();
    for (const row of issueRows) {
      issuesMap.set(String(row.id), this.rowToIssue(row));
    }
    return findDuplicateCandidates(input, reportsForMatching, issuesMap);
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

    const topCandidate = suggestions[0];

    if (input.linkAction === "connect" && input.linkedIssueId) {
      const existingIssue = this.db
        .prepare("SELECT * FROM civic_issues WHERE id = ?")
        .get(input.linkedIssueId) as Record<string, unknown> | undefined;
      if (existingIssue) {
        targetIssueId = input.linkedIssueId;
        matchedExistingIssue = true;
        const matchedCandidate = suggestions.find((s) => s.issueId === input.linkedIssueId);
        matchType = matchedCandidate?.matchType ?? "related_issue";
        matchConfidence = matchedCandidate?.confidence ?? 0.8;
        matchSignals = matchedCandidate?.signals ?? {};
      }
    } else if (
      input.linkAction !== "new_issue" &&
      topCandidate &&
      topCandidate.decision === "auto_connect"
    ) {
      targetIssueId = topCandidate.issueId;
      matchedExistingIssue = true;
      matchType = topCandidate.matchType;
      matchConfidence = topCandidate.confidence;
      matchSignals = topCandidate.signals;
    }

    if (!targetIssueId) {
      targetIssueId = crypto.randomUUID();
      const issueTitle =
        input.title?.trim() ||
        input.aiAnalysis?.issueLabel ||
        `${input.category.replace(/_/g, " ")} near ${input.approximateArea}`;
      const severity = input.severity ?? input.aiAnalysis?.severity ?? "moderate";
      const priority = computeIssuePriority({
        uniqueReporterCount: 1,
        severity,
        createdAt: now,
        recentUpdateCount: 0,
        status: "reported",
      });
      const aiSummary = buildAISystemSummary({
        category: input.category,
        approximateArea: input.approximateArea,
        uniqueReporterCount: 1,
        reportCount: 1,
        status: "reported",
        severity,
      });

      this.db
        .prepare(
          `INSERT INTO civic_issues (
            id, title, summary, ai_summary, category, status, severity, priority_score,
            priority_factors, approximate_area, city, lat, lng, unique_reporter_count,
            report_count, follower_count, cover_media_url, created_by, created_at,
            updated_at, last_activity_at
          ) VALUES (?, ?, ?, ?, ?, 'reported', ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?, ?, ?, ?)`
        )
        .run(
          targetIssueId,
          issueTitle.slice(0, 160),
          input.caption.slice(0, 400),
          aiSummary,
          input.category,
          severity,
          priority.score,
          JSON.stringify(priority.factors),
          input.approximateArea,
          input.city,
          input.lat,
          input.lng,
          input.mediaUrl,
          input.authorId,
          now,
          now,
          now
        );

      // Creator automatically follows their newly created civic issue
      this.db
        .prepare(
          "INSERT OR IGNORE INTO issue_followers (issue_id, user_id, created_at) VALUES (?, ?, ?)"
        )
        .run(targetIssueId, input.authorId, now);
    }

    const reportId = crypto.randomUUID();
    const locSource: LocationSource = input.locationSource ?? "manual_text";
    this.db
      .prepare(
        `INSERT INTO reports (
          id, issue_id, author_id, caption, category, media_url, media_type, media_mime,
          media_size, sha256_hash, perceptual_hash, color_histogram, ai_analysis,
          text_embedding, approximate_area, city, lat, lng, share_exact_location,
          location_source, location_accuracy_meters, formatted_address,
          original_lat, original_lng, original_area,
          match_type, match_confidence, match_signals, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        reportId,
        targetIssueId,
        input.authorId,
        input.caption,
        input.category,
        input.mediaUrl,
        input.mediaType,
        input.mediaMime,
        input.mediaSize,
        input.sha256Hash,
        input.perceptualHash,
        input.colorHistogram ? JSON.stringify(input.colorHistogram) : null,
        input.aiAnalysis ? JSON.stringify(input.aiAnalysis) : null,
        input.textEmbedding ? JSON.stringify(input.textEmbedding) : null,
        input.approximateArea,
        input.city,
        input.lat,
        input.lng,
        Number(input.shareExactLocation),
        locSource,
        input.locationAccuracyMeters ?? null,
        input.formattedAddress ?? null,
        input.lat,
        input.lng,
        input.approximateArea,
        matchType,
        matchConfidence,
        JSON.stringify(matchSignals),
        now,
        now
      );

    this.recordAuditLog({
      issueId: targetIssueId,
      actorId: input.authorId,
      action: matchedExistingIssue ? "report_linked" : "report_submitted",
      newValue: "reported",
      note: matchedExistingIssue
        ? `Linked report ${reportId.slice(0, 8)} (${matchType.replace(/_/g, " ")}) near ${input.approximateArea}`
        : `Citizen submitted report ${reportId.slice(0, 8)} (${input.category.replace(/_/g, " ")})`,
      createdAt: now,
    });

    if (matchedExistingIssue) {
      this.db
        .prepare("UPDATE civic_issues SET last_activity_at = ? WHERE id = ?")
        .run(now, targetIssueId);

      // Auto-follow the shared issue for the new reporter
      this.db
        .prepare(
          "INSERT OR IGNORE INTO issue_followers (issue_id, user_id, created_at) VALUES (?, ?, ?)"
        )
        .run(targetIssueId, input.authorId, now);

      const updateId = crypto.randomUUID();
      this.db
        .prepare(
          `INSERT INTO issue_updates (id, issue_id, author_id, update_type, content, media_url, media_type, created_at)
           VALUES (?, ?, ?, 'duplicate_link', ?, ?, ?, ?)`
        )
        .run(
          updateId,
          targetIssueId,
          input.authorId,
          `Connected new community report (${matchType.replace(/_/g, " ")}, ${Math.round(
            matchConfidence * 100
          )}% match): ${input.caption.slice(0, 140)}`,
          input.mediaUrl,
          input.mediaType,
          now
        );

      // Notify followers of the linked issue
      const followers = this.db
        .prepare("SELECT user_id FROM issue_followers WHERE issue_id = ?")
        .all(targetIssueId) as Array<{ user_id: string }>;
      for (const f of followers) {
        this.createNotification({
          userId: f.user_id,
          actorId: input.authorId,
          type: "linked_report",
          title: "New report linked to a civic issue you follow",
          body: `Another community member reported the same issue near ${input.approximateArea}.`,
          linkUrl: `/issues/${targetIssueId}`,
        });
      }
    }

    const updatedIssue = this.recomputeIssueStats(targetIssueId)!;
    const createdReport = (await this.getReportById(reportId, input.authorId))!;

    publishRealtimeEvent({
      type: "report:created",
      issueId: updatedIssue.id,
      reportId: createdReport.id,
      payload: {
        report: createdReport,
        issue: updatedIssue,
        matchedExistingIssue,
      },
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
    const existing = this.db.prepare("SELECT * FROM reports WHERE id = ?").get(reportId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;
    if (String(existing.author_id) !== actorId && !isModerator) {
      throw new Error("Forbidden");
    }

    const now = new Date().toISOString();
    const nextLat = patch.lat !== undefined ? patch.lat : (typeof existing.lat === "number" ? existing.lat : null);
    const nextLng = patch.lng !== undefined ? patch.lng : (typeof existing.lng === "number" ? existing.lng : null);
    const nextArea = patch.approximateArea ?? String(existing.approximate_area);
    const nextCity = patch.city ?? String(existing.city ?? "");
    const nextShareExact =
      patch.shareExactLocation !== undefined
        ? Number(patch.shareExactLocation)
        : Number(existing.share_exact_location);

    this.db
      .prepare(
        `UPDATE reports
         SET caption = ?, category = ?, approximate_area = ?, city = ?, lat = ?, lng = ?,
             share_exact_location = ?, is_hidden = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        patch.caption ?? String(existing.caption),
        patch.category ?? String(existing.category),
        nextArea,
        nextCity,
        nextLat,
        nextLng,
        nextShareExact,
        patch.isHidden !== undefined ? Number(patch.isHidden) : Number(existing.is_hidden),
        now,
        reportId
      );

    // If this report's location was edited and it created or leads the issue, sync issue area/coords
    const issueId = String(existing.issue_id);
    if (
      patch.approximateArea !== undefined ||
      patch.city !== undefined ||
      patch.lat !== undefined ||
      patch.lng !== undefined
    ) {
      const countRow = this.db
        .prepare("SELECT COUNT(*) AS cnt FROM reports WHERE issue_id = ? AND is_hidden = 0")
        .get(issueId) as { cnt: number };
      if (Number(countRow.cnt) <= 1) {
        this.db
          .prepare(
            "UPDATE civic_issues SET approximate_area = ?, city = ?, lat = ?, lng = ?, updated_at = ? WHERE id = ?"
          )
          .run(nextArea, nextCity, nextLat, nextLng, now, issueId);
      }
    }

    this.recomputeIssueStats(issueId);
    return this.getReportById(reportId, actorId);
  }

  async deleteReport(reportId: string, actorId: string, isModerator: boolean): Promise<boolean> {
    const existing = this.db.prepare("SELECT * FROM reports WHERE id = ?").get(reportId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return false;
    if (String(existing.author_id) !== actorId && !isModerator) {
      throw new Error("Forbidden");
    }

    const issueId = String(existing.issue_id);
    this.db.prepare("DELETE FROM reports WHERE id = ?").run(reportId);

    const remaining = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM reports WHERE issue_id = ?")
      .get(issueId) as { cnt: number };

    if (Number(remaining.cnt) === 0) {
      this.db.prepare("DELETE FROM civic_issues WHERE id = ?").run(issueId);
    } else {
      this.recomputeIssueStats(issueId);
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
    const rows = this.db
      .prepare("SELECT * FROM civic_issues ORDER BY last_activity_at DESC")
      .all() as Array<Record<string, unknown>>;

    let issues = rows.map((row) =>
      this.rowToIssue(row, params?.viewerId, params?.lat ?? null, params?.lng ?? null)
    );
    if (params?.status && params.status !== "all") {
      issues = issues.filter((i) => i.status === params.status);
    }
    if (params?.category && params.category !== "all") {
      issues = issues.filter((i) => i.category === params.category);
    }
    if (params?.lat !== undefined && params?.lat !== null && params?.lng !== undefined && params?.lng !== null) {
      if (params.maxDistanceKm !== undefined && params.maxDistanceKm !== null && params.maxDistanceKm > 0) {
        issues = issues.filter(
          (i) => i.distanceKm !== null && i.distanceKm !== undefined && i.distanceKm <= params.maxDistanceKm!
        );
      }
      issues.sort((a, b) => (a.distanceKm ?? 99999) - (b.distanceKm ?? 99999));
    }
    return issues;
  }

  async getIssueDetail(
    issueId: string,
    viewerId?: string | null,
    options?: { includeInternal?: boolean; includeExactCoords?: boolean }
  ): Promise<{
    issue: CivicIssue;
    reports: CivicReport[];
    updates: IssueUpdateItem[];
    auditLogs: IssueAuditLogItem[];
  } | null> {
    const issueRow = this.db.prepare("SELECT * FROM civic_issues WHERE id = ?").get(issueId) as
      | Record<string, unknown>
      | undefined;
    if (!issueRow) return null;

    const includeInternal = Boolean(options?.includeInternal);
    const includeExactCoords = Boolean(options?.includeExactCoords);

    const reportRows = this.db
      .prepare(
        `SELECT r.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role
         FROM reports r
         JOIN profiles p ON p.id = r.author_id
         WHERE r.issue_id = ? ${includeInternal ? "" : "AND r.is_hidden = 0"}
         ORDER BY r.created_at ASC`
      )
      .all(issueId) as Array<Record<string, unknown>>;

    const updateRows = this.db
      .prepare(
        `SELECT u.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role
         FROM issue_updates u
         JOIN profiles p ON p.id = u.author_id
         WHERE u.issue_id = ? ${includeInternal ? "" : "AND COALESCE(u.is_internal, 0) = 0"}
         ORDER BY u.created_at DESC`
      )
      .all(issueId) as Array<Record<string, unknown>>;

    const auditRows = this.db
      .prepare(
        `SELECT * FROM issue_audit_logs
         WHERE issue_id = ? ${includeInternal ? "" : "AND action <> 'internal_note'"}
         ORDER BY created_at DESC`
      )
      .all(issueId) as Array<Record<string, unknown>>;

    return {
      issue: this.rowToIssue(issueRow, viewerId, null, null, includeExactCoords),
      reports: reportRows.map((r) => this.rowToReport(r, viewerId, includeExactCoords)),
      updates: updateRows.map((u) => ({
        id: String(u.id),
        issueId: String(u.issue_id),
        authorId: String(u.author_id),
        author: rowToAuthor(u),
        updateType: u.update_type as IssueUpdateItem["updateType"],
        content: String(u.content),
        mediaUrl: u.media_url ? String(u.media_url) : null,
        mediaType: (u.media_type as "image" | "video" | null) ?? null,
        previousStatus: (u.previous_status as IssueStatus | null) ?? null,
        newStatus: (u.new_status as IssueStatus | null) ?? null,
        isInternal: Boolean(u.is_internal),
        createdAt: String(u.created_at),
      })),
      auditLogs: auditRows.map((a) => ({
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
    const issueRow = this.db
      .prepare("SELECT * FROM civic_issues WHERE id = ?")
      .get(input.issueId) as Record<string, unknown> | undefined;
    if (!issueRow) {
      throw new Error("Civic issue not found");
    }

    const previousStatus = issueRow.status as IssueStatus;
    const isInternal = Boolean(input.isInternal);
    const nextStatus = isInternal ? null : (input.newStatus ?? null);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();

    this.db
      .prepare(
        `INSERT INTO issue_updates (
          id, issue_id, author_id, update_type, content, media_url, media_type,
          previous_status, new_status, is_internal, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.issueId,
        input.authorId,
        input.updateType,
        input.content,
        input.mediaUrl ?? null,
        input.mediaType ?? null,
        nextStatus ? previousStatus : null,
        nextStatus,
        Number(isInternal),
        now
      );

    if (nextStatus && nextStatus !== previousStatus) {
      const resolvedPatch =
        nextStatus === "resolved" || nextStatus === "verification_pending"
          ? ", resolved_by = COALESCE(resolved_by, ?), resolved_at = COALESCE(resolved_at, ?)"
          : "";
      const params: Array<string | null> = [
        nextStatus,
        input.verifiedAuthorityNote ?? null,
        ...(resolvedPatch ? [input.authorId, now] : []),
        now,
        now,
        input.issueId,
      ];
      this.db
        .prepare(
          `UPDATE civic_issues
           SET status = ?, verified_authority_note = COALESCE(?, verified_authority_note)${resolvedPatch},
               last_activity_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(...params);
    } else if (!isInternal) {
      this.db
        .prepare("UPDATE civic_issues SET last_activity_at = ?, updated_at = ? WHERE id = ?")
        .run(now, now, input.issueId);
    }

    this.recordAuditLog({
      issueId: input.issueId,
      actorId: input.authorId,
      action: isInternal
        ? "internal_note"
        : nextStatus
        ? "status_change"
        : input.updateType === "resolution_evidence"
        ? "resolution_evidence"
        : "public_update",
      previousValue: nextStatus ? previousStatus : null,
      newValue: nextStatus ?? null,
      note: input.content.slice(0, 200),
      createdAt: now,
    });

    const updatedIssue = this.recomputeIssueStats(input.issueId)!;

    if (!isInternal) {
      const followers = this.db
        .prepare("SELECT user_id FROM issue_followers WHERE issue_id = ?")
        .all(input.issueId) as Array<{ user_id: string }>;

      for (const f of followers) {
        this.createNotification({
          userId: f.user_id,
          actorId: input.authorId,
          type: nextStatus ? "status_change" : "community_update",
          title: nextStatus
            ? `Issue status changed to ${nextStatus.replace(/_/g, " ")}`
            : `New update on ${updatedIssue.title}`,
          body: input.content.slice(0, 140),
          linkUrl: `/issues/${input.issueId}`,
        });
      }
    }

    const author = (await this.getProfileById(input.authorId))!;
    const item: IssueUpdateItem = {
      id,
      issueId: input.issueId,
      authorId: input.authorId,
      author: {
        id: author.id,
        displayName: author.displayName,
        avatarUrl: author.avatarUrl,
        homeCity: author.homeCity,
        role: author.role,
      },
      updateType: input.updateType,
      content: input.content,
      mediaUrl: input.mediaUrl ?? null,
      mediaType: input.mediaType ?? null,
      previousStatus: nextStatus ? previousStatus : null,
      newStatus: nextStatus,
      isInternal,
      createdAt: now,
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
    const report = this.db.prepare("SELECT * FROM reports WHERE id = ?").get(reportId) as
      | Record<string, unknown>
      | undefined;
    if (!report) throw new Error("Report not found");
    const oldIssueId = String(report.issue_id);
    if (oldIssueId === newIssueId) return;

    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE reports SET issue_id = ?, updated_at = ? WHERE id = ?")
      .run(newIssueId, now, reportId);

    this.db
      .prepare(
        `INSERT INTO issue_updates (id, issue_id, author_id, update_type, content, created_at)
         VALUES (?, ?, ?, 'moderator_note', ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        newIssueId,
        moderatorId,
        `Moderator linked report ${reportId.slice(0, 8)} to this issue.`,
        now
      );

    this.recomputeIssueStats(oldIssueId);
    this.recomputeIssueStats(newIssueId);
  }

  async unlinkReportToNewIssue(
    reportId: string,
    actorId: string,
    isModerator: boolean
  ): Promise<{ issue: CivicIssue; report: CivicReport } | null> {
    const reportRow = this.db.prepare("SELECT * FROM reports WHERE id = ?").get(reportId) as
      | Record<string, unknown>
      | undefined;
    if (!reportRow) return null;
    if (String(reportRow.author_id) !== actorId && !isModerator) {
      throw new Error("Forbidden");
    }

    const oldIssueId = String(reportRow.issue_id);
    const siblingCount = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM reports WHERE issue_id = ?")
      .get(oldIssueId) as { cnt: number };
    if (Number(siblingCount.cnt) <= 1) {
      throw new Error("This report is already in its own standalone civic issue.");
    }

    const now = new Date().toISOString();
    const newIssueId = crypto.randomUUID();
    const category = reportRow.category as CivicCategory;
    const area = String(reportRow.approximate_area);
    const caption = String(reportRow.caption);
    const aiAnalysis = parseJson<AIAnalysisResult | null>(
      reportRow.ai_analysis as string | null,
      null
    );
    const severity = aiAnalysis?.severity ?? "moderate";
    const issueTitle =
      aiAnalysis?.issueLabel || `${category.replace(/_/g, " ")} near ${area}`;
    const priority = computeIssuePriority({
      uniqueReporterCount: 1,
      severity,
      createdAt: now,
      recentUpdateCount: 0,
      status: "reported",
    });
    const aiSummary = buildAISystemSummary({
      category,
      approximateArea: area,
      uniqueReporterCount: 1,
      reportCount: 1,
      status: "reported",
      severity,
    });

    this.db
      .prepare(
        `INSERT INTO civic_issues (
          id, title, summary, ai_summary, category, status, severity, priority_score,
          priority_factors, approximate_area, city, lat, lng, unique_reporter_count,
          report_count, follower_count, cover_media_url, created_by, created_at,
          updated_at, last_activity_at
        ) VALUES (?, ?, ?, ?, ?, 'reported', ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, ?, ?, ?, ?, ?)`
      )
      .run(
        newIssueId,
        issueTitle.slice(0, 160),
        caption.slice(0, 400),
        aiSummary,
        category,
        severity,
        priority.score,
        JSON.stringify(priority.factors),
        area,
        String(reportRow.city ?? ""),
        typeof reportRow.lat === "number" ? reportRow.lat : null,
        typeof reportRow.lng === "number" ? reportRow.lng : null,
        String(reportRow.media_url),
        String(reportRow.author_id),
        now,
        now,
        now
      );

    this.db
      .prepare(
        "INSERT OR IGNORE INTO issue_followers (issue_id, user_id, created_at) VALUES (?, ?, ?)"
      )
      .run(newIssueId, String(reportRow.author_id), now);

    this.db
      .prepare(
        `UPDATE reports
         SET issue_id = ?, match_type = 'original', match_confidence = 1.0,
             match_signals = '{}', updated_at = ?
         WHERE id = ?`
      )
      .run(newIssueId, now, reportId);

    this.db
      .prepare(
        `INSERT INTO issue_updates (id, issue_id, author_id, update_type, content, created_at)
         VALUES (?, ?, ?, 'community_update', ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        oldIssueId,
        actorId,
        `Report ${reportId.slice(0, 8)} was unlinked into its own separate civic issue after duplicate match review.`,
        now
      );

    this.recomputeIssueStats(oldIssueId);
    const createdIssue = this.recomputeIssueStats(newIssueId)!;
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
    const existing = this.db.prepare("SELECT * FROM civic_issues WHERE id = ?").get(issueId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) return null;

    const now = new Date().toISOString();
    const prevStatus = existing.status as IssueStatus;
    const nextStatus = patch.status ?? prevStatus;
    const nextCategory = patch.category ?? (existing.category as CivicCategory);

    this.db
      .prepare(
        `UPDATE civic_issues
         SET category = ?, status = ?, verified_authority_note = COALESCE(?, verified_authority_note),
             last_activity_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextCategory, nextStatus, patch.verifiedAuthorityNote ?? null, now, now, issueId);

    if (patch.status || patch.note || patch.category) {
      await this.addIssueUpdate({
        issueId,
        authorId: moderatorId,
        updateType: patch.status ? "status_change" : "moderator_note",
        content:
          patch.note?.trim() ||
          `Moderator updated issue${patch.status ? ` status to ${nextStatus.replace(/_/g, " ")}` : ""}${
            patch.category ? ` category to ${nextCategory.replace(/_/g, " ")}` : ""
          }.`,
        newStatus: patch.status ?? null,
        verifiedAuthorityNote: patch.verifiedAuthorityNote ?? null,
      });
    }

    return this.recomputeIssueStats(issueId);
  }

  async listDepartments(): Promise<CivicDepartment[]> {
    const rows = this.db
      .prepare("SELECT * FROM departments ORDER BY name ASC")
      .all() as Array<Record<string, unknown>>;
    return rows.map((d) => ({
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
    const now = new Date().toISOString();
    const id = input.id ?? crypto.randomUUID();
    const cleanCode = input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "_");
    const existing = this.db
      .prepare("SELECT * FROM departments WHERE id = ? OR code = ?")
      .get(id, cleanCode) as Record<string, unknown> | undefined;
    if (existing) {
      this.db
        .prepare(
          "UPDATE departments SET name = ?, code = ?, description = ?, is_demo = ? WHERE id = ?"
        )
        .run(
          input.name.trim(),
          cleanCode,
          input.description?.trim() ?? String(existing.description ?? ""),
          Number(input.isDemo ?? Boolean(existing.is_demo)),
          String(existing.id)
        );
      return {
        id: String(existing.id),
        name: input.name.trim(),
        code: cleanCode,
        description: input.description?.trim() ?? String(existing.description ?? ""),
        isDemo: input.isDemo ?? Boolean(existing.is_demo),
        createdAt: String(existing.created_at),
      };
    }
    this.db
      .prepare(
        "INSERT INTO departments (id, name, code, description, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      )
      .run(id, input.name.trim(), cleanCode, input.description?.trim() ?? "", Number(Boolean(input.isDemo)), now);
    return {
      id,
      name: input.name.trim(),
      code: cleanCode,
      description: input.description?.trim() ?? "",
      isDemo: Boolean(input.isDemo),
      createdAt: now,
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
    const rows = this.db
      .prepare("SELECT * FROM civic_issues ORDER BY last_activity_at DESC")
      .all() as Array<Record<string, unknown>>;
    const allIssues = rows.map((row) => this.rowToIssue(row, null, null, null, true));
    return filterAuthorityIssuesList(allIssues, filters);
  }

  async getAuthorityOverview(): Promise<AuthorityOverviewSummary> {
    const issues = await this.listAuthorityIssues();
    const totalReportsRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM reports")
      .get() as { cnt: number };
    const [departments, profiles] = await Promise.all([
      this.listDepartments(),
      this.listProfiles(),
    ]);
    const officers = profiles.filter(
      (p) => !p.isSuspended && (p.role === "authority" || p.role === "moderator" || p.role === "admin")
    );
    const auditRows = this.db
      .prepare("SELECT * FROM issue_audit_logs ORDER BY created_at DESC LIMIT 25")
      .all() as Array<Record<string, unknown>>;
    const recentAuditLogs: IssueAuditLogItem[] = auditRows.map((a) => ({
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
      totalReports: Number(totalReportsRow.cnt ?? 0),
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
    const existing = this.db.prepare("SELECT * FROM civic_issues WHERE id = ?").get(issueId) as
      | Record<string, unknown>
      | undefined;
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
      const deptRow = this.db
        .prepare("SELECT name FROM departments WHERE id = ?")
        .get(patch.departmentId) as { name?: string } | undefined;
      if (deptRow?.name) resolvedDeptName = deptRow.name;
    } else if (patch.departmentId === null) {
      resolvedDeptName = null;
    }

    const nextStatus = patch.status ?? prevStatus;
    const nextCategory = patch.category ?? (existing.category as CivicCategory);
    const nextPriority = patch.priorityLevel ?? prevPriority;
    const nextAssigned = patch.assignedTo !== undefined ? patch.assignedTo : prevAssigned;
    const nextEta =
      patch.expectedCompletionDate !== undefined
        ? patch.expectedCompletionDate
        : (existing.expected_completion_date ? String(existing.expected_completion_date) : null);

    const isResolution = nextStatus === "resolved" || nextStatus === "verification_pending";
    const nextResolvedBy = isResolution
      ? (existing.resolved_by ? String(existing.resolved_by) : actorId)
      : existing.resolved_by ? String(existing.resolved_by) : null;
    const nextResolvedAt = isResolution
      ? (existing.resolved_at ? String(existing.resolved_at) : now)
      : existing.resolved_at ? String(existing.resolved_at) : null;

    this.db
      .prepare(
        `UPDATE civic_issues
         SET status = ?, category = ?, priority_level = ?,
             department_id = ?, department_name = ?, assigned_to = ?,
             expected_completion_date = ?,
             rejection_reason = COALESCE(?, rejection_reason),
             duplicate_of_issue_id = COALESCE(?, duplicate_of_issue_id),
             resolution_summary = COALESCE(?, resolution_summary),
             verified_authority_note = COALESCE(?, verified_authority_note),
             resolved_by = ?, resolved_at = ?,
             last_activity_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        nextStatus,
        nextCategory,
        nextPriority,
        patch.departmentId !== undefined ? patch.departmentId : (existing.department_id ? String(existing.department_id) : null),
        resolvedDeptName,
        nextAssigned,
        nextEta,
        patch.rejectionReason ?? null,
        patch.duplicateOfIssueId ?? null,
        patch.resolutionSummary ?? null,
        patch.verifiedAuthorityNote ?? null,
        nextResolvedBy,
        nextResolvedAt,
        now,
        now,
        issueId
      );

    if (patch.priorityLevel && patch.priorityLevel !== prevPriority) {
      this.recordAuditLog({
        issueId,
        actorId,
        action: "priority_change",
        previousValue: prevPriority,
        newValue: patch.priorityLevel,
        note: `Priority changed from ${prevPriority} to ${patch.priorityLevel}.`,
        createdAt: now,
      });
    }
    if (patch.departmentId !== undefined || patch.departmentName !== undefined || patch.assignedTo !== undefined) {
      this.recordAuditLog({
        issueId,
        actorId,
        action: "assignment_change",
        previousValue: prevDept ?? prevAssigned ?? "Unassigned",
        newValue: resolvedDeptName ?? nextAssigned ?? "Unassigned",
        note: `Assigned to ${resolvedDeptName ?? "Unassigned"}${nextAssigned ? ` (officer ${nextAssigned.slice(0, 8)})` : ""}.`,
        createdAt: now,
      });
    }
    if (patch.status && patch.status !== prevStatus) {
      const statusMsg =
        patch.publicUpdate?.trim() ||
        patch.resolutionSummary?.trim() ||
        patch.rejectionReason?.trim() ||
        `Official case status updated from ${prevStatus.replace(/_/g, " ")} to ${patch.status.replace(/_/g, " ")}.`;
      this.db
        .prepare(
          `INSERT INTO issue_updates (
            id, issue_id, author_id, update_type, content,
            previous_status, new_status, is_internal, created_at
          ) VALUES (?, ?, ?, 'status_change', ?, ?, ?, 0, ?)`
        )
        .run(crypto.randomUUID(), issueId, actorId, statusMsg, prevStatus, patch.status, now);

      this.recordAuditLog({
        issueId,
        actorId,
        action: "status_change",
        previousValue: prevStatus,
        newValue: patch.status,
        note: statusMsg,
        createdAt: now,
      });

      const followers = this.db
        .prepare("SELECT user_id FROM issue_followers WHERE issue_id = ?")
        .all(issueId) as Array<{ user_id: string }>;
      for (const f of followers) {
        this.createNotification({
          userId: f.user_id,
          actorId,
          type: "status_change",
          title: `Issue status changed to ${patch.status.replace(/_/g, " ")}`,
          body: statusMsg.slice(0, 140),
          linkUrl: `/issues/${issueId}`,
        });
      }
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

    const updated = this.recomputeIssueStats(issueId)!;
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
    const existing = this.db.prepare("SELECT * FROM civic_issues WHERE id = ?").get(issueId) as
      | Record<string, unknown>
      | undefined;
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

    this.db
      .prepare(
        `UPDATE civic_issues
         SET status = ?, last_activity_at = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(nextStatus, now, now, issueId);

    this.db
      .prepare(
        `INSERT INTO issue_updates (
          id, issue_id, author_id, update_type, content,
          previous_status, new_status, is_internal, created_at
        ) VALUES (?, ?, ?, 'status_change', ?, ?, ?, 0, ?)`
      )
      .run(crypto.randomUUID(), issueId, actorId, msg, prevStatus, nextStatus, now);

    this.recordAuditLog({
      issueId,
      actorId,
      action: action === "confirm_fixed" ? "citizen_confirmed_fix" : "citizen_reopened",
      previousValue: prevStatus,
      newValue: nextStatus,
      note: msg,
      createdAt: now,
    });

    const updated = this.recomputeIssueStats(issueId)!;
    publishRealtimeEvent({
      type: "issue:updated",
      issueId,
      payload: { issue: updated },
    });
    return updated;
  }

  async toggleReportLike(reportId: string, userId: string): Promise<{ liked: boolean; likeCount: number }> {
    const existing = this.db
      .prepare("SELECT 1 FROM report_likes WHERE report_id = ? AND user_id = ?")
      .get(reportId, userId);

    const now = new Date().toISOString();
    let liked = false;
    if (existing) {
      this.db
        .prepare("DELETE FROM report_likes WHERE report_id = ? AND user_id = ?")
        .run(reportId, userId);
      liked = false;
    } else {
      this.db
        .prepare("INSERT INTO report_likes (report_id, user_id, created_at) VALUES (?, ?, ?)")
        .run(reportId, userId, now);
      liked = true;
    }

    const cntRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM report_likes WHERE report_id = ?")
      .get(reportId) as { cnt: number };
    const likeCount = Number(cntRow.cnt ?? 0);
    this.db.prepare("UPDATE reports SET like_count = ? WHERE id = ?").run(likeCount, reportId);

    publishRealtimeEvent({
      type: "like:updated",
      reportId,
      payload: { reportId, likeCount },
    });

    return { liked, likeCount };
  }

  async toggleReportBookmark(reportId: string, userId: string): Promise<{ bookmarked: boolean }> {
    const existing = this.db
      .prepare("SELECT 1 FROM report_bookmarks WHERE report_id = ? AND user_id = ?")
      .get(reportId, userId);

    if (existing) {
      this.db
        .prepare("DELETE FROM report_bookmarks WHERE report_id = ? AND user_id = ?")
        .run(reportId, userId);
      return { bookmarked: false };
    }
    this.db
      .prepare("INSERT INTO report_bookmarks (report_id, user_id, created_at) VALUES (?, ?, ?)")
      .run(reportId, userId, new Date().toISOString());
    return { bookmarked: true };
  }

  async listBookmarkedReports(userId: string): Promise<CivicReport[]> {
    const rows = this.db
      .prepare(
        `SELECT r.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role,
                i.title AS issue_title, i.status AS issue_status, i.severity AS issue_severity,
                i.unique_reporter_count AS issue_unique_reporters, i.report_count AS issue_report_count,
                i.follower_count AS issue_follower_count, i.priority_score AS issue_priority_score
         FROM report_bookmarks b
         JOIN reports r ON r.id = b.report_id
         JOIN profiles p ON p.id = r.author_id
         JOIN civic_issues i ON i.id = r.issue_id
         WHERE b.user_id = ? AND r.is_hidden = 0
         ORDER BY b.created_at DESC`
      )
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((row) => this.rowToReport(row, userId));
  }

  async toggleIssueFollow(issueId: string, userId: string): Promise<{ following: boolean; followerCount: number }> {
    const existing = this.db
      .prepare("SELECT 1 FROM issue_followers WHERE issue_id = ? AND user_id = ?")
      .get(issueId, userId);

    if (existing) {
      this.db
        .prepare("DELETE FROM issue_followers WHERE issue_id = ? AND user_id = ?")
        .run(issueId, userId);
    } else {
      this.db
        .prepare("INSERT INTO issue_followers (issue_id, user_id, created_at) VALUES (?, ?, ?)")
        .run(issueId, userId, new Date().toISOString());
    }

    const updated = this.recomputeIssueStats(issueId);
    return {
      following: !existing,
      followerCount: updated?.followerCount ?? 0,
    };
  }

  async listComments(reportId: string, viewerId?: string | null): Promise<ReportComment[]> {
    const blockedIds = viewerId ? await this.listBlockedUserIds(viewerId) : [];
    const blockedSet = new Set(blockedIds);

    const rows = this.db
      .prepare(
        `SELECT c.*,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role
         FROM comments c
         JOIN profiles p ON p.id = c.author_id
         WHERE c.report_id = ? AND c.is_hidden = 0
         ORDER BY c.created_at ASC`
      )
      .all(reportId) as Array<Record<string, unknown>>;

    return rows
      .filter((r) => !blockedSet.has(String(r.author_id)))
      .map((r) => ({
        id: String(r.id),
        reportId: String(r.report_id),
        issueId: String(r.issue_id),
        authorId: String(r.author_id),
        author: rowToAuthor(r),
        parentId: r.parent_id ? String(r.parent_id) : null,
        content: String(r.content),
        isHidden: Boolean(r.is_hidden),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
  }

  async addComment(input: {
    reportId: string;
    authorId: string;
    content: string;
    parentId?: string | null;
  }): Promise<ReportComment> {
    const reportRow = this.db
      .prepare("SELECT id, issue_id, author_id FROM reports WHERE id = ?")
      .get(input.reportId) as { id: string; issue_id: string; author_id: string } | undefined;
    if (!reportRow) throw new Error("Report not found");

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    this.db
      .prepare(
        `INSERT INTO comments (id, report_id, issue_id, author_id, parent_id, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.reportId,
        reportRow.issue_id,
        input.authorId,
        input.parentId ?? null,
        input.content,
        now,
        now
      );

    const cntRow = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM comments WHERE report_id = ? AND is_hidden = 0")
      .get(input.reportId) as { cnt: number };
    const commentCount = Number(cntRow.cnt ?? 0);
    this.db.prepare("UPDATE reports SET comment_count = ? WHERE id = ?").run(commentCount, input.reportId);

    this.db
      .prepare("UPDATE civic_issues SET last_activity_at = ? WHERE id = ?")
      .run(now, reportRow.issue_id);

    const actor = (await this.getProfileById(input.authorId))!;
    // Notify report author
    this.createNotification({
      userId: reportRow.author_id,
      actorId: input.authorId,
      type: "comment",
      title: `${actor.displayName} commented on your report`,
      body: input.content.slice(0, 140),
      linkUrl: `/issues/${reportRow.issue_id}`,
    });

    // Notify parent comment author if reply
    if (input.parentId) {
      const parentRow = this.db
        .prepare("SELECT author_id FROM comments WHERE id = ?")
        .get(input.parentId) as { author_id: string } | undefined;
      if (parentRow && parentRow.author_id !== reportRow.author_id) {
        this.createNotification({
          userId: parentRow.author_id,
          actorId: input.authorId,
          type: "reply",
          title: `${actor.displayName} replied to your comment`,
          body: input.content.slice(0, 140),
          linkUrl: `/issues/${reportRow.issue_id}`,
        });
      }
    }

    const comment: ReportComment = {
      id,
      reportId: input.reportId,
      issueId: reportRow.issue_id,
      authorId: input.authorId,
      author: {
        id: actor.id,
        displayName: actor.displayName,
        avatarUrl: actor.avatarUrl,
        homeCity: actor.homeCity,
        role: actor.role,
      },
      parentId: input.parentId ?? null,
      content: input.content,
      isHidden: false,
      createdAt: now,
      updatedAt: now,
    };

    publishRealtimeEvent({
      type: "comment:created",
      issueId: reportRow.issue_id,
      reportId: input.reportId,
      payload: { comment, commentCount },
    });

    return comment;
  }

  async listNotifications(userId: string): Promise<AppNotification[]> {
    const rows = this.db
      .prepare(
        `SELECT n.*, p.display_name AS actor_name
         FROM notifications n
         LEFT JOIN profiles p ON p.id = n.actor_id
         WHERE n.user_id = ?
         ORDER BY n.created_at DESC
         LIMIT 50`
      )
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      userId: String(r.user_id),
      actorId: r.actor_id ? String(r.actor_id) : null,
      actorName: r.actor_name ? String(r.actor_name) : null,
      type: r.type as AppNotification["type"],
      title: String(r.title),
      body: String(r.body),
      linkUrl: String(r.link_url),
      isRead: Boolean(r.is_read),
      createdAt: String(r.created_at),
    }));
  }

  async markNotificationsRead(userId: string, notificationIds?: string[]): Promise<void> {
    if (!notificationIds || notificationIds.length === 0) {
      this.db.prepare("UPDATE notifications SET is_read = 1 WHERE user_id = ?").run(userId);
      return;
    }
    const stmt = this.db.prepare(
      "UPDATE notifications SET is_read = 1 WHERE user_id = ? AND id = ?"
    );
    for (const id of notificationIds) {
      stmt.run(userId, id);
    }
  }

  async createFlag(input: {
    reporterId: string;
    targetType: ModerationFlag["targetType"];
    targetId: string;
    reason: string;
    details?: string;
  }): Promise<ModerationFlag> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO moderation_flags (id, reporter_id, target_type, target_id, reason, details, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        id,
        input.reporterId,
        input.targetType,
        input.targetId,
        input.reason,
        input.details ?? "",
        now
      );

    const profile = await this.getProfileById(input.reporterId);
    return {
      id,
      reporterId: input.reporterId,
      reporterName: profile?.displayName ?? "Citizen",
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      details: input.details ?? "",
      status: "pending",
      reviewedBy: null,
      resolutionNote: null,
      createdAt: now,
      resolvedAt: null,
    };
  }

  async listFlags(): Promise<ModerationFlag[]> {
    const rows = this.db
      .prepare(
        `SELECT f.*, p.display_name AS reporter_name
         FROM moderation_flags f
         JOIN profiles p ON p.id = f.reporter_id
         ORDER BY CASE WHEN f.status = 'pending' THEN 0 ELSE 1 END, f.created_at DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      reporterId: String(r.reporter_id),
      reporterName: String(r.reporter_name),
      targetType: r.target_type as ModerationFlag["targetType"],
      targetId: String(r.target_id),
      reason: String(r.reason),
      details: String(r.details ?? ""),
      status: r.status as ModerationFlag["status"],
      reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      createdAt: String(r.created_at),
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
    }));
  }

  async resolveFlag(
    flagId: string,
    moderatorId: string,
    status: "reviewed" | "resolved" | "dismissed",
    resolutionNote: string
  ): Promise<ModerationFlag | null> {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE moderation_flags
         SET status = ?, reviewed_by = ?, resolution_note = ?, resolved_at = ?
         WHERE id = ?`
      )
      .run(status, moderatorId, resolutionNote, now, flagId);

    const flags = await this.listFlags();
    return flags.find((f) => f.id === flagId) ?? null;
  }

  async toggleUserBlock(
    blockerId: string,
    blockedId: string,
    mode: "mute" | "block"
  ): Promise<{ active: boolean }> {
    const existing = this.db
      .prepare("SELECT 1 FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?")
      .get(blockerId, blockedId);
    if (existing) {
      this.db
        .prepare("DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?")
        .run(blockerId, blockedId);
      return { active: false };
    }
    this.db
      .prepare("INSERT INTO user_blocks (blocker_id, blocked_id, mode, created_at) VALUES (?, ?, ?, ?)")
      .run(blockerId, blockedId, mode, new Date().toISOString());
    return { active: true };
  }

  async listBlockedUserIds(blockerId: string): Promise<string[]> {
    const rows = this.db
      .prepare("SELECT blocked_id FROM user_blocks WHERE blocker_id = ?")
      .all(blockerId) as Array<{ blocked_id: string }>;
    return rows.map((r) => r.blocked_id);
  }

  async listRecentUpdates(
    limit = 30
  ): Promise<Array<IssueUpdateItem & { issueTitle: string; issueStatus: IssueStatus }>> {
      const rows = this.db
      .prepare(
        `SELECT u.*, i.title AS issue_title, i.status AS issue_status,
                p.display_name AS author_name, p.avatar_url AS author_avatar,
                p.home_city AS author_city, p.role AS author_role
         FROM issue_updates u
         JOIN civic_issues i ON i.id = u.issue_id
         JOIN profiles p ON p.id = u.author_id
         WHERE COALESCE(u.is_internal, 0) = 0
         ORDER BY u.created_at DESC
         LIMIT ?`
      )
      .all(limit) as Array<Record<string, unknown>>;

    return rows.map((u) => ({
      id: String(u.id),
      issueId: String(u.issue_id),
      issueTitle: String(u.issue_title),
      issueStatus: u.issue_status as IssueStatus,
      authorId: String(u.author_id),
      author: rowToAuthor(u),
      updateType: u.update_type as IssueUpdateItem["updateType"],
      content: String(u.content),
      mediaUrl: u.media_url ? String(u.media_url) : null,
      mediaType: (u.media_type as "image" | "video" | null) ?? null,
      previousStatus: (u.previous_status as IssueStatus | null) ?? null,
      newStatus: (u.new_status as IssueStatus | null) ?? null,
      isInternal: Boolean(u.is_internal),
      createdAt: String(u.created_at),
    }));
  }

  async getAnalytics(): Promise<AnalyticsSummary> {
    const reports = this.db
      .prepare("SELECT category, approximate_area, created_at FROM reports WHERE is_hidden = 0")
      .all() as Array<{ category: CivicCategory; approximate_area: string; created_at: string }>;

    const issueRows = this.db
      .prepare("SELECT * FROM civic_issues ORDER BY unique_reporter_count DESC, priority_score DESC")
      .all() as Array<Record<string, unknown>>;

    const issues = issueRows.map((r) => this.rowToIssue(r));

    const categoryMap = new Map<CivicCategory, number>();
    const areaMap = new Map<string, { reportCount: number; issueIds: Set<string> }>();
    const dateMap = new Map<string, number>();

    for (const r of reports) {
      categoryMap.set(r.category, (categoryMap.get(r.category) ?? 0) + 1);
      const day = r.created_at.slice(0, 10);
      dateMap.set(day, (dateMap.get(day) ?? 0) + 1);
    }

    for (const issue of issues) {
      const areaKey = issue.approximateArea || "Unspecified area";
      const entry = areaMap.get(areaKey) ?? { reportCount: 0, issueIds: new Set<string>() };
      entry.reportCount += issue.reportCount;
      entry.issueIds.add(issue.id);
      areaMap.set(areaKey, entry);
    }

    const statusMap = new Map<IssueStatus, number>();
    for (const i of issues) {
      statusMap.set(i.status, (statusMap.get(i.status) ?? 0) + 1);
    }

    const resolvedIssues = statusMap.get("resolved") ?? 0;
    const unresolvedIssues = Math.max(0, issues.length - resolvedIssues);
    const recurringIssuesCount = issues.filter((i) => i.uniqueReporterCount >= 2).length;

    return {
      totalReports: reports.length,
      uniqueIssues: issues.length,
      resolvedIssues,
      unresolvedIssues,
      recurringIssuesCount,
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
