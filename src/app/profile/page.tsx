"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, Bookmark, Check, FileText, LogOut, MapPin, Navigation, Save, ShieldCheck, User as UserIcon } from "lucide-react";
import type { AppNotification, CivicReport } from "@/types/civic";
import { useApp } from "@/components/AppProvider";
import { ReportCard } from "@/components/ReportCard";
import { AddressAutocomplete } from "@/components/AddressAutocomplete";
import { InteractiveCivicMap } from "@/components/InteractiveCivicMap";
import { LocationPermissionDialog } from "@/components/LocationPermissionDialog";
import {
  loadSavedLocationState,
  saveLocationState,
} from "@/lib/location/location-state";

export default function ProfilePage() {
  const { user, loading, refreshSession, logout } = useApp();
  const [tab, setTab] = useState<"settings" | "my_reports" | "bookmarks" | "notifications">("my_reports");

  const [displayName, setDisplayName] = useState("");
  const [homeCity, setHomeCity] = useState("");
  const [preferredArea, setPreferredArea] = useState("");
  const [preferredLat, setPreferredLat] = useState<number | null>(null);
  const [preferredLng, setPreferredLng] = useState<number | null>(null);
  const [shareLocationPublicly, setShareLocationPublicly] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const [myReports, setMyReports] = useState<CivicReport[]>([]);
  const [bookmarks, setBookmarks] = useState<CivicReport[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("tab");
      if (q === "notifications" || q === "bookmarks" || q === "settings" || q === "my_reports") {
        setTab(q);
      }
    }
  }, []);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setHomeCity(user.homeCity);
      setPreferredArea(user.preferredArea);
      setPreferredLat(user.preferredLat);
      setPreferredLng(user.preferredLng);
      setShareLocationPublicly(user.shareLocationPublicly);
    }
  }, [user]);

  const loadExtras = useCallback(async () => {
    if (!user) return;
    const [rRes, bRes, nRes] = await Promise.all([
      fetch("/api/reports?mine=1", { cache: "no-store" }),
      fetch("/api/bookmarks", { cache: "no-store" }),
      fetch("/api/notifications", { cache: "no-store" }),
    ]);
    if (rRes.ok) {
      const rd = (await rRes.json()) as { reports: CivicReport[] };
      setMyReports(rd.reports);
    }
    if (bRes.ok) {
      const bd = (await bRes.json()) as { reports: CivicReport[] };
      setBookmarks(bd.reports);
    }
    if (nRes.ok) {
      const nd = (await nRes.json()) as { notifications: AppNotification[] };
      setNotifications(nd.notifications);
    }
  }, [user]);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          homeCity,
          preferredArea,
          preferredLat,
          preferredLng,
          shareLocationPublicly,
        }),
      });
      if (res.ok) {
        await refreshSession();
        setSavedMsg("Profile preferences saved.");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleMarkAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    await refreshSession();
    loadExtras();
  };

  if (!loading && !user) {
    return (
      <div className="mx-auto max-w-md py-12 text-center civic-card p-6 space-y-3">
        <h1 className="text-lg font-semibold">Sign in to view your profile</h1>
        <Link
          href="/auth"
          className="inline-flex items-center justify-center rounded-xl bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white"
        >
          Go to Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="civic-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#0F52BA] text-white font-semibold">
            {user?.displayName.slice(0, 2).toUpperCase() ?? "TB"}
          </div>
          <div>
            <h1 className="text-lg font-semibold">{user?.displayName}</h1>
            <p className="text-xs text-slate-500">
              {user?.email ?? user?.phone ?? "Verified citizen"} • Role:{" "}
              <span className="capitalize">{user?.role}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab("my_reports")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === "my_reports"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "bg-[var(--bg-subtle)]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            My Reports ({myReports.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("settings")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === "settings"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "bg-[var(--bg-subtle)]"
            }`}
          >
            <UserIcon className="h-3.5 w-3.5" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => setTab("notifications")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === "notifications"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "bg-[var(--bg-subtle)]"
            }`}
          >
            <Bell className="h-3.5 w-3.5" />
            Notifications ({notifications.filter((n) => !n.isRead).length})
          </button>
          <button
            type="button"
            onClick={() => setTab("bookmarks")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
              tab === "bookmarks"
                ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                : "bg-[var(--bg-subtle)]"
            }`}
          >
            <Bookmark className="h-3.5 w-3.5" />
            Saved ({bookmarks.length})
          </button>
          {(user?.role === "authority" || user?.role === "moderator" || user?.role === "admin") && (
            <Link
              href="/authority"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F52BA] px-3 py-1.5 text-xs font-medium text-white"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Authority Portal
            </Link>
          )}
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-[var(--bg-subtle)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>

      {tab === "my_reports" && (
        <div className="space-y-4">
          {myReports.length === 0 ? (
            <div className="civic-card p-6 text-center space-y-3">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                You have not submitted any civic reports yet
              </p>
              <p className="text-xs text-slate-500">
                Report a local civic issue to help neighbors track shared infrastructure problems.
              </p>
              <Link
                href="/report"
                className="inline-flex items-center justify-center rounded-xl bg-[#0F52BA] px-4 py-2 text-xs font-medium text-white hover:bg-[#0C449C]"
              >
                Create First Report
              </Link>
            </div>
          ) : (
            myReports.map((r) => <ReportCard key={r.id} report={r} onMutated={loadExtras} />)
          )}
        </div>
      )}

      {tab === "settings" && (
        <form onSubmit={handleSaveProfile} className="civic-card p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold">Profile &amp; Area Preferences</h2>
          {savedMsg && (
            <p className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5" />
              {savedMsg}
            </p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Display Name</label>
              <input
                type="text"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Home City</label>
              <input
                type="text"
                value={homeCity}
                onChange={(e) => setHomeCity(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1 flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-[#0F52BA]" />
              Preferred Area / Neighborhood
            </label>
            <div className="space-y-2">
              <AddressAutocomplete
                placeholder="Search neighbourhood or city..."
                onSelect={(s) => {
                  setPreferredArea(s.neighbourhood);
                  if (s.city) setHomeCity(s.city);
                  setPreferredLat(s.lat);
                  setPreferredLng(s.lng);
                }}
              />
              <input
                type="text"
                value={preferredArea}
                onChange={(e) => setPreferredArea(e.target.value)}
                placeholder="Used as default area when creating reports"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3 py-2 text-sm"
              />
              {preferredLat !== null && preferredLng !== null && (
                <InteractiveCivicMap
                  center={{ lat: preferredLat, lng: preferredLng }}
                  zoom={13}
                  editablePin
                  pinPosition={{ lat: preferredLat, lng: preferredLng }}
                  onPinChange={(pos) => {
                    setPreferredLat(pos.lat);
                    setPreferredLng(pos.lng);
                  }}
                  heightClass="h-48"
                />
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] p-3 text-xs">
            <div>
              <p className="font-medium text-slate-800 dark:text-slate-200">Device Location Setting</p>
              <p className="text-slate-500">
                Optionally enable device GPS for nearby browsing or reset a previous &ldquo;Not now&rdquo; choice.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPromptOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 font-medium hover:bg-[var(--bg-subtle)]"
            >
              <Navigation className="h-3.5 w-3.5 text-[#0F52BA]" />
              Enable Device Location
            </button>
          </div>

          <LocationPermissionDialog
            open={promptOpen}
            onAllowSuccess={async (coords) => {
              setPromptOpen(false);
              setPreferredLat(coords.lat);
              setPreferredLng(coords.lng);
              saveLocationState({
                ...loadSavedLocationState(),
                choice: "granted",
                lat: coords.lat,
                lng: coords.lng,
                updatedAt: new Date().toISOString(),
              });
              setSavedMsg("Device location updated. Click Save Profile to store your preferred area.");
            }}
            onDeniedOrUnavailable={(reason, message) => {
              setPromptOpen(false);
              saveLocationState({
                ...loadSavedLocationState(),
                choice: reason,
                updatedAt: new Date().toISOString(),
              });
              setSavedMsg(message);
            }}
            onNotNow={() => {
              setPromptOpen(false);
              saveLocationState({
                ...loadSavedLocationState(),
                choice: "not_now",
                updatedAt: new Date().toISOString(),
              });
            }}
          />

          <label className="flex items-start gap-2.5 rounded-xl bg-[var(--bg-subtle)] p-3 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={shareLocationPublicly}
              onChange={(e) => setShareLocationPublicly(e.target.checked)}
              className="mt-0.5 rounded"
            />
            <span>
              <strong>Allow public location sharing by default</strong>
              <span className="block text-slate-500 mt-0.5">
                When off, public feeds only display approximate neighborhood areas.
              </span>
            </span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Profile"}
          </button>
        </form>
      )}

      {tab === "notifications" && (
        <div className="civic-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">Notifications</h2>
            {notifications.some((n) => !n.isRead) && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-xs font-medium text-[#0F52BA] hover:underline"
              >
                Mark all read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <p className="text-xs text-slate-500">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {notifications.map((n) => (
                <Link
                  key={n.id}
                  href={n.linkUrl}
                  className={`block py-3 px-2 rounded-lg transition-colors hover:bg-[var(--bg-subtle)] ${
                    n.isRead ? "opacity-75" : "bg-blue-50/40 dark:bg-blue-950/20"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold">{n.title}</span>
                    <span className="text-[11px] text-slate-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.body}</p>
                </Link>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "bookmarks" && (
        <div className="space-y-4">
          {bookmarks.length === 0 ? (
            <div className="civic-card p-6 text-xs text-slate-500">
              You have not bookmarked any civic reports yet.
            </div>
          ) : (
            bookmarks.map((r) => <ReportCard key={r.id} report={r} onMutated={loadExtras} />)
          )}
        </div>
      )}
    </div>
  );
}
