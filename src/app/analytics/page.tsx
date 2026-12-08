"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { BarChart3, CheckCircle2, Layers, MapPin, Repeat, Sparkles } from "lucide-react";
import { CATEGORY_META, STATUS_META } from "@/types/civic";
import type { AnalyticsSummary } from "@/lib/db/types";

export default function AnalyticsPage() {
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/analytics", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { analytics: AnalyticsSummary }) => {
        setAnalytics(d.analytics);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading || !analytics) {
    return <div className="civic-card p-8 text-sm text-slate-500">Loading civic intelligence...</div>;
  }

  const maxCat = Math.max(1, ...analytics.categoryBreakdown.map((c) => c.count));
  const maxArea = Math.max(1, ...analytics.topAreas.map((a) => a.reportCount));
  const maxDay = Math.max(1, ...analytics.reportsOverTime.map((d) => d.count));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Civic Intelligence &amp; Analytics</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Verified database counts paired with automated recurring-issue prioritization.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
          <BarChart3 className="h-3.5 w-3.5 text-[#0F52BA]" />
          Live Database Metrics
        </span>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="civic-card p-4 space-y-1">
          <span className="text-xs text-slate-500">Total Reports</span>
          <p className="text-2xl font-semibold tabular-nums">{analytics.totalReports}</p>
        </div>
        <div className="civic-card p-4 space-y-1">
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Layers className="h-3.5 w-3.5 text-[#0F52BA]" />
            Unique Civic Issues
          </span>
          <p className="text-2xl font-semibold tabular-nums">{analytics.uniqueIssues}</p>
        </div>
        <div className="civic-card p-4 space-y-1">
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <Repeat className="h-3.5 w-3.5 text-amber-600" />
            Recurring Issues (2+ users)
          </span>
          <p className="text-2xl font-semibold tabular-nums">{analytics.recurringIssuesCount}</p>
        </div>
        <div className="civic-card p-4 space-y-1">
          <span className="text-xs text-slate-500 flex items-center gap-1">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            Resolved / Unresolved
          </span>
          <p className="text-2xl font-semibold tabular-nums">
            {analytics.resolvedIssues} <span className="text-sm font-normal text-slate-500">/ {analytics.unresolvedIssues}</span>
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Category Breakdown */}
        <section className="civic-card p-5 space-y-4">
          <h2 className="text-sm font-semibold">Most Reported Categories</h2>
          {analytics.categoryBreakdown.length === 0 ? (
            <p className="text-xs text-slate-500">No reports recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {analytics.categoryBreakdown.map((item) => {
                const pct = Math.round((item.count / maxCat) * 100);
                return (
                  <div key={item.category} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium">{CATEGORY_META[item.category].label}</span>
                      <span className="tabular-nums text-slate-500">{item.count}</span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0F52BA] dark:bg-[#4D8DFF]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Top Areas */}
        <section className="civic-card p-5 space-y-4">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-[#0F52BA]" />
            Frequently Reported Areas
          </h2>
          {analytics.topAreas.length === 0 ? (
            <p className="text-xs text-slate-500">No area data recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {analytics.topAreas.map((area) => {
                const pct = Math.round((area.reportCount / maxArea) * 100);
                return (
                  <div key={area.area} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium truncate">{area.area}</span>
                      <span className="tabular-nums text-slate-500 shrink-0">
                        {area.reportCount} report(s) • {area.issueCount} issue(s)
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                      <div className="h-full rounded-full bg-emerald-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Reports Over Time */}
        <section className="civic-card p-5 space-y-4">
          <h2 className="text-sm font-semibold">Reports Over Time (Last 14 Active Days)</h2>
          {analytics.reportsOverTime.length === 0 ? (
            <p className="text-xs text-slate-500">No timeline data yet.</p>
          ) : (
            <div className="flex items-end gap-2 h-36 pt-4">
              {analytics.reportsOverTime.map((d) => {
                const heightPct = Math.max(10, Math.round((d.count / maxDay) * 100));
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1 h-full justify-end">
                    <span className="text-[10px] tabular-nums text-slate-500">{d.count}</span>
                    <div
                      className="w-full max-w-8 rounded-t-md bg-[#0F52BA]/85 dark:bg-[#4D8DFF]/85"
                      style={{ height: `${heightPct}%` }}
                      title={`${d.date}: ${d.count} report(s)`}
                    />
                    <span className="text-[10px] text-slate-500 truncate max-w-full">
                      {d.date.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* AI-Prioritized Recurring Hotspots */}
        <section className="civic-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-[#0F52BA]" />
              Recurring Civic Hotspots (AI Priority Insights)
            </h2>
          </div>
          {analytics.recurringHotspots.length === 0 ? (
            <p className="text-xs text-slate-500">
              No multi-reporter hotspots yet. When two or more citizens report the same issue, it surfaces here automatically.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {analytics.recurringHotspots.map((issue) => (
                <Link
                  key={issue.id}
                  href={`/issues/${issue.id}`}
                  className="flex items-center justify-between gap-3 py-2.5 hover:bg-[var(--bg-subtle)] px-2 -mx-2 rounded-lg"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">{issue.title}</p>
                    <p className="text-[11px] text-slate-500">
                      {issue.approximateArea} • {issue.uniqueReporterCount} unique reporters • Priority{" "}
                      {issue.priorityScore}/100
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                      STATUS_META[issue.status].badgeClass
                    }`}
                  >
                    {STATUS_META[issue.status].label}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
