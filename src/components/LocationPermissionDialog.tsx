"use client";

import React, { useState } from "react";
import { Loader2, MapPin, ShieldCheck, X } from "lucide-react";

export interface GeolocationResult {
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
}

interface LocationPermissionDialogProps {
  open: boolean;
  onAllowSuccess: (coords: GeolocationResult) => void;
  onDeniedOrUnavailable: (reason: "denied" | "unavailable", message: string) => void;
  onNotNow: () => void;
}

export function LocationPermissionDialog({
  open,
  onAllowSuccess,
  onDeniedOrUnavailable,
  onNotNow,
}: LocationPermissionDialogProps) {
  const [requesting, setRequesting] = useState(false);

  if (!open) return null;

  const handleAllow = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      onDeniedOrUnavailable(
        "unavailable",
        "GPS location is unavailable on this device or browser. You can search for an address or place a pin manually."
      );
      return;
    }

    setRequesting(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setRequesting(false);
        onAllowSuccess({
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          accuracyMeters: Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null,
        });
      },
      (err) => {
        setRequesting(false);
        if (err.code === err.PERMISSION_DENIED) {
          onDeniedOrUnavailable(
            "denied",
            "Device location permission was denied. No problem — you can select your city and neighbourhood manually or place a pin on the map."
          );
        } else {
          onDeniedOrUnavailable(
            "unavailable",
            "Could not obtain a GPS signal right now. Please select your location manually or try again later."
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 9000,
        maximumAge: 60_000,
      }
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
    >
      <div className="civic-card w-full max-w-md p-6 shadow-xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EEF4FF] text-[#0F52BA] dark:bg-[#172338] dark:text-[#4D8DFF]">
            <MapPin className="h-5 w-5" />
          </div>
          <button
            type="button"
            onClick={onNotNow}
            disabled={requesting}
            aria-label="Close location prompt"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2">
          <h2 id="location-dialog-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Enable location?
          </h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Allow Traceback AI to use your current location to find nearby civic issues and help you
            report problems in your area. Your location will not be tracked in the background.
          </p>
        </div>

        <div className="flex items-center gap-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs text-slate-600 dark:text-slate-400">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
          <span>One-time location check only. Public reports generalize coordinates by default.</span>
        </div>

        <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
          <button
            type="button"
            onClick={onNotNow}
            disabled={requesting}
            className="flex-1 rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            Not now
          </button>
          <button
            type="button"
            onClick={handleAllow}
            disabled={requesting}
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F52BA] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#0C449C] disabled:opacity-70"
          >
            {requesting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Locating...
              </>
            ) : (
              "Allow location"
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
