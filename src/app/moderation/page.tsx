"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import {
  CATEGORY_META,
  CIVIC_CATEGORIES,
  ISSUE_STATUSES,
  STATUS_META,
  type CivicCategory,
  type CivicIssue,
  type CivicReport,
  type IssueStatus,
  type ModerationFlag,
  type UserProfile,
} from "@/types/civic";
import { useApp } from "@/components/AppProvider";

export default function ModerationPage() {
  const { user, loading } = useApp();
  const [flags, setFlags] = useState<ModerationFlag[]>([]);
  const [issues, setIssues] = useState<CivicIssue[]>([]);
  const [reports, setReports] = useState<CivicReport[]>([]);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [authorityNotes, setAuthorityNotes] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    const res = await fetch("/api/moderation", { cache: "no-store" });
    if (!res.ok) {
      const d = (await res.json()) as { error?: string };
      setError(d.error ?? "Moderator access required.");
      return;
    }
    const data = (await res.json()) as {
      flags: ModerationFlag[];
      issues: CivicIssue[];
      reports: CivicReport[];
      users: UserProfile[];
    };
    setFlags(data.flags);
    setIssues(data.issues);
    setReports(data.reports);
    setUsers(data.users);
    setError(null);
  }, []);

  useEffect(() => {
    if (!loading && user) loadQueue();
  }, [loading, user, loadQueue]);

  const sendModerationAction = async (payload: Record<string, unknown>, message: string) => {
    setStatusMsg(null);
    const res = await fetch("/api/moderation", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setStatusMsg(message);
      loadQueue();
    }
  };

  if (!loading && (!user || (user.role !== "authority" && user.role !== "moderator" && user.role !== "admin"))) {
    return (
      <div className="civic-card mx-auto max-w-lg p-6 text-center space-y-3">
        <ShieldCheck className="mx-auto h-8 w-8 text-slate-400" />
        <h1 className="text-lg font-semibold">Moderator Access Required</h1>
        <p className="text-xs text-slate-500">
          This dashboard is protected by backend role-based authorization. Only verified moderators and admins can review flags or alter official issue statuses.
        </p>
        <Link href="/" className="text-xs font-medium text-[#0F52BA] underline">
          Return to Feed
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Moderator &amp; Civic Triage Console</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Review community flags, verify duplicate connections, update issue tracking status, and enforce spam policies.{" "}
            <Link href="/authority" className="font-medium text-[#0F52BA] underline">
              Open full Authority Operations Portal →
            </Link>
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-2 text-xs text-emerald-800 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      {/* Pending Flags */}
      <section className="civic-card p-5 space-y-3">
        <h2 className="text-sm font-semibold">Flagged Reports &amp; Duplicate Links ({flags.length})</h2>
        {flags.length === 0 ? (
          <p className="text-xs text-slate-500">No flags in queue.</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {flags.map((f) => (
              <div key={f.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold uppercase text-[10px] px-2 py-0.5 rounded bg-[var(--bg-subtle)]">
                      {f.targetType}
                    </span>
                    <span className="font-medium">{f.reason}</span>
                    <span className="text-slate-500">({f.status})</span>
                  </div>
                  <p className="text-slate-500 mt-0.5">
                    Target ID: <code>{f.targetId}</code> • Flagged by {f.reporterName}
                  </p>
                </div>
                {f.status === "pending" && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        sendModerationAction(
                          { action: "resolve_flag", flagId: f.id, status: "resolved", resolutionNote: "Reviewed and resolved" },
                          "Flag marked resolved."
                        )
                      }
                      className="rounded-lg bg-emerald-600 px-3 py-1 text-white font-medium"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        sendModerationAction(
                          { action: "resolve_flag", flagId: f.id, status: "dismissed", resolutionNote: "No policy violation" },
                          "Flag dismissed."
                        )
                      }
                      className="rounded-lg border border-[var(--border-subtle)] px-3 py-1 font-medium"
                    >
                      Dismiss
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Shared Issues Status & Category Control */}
      <section className="civic-card p-5 space-y-3">
        <h2 className="text-sm font-semibold">Shared Civic Issues ({issues.length})</h2>
        <div className="divide-y divide-[var(--border-subtle)]">
          {issues.map((issue) => (
            <div key={issue.id} className="py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div>
                <Link href={`/issues/${issue.id}`} className="font-semibold hover:underline">
                  {issue.title}
                </Link>
                <p className="text-slate-500">
                  {issue.approximateArea} • {issue.uniqueReporterCount} unique reporter(s)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={issue.category}
                  onChange={(e) =>
                    sendModerationAction(
                      { action: "update_issue", issueId: issue.id, category: e.target.value as CivicCategory },
                      "Issue category updated."
                    )
                  }
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1"
                >
                  {CIVIC_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_META[c].shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={issue.status}
                  onChange={(e) =>
                    sendModerationAction(
                      { action: "update_issue", issueId: issue.id, status: e.target.value as IssueStatus },
                      `Status updated to ${e.target.value}.`
                    )
                  }
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-1"
                >
                  {ISSUE_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_META[s].label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={authorityNotes[issue.id] ?? issue.verifiedAuthorityNote ?? ""}
                  onChange={(e) =>
                    setAuthorityNotes((prev) => ({ ...prev, [issue.id]: e.target.value }))
                  }
                  placeholder="Verified authority note..."
                  className="rounded-lg border border-[var(--border-subtle)] bg-transparent px-2 py-1 text-xs w-44"
                />
                <button
                  type="button"
                  onClick={() =>
                    sendModerationAction(
                      {
                        action: "update_issue",
                        issueId: issue.id,
                        verifiedAuthorityNote:
                          (authorityNotes[issue.id] ?? issue.verifiedAuthorityNote ?? "").trim() || null,
                      },
                      "Authority note updated."
                    )
                  }
                  className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 font-medium hover:bg-[var(--bg-subtle)]"
                >
                  Save Note
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Reports Visibility & User Suspension */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="civic-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Recent Reports</h2>
          <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
            {reports.map((r) => (
              <div key={r.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{r.caption}</p>
                  <p className="text-[11px] text-slate-500">
                    {r.author.displayName} • {r.approximateArea} {r.isHidden ? "• [HIDDEN]" : ""}
                  </p>
                  {issues.length > 1 && (
                    <select
                      aria-label={`Reassign report ${r.id}`}
                      value={r.issueId}
                      onChange={(e) =>
                        sendModerationAction(
                          { action: "reassign_report", reportId: r.id, newIssueId: e.target.value },
                          "Report reassigned to selected civic issue."
                        )
                      }
                      className="mt-1 max-w-full rounded border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 py-0.5 text-[11px]"
                    >
                      {issues.map((iss) => (
                        <option key={iss.id} value={iss.id}>
                          Issue: {iss.title.slice(0, 40)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    sendModerationAction(
                      { action: "hide_report", reportId: r.id, isHidden: !r.isHidden },
                      r.isHidden ? "Report restored." : "Report hidden from public feed."
                    )
                  }
                  className="shrink-0 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1"
                >
                  {r.isHidden ? "Restore" : "Hide"}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="civic-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Registered Community Members ({users.length})</h2>
          <div className="divide-y divide-[var(--border-subtle)] max-h-80 overflow-y-auto">
            {users.map((u) => (
              <div key={u.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-medium">
                    {u.displayName} <span className="text-slate-500">({u.role})</span>
                  </p>
                  <p className="text-[11px] text-slate-500">{u.homeCity || "No city set"}</p>
                </div>
                {u.id !== user?.id && (
                  <button
                    type="button"
                    onClick={() =>
                      sendModerationAction(
                        { action: "suspend_user", userId: u.id, isSuspended: !u.isSuspended },
                        u.isSuspended ? "User reinstated." : "User suspended."
                      )
                    }
                    className={`rounded-lg px-2.5 py-1 border ${
                      u.isSuspended
                        ? "border-emerald-300 text-emerald-700"
                        : "border-rose-300 text-rose-700"
                    }`}
                  >
                    {u.isSuspended ? "Unsuspend" : "Suspend"}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
