"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Bell,
  BellOff,
  CheckCircle2,
  Clock,
  Flag,
  GitMerge,
  MapPin,
  ShieldAlert,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import {
  CATEGORY_META,
  ISSUE_STATUSES,
  PRIORITY_META,
  STATUS_META,
  type CivicIssue,
  type CivicReport,
  type IssueAuditLogItem,
  type IssueStatus,
  type IssueUpdateItem,
} from "@/types/civic";
import { useApp } from "@/components/AppProvider";
import { InteractiveCivicMap } from "@/components/InteractiveCivicMap";
import { buildCivicRoutingSuggestion } from "@/lib/ai/civic-routing";

export default function IssueDetailPage() {
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const { user, subscribeRealtime } = useApp();

  const [issue, setIssue] = useState<CivicIssue | null>(null);
  const [reports, setReports] = useState<CivicReport[]>([]);
  const [updates, setUpdates] = useState<IssueUpdateItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<IssueAuditLogItem[]>([]);
  const [reopenReason, setReopenReason] = useState("");
  const [verifyingResolution, setVerifyingResolution] = useState(false);
  const [loading, setLoading] = useState(true);
  const [following, setFollowing] = useState(false);

  const [updateContent, setUpdateContent] = useState("");
  const [updateType, setUpdateType] = useState<"community_update" | "resolution_evidence">("community_update");
  const [updateFile, setUpdateFile] = useState<File | null>(null);
  const [modStatus, setModStatus] = useState<IssueStatus | "">("");
  const [posting, setPosting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const fetchIssue = useCallback(async () => {
    const res = await fetch(`/api/issues/${id}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        issue: CivicIssue;
        reports: CivicReport[];
        updates: IssueUpdateItem[];
        auditLogs?: IssueAuditLogItem[];
      };
      setIssue(data.issue);
      setReports(data.reports);
      setUpdates(data.updates);
      setAuditLogs(data.auditLogs ?? []);
      setFollowing(Boolean(data.issue.isFollowing));
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    fetchIssue();
  }, [fetchIssue]);

  useEffect(() => {
    return subscribeRealtime((evt) => {
      if (evt.issueId === id) {
        fetchIssue();
      }
    });
  }, [id, subscribeRealtime, fetchIssue]);

  const handleToggleFollow = async () => {
    if (!user) {
      setFeedback("Sign in to follow this issue for live status notifications.");
      return;
    }
    const res = await fetch(`/api/issues/${id}/follow`, { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { following: boolean; followerCount: number };
      setFollowing(data.following);
      setIssue((prev) => (prev ? { ...prev, followerCount: data.followerCount } : prev));
    }
  };

  const handlePostUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setFeedback("Sign in to post a community update or resolution evidence.");
      return;
    }
    setPosting(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("content", updateContent);
      fd.append("updateType", updateType);
      if (modStatus) fd.append("newStatus", modStatus);
      if (updateFile) fd.append("file", updateFile);

      const res = await fetch(`/api/issues/${id}/updates`, {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback(data.error ?? "Failed to post update.");
        return;
      }
      setUpdateContent("");
      setUpdateFile(null);
      setModStatus("");
      setFeedback("Update published to the live timeline.");
      fetchIssue();
    } finally {
      setPosting(false);
    }
  };

  const handleFlagDuplicate = async (reportId: string) => {
    if (!user) {
      setFeedback("Sign in to flag an incorrect duplicate match.");
      return;
    }
    const res = await fetch("/api/flags", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "duplicate_match",
        targetId: reportId,
        reason: "Incorrect duplicate match",
        details: `Flagged from shared civic issue ${id}`,
      }),
    });
    if (res.ok) {
      setFeedback("Incorrect duplicate match flagged for moderator review.");
    } else {
      const err = (await res.json()) as { error?: string };
      setFeedback(err.error ?? "Unable to submit duplicate flag.");
    }
  };

  const handleSplitDuplicate = async (reportId: string) => {
    if (!user) {
      setFeedback("Sign in to split a report into its own issue.");
      return;
    }
    setFeedback(null);
    const res = await fetch(`/api/reports/${reportId}/unlink-issue`, {
      method: "POST",
    });
    const data = (await res.json()) as { error?: string; issue?: { id: string } };
    if (!res.ok) {
      setFeedback(data.error ?? "Could not split report from this issue.");
      return;
    }
    setFeedback("Report separated into its own civic issue.");
    if (data.issue?.id) {
      router.push(`/issues/${data.issue.id}`);
    } else {
      fetchIssue();
    }
  };

  const handleVerifyResolution = async (action: "confirm_fixed" | "reopen") => {
    if (!user) {
      setFeedback("Sign in to confirm resolution or reopen this issue.");
      return;
    }
    setVerifyingResolution(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/issues/${id}/verify-resolution`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          reason: action === "reopen" ? reopenReason.trim() || undefined : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setFeedback(data.error ?? "Unable to record resolution verification.");
        return;
      }
      setReopenReason("");
      setFeedback(
        action === "confirm_fixed"
          ? "Thank you — resolution confirmed."
          : "Issue reopened for further authority review."
      );
      fetchIssue();
    } finally {
      setVerifyingResolution(false);
    }
  };

  if (loading) {
    return <div className="civic-card p-8 text-sm text-slate-500">Loading shared civic issue...</div>;
  }

  if (!issue) {
    return (
      <div className="civic-card p-8 text-center space-y-3">
        <p className="text-base font-medium">Civic issue not found</p>
        <Link href="/" className="text-sm text-[#0F52BA] underline">
          Return to community feed
        </Link>
      </div>
    );
  }

  const catMeta = CATEGORY_META[issue.category] ?? CATEGORY_META.other;
  const statusMeta = STATUS_META[issue.status];
  const prioMeta = PRIORITY_META[issue.priorityLevel ?? "medium"];
  const isMod = user?.role === "authority" || user?.role === "moderator" || user?.role === "admin";
  const canVerifyResolution = Boolean(
    user &&
      (issue.status === "verification_pending" || issue.status === "resolved") &&
      (issue.createdBy === user.id ||
        reports.some((r) => r.authorId === user.id) ||
        following ||
        isMod)
  );

  return (
    <div className="space-y-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to community feed
      </Link>

      {/* Issue Summary Banner */}
      <section className="civic-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-lg border px-2.5 py-0.5 text-xs font-medium ${catMeta.badgeClass}`}>
                {catMeta.label}
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                {statusMeta.label}
              </span>
              <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium capitalize">
                Severity: {issue.severity}
              </span>
              <span className={`rounded-lg border px-2.5 py-0.5 text-xs font-medium ${prioMeta.badgeClass}`}>
                Priority: {prioMeta.label}
              </span>
              {issue.departmentName && (
                <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium">
                  Dept: {issue.departmentName}
                </span>
              )}
              {issue.expectedCompletionDate && (
                <span className="rounded-lg bg-[var(--bg-subtle)] px-2.5 py-0.5 text-xs font-medium">
                  ETA: {issue.expectedCompletionDate}
                </span>
              )}
            </div>

            <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {issue.title}
            </h1>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {issue.approximateArea}
                {issue.city ? `, ${issue.city}` : ""}
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-slate-800 dark:text-slate-200">
                <Users className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
                {issue.uniqueReporterCount === 1
                  ? "1 user has reported this issue"
                  : `${issue.uniqueReporterCount} users have reported this issue`}{" "}
                ({issue.reportCount} total submission{issue.reportCount === 1 ? "" : "s"})
              </span>
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                Last active {new Date(issue.lastActivityAt).toLocaleString()}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleFollow}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium transition-colors ${
              following
                ? "border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-slate-800 dark:text-slate-200"
                : "bg-[#0F52BA] text-white hover:bg-[#0C449C]"
            }`}
          >
            {following ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            {following ? `Following (${issue.followerCount})` : `Follow Issue (${issue.followerCount})`}
          </button>
        </div>

        {/* Transparent Priority + AI Summary vs Verified Authority Note */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {issue.aiSummary && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/20 p-3.5 text-xs space-y-1">
              <div className="inline-flex items-center gap-1.5 font-semibold text-blue-900 dark:text-blue-200">
                <Sparkles className="h-3.5 w-3.5" />
                AI-Generated Civic Summary (Priority Score: {issue.priorityScore}/100)
              </div>
              <p className="text-slate-700 dark:text-slate-300">{issue.aiSummary}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Factors: {issue.priorityFactors.reporterCount} unique reporter(s), severity weight{" "}
                {issue.priorityFactors.severityWeight}, {issue.priorityFactors.ageDays} day(s) open.
              </p>
            </div>
          )}

          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs space-y-1.5">
            {(() => {
              const routing = buildCivicRoutingSuggestion({
                category: issue.category,
                city: issue.city,
                approximateArea: issue.approximateArea,
                severity: issue.severity,
                verifiedAuthorityNote: issue.verifiedAuthorityNote,
              });
              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                      {issue.verifiedAuthorityNote ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-slate-500" />
                      )}
                      Suggested Authority &amp; Delivery Status
                    </span>
                    <span className="rounded-full border border-slate-200 dark:border-slate-700 bg-[var(--bg-card)] px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                      {routing.deliveryStatusLabel}
                    </span>
                  </div>
                  <p className="font-medium text-slate-800 dark:text-slate-200">
                    {routing.suggestedDepartment}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400">{routing.routingReason}</p>
                  <p className="text-slate-600 dark:text-slate-400">
                    {issue.verifiedAuthorityNote
                      ? `Official note: ${issue.verifiedAuthorityNote}`
                      : routing.deliveryDisclaimer}
                  </p>
                </>
              );
            })()}
          </div>
        </div>

        {canVerifyResolution && (
          <div className="rounded-xl border border-teal-200 dark:border-teal-900 bg-teal-50/70 dark:bg-teal-950/30 p-4 space-y-2.5 text-xs">
            <p className="font-semibold text-teal-950 dark:text-teal-200">
              {issue.status === "verification_pending"
                ? "Authority marked this issue ready for citizen verification"
                : "Citizen Resolution Check"}
            </p>
            <p className="text-teal-900/80 dark:text-teal-300">
              Confirm if the problem has been fixed on site, or reopen the case if the problem still exists.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                disabled={verifyingResolution}
                onClick={() => handleVerifyResolution("confirm_fixed")}
                className="rounded-lg bg-emerald-600 px-3.5 py-1.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                Confirm Fixed
              </button>
              <input
                type="text"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder="Reason if issue still persists (optional)..."
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                disabled={verifyingResolution}
                onClick={() => handleVerifyResolution("reopen")}
                className="rounded-lg border border-orange-300 dark:border-orange-800 bg-orange-50 dark:bg-orange-950/40 px-3.5 py-1.5 font-medium text-orange-800 dark:text-orange-200 hover:bg-orange-100 disabled:opacity-50"
              >
                Reopen Issue
              </button>
            </div>
          </div>
        )}

        {issue.rejectionReason && issue.status === "rejected" && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 text-xs text-rose-900 dark:text-rose-200">
            <strong>Rejection reason:</strong> {issue.rejectionReason}
          </div>
        )}

        {issue.resolutionSummary && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-900 dark:text-emerald-200">
            <strong>Resolution summary:</strong> {issue.resolutionSummary}
          </div>
        )}

        {issue.lat !== null && issue.lng !== null && (
          <div className="pt-2 space-y-1.5">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
              Approximate Issue Map Location ({issue.approximateArea})
            </p>
            <InteractiveCivicMap
              center={{ lat: issue.lat, lng: issue.lng }}
              zoom={14}
              markers={[
                {
                  id: issue.id,
                  issueId: issue.id,
                  title: issue.title,
                  category: issue.category,
                  status: issue.status,
                  approximateArea: issue.approximateArea,
                  lat: issue.lat,
                  lng: issue.lng,
                  uniqueReporterCount: issue.uniqueReporterCount,
                },
              ]}
              heightClass="h-52"
            />
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Connected Reports & Photos */}
        <div className="lg:col-span-7 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Connected Reports &amp; Supporting Media ({reports.length})
          </h2>

          {reports.map((r, index) => (
            <div key={r.id} className="civic-card overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-subtle)] text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {index === 0 ? "Original Report" : `Related Report #${index + 1}`}
                  </span>
                  <span className="text-slate-500">by {r.author.displayName}</span>
                  {r.matchType !== "original" && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 text-[10px] font-medium text-indigo-700 dark:text-indigo-300">
                      <GitMerge className="h-3 w-3" />
                      {r.matchType.replace(/_/g, " ")} ({Math.round(r.matchConfidence * 100)}%)
                    </span>
                  )}
                </div>
                {reports.length > 1 && (
                  <div className="flex items-center gap-2 flex-wrap">
                    {(user?.id === r.authorId || isMod) && (
                      <button
                        type="button"
                        onClick={() => handleSplitDuplicate(r.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--bg-subtle)]"
                      >
                        Separate issue
                      </button>
                    )}
                    {index > 0 && (
                      <button
                        type="button"
                        onClick={() => handleFlagDuplicate(r.id)}
                        className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-rose-600"
                      >
                        <Flag className="h-3 w-3" />
                        Flag wrong match
                      </button>
                    )}
                  </div>
                )}
              </div>

              {r.mediaType === "video" ? (
                <video src={r.mediaUrl} controls className="max-h-72 w-full object-cover bg-slate-900" />
              ) : (
                <img src={r.mediaUrl} alt={r.caption.slice(0, 80)} className="max-h-72 w-full object-cover" />
              )}

              <div className="p-4 text-sm text-slate-700 dark:text-slate-300 space-y-1">
                <p>{r.caption}</p>
                <p className="text-[11px] text-slate-500">
                  {r.approximateArea} • {new Date(r.createdAt).toLocaleString()}
                  {r.locationSource ? ` • Source: ${r.locationSource.replace(/_/g, " ")}` : ""}
                  {r.locationAccuracyMeters ? ` (±${r.locationAccuracyMeters}m)` : ""}
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Live Timeline & Update Composer */}
        <div className="lg:col-span-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Live Progress &amp; Timeline
          </h2>

          <form onSubmit={handlePostUpdate} className="civic-card p-4 space-y-3">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Post Live Update or Resolution Evidence
            </h3>
            {feedback && (
              <p className="rounded-lg bg-[var(--bg-subtle)] px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300">
                {feedback}
              </p>
            )}
            <div className="flex gap-2">
              <select
                value={updateType}
                onChange={(e) =>
                  setUpdateType(e.target.value as "community_update" | "resolution_evidence")
                }
                className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
              >
                <option value="community_update">Community status update</option>
                <option value="resolution_evidence">Resolution / repair evidence</option>
              </select>

              {isMod && (
                <select
                  value={modStatus}
                  onChange={(e) => setModStatus(e.target.value as IssueStatus | "")}
                  className="flex-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                >
                  <option value="">Keep current status</option>
                  {ISSUE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      Set: {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <textarea
              required
              rows={2}
              value={updateContent}
              onChange={(e) => setUpdateContent(e.target.value)}
              placeholder='e.g. "Road repair crew arrived on site" or "Water leak is still active"'
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-xs"
            />

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-xs hover:bg-[var(--bg-subtle)]">
                <Upload className="h-3.5 w-3.5" />
                {updateFile ? updateFile.name.slice(0, 18) : "Attach photo/video"}
                <input
                  type="file"
                  accept="image/*,video/*"
                  onChange={(e) => setUpdateFile(e.target.files?.[0] ?? null)}
                  className="hidden"
                />
              </label>

              <button
                type="submit"
                disabled={posting}
                className="rounded-xl bg-[#0F52BA] px-3.5 py-1.5 text-xs font-medium text-white disabled:opacity-50"
              >
                {posting ? "Posting..." : "Post Update"}
              </button>
            </div>
          </form>

          <div className="civic-card p-4 space-y-3">
            {updates.length === 0 ? (
              <p className="text-xs text-slate-500">
                No follow-up updates yet. Post an update above when repair work begins or conditions change.
              </p>
            ) : (
              <ol className="space-y-3">
                {updates.map((u) => (
                  <li key={u.id} className="border-l-2 border-[var(--border-subtle)] pl-3 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {u.author.displayName}
                      </span>
                      <span>{new Date(u.createdAt).toLocaleString()}</span>
                    </div>
                    {u.newStatus && (
                      <span className="inline-block rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-medium text-emerald-700 dark:text-emerald-300">
                        Status → {STATUS_META[u.newStatus].label}
                      </span>
                    )}
                    <p className="text-xs text-slate-700 dark:text-slate-300">{u.content}</p>
                    {u.mediaUrl && (
                      <div className="pt-1">
                        {u.mediaType === "video" ? (
                          <video src={u.mediaUrl} controls className="max-h-44 rounded-lg w-full object-cover" />
                        ) : (
                          <img src={u.mediaUrl} alt="Update evidence" className="max-h-44 rounded-lg w-full object-cover" />
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>

          {auditLogs.length > 0 && (
            <div className="civic-card p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Public Case &amp; Status History ({auditLogs.length})
              </h3>
              <ol className="space-y-2 text-[11px]">
                {auditLogs.slice(0, 12).map((log) => (
                  <li key={log.id} className="border-l-2 border-[var(--border-subtle)] pl-2.5">
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {log.action.replace(/_/g, " ")} • {log.actorName}
                      </span>
                      <span>{new Date(log.createdAt).toLocaleString()}</span>
                    </div>
                    {log.note && <p className="text-slate-600 dark:text-slate-400">{log.note}</p>}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
