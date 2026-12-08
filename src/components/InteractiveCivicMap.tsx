"use client";

import dynamic from "next/dynamic";
import type { InteractiveCivicMapProps } from "@/components/InteractiveCivicMapClient";

const InteractiveCivicMapClient = dynamic(
  () => import("@/components/InteractiveCivicMapClient"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-72 w-full items-center justify-center rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-xs text-slate-500">
        Loading interactive map...
      </div>
    ),
  }
);

export function InteractiveCivicMap(props: InteractiveCivicMapProps) {
  return <InteractiveCivicMapClient {...props} />;
}
