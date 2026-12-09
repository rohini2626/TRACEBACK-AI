"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  GitMerge,
  Loader2,
  MapPin,
  Navigation,
  Shield,
  Sparkles,
  Upload,
} from "lucide-react";
import {
  CATEGORY_META,
  CIVIC_CATEGORIES,
  SEVERITY_LEVELS,
  STATUS_META,
  type AIAnalysisResult,
  type CivicCategory,
  type DuplicateCandidate,
  type LocationSource,
  type SeverityLevel,
} from "@/types/civic";
import { useApp } from "@/components/AppProvider";
import { LocationPermissionDialog } from "@/components/LocationPermissionDialog";
import { AddressAutocomplete } from "@/components/AddressAutocomplete";
import { InteractiveCivicMap } from "@/components/InteractiveCivicMap";
import { buildCivicRoutingSuggestion } from "@/lib/ai/civic-routing";
import type { LocationSuggestion } from "@/lib/location/geocoding";
import {
  loadSavedLocationState,
  saveLocationState,
  shouldShowLocationPrompt,
} from "@/lib/location/location-state";

const DEFAULT_MAP_CENTER = { lat: 37.7749, lng: -122.4194 };

export default function CreateReportPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useApp();

  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [aiResult, setAiResult] = useState<AIAnalysisResult | null>(null);
  const [candidates, setCandidates] = useState<DuplicateCandidate[]>([]);

  const [category, setCategory] = useState<CivicCategory>("road_damage");
  const [severity, setSeverity] = useState<SeverityLevel>("moderate");
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [approximateArea, setApproximateArea] = useState("");
  const [city, setCity] = useState("");
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [locationSource, setLocationSource] = useState<LocationSource>("manual_text");
  const [locationAccuracyMeters, setLocationAccuracyMeters] = useState<number | null>(null);
  const [formattedAddress, setFormattedAddress] = useState<string | null>(null);
  const [shareExactLocation, setShareExactLocation] = useState(false);

  const [promptOpen, setPromptOpen] = useState(false);
  const [geoStatus, setGeoStatus] = useState<string | null>(null);
  const [locatingReverse, setLocatingReverse] = useState(false);

  const [linkAction, setLinkAction] = useState<"auto" | "connect" | "new_issue">("auto");
  const [linkedIssueId, setLinkedIssueId] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Ask for location permission only on first report entry if user hasn't answered yet
  useEffect(() => {
    if (authLoading || !user) return;
    const saved = loadSavedLocationState();

    if (saved.lat !== null && saved.lng !== null && lat === null) {
      setLat(saved.lat);
      setLng(saved.lng);
      setLocationSource(saved.choice === "granted" ? "gps" : "address_search");
      if (saved.displayName) setFormattedAddress(saved.displayName);
    } else if (user.preferredLat !== null && user.preferredLng !== null && lat === null) {
      setLat(user.preferredLat);
      setLng(user.preferredLng);
      setLocationSource("profile_default");
    }

    if (!approximateArea) {
      setApproximateArea(saved.neighbourhood || user.preferredArea || "");
    }
    if (!city) {
      setCity(saved.city || user.homeCity || "");
    }

    if (shouldShowLocationPrompt(saved.choice)) {
      setPromptOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authLoading, user]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const runAnalysis = async (
    selectedFile: File,
    currentLat = lat,
    currentLng = lng,
    currentArea = approximateArea,
    currentCat = category
  ) => {
    setAnalyzing(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", selectedFile);
      fd.append("caption", caption);
      fd.append("category", currentCat);
      fd.append("approximateArea", currentArea);
      if (currentLat !== null) fd.append("lat", String(currentLat));
      if (currentLng !== null) fd.append("lng", String(currentLng));

      const res = await fetch("/api/reports/analyze", { method: "POST", body: fd });
      const data = (await res.json()) as {
        error?: string;
        aiAnalysis?: AIAnalysisResult | null;
        duplicateCandidates?: DuplicateCandidate[];
      };

      if (!res.ok) {
        setError(data.error ?? "Could not analyze uploaded media.");
        return;
      }

      if (data.aiAnalysis) {
        setAiResult(data.aiAnalysis);
        if (data.aiAnalysis.status === "analyzed") {
          if (data.aiAnalysis.category) setCategory(data.aiAnalysis.category);
          if (data.aiAnalysis.severity) setSeverity(data.aiAnalysis.severity);
          if (data.aiAnalysis.issueLabel && !title) setTitle(data.aiAnalysis.issueLabel);
          if (data.aiAnalysis.description && !caption) setCaption(data.aiAnalysis.description);
        }
      }

      const found = data.duplicateCandidates ?? [];
      setCandidates(found);
      if (found[0]) {
        if (found[0].decision === "auto_connect") {
          setLinkAction("connect");
          setLinkedIssueId(found[0].issueId);
        } else {
          setLinkAction("auto");
          setLinkedIssueId(found[0].issueId);
        }
      }
    } catch {
      setError("Failed to run image analysis.");
    } finally {
      setAnalyzing(false);
    }
  };

  const applyCoordinatesFromPinOrGps = async (
    nextLat: number,
    nextLng: number,
    sourceLabel: string,
    permissionChoice?: "granted" | "not_now",
    sourceType: LocationSource = "manual_pin",
    accuracyMeters: number | null = null
  ) => {
    setLat(nextLat);
    setLng(nextLng);
    setLocationSource(sourceType);
    setLocationAccuracyMeters(accuracyMeters);
    setLocatingReverse(true);
    const accuracyNote = accuracyMeters ? ` (accuracy ±${accuracyMeters}m)` : "";
    setGeoStatus(`${sourceLabel}${accuracyNote} (${nextLat.toFixed(4)}, ${nextLng.toFixed(4)}) — resolving address...`);

    let nextArea = approximateArea;
    let nextCity = city;
    let displayName = `${nextLat.toFixed(4)}, ${nextLng.toFixed(4)}`;

    try {
      const res = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(nextLat)}&lng=${encodeURIComponent(nextLng)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { location: LocationSuggestion };
        nextArea = data.location.neighbourhood || nextArea;
        nextCity = data.location.city || nextCity;
        displayName = data.location.displayName;
        if (nextArea) setApproximateArea(nextArea);
        if (nextCity) setCity(nextCity);
        setFormattedAddress(displayName);
      }
    } catch {
      // Keep manual text if reverse geocoding unavailable
    } finally {
      setLocatingReverse(false);
    }

    setGeoStatus(`${sourceLabel}${accuracyNote}. Adjust the map pin or address fields anytime.`);
    const prev = loadSavedLocationState();
    saveLocationState({
      choice: permissionChoice ?? prev.choice,
      lat: nextLat,
      lng: nextLng,
      neighbourhood: nextArea,
      city: nextCity,
      displayName,
      updatedAt: new Date().toISOString(),
    });

    if (file) {
      runAnalysis(file, nextLat, nextLng, nextArea, category);
    }
  };

  const handlePermissionAllowed = (coords: {
    lat: number;
    lng: number;
    accuracyMeters?: number | null;
  }) => {
    setPromptOpen(false);
    applyCoordinatesFromPinOrGps(
      coords.lat,
      coords.lng,
      "GPS location captured",
      "granted",
      "gps",
      coords.accuracyMeters ?? null
    );
  };

  const handlePermissionDeniedOrUnavailable = (
    reason: "denied" | "unavailable",
    message: string
  ) => {
    setPromptOpen(false);
    setLocationSource("manual_text");
    setLocationAccuracyMeters(null);
    setGeoStatus(message);
    saveLocationState({
      ...loadSavedLocationState(),
      choice: reason,
      updatedAt: new Date().toISOString(),
    });
  };

  const handlePermissionNotNow = () => {
    setPromptOpen(false);
    setGeoStatus("Using manual location selection. Search an address or place a pin on the map.");
    saveLocationState({
      ...loadSavedLocationState(),
      choice: "not_now",
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSelectAddress = (suggestion: LocationSuggestion) => {
    setLat(suggestion.lat);
    setLng(suggestion.lng);
    setLocationSource("address_search");
    setLocationAccuracyMeters(null);
    setFormattedAddress(suggestion.displayName);
    setApproximateArea(suggestion.neighbourhood);
    if (suggestion.city) setCity(suggestion.city);
    setGeoStatus(`Pin placed at ${suggestion.neighbourhood}${suggestion.city ? `, ${suggestion.city}` : ""}.`);
    if (file) {
      runAnalysis(file, suggestion.lat, suggestion.lng, suggestion.neighbourhood, category);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;

    const isImage = selected.type.startsWith("image/");
    const isVideo = selected.type.startsWith("video/");
    if (!isImage && !isVideo) {
      setError("Please select a valid image (JPEG, PNG, WebP, HEIC) or video (MP4, WebM, MOV).");
      return;
    }
    if (isImage && selected.size > 10 * 1024 * 1024) {
      setError("Image size must be 10 MB or less.");
      return;
    }
    if (isVideo && selected.size > 45 * 1024 * 1024) {
      setError("Video size must be 45 MB or less.");
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
    setAiResult(null);
    setCandidates([]);
    runAnalysis(selected);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Please upload a photo or video of the civic issue.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("caption", caption);
      fd.append("category", category);
      fd.append("severity", severity);
      if (title.trim()) fd.append("title", title.trim());
      fd.append("approximateArea", approximateArea);
      fd.append("city", city);
      if (lat !== null) fd.append("lat", String(lat));
      if (lng !== null) fd.append("lng", String(lng));
      fd.append("shareExactLocation", String(shareExactLocation));
      fd.append("locationSource", locationSource);
      if (locationAccuracyMeters !== null) {
        fd.append("locationAccuracyMeters", String(locationAccuracyMeters));
      }
      if (formattedAddress) fd.append("formattedAddress", formattedAddress);
      fd.append("linkAction", linkAction);
      if (linkedIssueId && linkAction === "connect") {
        fd.append("linkedIssueId", linkedIssueId);
      }
      if (aiResult) {
        fd.append("aiAnalysis", JSON.stringify(aiResult));
      }

      const res = await fetch("/api/reports", { method: "POST", body: fd });
      const data = (await res.json()) as {
        error?: string;
        issue?: { id: string };
      };
      if (!res.ok) {
        setError(data.error ?? "Failed to publish report.");
        return;
      }
      router.push(data.issue?.id ? `/issues/${data.issue.id}` : "/");
    } catch {
      setError("Network error while publishing report.");
    } finally {
      setSubmitting(false);
    }
  };

  if (!authLoading && !user) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <div className="civic-card p-6 text-center space-y-4">
          <h1 className="text-lg font-semibold">Sign in to report a civic issue</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Verify your phone number to submit photos, connect duplicate reports, and follow community progress.
          </p>
          <Link
            href="/auth"
            className="inline-flex items-center justify-center rounded-xl bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white"
          >
            Continue to Sign In
          </Link>
        </div>
      </div>
    );
  }

  const mapCenter =
    lat !== null && lng !== null ? { lat, lng } : DEFAULT_MAP_CENTER;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <LocationPermissionDialog
        open={promptOpen}
        onAllowSuccess={handlePermissionAllowed}
        onDeniedOrUnavailable={handlePermissionDeniedOrUnavailable}
        onNotNow={handlePermissionNotNow}
      />

      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Report a Civic Issue
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Upload a clear photo or short video. EXIF GPS metadata is stripped automatically before storage, and duplicates connect into shared civic issues.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Media Upload & Camera Capture */}
        <section className="civic-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            1. Photo or Video Evidence
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-[var(--bg-subtle)] p-5 text-center hover:border-[#0F52BA] transition-colors">
              <Upload className="h-5 w-5 text-[#0F52BA] dark:text-[#4D8DFF]" />
              <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Upload photo or video
              </span>
              <span className="text-[11px] text-slate-500">
                JPG, PNG, WebP, HEIC (10MB) • MP4, WebM (45MB)
              </span>
              <input
                type="file"
                accept="image/*,video/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-[var(--bg-subtle)] p-5 text-center hover:border-[#0F52BA] transition-colors">
              <Camera className="h-5 w-5 text-[#0F52BA] dark:text-[#4D8DFF]" />
              <span className="text-xs font-medium text-slate-800 dark:text-slate-200">
                Take photo with camera
              </span>
              <span className="text-[11px] text-slate-500">Uses rear camera on supported devices</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {previewUrl && file && (
            <div className="overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-slate-100 dark:bg-slate-900">
              {file.type.startsWith("video/") ? (
                <video src={previewUrl} controls className="max-h-80 w-full object-contain" />
              ) : (
                <img src={previewUrl} alt="Upload preview" className="max-h-80 w-full object-contain" />
              )}
            </div>
          )}

          {analyzing && (
            <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-4 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
              <Loader2 className="h-4 w-4 animate-spin text-[#0F52BA]" />
              Running AI image inspection and duplicate fingerprint matching...
            </div>
          )}

          {/* AI Analysis Panel */}
          {aiResult && (
            <div
              className={`rounded-xl border p-4 space-y-2 text-xs ${
                aiResult.status === "analyzed"
                  ? "border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30"
                  : "border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                  <Sparkles className="h-4 w-4 text-[#0F52BA] dark:text-[#4D8DFF]" />
                  AI Vision Inspection (
                  {aiResult.provider === "none" ? "Not Configured" : aiResult.provider})
                </span>
                {aiResult.confidence !== null && (
                  <span className="rounded-full bg-white/80 dark:bg-slate-900 px-2 py-0.5 font-mono text-[11px]">
                    Confidence: {Math.round(aiResult.confidence * 100)}%
                  </span>
                )}
              </div>

              <p className="text-slate-700 dark:text-slate-300">{aiResult.message}</p>

              {aiResult.status === "analyzed" && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 p-2">
                    <span className="block text-[10px] text-slate-500">Detected Category</span>
                    <span className="font-medium">
                      {aiResult.category ? CATEGORY_META[aiResult.category].shortLabel : "—"}
                    </span>
                  </div>
                  <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 p-2">
                    <span className="block text-[10px] text-slate-500">Issue</span>
                    <span className="font-medium">{aiResult.issueLabel ?? "—"}</span>
                  </div>
                  <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 p-2">
                    <span className="block text-[10px] text-slate-500">Severity</span>
                    <span className="font-medium capitalize">{aiResult.severity ?? "—"}</span>
                  </div>
                  <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 p-2">
                    <span className="block text-[10px] text-slate-500">Civic Relevance</span>
                    <span className="font-medium">
                      {aiResult.isCivicRelevant ? "Relevant" : "Uncertain"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Duplicate & Related Match Candidates */}
          {candidates.length > 0 && (
            <div className="rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 p-4 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-indigo-950 dark:text-indigo-200">
                  <GitMerge className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                  Possible Matching Civic Issue Detected
                </div>
                <span className="text-[11px] font-medium text-indigo-700 dark:text-indigo-300">
                  {Math.round(candidates[0].confidence * 100)}% confidence
                </span>
              </div>

              <div className="space-y-2">
                {candidates.map((cand) => {
                  const selected = linkAction === "connect" && linkedIssueId === cand.issueId;
                  return (
                    <div
                      key={cand.issueId}
                      className={`rounded-xl border p-3 bg-white dark:bg-slate-900/80 transition-colors ${
                        selected
                          ? "border-[#0F52BA] ring-1 ring-[#0F52BA]"
                          : "border-[var(--border-subtle)]"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                              {cand.issueTitle}
                            </span>
                            <span className="rounded-full bg-[var(--bg-subtle)] px-2 py-0.5 text-[10px] font-medium">
                              {cand.uniqueReporterCount} reporter(s)
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                STATUS_META[cand.issueStatus].badgeClass
                              }`}
                            >
                              {STATUS_META[cand.issueStatus].label}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400">
                            {cand.reason}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setLinkAction("connect");
                            setLinkedIssueId(cand.issueId);
                          }}
                          className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-medium ${
                            selected
                              ? "bg-[#0F52BA] text-white"
                              : "border border-[var(--border-subtle)] text-slate-700 dark:text-slate-200"
                          }`}
                        >
                          {selected ? "Connected" : "Connect to this issue"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between pt-1 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  {linkAction === "connect"
                    ? "Your report will be added to the shared civic issue above."
                    : linkAction === "new_issue"
                    ? "Publishing as a separate civic issue."
                    : "High-confidence duplicates connect automatically."}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setLinkAction("new_issue");
                    setLinkedIssueId(null);
                  }}
                  className="font-medium text-slate-700 dark:text-slate-300 underline"
                >
                  Keep as separate issue
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Issue Details */}
        <section className="civic-card p-5 space-y-4">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            2. Issue Details &amp; Category
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Civic Category (you may correct AI suggestion)
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as CivicCategory)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm"
              >
                {CIVIC_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_META[cat].label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Estimated Severity
              </label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm capitalize"
              >
                {SEVERITY_LEVELS.map((sev) => (
                  <option key={sev} value={sev}>
                    {sev}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Short Title (optional)
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Deep pothole near Oak St & 4th Ave"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description *
            </label>
            <textarea
              required
              rows={3}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Describe what is damaged, how long it has been an issue, and any safety hazards..."
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2 text-sm"
            />
          </div>

          {(() => {
            const routing = buildCivicRoutingSuggestion({
              category,
              city,
              approximateArea,
              severity,
              aiConfidence: aiResult?.confidence ?? null,
            });
            return (
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 text-xs space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Suggested Responsible Authority: {routing.suggestedDepartment}
                  </span>
                  <span className="rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-200">
                    {routing.deliveryStatusLabel}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-300">{routing.routingReason}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {routing.deliveryDisclaimer}
                </p>
              </div>
            );
          })()}
        </section>

        {/* Interactive Location & Map Pin */}
        <section className="civic-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              3. Location, Interactive Map Pin &amp; Privacy
            </h2>
            <button
              type="button"
              onClick={() => setPromptOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <Navigation className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
              Use Current Location
            </button>
          </div>

          {geoStatus && (
            <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1.5">
              {locatingReverse ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0F52BA]" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              )}
              <span>{geoStatus}</span>
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Address or Landmark Search
            </label>
            <AddressAutocomplete
              placeholder="Search street, intersection, neighbourhood, or city..."
              onSelect={handleSelectAddress}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-[#0F52BA]" />
                Interactive Report Pin
              </span>
              <span className="text-[11px] text-slate-500">
                {lat !== null && lng !== null
                  ? `${locationSource.replace(/_/g, " ")} (${lat.toFixed(4)}, ${lng.toFixed(4)})${
                      locationAccuracyMeters ? ` ±${locationAccuracyMeters}m` : ""
                    }`
                  : "Click map or search address to place pin"}
              </span>
            </div>
            <InteractiveCivicMap
              center={mapCenter}
              zoom={lat !== null ? 15 : 12}
              editablePin
              pinPosition={lat !== null && lng !== null ? { lat, lng } : null}
              onPinChange={(pos) =>
                applyCoordinatesFromPinOrGps(
                  pos.lat,
                  pos.lng,
                  "Map pin updated",
                  undefined,
                  "manual_pin",
                  null
                )
              }
              heightClass="h-64 sm:h-72"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Area / Neighbourhood / Street *
              </label>
              <input
                type="text"
                required
                value={approximateArea}
                onChange={(e) => setApproximateArea(e.target.value)}
                placeholder="e.g. Elmwood Ave near Central Park"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                City
              </label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g. San Francisco"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl bg-[var(--bg-subtle)] p-3 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={!shareExactLocation}
              onChange={(e) => setShareExactLocation(!e.target.checked)}
              className="mt-0.5 rounded"
            />
            <span>
              <strong className="inline-flex items-center gap-1">
                <Shield className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
                Approximate public location mode (Recommended)
              </strong>
              <span className="block text-slate-500 dark:text-slate-400 mt-0.5">
                Public feeds and maps generalize coordinates to ~1 km neighborhood precision while preserving internal duplicate-matching signals and stripping all photo/video EXIF GPS metadata.
              </span>
            </span>
          </label>
        </section>

        <div className="flex items-center justify-end gap-3">
          <Link
            href="/"
            className="rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium"
          >
            Cancel
          </Link>
          <button
            type="submit"
            disabled={submitting || analyzing}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0F52BA] px-5 py-2.5 text-sm font-medium text-white shadow-sm hover:bg-[#0C449C] disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sanitizing &amp; Publishing...
              </>
            ) : (
              "Publish Civic Report"
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
