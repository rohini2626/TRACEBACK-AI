"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, Users } from "lucide-react";
import {
  STATUS_META,
  type CivicIssue,
  type IssueStatus,
  type IssueUpdateItem,
} from "@/types/civic";
import { useApp } from "@/components/AppProvider";

type LiveUpdate = IssueUpdateItem & { issueTitle: string; issueStatus: IssueStatus };

export default function LiveUpdatesPage() {
  const { realtimeConnected, subscribeRealtime } = useApp();
  const [updates, setUpdates] = useState<LiveUpdate[]>([]);
  const [activeIssues, setActiveIssues] = useState<CivicIssue[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLive = useCallback(async () => {
    const res = await fetch("/api/live", { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        updates: LiveUpdate[];
        activeIssues: CivicIssue[];
      };
      setUpdates(data.updates);
      setActiveIssues(data.activeIssues);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadLive();
  }, [loadLive]);

  useEffect(() => {
    return subscribeRealtime(() => {
      loadLive();
    });
  }, [subscribeRealtime, loadLive]);

  return (
    <div className="space-y-6">
      <div className="civic-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse-soft" />
            {realtimeConnected ? "Real-time stream connected" : "Connecting live stream..."}
          </div>
          <h1 className="mt-1 text-xl sm:text-2xl font-semibold">Live Civic Updates</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Follow ongoing repairs, newly connected duplicate reports, and community field updates as they happen.
          </p>
        </div>
        <Link
          href="/report"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white"
        >
          Submit Field Update
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-3">
          <h2 className="text-sm font-semibold">Recent Activity Stream</h2>
          {loading ? (
            <div className="civic-card p-6 text-xs text-slate-500">Loading live activity...</div>
          ) : updates.length === 0 ? (
            <div className="civic-card p-6 text-xs text-slate-500">
              No follow-up updates yet. Open any civic issue to post a live status or photo update.
            </div>
          ) : (
            updates.map((u) => (
              <Link
                key={u.id}
                href={`/issues/${u.issueId}`}
                className="civic-card block p-4 space-y-2 hover:shadow-sm"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {u.issueTitle}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      STATUS_META[u.issueStatus].badgeClass
                    }`}
                  >
                    {STATUS_META[u.issueStatus].label}
                  </span>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-300">{u.content}</p>
                {u.mediaUrl && (
                  <div>
                    {u.mediaType === "video" ? (
                      <video src={u.mediaUrl} controls className="max-h-48 rounded-lg w-full object-cover" />
                    ) : (
                      <img src={u.mediaUrl} alt="Live update" className="max-h-48 rounded-lg w-full object-cover" />
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>{u.author.displayName}</span>
                  <span>{new Date(u.createdAt).toLocaleString()}</span>
                </div>
              </Link>
            ))
          )}
        </div>

        <div className="lg:col-span-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Activity className="h-4 w-4 text-[#0F52BA]" />
            Active Civic Issues
          </h2>
          <div className="civic-card divide-y divide-[var(--border-subtle)]">
            {activeIssues.length === 0 ? (
              <p className="p-4 text-xs text-slate-500">No active issues recorded yet.</p>
            ) : (
              activeIssues.map((issue) => (
                <Link
                  key={issue.id}
                  href={`/issues/${issue.id}`}
                  className="flex items-center justify-between gap-3 p-3.5 hover:bg-[var(--bg-subtle)] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {issue.title}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-500">
                      <span>{issue.approximateArea}</span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {issue.uniqueReporterCount}
                      </span>
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
