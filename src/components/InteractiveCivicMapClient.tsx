"use client";

import React, { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CATEGORY_META, STATUS_META, type CivicCategory, type IssueStatus } from "@/types/civic";

export interface MapIssueMarker {
  id: string;
  issueId: string;
  title: string;
  category: CivicCategory;
  status: IssueStatus;
  approximateArea: string;
  lat: number;
  lng: number;
  uniqueReporterCount?: number;
  approximateDistance?: string | null;
}

export interface InteractiveCivicMapProps {
  center: { lat: number; lng: number };
  zoom?: number;
  editablePin?: boolean;
  pinPosition?: { lat: number; lng: number } | null;
  onPinChange?: (coords: { lat: number; lng: number }) => void;
  markers?: MapIssueMarker[];
  clusterMarkers?: boolean;
  onMarkerSelect?: (issueId: string) => void;
  radiusKm?: number | null;
  heightClass?: string;
}

function createPinSvgIcon(colorHex: string, label?: string): L.DivIcon {
  const badge = label
    ? `<span style="position:absolute;top:-6px;right:-8px;background:#0F172A;color:#fff;font-size:10px;font-weight:700;border-radius:999px;padding:1px 5px;border:1.5px solid #fff;">${label}</span>`
    : "";
  return L.divIcon({
    className: "traceback-map-pin",
    html: `<div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
      <svg viewBox="0 0 28 28" width="28" height="28">
        <path d="M14 2C8.5 2 4 6.5 4 12c0 7.2 10 14 10 14s10-6.8 10-14c0-5.5-4.5-10-10-10z" fill="${colorHex}" stroke="#ffffff" stroke-width="2"/>
        <circle cx="14" cy="11.5" r="3.2" fill="#ffffff"/>
      </svg>
      ${badge}
    </div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 27],
    popupAnchor: [0, -24],
  });
}

function createClusterIcon(count: number): L.DivIcon {
  return L.divIcon({
    className: "traceback-cluster-pin",
    html: `<div style="width:36px;height:36px;border-radius:999px;background:#0F52BA;color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;border:3px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,0.35);">${count}</div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
  });
}

function createReferenceDotIcon(): L.DivIcon {
  return L.divIcon({
    className: "traceback-ref-dot",
    html: `<div style="width:16px;height:16px;border-radius:999px;background:#0F52BA;border:3px solid #ffffff;box-shadow:0 0 0 4px rgba(15,82,186,0.25);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export default function InteractiveCivicMapClient({
  center,
  zoom = 13,
  editablePin = false,
  pinPosition = null,
  onPinChange,
  markers = [],
  clusterMarkers = false,
  onMarkerSelect,
  radiusKm = null,
  heightClass = "h-72 sm:h-80",
}: InteractiveCivicMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pinMarkerRef = useRef<L.Marker | null>(null);
  const refMarkerRef = useRef<L.Marker | null>(null);
  const radiusCircleRef = useRef<L.Circle | null>(null);
  const issueLayerRef = useRef<L.LayerGroup | null>(null);
  const onPinChangeRef = useRef(onPinChange);
  onPinChangeRef.current = onPinChange;
  const onMarkerSelectRef = useRef(onMarkerSelect);
  onMarkerSelectRef.current = onMarkerSelect;
  const [mapZoom, setMapZoom] = React.useState(zoom);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom,
      scrollWheelZoom: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    issueLayerRef.current = L.layerGroup().addTo(map);

    if (editablePin) {
      map.on("click", (e: L.LeafletMouseEvent) => {
        onPinChangeRef.current?.({
          lat: Number(e.latlng.lat.toFixed(5)),
          lng: Number(e.latlng.lng.toFixed(5)),
        });
      });
    }
    map.on("zoomend", () => {
      setMapZoom(map.getZoom());
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      pinMarkerRef.current = null;
      refMarkerRef.current = null;
      radiusCircleRef.current = null;
      issueLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update center cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([center.lat, center.lng], map.getZoom(), { animate: true });
  }, [center.lat, center.lng]);

  // Update editable pin or reference location marker + radius circle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (editablePin) {
      if (!pinPosition) {
        if (pinMarkerRef.current) {
          pinMarkerRef.current.remove();
          pinMarkerRef.current = null;
        }
        return;
      }
      if (!pinMarkerRef.current) {
        const marker = L.marker([pinPosition.lat, pinPosition.lng], {
          draggable: true,
          icon: createPinSvgIcon("#0F52BA"),
        }).addTo(map);
        marker.on("dragend", () => {
          const pos = marker.getLatLng();
          onPinChangeRef.current?.({
            lat: Number(pos.lat.toFixed(5)),
            lng: Number(pos.lng.toFixed(5)),
          });
        });
        pinMarkerRef.current = marker;
      } else {
        pinMarkerRef.current.setLatLng([pinPosition.lat, pinPosition.lng]);
      }
    } else {
      if (!refMarkerRef.current) {
        refMarkerRef.current = L.marker([center.lat, center.lng], {
          icon: createReferenceDotIcon(),
        })
          .bindPopup("<strong>Your selected reference location</strong>")
          .addTo(map);
      } else {
        refMarkerRef.current.setLatLng([center.lat, center.lng]);
      }

      if (radiusKm && radiusKm > 0) {
        if (!radiusCircleRef.current) {
          radiusCircleRef.current = L.circle([center.lat, center.lng], {
            radius: radiusKm * 1000,
            color: "#0F52BA",
            fillColor: "#0F52BA",
            fillOpacity: 0.08,
            weight: 1.5,
          }).addTo(map);
        } else {
          radiusCircleRef.current.setLatLng([center.lat, center.lng]);
          radiusCircleRef.current.setRadius(radiusKm * 1000);
        }
      } else if (radiusCircleRef.current) {
        radiusCircleRef.current.remove();
        radiusCircleRef.current = null;
      }
    }
  }, [editablePin, pinPosition, center, radiusKm]);

  // Render civic issue markers (with optional zoom-aware clustering)
  useEffect(() => {
    const layer = issueLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;
    layer.clearLayers();

    const renderSingleMarker = (item: MapIssueMarker) => {
      const color =
        item.status === "resolved"
          ? "#059669"
          : item.status === "in_progress" || item.status === "assigned"
          ? "#4F46E5"
          : item.status === "rejected"
          ? "#DC2626"
          : "#D97706";
      const badge =
        item.uniqueReporterCount && item.uniqueReporterCount > 1
          ? String(item.uniqueReporterCount)
          : undefined;
      const catLabel = CATEGORY_META[item.category]?.shortLabel ?? "Civic Issue";
      const statusLabel = STATUS_META[item.status]?.label ?? item.status;
      const distLine = item.approximateDistance
        ? `<div style="margin-top:2px;color:#0F52BA;font-weight:600;">${escapeHtml(
            item.approximateDistance
          )}</div>`
        : "";

      const popupHtml = `
        <div style="min-width:170px;font-family:system-ui,sans-serif;font-size:12px;">
          <div style="font-weight:600;color:#0F172A;">${escapeHtml(item.title)}</div>
          <div style="margin-top:3px;color:#475569;">${escapeHtml(catLabel)} • ${escapeHtml(
            statusLabel
          )}</div>
          <div style="margin-top:2px;color:#64748B;">${escapeHtml(item.approximateArea)}</div>
          ${distLine}
          <a href="/issues/${encodeURIComponent(
            item.issueId
          )}" style="display:inline-block;margin-top:6px;color:#0F52BA;font-weight:600;text-decoration:underline;">View shared issue →</a>
        </div>
      `;

      const m = L.marker([item.lat, item.lng], {
        icon: createPinSvgIcon(color, badge),
      }).bindPopup(popupHtml);
      if (onMarkerSelectRef.current) {
        m.on("click", () => onMarkerSelectRef.current?.(item.issueId));
      }
      m.addTo(layer);
    };

    if (!clusterMarkers || markers.length <= 1 || mapZoom >= 16) {
      for (const item of markers) renderSingleMarker(item);
      return;
    }

    const gridDeg = 180 / Math.pow(2, Math.max(1, mapZoom) + 1);
    const buckets = new Map<string, MapIssueMarker[]>();
    for (const item of markers) {
      const gx = Math.floor(item.lat / gridDeg);
      const gy = Math.floor(item.lng / gridDeg);
      const key = `${gx}:${gy}`;
      const arr = buckets.get(key) ?? [];
      arr.push(item);
      buckets.set(key, arr);
    }

    for (const group of buckets.values()) {
      if (group.length === 1) {
        renderSingleMarker(group[0]);
      } else {
        const avgLat = group.reduce((s, g) => s + g.lat, 0) / group.length;
        const avgLng = group.reduce((s, g) => s + g.lng, 0) / group.length;
        const clusterMarker = L.marker([avgLat, avgLng], {
          icon: createClusterIcon(group.length),
        }).bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;"><strong>${group.length} civic issues</strong> in this cluster. Click or zoom in to inspect.</div>`
        );
        clusterMarker.on("click", () => {
          map.setView([avgLat, avgLng], Math.min(18, map.getZoom() + 2), { animate: true });
        });
        clusterMarker.addTo(layer);
      }
    }
  }, [markers, clusterMarkers, mapZoom]);

  return (
    <div
      ref={containerRef}
      className={`w-full overflow-hidden rounded-xl border border-[var(--border-subtle)] bg-slate-100 dark:bg-slate-900 z-0 ${heightClass}`}
    />
  );
}
