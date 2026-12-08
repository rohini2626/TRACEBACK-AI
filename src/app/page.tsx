"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  CheckCircle2,
  Clock,
  Flame,
  MapPin,
  Plus,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import {
  CATEGORY_META,
  CIVIC_CATEGORIES,
  ISSUE_STATUSES,
  STATUS_META,
  type CivicCategory,
  type CivicReport,
  type IssueStatus,
} from "@/types/civic";
import { ReportCard } from "@/components/ReportCard";
import { useApp } from "@/components/AppProvider";
import { LocationPermissionDialog } from "@/components/LocationPermissionDialog";
import {
  loadSavedLocationState,
  saveLocationState,
  shouldShowLocationPrompt,
} from "@/lib/location/location-state";

type FeedTab = "recent" | "nearby" | "trending" | "resolved";

export default function HomeFeedPage() {
  const { user, subscribeRealtime, realtimeConnected } = useApp();
  const [tab, setTab] = useState<FeedTab>("recent");
  const [category, setCategory] = useState<CivicCategory | "all">("all");
  const [status, setStatus] = useState<IssueStatus | "all">("all");
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [geoCoords, setGeoCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [locationDialogOpen, setLocationDialogOpen] = useState(false);
  const [locationNotice, setLocationNotice] = useState<string | null>(null);
  const [reports, setReports] = useState<CivicReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [liveBannerCount, setLiveBannerCount] = useState(0);

  const fetchFeed = useCallback(async () => {
    const params = new URLSearchParams({ tab, category, status });
    if (search.trim()) params.set("search", search.trim());
    if (area.trim()) params.set("area", area.trim());
    if (dateFrom) params.set("dateFrom", dateFrom);
    if (geoCoords) {
      params.set("lat", String(geoCoords.lat));
      params.set("lng", String(geoCoords.lng));
    }

    const res = await fetch(`/api/reports?${params.toString()}`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as { reports: CivicReport[] };
      setReports(data.reports);
      setLiveBannerCount(0);
    }
    setLoading(false);
  }, [tab, category, status, search, area, dateFrom, geoCoords]);

  useEffect(() => {
    fetchFeed();
  }, [fetchFeed]);

  // Real-time feed synchronization without manual page refresh
  useEffect(() => {
    return subscribeRealtime((evt) => {
      if (evt.type === "report:created" || evt.type === "update:created") {
        setLiveBannerCount((c) => c + 1);
        fetchFeed();
      } else if (evt.type === "like:updated" && evt.reportId) {
        const nextLikeCount = Number(evt.payload.likeCount ?? 0);
        setReports((prev) =>
          prev.map((r) => (r.id === evt.reportId ? { ...r, likeCount: nextLikeCount } : r))
        );
      } else if (evt.type === "comment:created" && evt.reportId) {
        const nextCommentCount = Number(evt.payload.commentCount ?? 0);
        setReports((prev) =>
          prev.map((r) => (r.id === evt.reportId ? { ...r, commentCount: nextCommentCount } : r))
        );
      }
    });
  }, [subscribeRealtime, fetchFeed]);

  const handleUseLocationForNearby = () => {
    setTab("nearby");
    const saved = loadSavedLocationState();
    if (saved.lat !== null && saved.lng !== null) {
      setGeoCoords({ lat: saved.lat, lng: saved.lng });
      return;
    }
    if (shouldShowLocationPrompt(saved.choice)) {
      setLocationDialogOpen(true);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <LocationPermissionDialog
        open={locationDialogOpen}
        onAllowSuccess={(coords) => {
          setLocationDialogOpen(false);
          setGeoCoords(coords);
          saveLocationState({
            ...loadSavedLocationState(),
            choice: "granted",
            lat: coords.lat,
            lng: coords.lng,
            updatedAt: new Date().toISOString(),
          });
        }}
        onDeniedOrUnavailable={(reason, message) => {
          setLocationDialogOpen(false);
          setLocationNotice(message);
          saveLocationState({
            ...loadSavedLocationState(),
            choice: reason,
            updatedAt: new Date().toISOString(),
          });
        }}
        onNotNow={() => {
          setLocationDialogOpen(false);
          setLocationNotice("Using manual area filter. Open the Nearby map page to search or place a pin manually.");
          saveLocationState({
            ...loadSavedLocationState(),
            choice: "not_now",
            updatedAt: new Date().toISOString(),
          });
        }}
      />
      {/* Main Feed Column */}
      <div className="lg:col-span-8 space-y-5">
        {/* Hero Utility Strip */}
        <section className="civic-card p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#0F52BA] dark:text-[#4D8DFF]">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse-soft" />
                {realtimeConnected ? "Live civic feed active" : "Community civic feed"}
              </div>
              <h1 className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                Community Civic Reports
              </h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                See it. Share it. Trace it. Duplicate and nearby reports automatically connect into shared issue records.
              </p>
            </div>
            <Link
              href="/report"
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0F52BA] px-4 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-[#0C449C] transition-colors"
            >
              <Plus className="h-4 w-4" />
              Report a Problem
            </Link>
          </div>

          {/* Search & Filters */}
          <div className="mt-5 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search potholes, water leaks, neighborhoods, keywords..."
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-page)] pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
                />
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--bg-subtle)]"
              >
                <SlidersHorizontal className="h-4 w-4" />
                Filters
              </button>
            </div>

            {showAdvanced && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl bg-[var(--bg-subtle)] p-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Area / Locality
                  </label>
                  <input
                    type="text"
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="e.g. Oak Street, Ward 4"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Issue Status
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as IssueStatus | "all")}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                  >
                    <option value="all">All statuses</option>
                    {ISSUE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_META[s].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Reported Since
                  </label>
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Feed Tabs */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setTab("recent")}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === "recent"
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300"
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                Recent
              </button>
              <button
                type="button"
                onClick={handleUseLocationForNearby}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === "nearby"
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300"
                }`}
              >
                <MapPin className="h-3.5 w-3.5" />
                Nearby
              </button>
              <button
                type="button"
                onClick={() => setTab("trending")}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === "trending"
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300"
                }`}
              >
                <Flame className="h-3.5 w-3.5" />
                Trending
              </button>
              <button
                type="button"
                onClick={() => setTab("resolved")}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === "resolved"
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300"
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Resolved
              </button>
            </div>

            {/* Category filter pills */}
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setCategory("all")}
                className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                  category === "all"
                    ? "border-[#0F52BA] bg-[#EEF4FF] text-[#0F52BA] dark:bg-[#172338] dark:text-[#4D8DFF]"
                    : "border-[var(--border-subtle)] text-slate-600 dark:text-slate-400"
                }`}
              >
                All categories
              </button>
              {CIVIC_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    category === cat
                      ? "border-[#0F52BA] bg-[#EEF4FF] text-[#0F52BA] dark:bg-[#172338] dark:text-[#4D8DFF]"
                      : "border-[var(--border-subtle)] text-slate-600 dark:text-slate-400"
                  }`}
                >
                  {CATEGORY_META[cat].shortLabel}
                </button>
              ))}
            </div>
          </div>
        </section>

        {liveBannerCount > 0 && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center justify-between">
            <span>Feed synced automatically with new community activity.</span>
            <button type="button" onClick={fetchFeed} className="underline">
              Refresh now
            </button>
          </div>
        )}

        {locationNotice && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
            <span>{locationNotice}</span>
            <Link href="/nearby" className="shrink-0 font-medium text-[#0F52BA] underline">
              Open Nearby Map
            </Link>
          </div>
        )}

        {/* Reports List */}
        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((n) => (
              <div key={n} className="civic-card p-5 space-y-3 animate-pulse">
                <div className="h-4 w-40 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-56 w-full rounded-xl bg-slate-200 dark:bg-slate-800" />
                <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            ))}
          </div>
        ) : reports.length === 0 ? (
          <div className="civic-card p-10 text-center space-y-3">
            <p className="text-base font-medium text-slate-800 dark:text-slate-200">
              No civic reports match this filter yet
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Be the first in your neighborhood to document a road hazard, water leak, broken streetlight, or waste accumulation.
            </p>
            <Link
              href={user ? "/report" : "/auth"}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white"
            >
              <Plus className="h-4 w-4" />
              {user ? "Create first report" : "Sign in to report"}
            </Link>
          </div>
        ) : (
          <div className="space-y-5">
            {reports.map((report) => (
              <ReportCard key={report.id} report={report} onMutated={fetchFeed} />
            ))}
          </div>
        )}
      </div>

      {/* Right Utility Column */}
      <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-22">
        <div className="civic-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              How Traceback AI Works
            </h2>
            <TrendingUp className="h-4 w-4 text-[#0F52BA] dark:text-[#4D8DFF]" />
          </div>
          <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-400">
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] font-semibold text-slate-800 dark:text-slate-200">
                1
              </span>
              <span>
                <strong className="text-slate-800 dark:text-slate-200">Upload photo or video:</strong>{" "}
                AI vision classifies the issue and checks image relevance.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] font-semibold text-slate-800 dark:text-slate-200">
                2
              </span>
              <span>
                <strong className="text-slate-800 dark:text-slate-200">Trace duplicates:</strong>{" "}
                Cryptographic SHA-256, perceptual image hashes, and location signals link recurring reports.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--bg-subtle)] font-semibold text-slate-800 dark:text-slate-200">
                3
              </span>
              <span>
                <strong className="text-slate-800 dark:text-slate-200">Follow to resolution:</strong>{" "}
                Watch live status updates and post repair evidence until resolved.
              </span>
            </li>
          </ol>
        </div>

        <div className="civic-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Live Civic Activity
            </h2>
            <Link
              href="/live"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F52BA] dark:text-[#4D8DFF] hover:underline"
            >
              <Activity className="h-3.5 w-3.5" />
              Open Live
            </Link>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track real-time repair updates, newly connected duplicate reports, and community status changes across your city.
          </p>
          <div className="flex gap-2 pt-1">
            <Link
              href="/analytics"
              className="flex-1 rounded-xl border border-[var(--border-subtle)] py-2 text-center text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              Civic Analytics
            </Link>
            <Link
              href="/profile"
              className="flex-1 rounded-xl border border-[var(--border-subtle)] py-2 text-center text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              My Area &amp; Saved
            </Link>
          </div>
        </div>
      </aside>
    </div>
  );
}
