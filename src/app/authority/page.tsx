"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  History,
  LayoutDashboard,
  Lock,
  Map as MapIcon,
  MapPin,
  Search,
  Settings,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react";
import {
  CATEGORY_META,
  CIVIC_CATEGORIES,
  ISSUE_STATUSES,
  PRIORITY_LEVELS,
  PRIORITY_META,
  STATUS_META,
  type CivicCategory,
  type CivicDepartment,
  type CivicIssue,
  type CivicReport,
  type IssueAuditLogItem,
  type IssueStatus,
  type IssueUpdateItem,
  type ModerationFlag,
  type PriorityLevel,
  type UserProfile,
  type UserRole,
} from "@/types/civic";
import type { AuthorityOverviewSummary } from "@/lib/db/types";
import { useApp } from "@/components/AppProvider";
import { InteractiveCivicMap } from "@/components/InteractiveCivicMap";

type AuthorityTab = "overview" | "cases" | "map" | "departments" | "analytics" | "settings";

export default function AuthorityPortalPage() {
  const { user, loading: authLoading, authMode, subscribeRealtime } = useApp();

  const [activeTab, setActiveTab] = useState<AuthorityTab>("overview");
  const [overview, setOverview] = useState<
    (AuthorityOverviewSummary & { flags?: ModerationFlag[] }) | null
  >(null);
  const [issues, setIssues] = useState<CivicIssue[]>([]);
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null);
  const [caseDetail, setCaseDetail] = useState<{
    issue: CivicIssue;
    reports: CivicReport[];
    updates: IssueUpdateItem[];
    auditLogs: IssueAuditLogItem[];
  } | null>(null);
  const [users, setUsers] = useState<
    Array<
      Pick<
        UserProfile,
        "id" | "displayName" | "homeCity" | "preferredArea" | "role" | "isSuspended" | "createdAt"
      >
    >
  >([]);

  // Queue & map filters
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CivicCategory | "all">("all");
  const [statusFilter, setStatusFilter] = useState<IssueStatus | "all">("all");
  const [priorityFilter, setPriorityFilter] = useState<PriorityLevel | "all">("all");
  const [departmentFilter, setDepartmentFilter] = useState<string>("all");
  const [areaFilter, setAreaFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");

  // Case editor state
  const [editStatus, setEditStatus] = useState<IssueStatus>("reported");
  const [editPriority, setEditPriority] = useState<PriorityLevel>("medium");
  const [editDeptId, setEditDeptId] = useState<string>("");
  const [editAssignedTo, setEditAssignedTo] = useState<string>("");
  const [editEta, setEditEta] = useState("");
  const [rejectionReason, setRejectionReason] = useState("");
  const [duplicatePrimaryId, setDuplicatePrimaryId] = useState("");
  const [resolutionSummary, setResolutionSummary] = useState("");
  const [publicUpdate, setPublicUpdate] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);

  // Department creation form
  const [deptName, setDeptName] = useState("");
  const [deptCode, setDeptCode] = useState("");
  const [deptDesc, setDeptDesc] = useState("");
  const [deptIsDemo, setDeptIsDemo] = useState(false);

  const [saving, setSaving] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAuthorized = Boolean(
    user && (user.role === "authority" || user.role === "moderator" || user.role === "admin")
  );

  const loadOverviewAndUsers = useCallback(async () => {
    if (!isAuthorized) return;
    const [ovRes, usrRes] = await Promise.all([
      fetch("/api/authority/overview", { cache: "no-store" }),
      fetch("/api/authority/users", { cache: "no-store" }),
    ]);
    if (ovRes.ok) {
      const ovData = (await ovRes.json()) as AuthorityOverviewSummary & {
        flags?: ModerationFlag[];
      };
      setOverview(ovData);
    }
    if (usrRes.ok) {
      const uData = (await usrRes.json()) as {
        users: Array<
          Pick<
            UserProfile,
            "id" | "displayName" | "homeCity" | "preferredArea" | "role" | "isSuspended" | "createdAt"
          >
        >;
      };
      setUsers(uData.users);
    }
  }, [isAuthorized]);

  const loadIssues = useCallback(async () => {
    if (!isAuthorized) return;
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (categoryFilter !== "all") params.set("category", categoryFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (priorityFilter !== "all") params.set("priority", priorityFilter);
    if (departmentFilter !== "all") params.set("departmentId", departmentFilter);
    if (areaFilter.trim()) params.set("area", areaFilter.trim());
    if (dateFrom) params.set("dateFrom", dateFrom);

    const res = await fetch(`/api/authority/issues?${params.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { issues: CivicIssue[] };
      setIssues(data.issues);
      if (!selectedIssueId && data.issues[0]) {
        setSelectedIssueId(data.issues[0].id);
      }
    }
  }, [
    isAuthorized,
    search,
    categoryFilter,
    statusFilter,
    priorityFilter,
    departmentFilter,
    areaFilter,
    dateFrom,
    selectedIssueId,
  ]);

  const loadCaseDetail = useCallback(
    async (issueId: string) => {
      if (!isAuthorized) return;
      const res = await fetch(`/api/authority/issues/${issueId}`, { cache: "no-store" });
      if (res.ok) {
        const d = (await res.json()) as {
          issue: CivicIssue;
          reports: CivicReport[];
          updates: IssueUpdateItem[];
          auditLogs: IssueAuditLogItem[];
        };
        setCaseDetail(d);
        setEditStatus(d.issue.status);
        setEditPriority(d.issue.priorityLevel ?? "medium");
        setEditDeptId(d.issue.departmentId ?? "");
        setEditAssignedTo(d.issue.assignedTo ?? "");
        setEditEta(d.issue.expectedCompletionDate ?? "");
        setRejectionReason(d.issue.rejectionReason ?? "");
        setDuplicatePrimaryId(d.issue.duplicateOfIssueId ?? "");
        setResolutionSummary(d.issue.resolutionSummary ?? "");
      }
    },
    [isAuthorized]
  );

  useEffect(() => {
    loadOverviewAndUsers();
    loadIssues();
  }, [loadOverviewAndUsers, loadIssues]);

  useEffect(() => {
    if (selectedIssueId && isAuthorized) {
      loadCaseDetail(selectedIssueId);
    }
  }, [selectedIssueId, isAuthorized, loadCaseDetail]);

  useEffect(() => {
    return subscribeRealtime(() => {
      loadOverviewAndUsers();
      loadIssues();
      if (selectedIssueId) loadCaseDetail(selectedIssueId);
    });
  }, [subscribeRealtime, loadOverviewAndUsers, loadIssues, selectedIssueId, loadCaseDetail]);

  const mapMarkers = useMemo(
    () =>
      issues
        .filter((i) => i.lat !== null && i.lng !== null)
        .map((i) => ({
          id: i.id,
          issueId: i.id,
          title: i.title,
          category: i.category,
          status: i.status,
          approximateArea: i.approximateArea,
          lat: i.lat as number,
          lng: i.lng as number,
          uniqueReporterCount: i.uniqueReporterCount,
        })),
    [issues]
  );

  const mapCenter = useMemo(() => {
    if (mapMarkers[0]) return { lat: mapMarkers[0].lat, lng: mapMarkers[0].lng };
    return { lat: 20.5937, lng: 78.9629 };
  }, [mapMarkers]);

  const handleSaveCase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedIssueId) return;
    setSaving(true);
    setBannerMsg(null);
    setErrorMsg(null);

    try {
      const selectedDept = overview?.departments.find((d) => d.id === editDeptId);
      const res = await fetch(`/api/authority/issues/${selectedIssueId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editStatus,
          priorityLevel: editPriority,
          departmentId: editDeptId || null,
          departmentName: selectedDept?.name ?? (editDeptId ? undefined : null),
          assignedTo: editAssignedTo || null,
          expectedCompletionDate: editEta || null,
          rejectionReason: editStatus === "rejected" ? rejectionReason.trim() : null,
          duplicateOfIssueId: editStatus === "duplicate" ? duplicatePrimaryId || null : null,
          resolutionSummary: resolutionSummary.trim() || null,
          publicUpdate: publicUpdate.trim() || undefined,
          internalNote: internalNote.trim() || undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setErrorMsg(data.error ?? "Failed to update civic case.");
        return;
      }

      if (evidenceFile) {
        const fd = new FormData();
        fd.append(
          "content",
          resolutionSummary.trim() || publicUpdate.trim() || "Authority attached progress/completion evidence."
        );
        fd.append("updateType", "resolution_evidence");
        fd.append("file", evidenceFile);
        await fetch(`/api/issues/${selectedIssueId}/updates`, {
          method: "POST",
          body: fd,
        });
      }

      setPublicUpdate("");
      setInternalNote("");
      setEvidenceFile(null);
      setBannerMsg("Case updated and synchronized with citizen timeline.");
      await Promise.all([
        loadOverviewAndUsers(),
        loadIssues(),
        loadCaseDetail(selectedIssueId),
      ]);
    } catch {
      setErrorMsg("Network error while saving case updates.");
    } finally {
      setSaving(false);
    }
  };

  const handleCreateDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerMsg(null);
    setErrorMsg(null);
    const res = await fetch("/api/authority/departments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: deptName,
        code: deptCode,
        description: deptDesc,
        isDemo: deptIsDemo,
      }),
    });
    const d = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(d.error ?? "Could not save department.");
      return;
    }
    setDeptName("");
    setDeptCode("");
    setDeptDesc("");
    setDeptIsDemo(false);
    setBannerMsg("Department saved.");
    loadOverviewAndUsers();
  };

  const handleRoleUpdate = async (userId: string, role: UserRole) => {
    setBannerMsg(null);
    setErrorMsg(null);
    const res = await fetch("/api/authority/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, role }),
    });
    const d = (await res.json()) as { error?: string };
    if (!res.ok) {
      setErrorMsg(d.error ?? "Only admins can assign roles.");
      return;
    }
    setBannerMsg("Role updated.");
    loadOverviewAndUsers();
  };

  if (authLoading) {
    return (
      <div className="civic-card mx-auto max-w-lg p-8 text-center space-y-3">
        <ShieldCheck className="mx-auto h-9 w-9 text-[#0F52BA] animate-pulse" />
        <h1 className="text-base font-semibold">Checking Authority Portal Access…</h1>
        <p className="text-xs text-slate-500">Verifying your authenticated session and role.</p>
      </div>
    );
  }

  if (authMode === "unconfigured") {
    return (
      <div className="civic-card mx-auto max-w-lg p-8 text-center space-y-3 border border-rose-200 dark:border-rose-900">
        <AlertTriangle className="mx-auto h-9 w-9 text-rose-500" />
        <h1 className="text-lg font-semibold">Supabase Configuration Required</h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          This deployment cannot access authority accounts or shared civic issues until{" "}
          <code>NEXT_PUBLIC_SUPABASE_URL</code>, <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
          <code>SUPABASE_SERVICE_ROLE_KEY</code> are configured in your hosting environment.
        </p>
      </div>
    );
  }

  if (!isAuthorized) {
    return (
      <div className="civic-card mx-auto max-w-lg p-8 text-center space-y-3">
        <Lock className="mx-auto h-9 w-9 text-slate-400" />
        <h1 className="text-lg font-semibold">Protected Civic Authority Portal</h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Access to <code>/authority</code> is restricted to verified municipal authority officers,
          moderators, and administrators. Public citizen accounts cannot alter official case
          statuses or view internal authority notes.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            href="/"
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-medium"
          >
            Citizen Feed
          </Link>
          <Link
            href="/auth?next=/authority"
            className="rounded-xl bg-[#0F52BA] px-4 py-2 text-xs font-medium text-white"
          >
            Sign In
          </Link>
        </div>
      </div>
    );
  }

  const navItems: Array<{ id: AuthorityTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "cases", label: `Issues (${issues.length})`, icon: ClipboardList },
    { id: "map", label: `Map (${mapMarkers.length})`, icon: MapIcon },
    { id: "departments", label: "Departments & Staff", icon: Building2 },
    { id: "analytics", label: "Analytics", icon: BarChart3 },
    { id: "settings", label: "Flags & Settings", icon: Settings },
  ];

  return (
    <div className="space-y-6">
      {/* Authority Portal Masthead */}
      <header className="civic-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-l-4 border-l-[#0F52BA]">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0F52BA] dark:text-[#4D8DFF]">
            <ShieldCheck className="h-3.5 w-3.5" />
            Municipal Case Management &amp; Operations
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
            Traceback AI Authority Operations Portal
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Signed in as <strong>{user?.displayName}</strong> ({user?.role}) • Synchronized live
            with shared citizen reports
          </p>
        </div>

        <nav className="flex flex-wrap gap-1.5" aria-label="Authority navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#0F52BA] text-white shadow-xs"
                    : "bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-2.5 text-xs text-rose-800 dark:text-rose-200">
          {errorMsg}
        </div>
      )}
      {bannerMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
          {bannerMsg}
        </div>
      )}

      {/* TAB 1: OVERVIEW */}
      {activeTab === "overview" && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {[
              { label: "Total Citizen Reports", value: overview.totalReports },
              { label: "New / Submitted", value: overview.newSubmitted },
              { label: "Under Review", value: overview.underReview },
              { label: "Approved", value: overview.approved },
              { label: "Assigned", value: overview.assigned },
              { label: "Work In Progress", value: overview.inProgress },
              { label: "Verification Pending", value: overview.verificationPending },
              { label: "Resolved", value: overview.resolved },
              { label: "Reopened", value: overview.reopened },
              { label: "Rejected / Duplicate", value: overview.rejected + overview.duplicate },
            ].map((card) => (
              <div key={card.label} className="civic-card p-4">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {card.label}
                </p>
                <p className="mt-1 text-2xl font-semibold text-slate-900 dark:text-slate-100">
                  {card.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <section className="civic-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">Priority Distribution</h2>
              <div className="space-y-2 text-xs">
                {overview.byPriority.map((p) => (
                  <div key={p.priority} className="flex items-center justify-between">
                    <span className={`rounded-md border px-2 py-0.5 font-medium ${PRIORITY_META[p.priority].badgeClass}`}>
                      {PRIORITY_META[p.priority].label}
                    </span>
                    <span className="font-semibold">{p.count}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="civic-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">By Department</h2>
              {overview.byDepartment.length === 0 ? (
                <p className="text-xs text-slate-500">No issues recorded yet.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {overview.byDepartment.map((d) => (
                    <div key={d.department} className="flex items-center justify-between">
                      <span className="truncate text-slate-700 dark:text-slate-300">{d.department}</span>
                      <span className="font-semibold">{d.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="civic-card p-5 space-y-3">
              <h2 className="text-sm font-semibold">Recent Audit Activity</h2>
              {overview.recentAuditLogs.length === 0 ? (
                <p className="text-xs text-slate-500">No audit entries yet.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto text-[11px]">
                  {overview.recentAuditLogs.slice(0, 10).map((log) => (
                    <div key={log.id} className="border-l-2 border-[var(--border-subtle)] pl-2.5">
                      <p className="font-medium text-slate-800 dark:text-slate-200">
                        {log.action.replace(/_/g, " ")} • {log.actorName}
                      </p>
                      <p className="text-slate-500 truncate">{log.note}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: ISSUE MANAGEMENT & CASE DETAIL */}
      {activeTab === "cases" && (
        <div className="space-y-4">
          {/* Filters */}
          <section className="civic-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 text-xs">
            <div className="relative lg:col-span-2">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search case ID, title, area, officer..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent pl-8 pr-3 py-2"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as IssueStatus | "all")}
              aria-label="Filter by case status"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
            >
              <option value="all">All statuses</option>
              {ISSUE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as PriorityLevel | "all")}
              aria-label="Filter by case priority"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
            >
              <option value="all">All priorities</option>
              {PRIORITY_LEVELS.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CivicCategory | "all")}
              aria-label="Filter by category"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
            >
              <option value="all">All categories</option>
              {CIVIC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_META[c].shortLabel}
                </option>
              ))}
            </select>
            <select
              value={departmentFilter}
              onChange={(e) => setDepartmentFilter(e.target.value)}
              aria-label="Filter by department"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
            >
              <option value="all">All departments</option>
              <option value="unassigned">Unassigned</option>
              {(overview?.departments ?? []).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              aria-label="Filter reported since"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
            />
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Case List */}
            <div className="lg:col-span-5 space-y-2 max-h-[780px] overflow-y-auto pr-1">
              {issues.length === 0 ? (
                <div className="civic-card p-6 text-xs text-slate-500">
                  No citizen issues match your current filters.
                </div>
              ) : (
                issues.map((issue) => {
                  const selected = issue.id === selectedIssueId;
                  const sMeta = STATUS_META[issue.status];
                  const pMeta = PRIORITY_META[issue.priorityLevel ?? "medium"];
                  return (
                    <button
                      key={issue.id}
                      type="button"
                      onClick={() => setSelectedIssueId(issue.id)}
                      className={`w-full text-left civic-card p-4 space-y-2 transition-colors ${
                        selected ? "border-[#0F52BA] ring-1 ring-[#0F52BA]" : "hover:bg-[var(--bg-subtle)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className={`rounded-full border px-2 py-0.5 font-medium ${sMeta.badgeClass}`}>
                          {sMeta.label}
                        </span>
                        <span className={`rounded-md border px-2 py-0.5 font-medium ${pMeta.badgeClass}`}>
                          {pMeta.label}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {issue.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span>{CATEGORY_META[issue.category].shortLabel}</span>
                        <span>•</span>
                        <span>{issue.approximateArea}</span>
                        <span>•</span>
                        <span>{issue.uniqueReporterCount} reporter(s)</span>
                      </div>
                      {issue.departmentName && (
                        <p className="text-[11px] text-[#0F52BA] dark:text-[#4D8DFF] font-medium">
                          Dept: {issue.departmentName}
                        </p>
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Selected Case Workbench */}
            <div className="lg:col-span-7 space-y-4">
              {!caseDetail ? (
                <div className="civic-card p-8 text-xs text-slate-500">
                  Select a citizen issue from the left queue to inspect its original submission and manage workflow actions.
                </div>
              ) : (
                <>
                  {/* Original Citizen Report Preservation Card */}
                  <section className="civic-card p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-[11px] font-mono text-slate-500">
                          Case ID: {caseDetail.issue.id}
                        </p>
                        <h2 className="text-lg font-semibold">{caseDetail.issue.title}</h2>
                        <p className="text-xs text-slate-500">
                          {caseDetail.issue.approximateArea}
                          {caseDetail.issue.city ? `, ${caseDetail.issue.city}` : ""} • Created{" "}
                          {new Date(caseDetail.issue.createdAt).toLocaleString()}
                        </p>
                      </div>
                      <Link
                        href={`/issues/${caseDetail.issue.id}`}
                        className="rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                      >
                        View Citizen Page →
                      </Link>
                    </div>

                    {/* Exact saved location map */}
                    {caseDetail.issue.lat !== null && caseDetail.issue.lng !== null && (
                      <InteractiveCivicMap
                        center={{ lat: caseDetail.issue.lat, lng: caseDetail.issue.lng }}
                        zoom={15}
                        markers={[
                          {
                            id: caseDetail.issue.id,
                            issueId: caseDetail.issue.id,
                            title: caseDetail.issue.title,
                            category: caseDetail.issue.category,
                            status: caseDetail.issue.status,
                            approximateArea: caseDetail.issue.approximateArea,
                            lat: caseDetail.issue.lat,
                            lng: caseDetail.issue.lng,
                            uniqueReporterCount: caseDetail.issue.uniqueReporterCount,
                          },
                        ]}
                        heightClass="h-44"
                      />
                    )}

                    {/* Connected Original Submissions */}
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Original Citizen Report Record(s) ({caseDetail.reports.length})
                      </h3>
                      {caseDetail.reports.map((r) => (
                        <div
                          key={r.id}
                          className="rounded-xl border border-[var(--border-subtle)] p-3.5 space-y-2 text-xs"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              {r.author.displayName} • Report ID: <code className="font-mono">{r.id}</code>
                            </span>
                            <span className="text-slate-500">
                              {new Date(r.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="text-slate-700 dark:text-slate-300">{r.caption}</p>
                          <p className="text-[11px] text-slate-500">
                            Original location: {r.originalArea ?? r.approximateArea}
                            {r.lat !== null && r.lng !== null
                              ? ` (${r.lat.toFixed(5)}, ${r.lng.toFixed(5)})`
                              : ""}
                            {" • "}Source: {r.locationSource.replace(/_/g, " ")}
                            {r.locationAccuracyMeters ? ` (±${r.locationAccuracyMeters}m)` : ""}
                          </p>
                          {r.mediaType === "video" ? (
                            <video src={r.mediaUrl} controls className="max-h-56 w-full rounded-lg object-cover" />
                          ) : (
                            <img src={r.mediaUrl} alt="Original citizen evidence" className="max-h-56 w-full rounded-lg object-cover" />
                          )}
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* Case Workflow Action Form */}
                  <form onSubmit={handleSaveCase} className="civic-card p-5 space-y-4 text-xs">
                    <h3 className="text-sm font-semibold">Case Routing, Status &amp; Official Updates</h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-medium mb-1">Official Status</label>
                        <select
                          value={editStatus}
                          onChange={(e) => setEditStatus(e.target.value as IssueStatus)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
                        >
                          {ISSUE_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {STATUS_META[s].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Priority Level</label>
                        <select
                          value={editPriority}
                          onChange={(e) => setEditPriority(e.target.value as PriorityLevel)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
                        >
                          {PRIORITY_LEVELS.map((p) => (
                            <option key={p} value={p}>
                              {PRIORITY_META[p].label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Department</label>
                        <select
                          value={editDeptId}
                          onChange={(e) => setEditDeptId(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
                        >
                          <option value="">Unassigned department</option>
                          {(overview?.departments ?? []).map((d: CivicDepartment) => (
                            <option key={d.id} value={d.id}>
                              {d.name} {d.isDemo ? "(Demo)" : ""}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Assigned Officer</label>
                        <select
                          value={editAssignedTo}
                          onChange={(e) => setEditAssignedTo(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
                        >
                          <option value="">Unassigned officer</option>
                          {(overview?.officers ?? []).map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.displayName} ({o.role})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Expected Completion Date</label>
                        <input
                          type="date"
                          value={editEta}
                          onChange={(e) => setEditEta(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
                        />
                      </div>
                    </div>

                    {editStatus === "rejected" && (
                      <div>
                        <label className="block font-medium text-rose-700 dark:text-rose-300 mb-1">
                          Rejection Reason (Required) *
                        </label>
                        <input
                          type="text"
                          required
                          value={rejectionReason}
                          onChange={(e) => setRejectionReason(e.target.value)}
                          placeholder="Explain why this case is rejected..."
                          className="w-full rounded-lg border border-rose-300 bg-transparent px-3 py-2"
                        />
                      </div>
                    )}

                    {editStatus === "duplicate" && (
                      <div>
                        <label className="block font-medium mb-1">
                          Primary Issue ID (Required) *
                        </label>
                        <select
                          required
                          value={duplicatePrimaryId}
                          onChange={(e) => setDuplicatePrimaryId(e.target.value)}
                          className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2"
                        >
                          <option value="">Select primary issue...</option>
                          {issues
                            .filter((i) => i.id !== caseDetail.issue.id)
                            .map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.title} ({i.approximateArea})
                              </option>
                            ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="block font-medium mb-1">
                        Resolution Summary (shown to citizen on verification/resolution)
                      </label>
                      <textarea
                        rows={2}
                        value={resolutionSummary}
                        onChange={(e) => setResolutionSummary(e.target.value)}
                        placeholder="Describe repair/resolution work completed..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2"
                      />
                    </div>

                    <div>
                      <label className="block font-medium mb-1">
                        Public Progress Update (visible on Citizen Feed &amp; sends notification)
                      </label>
                      <textarea
                        rows={2}
                        value={publicUpdate}
                        onChange={(e) => setPublicUpdate(e.target.value)}
                        placeholder="e.g. Approved for PWD patching crew dispatch..."
                        className="w-full rounded-lg border border-[var(--border-subtle)] bg-transparent px-3 py-2"
                      />
                    </div>

                    <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/50 dark:bg-amber-950/20 p-3 space-y-1.5">
                      <label className="block font-semibold text-amber-900 dark:text-amber-200">
                        Private Internal Authority Note (Hidden from Citizens)
                      </label>
                      <textarea
                        rows={2}
                        value={internalNote}
                        onChange={(e) => setInternalNote(e.target.value)}
                        placeholder="Internal operational notes, crew dispatch IDs, or inspection remarks..."
                        className="w-full rounded-lg border border-amber-200 dark:border-amber-800 bg-[var(--bg-card)] px-3 py-2"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 hover:bg-[var(--bg-subtle)]">
                        <Upload className="h-3.5 w-3.5" />
                        {evidenceFile ? evidenceFile.name.slice(0, 20) : "Attach after-repair photo/video"}
                        <input
                          type="file"
                          accept="image/*,video/*"
                          onChange={(e) => setEvidenceFile(e.target.files?.[0] ?? null)}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="submit"
                        disabled={saving}
                        className="rounded-xl bg-[#0F52BA] px-4 py-2 font-medium text-white hover:bg-[#0C449C] disabled:opacity-50"
                      >
                        {saving ? "Saving Case..." : "Save Case Action"}
                      </button>
                    </div>
                  </form>

                  {/* Internal + Public Updates & Audit History */}
                  <section className="civic-card p-5 space-y-4 text-xs">
                    <h3 className="text-sm font-semibold inline-flex items-center gap-1.5">
                      <History className="h-4 w-4 text-[#0F52BA]" />
                      Case Updates &amp; Complete Audit History
                    </h3>

                    {caseDetail.updates.filter((u) => u.isInternal).length > 0 && (
                      <div className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/40 dark:bg-amber-950/20 p-3 space-y-2">
                        <p className="font-semibold text-amber-900 dark:text-amber-200">
                          Internal Authority Notes (Not Visible to Citizens)
                        </p>
                        {caseDetail.updates
                          .filter((u) => u.isInternal)
                          .map((u) => (
                            <div key={u.id} className="border-l-2 border-amber-400 pl-2.5">
                              <p className="font-medium">
                                {u.author.displayName} • {new Date(u.createdAt).toLocaleString()}
                              </p>
                              <p>{u.content}</p>
                            </div>
                          ))}
                      </div>
                    )}

                    <div className="space-y-2 max-h-60 overflow-y-auto">
                      {caseDetail.auditLogs.map((log) => (
                        <div key={log.id} className="border-l-2 border-[var(--border-subtle)] pl-2.5">
                          <div className="flex items-center justify-between text-slate-500">
                            <span className="font-medium text-slate-800 dark:text-slate-200">
                              {log.action.replace(/_/g, " ")} • {log.actorName} ({log.actorRole})
                            </span>
                            <span>{new Date(log.createdAt).toLocaleString()}</span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-400">{log.note}</p>
                        </div>
                      ))}
                    </div>
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: AUTHORITY MAP WITH CLUSTERING */}
      {activeTab === "map" && (
        <div className="space-y-4">
          <div className="civic-card p-4 flex flex-wrap items-center gap-2.5 text-xs">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as CivicCategory | "all")}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
            >
              <option value="all">All categories</option>
              {CIVIC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_META[c].label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as IssueStatus | "all")}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
            >
              <option value="all">All statuses</option>
              {ISSUE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as PriorityLevel | "all")}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
            >
              <option value="all">All priorities</option>
              {PRIORITY_LEVELS.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              placeholder="Filter area..."
              className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-2.5 py-1.5"
            />
          </div>

          <div className="civic-card p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#0F52BA]" />
                Real Citizen Report Coordinates ({mapMarkers.length} geo-located cases, clustered by zoom)
              </span>
              <span className="text-slate-500">Click any marker to open its original case</span>
            </div>
            <InteractiveCivicMap
              center={mapCenter}
              zoom={mapMarkers.length > 0 ? 12 : 4}
              markers={mapMarkers}
              clusterMarkers
              onMarkerSelect={(issueId) => {
                setSelectedIssueId(issueId);
                setActiveTab("cases");
              }}
              heightClass="h-[540px]"
            />
          </div>
        </div>
      )}

      {/* TAB 4: DEPARTMENTS & STAFF */}
      {activeTab === "departments" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="civic-card p-5 space-y-4">
            <h2 className="text-sm font-semibold">Civic Departments ({overview?.departments.length ?? 0})</h2>
            <form onSubmit={handleCreateDepartment} className="space-y-3 rounded-xl bg-[var(--bg-subtle)] p-3.5 text-xs">
              <p className="font-medium">Add or Update Department</p>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={deptName}
                  onChange={(e) => setDeptName(e.target.value)}
                  placeholder="Department name (e.g. Roads & PWD)"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
                />
                <input
                  type="text"
                  required
                  value={deptCode}
                  onChange={(e) => setDeptCode(e.target.value)}
                  placeholder="Code (e.g. PWD)"
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
                />
              </div>
              <input
                type="text"
                value={deptDesc}
                onChange={(e) => setDeptDesc(e.target.value)}
                placeholder="Scope description..."
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5"
              />
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={deptIsDemo}
                  onChange={(e) => setDeptIsDemo(e.target.checked)}
                />
                Mark as Demo / Sandbox Department (transparently labeled)
              </label>
              <button
                type="submit"
                className="rounded-lg bg-[#0F52BA] px-3.5 py-1.5 font-medium text-white"
              >
                Save Department
              </button>
            </form>

            <div className="divide-y divide-[var(--border-subtle)] text-xs">
              {(overview?.departments ?? []).length === 0 ? (
                <p className="text-slate-500 py-2">No departments configured yet.</p>
              ) : (
                (overview?.departments ?? []).map((d) => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="font-semibold">
                        {d.name}{" "}
                        <span className="font-mono text-[10px] text-slate-500">({d.code})</span>
                        {d.isDemo && (
                          <span className="ml-1.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] text-amber-800">
                            DEMO
                          </span>
                        )}
                      </p>
                      <p className="text-slate-500">{d.description}</p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="civic-card p-5 space-y-4">
            <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[#0F52BA]" />
              Registered Accounts &amp; Role Management ({users.length})
            </h2>
            <p className="text-[11px] text-slate-500">
              Public registration creates citizen accounts by default. Only admins can promote
              accounts to authority or admin roles. Private emails and phone numbers are masked here.
            </p>
            <div className="divide-y divide-[var(--border-subtle)] max-h-96 overflow-y-auto text-xs">
              {users.map((u) => (
                <div key={u.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">{u.displayName}</p>
                    <p className="text-slate-500">
                      {u.homeCity || "Citizen"} • Joined {new Date(u.createdAt).toLocaleDateString()}
                    </p>
                  </div>
                  {user?.role === "admin" ? (
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleUpdate(u.id, e.target.value as UserRole)}
                      aria-label={`Role for ${u.displayName}`}
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1 text-xs"
                    >
                      <option value="citizen">citizen</option>
                      <option value="authority">authority</option>
                      <option value="moderator">moderator</option>
                      <option value="admin">admin</option>
                    </select>
                  ) : (
                    <span className="rounded-md bg-[var(--bg-subtle)] px-2 py-0.5 capitalize font-medium">
                      {u.role}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 5: ANALYTICS */}
      {activeTab === "analytics" && overview && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="civic-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Issues by Category (Database Counts)</h2>
            <div className="space-y-2 text-xs">
              {overview.byCategory.map((c) => (
                <div key={c.category} className="space-y-1">
                  <div className="flex justify-between">
                    <span>{CATEGORY_META[c.category].label}</span>
                    <span className="font-semibold">{c.count}</span>
                  </div>
                  <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                    <div
                      className="h-full bg-[#0F52BA]"
                      style={{
                        width: `${Math.min(100, (c.count / Math.max(1, overview.totalIssues)) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="civic-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">Top Areas by Case Count</h2>
            <div className="space-y-2 text-xs">
              {overview.byArea.map((a) => (
                <div key={a.area} className="flex items-center justify-between py-1 border-b border-[var(--border-subtle)]">
                  <span>{a.area}</span>
                  <span className="font-semibold">{a.count} issue(s)</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* TAB 6: FLAGS & SETTINGS */}
      {activeTab === "settings" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <section className="civic-card p-5 space-y-3">
            <h2 className="text-sm font-semibold inline-flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Community &amp; Duplicate Match Flags ({overview?.flags?.length ?? 0})
            </h2>
            {(overview?.flags ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No flags submitted.</p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {(overview?.flags ?? []).map((f) => (
                  <div key={f.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        [{f.targetType}] {f.reason} ({f.status})
                      </p>
                      <p className="text-slate-500">
                        Target: <code>{f.targetId}</code> • by {f.reporterName}
                      </p>
                    </div>
                    {f.status === "pending" && (
                      <button
                        type="button"
                        onClick={async () => {
                          await fetch("/api/moderation", {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              action: "resolve_flag",
                              flagId: f.id,
                              status: "resolved",
                              resolutionNote: "Reviewed in Authority Portal",
                            }),
                          });
                          loadOverviewAndUsers();
                        }}
                        className="rounded-lg bg-emerald-600 px-2.5 py-1 text-white font-medium"
                      >
                        Resolve
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="civic-card p-5 space-y-3 text-xs">
            <h2 className="text-sm font-semibold">Authority Profile &amp; Account Links</h2>
            <p className="text-slate-600 dark:text-slate-400">
              Account: <strong>{user?.displayName}</strong> ({user?.email ?? "Authenticated"}) • Role:{" "}
              <strong className="capitalize">{user?.role}</strong>
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              <Link
                href="/profile"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 font-medium"
              >
                <FileText className="h-3.5 w-3.5" />
                Authority Profile &amp; Notifications
              </Link>
              <Link
                href="/moderation"
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 font-medium"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Legacy Moderation View
              </Link>
            </div>
            <p className="text-[11px] text-slate-500 flex items-center gap-1 pt-2">
              <Clock className="h-3.5 w-3.5" />
              All authority status updates, assignments, and internal notes are audit-logged.
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
