"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Compass,
  List,
  Map as MapIcon,
  MapPin,
  Navigation,
  SlidersHorizontal,
} from "lucide-react";
import {
  CATEGORY_META,
  CIVIC_CATEGORIES,
  type CivicCategory,
  type CivicIssue,
  type CivicReport,
} from "@/types/civic";
import { useApp } from "@/components/AppProvider";
import { LocationPermissionDialog } from "@/components/LocationPermissionDialog";
import { AddressAutocomplete } from "@/components/AddressAutocomplete";
import { InteractiveCivicMap } from "@/components/InteractiveCivicMap";
import { ReportCard } from "@/components/ReportCard";
import type { LocationSuggestion } from "@/lib/location/geocoding";
import {
  loadSavedLocationState,
  saveLocationState,
  shouldShowLocationPrompt,
  type LocationPermissionChoice,
} from "@/lib/location/location-state";

const DEFAULT_CENTER = { lat: 37.7749, lng: -122.4194 };

export default function NearbyPage() {
  const { user, subscribeRealtime } = useApp();

  const [promptOpen, setPromptOpen] = useState(false);
  const [choice, setChoice] = useState<LocationPermissionChoice>("unset");
  const [coords, setCoords] = useState<{ lat: number; lng: number }>(DEFAULT_CENTER);
  const [hasExplicitCenter, setHasExplicitCenter] = useState(false);
  const [locationLabel, setLocationLabel] = useState("Choose your area or city");
  const [manualCity, setManualCity] = useState("");
  const [manualArea, setManualArea] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [editingLocation, setEditingLocation] = useState(false);

  const [category, setCategory] = useState<CivicCategory | "all">("all");
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>(10);
  const [viewMode, setViewMode] = useState<"split" | "map" | "list">("split");

  const [reports, setReports] = useState<CivicReport[]>([]);
  const [issues, setIssues] = useState<CivicIssue[]>([]);
  const [loadingFeed, setLoadingFeed] = useState(true);

  // Initialize from saved client preference or user's profile area — NEVER auto-requests GPS
  useEffect(() => {
    const saved = loadSavedLocationState();
    setChoice(saved.choice);

    if (saved.lat !== null && saved.lng !== null) {
      setCoords({ lat: saved.lat, lng: saved.lng });
      setHasExplicitCenter(true);
      setLocationLabel(
        saved.neighbourhood
          ? `${saved.neighbourhood}${saved.city ? `, ${saved.city}` : ""}`
          : saved.displayName || "Selected location"
      );
      setManualCity(saved.city);
      setManualArea(saved.neighbourhood);
    } else if (user?.preferredLat !== null && user?.preferredLat !== undefined && user?.preferredLng !== null && user?.preferredLng !== undefined) {
      setCoords({ lat: user.preferredLat, lng: user.preferredLng });
      setHasExplicitCenter(true);
      setLocationLabel(
        user.preferredArea
          ? `${user.preferredArea}${user.homeCity ? `, ${user.homeCity}` : ""}`
          : user.homeCity || "Saved profile area"
      );
      setManualCity(user.homeCity);
      setManualArea(user.preferredArea);
    }

    if (shouldShowLocationPrompt(saved.choice)) {
      setPromptOpen(true);
    }
  }, [user]);

  const fetchNearby = useCallback(async () => {
    setLoadingFeed(true);
    try {
      const params = new URLSearchParams({ tab: "nearby", category });
      if (hasExplicitCenter) {
        params.set("lat", String(coords.lat));
        params.set("lng", String(coords.lng));
        if (maxDistanceKm > 0) {
          params.set("maxDistanceKm", String(maxDistanceKm));
        }
      } else if (manualArea.trim()) {
        params.set("area", manualArea.trim());
      }

      const issueParams = new URLSearchParams({ category });
      if (hasExplicitCenter) {
        issueParams.set("lat", String(coords.lat));
        issueParams.set("lng", String(coords.lng));
        if (maxDistanceKm > 0) issueParams.set("maxDistanceKm", String(maxDistanceKm));
      }

      const [rRes, iRes] = await Promise.all([
        fetch(`/api/reports?${params.toString()}`, { cache: "no-store" }),
        fetch(`/api/issues?${issueParams.toString()}`, { cache: "no-store" }),
      ]);
      if (rRes.ok) {
        const rd = (await rRes.json()) as { reports: CivicReport[] };
        setReports(rd.reports);
      }
      if (iRes.ok) {
        const id = (await iRes.json()) as { issues: CivicIssue[] };
        setIssues(id.issues);
      }
    } finally {
      setLoadingFeed(false);
    }
  }, [category, hasExplicitCenter, coords.lat, coords.lng, maxDistanceKm, manualArea]);

  useEffect(() => {
    fetchNearby();
  }, [fetchNearby]);

  useEffect(() => {
    return subscribeRealtime(() => {
      fetchNearby();
    });
  }, [subscribeRealtime, fetchNearby]);

  const applyGpsLocation = async (gpsCoords: { lat: number; lng: number }) => {
    setPromptOpen(false);
    setChoice("granted");
    setCoords(gpsCoords);
    setHasExplicitCenter(true);
    setEditingLocation(false);
    setStatusMessage("Using your current location (one-time check, no background tracking).");

    let neighbourhood = "";
    let city = "";
    let displayName = "Current device location";
    try {
      const res = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(gpsCoords.lat)}&lng=${encodeURIComponent(
          gpsCoords.lng
        )}`
      );
      if (res.ok) {
        const data = (await res.json()) as { location: LocationSuggestion };
        neighbourhood = data.location.neighbourhood;
        city = data.location.city;
        displayName = data.location.displayName;
      }
    } catch {
      // keep generic label
    }

    const label = neighbourhood ? `${neighbourhood}${city ? `, ${city}` : ""}` : displayName;
    setLocationLabel(label);
    setManualArea(neighbourhood);
    setManualCity(city);

    saveLocationState({
      choice: "granted",
      lat: gpsCoords.lat,
      lng: gpsCoords.lng,
      neighbourhood,
      city,
      displayName,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleDeniedOrUnavailable = (reason: "denied" | "unavailable", message: string) => {
    setPromptOpen(false);
    setChoice(reason);
    setEditingLocation(true);
    setStatusMessage(message);
    saveLocationState({
      choice: reason,
      lat: hasExplicitCenter ? coords.lat : null,
      lng: hasExplicitCenter ? coords.lng : null,
      neighbourhood: manualArea,
      city: manualCity,
      displayName: locationLabel,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleNotNow = () => {
    setPromptOpen(false);
    setChoice("not_now");
    setEditingLocation(true);
    setStatusMessage("Continuing with manual location selection. You can enable GPS anytime.");
    saveLocationState({
      choice: "not_now",
      lat: hasExplicitCenter ? coords.lat : null,
      lng: hasExplicitCenter ? coords.lng : null,
      neighbourhood: manualArea,
      city: manualCity,
      displayName: locationLabel,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleSelectSuggestion = (s: LocationSuggestion) => {
    const nextCoords = { lat: s.lat, lng: s.lng };
    setCoords(nextCoords);
    setHasExplicitCenter(true);
    setManualArea(s.neighbourhood);
    setManualCity(s.city);
    const label = `${s.neighbourhood}${s.city ? `, ${s.city}` : ""}`;
    setLocationLabel(label);
    setStatusMessage(`Showing civic issues near ${label}.`);

    saveLocationState({
      choice: choice === "unset" ? "not_now" : choice,
      lat: s.lat,
      lng: s.lng,
      neighbourhood: s.neighbourhood,
      city: s.city,
      displayName: s.displayName,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleMapPinAdjust = async (pin: { lat: number; lng: number }) => {
    setCoords(pin);
    setHasExplicitCenter(true);
    try {
      const res = await fetch(
        `/api/location/reverse?lat=${encodeURIComponent(pin.lat)}&lng=${encodeURIComponent(pin.lng)}`
      );
      if (res.ok) {
        const data = (await res.json()) as { location: LocationSuggestion };
        const label = data.location.neighbourhood
          ? `${data.location.neighbourhood}${data.location.city ? `, ${data.location.city}` : ""}`
          : data.location.displayName;
        setLocationLabel(label);
        setManualArea(data.location.neighbourhood);
        setManualCity(data.location.city);
        saveLocationState({
          choice: choice === "unset" ? "not_now" : choice,
          lat: pin.lat,
          lng: pin.lng,
          neighbourhood: data.location.neighbourhood,
          city: data.location.city,
          displayName: data.location.displayName,
          updatedAt: new Date().toISOString(),
        });
      }
    } catch {
      // keep coordinates
    }
  };

  const mapMarkers = issues
    .filter((i) => i.lat !== null && i.lng !== null)
    .map((i) => ({
      id: i.id,
      issueId: i.id,
      title: i.title,
      category: i.category,
      status: i.status,
      approximateArea: i.approximateArea,
      lat: i.lat!,
      lng: i.lng!,
      uniqueReporterCount: i.uniqueReporterCount,
      approximateDistance: i.approximateDistance,
    }));

  return (
    <div className="space-y-5">
      <LocationPermissionDialog
        open={promptOpen}
        onAllowSuccess={applyGpsLocation}
        onDeniedOrUnavailable={handleDeniedOrUnavailable}
        onNotNow={handleNotNow}
      />

      {/* Location Header & Controls */}
      <section className="civic-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0F52BA] dark:text-[#4D8DFF]">
              <Compass className="h-3.5 w-3.5" />
              Nearby Civic Issues &amp; Map
            </div>
            <h1 className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 dark:text-slate-100">
              {hasExplicitCenter ? `Around ${locationLabel}` : "Explore Nearby Issues"}
            </h1>
            {statusMessage && (
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{statusMessage}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditingLocation((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <MapPin className="h-3.5 w-3.5 text-[#0F52BA]" />
              {editingLocation ? "Hide Location Picker" : "Change Location"}
            </button>
            <button
              type="button"
              onClick={() => setPromptOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F52BA] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#0C449C]"
            >
              <Navigation className="h-3.5 w-3.5" />
              {choice === "granted" ? "Refresh GPS" : "Use Current Location"}
            </button>
          </div>
        </div>

        {/* Manual City, Neighbourhood, Address Search & Map Pin Picker */}
        {(editingLocation || !hasExplicitCenter) && (
          <div className="rounded-xl bg-[var(--bg-subtle)] p-4 space-y-3">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Search an address, enter your city &amp; neighbourhood manually, or click the map below to set your browse location:
            </p>
            <AddressAutocomplete
              placeholder="Search street, neighbourhood, or city (e.g. Mission District, Brooklyn, Indiranagar)..."
              onSelect={handleSelectSuggestion}
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={manualCity}
                onChange={(e) => setManualCity(e.target.value)}
                placeholder="City (e.g. San Francisco)"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
              />
              <input
                type="text"
                value={manualArea}
                onChange={(e) => setManualArea(e.target.value)}
                placeholder="Neighbourhood (e.g. Mission District)"
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
              />
              <button
                type="button"
                onClick={async () => {
                  const combined = [manualArea, manualCity].filter(Boolean).join(", ");
                  if (!combined) return;
                  const res = await fetch(`/api/location/search?q=${encodeURIComponent(combined)}`);
                  if (res.ok) {
                    const data = (await res.json()) as { suggestions: LocationSuggestion[] };
                    if (data.suggestions[0]) {
                      handleSelectSuggestion(data.suggestions[0]);
                      return;
                    }
                  }
                  setLocationLabel(combined);
                  setStatusMessage(`Filtering reports by area "${combined}".`);
                  fetchNearby();
                }}
                className="rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3 py-2 text-xs font-medium"
              >
                Apply Manual Area
              </button>
            </div>
          </div>
        )}

        {/* Distance & Category Filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Distance:
            </span>
            {[1, 3, 5, 10, 25, 0].map((km) => (
              <button
                key={km}
                type="button"
                onClick={() => setMaxDistanceKm(km)}
                className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  maxDistanceKm === km
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-[var(--bg-subtle)] text-slate-700 dark:text-slate-300"
                }`}
              >
                {km === 0 ? "All" : `${km} km`}
              </button>
            ))}

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as CivicCategory | "all")}
              aria-label="Filter by category"
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-xs"
            >
              <option value="all">All categories</option>
              {CIVIC_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_META[c].label}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex rounded-lg border border-[var(--border-subtle)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("split")}
              className={`rounded-md px-2.5 py-1 font-medium ${
                viewMode === "split" ? "bg-[var(--bg-subtle)]" : ""
              }`}
            >
              Split
            </button>
            <button
              type="button"
              onClick={() => setViewMode("map")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                viewMode === "map" ? "bg-[var(--bg-subtle)]" : ""
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" />
              Map
            </button>
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                viewMode === "list" ? "bg-[var(--bg-subtle)]" : ""
              }`}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
          </div>
        </div>
      </section>

      {/* Interactive Map + Nearby Reports */}
      <div className={`grid grid-cols-1 ${viewMode === "split" ? "lg:grid-cols-12" : ""} gap-6 items-start`}>
        {viewMode !== "list" && (
          <div className={viewMode === "split" ? "lg:col-span-5 lg:sticky lg:top-22 space-y-2" : "space-y-2"}>
            <InteractiveCivicMap
              center={coords}
              zoom={13}
              editablePin={editingLocation}
              pinPosition={editingLocation ? coords : null}
              onPinChange={handleMapPinAdjust}
              markers={mapMarkers}
              radiusKm={hasExplicitCenter && maxDistanceKm > 0 ? maxDistanceKm : null}
              heightClass={viewMode === "map" ? "h-[520px]" : "h-80 lg:h-[460px]"}
            />
            <p className="text-[11px] text-slate-500">
              {editingLocation
                ? "Click anywhere on the map or drag the blue pin to move your browse location."
                : `${mapMarkers.length} civic issue(s) plotted with approximate privacy-preserving map locations.`}
            </p>
          </div>
        )}

        {viewMode !== "map" && (
          <div className={viewMode === "split" ? "lg:col-span-7 space-y-4" : "space-y-4"}>
            {loadingFeed && reports.length === 0 ? (
              <div className="civic-card p-6 text-xs text-slate-500">Loading nearby civic reports...</div>
            ) : reports.length === 0 ? (
              <div className="civic-card p-8 text-center space-y-3">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  No civic reports found within {maxDistanceKm === 0 ? "this area" : `${maxDistanceKm} km`}
                </p>
                <p className="text-xs text-slate-500">
                  Try increasing the distance radius, changing the selected area, or submitting the first report here.
                </p>
                <Link
                  href="/report"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F52BA] px-4 py-2 text-xs font-medium text-white"
                >
                  Report Issue Here
                </Link>
              </div>
            ) : (
              reports.map((report) => (
                <ReportCard key={report.id} report={report} onMutated={fetchNearby} />
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
