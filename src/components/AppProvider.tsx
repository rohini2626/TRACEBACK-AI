"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { UserProfile } from "@/types/civic";
import type { RealtimeEvent } from "@/lib/realtime/bus";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

interface AppContextValue {
  user: UserProfile | null;
  loading: boolean;
  authMode: "supabase" | "development" | "unconfigured";
  phoneOtpEnabled: boolean;
  aiConfigured: boolean;
  unreadNotifications: number;
  theme: "light" | "dark";
  toggleTheme: () => void;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  realtimeConnected: boolean;
  subscribeRealtime: (listener: (event: RealtimeEvent) => void) => () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [authMode, setAuthMode] = useState<"supabase" | "development" | "unconfigured">("unconfigured");
  const [phoneOtpEnabled, setPhoneOtpEnabled] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(false);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const listenersRef = React.useRef(new Set<(event: RealtimeEvent) => void>());

  const refreshSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        user: UserProfile | null;
        unreadNotifications: number;
        authMode: "supabase" | "development" | "unconfigured";
        phoneOtpEnabled?: boolean;
        aiConfigured: boolean;
      };
      setUser(data.user);
      setUnreadNotifications(data.unreadNotifications ?? 0);
      setAuthMode(data.authMode);
      setPhoneOtpEnabled(Boolean(data.phoneOtpEnabled));
      setAiConfigured(Boolean(data.aiConfigured));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem("traceback_theme") : null;
    const prefersDark =
      typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)").matches;
    const initial = saved === "dark" || (!saved && prefersDark) ? "dark" : "light";
    setTheme(initial);
    document.documentElement.classList.toggle("dark", initial === "dark");
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "light" ? "dark" : "light";
      localStorage.setItem("traceback_theme", next);
      document.documentElement.classList.toggle("dark", next === "dark");
      return next;
    });
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    setUnreadNotifications(0);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    if (process.env.NODE_ENV !== "production" || window.location.hostname === "localhost") {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if ("caches" in window) {
        caches
          .keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
      return;
    }
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  useEffect(() => {
    const emit = (evt: RealtimeEvent) => {
      if (evt.type === "notification:created") {
        refreshSession();
      }
      for (const listener of listenersRef.current) {
        listener(evt);
      }
    };

    // In production Supabase mode, subscribe to Supabase Realtime postgres_changes
    // (works across distributed Vercel serverless instances)
    const supabase = authMode === "supabase" ? getSupabaseBrowserClient() : null;
    if (supabase) {
      const channel = supabase
        .channel("traceback-civic-live")
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "reports" },
          (payload) => {
            emit({
              type: "report:created",
              issueId: payload.new?.issue_id as string | undefined,
              reportId: payload.new?.id as string | undefined,
              payload: payload.new ?? {},
              timestamp: new Date().toISOString(),
            });
          }
        )
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "civic_issues" },
          (payload) => {
            emit({
              type: "issue:updated",
              issueId: payload.new?.id as string | undefined,
              payload: payload.new ?? {},
              timestamp: new Date().toISOString(),
            });
          }
        )
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "issue_updates" },
          (payload) => {
            emit({
              type: "update:created",
              issueId: payload.new?.issue_id as string | undefined,
              payload: payload.new ?? {},
              timestamp: new Date().toISOString(),
            });
          }
        )
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "comments" },
          (payload) => {
            emit({
              type: "comment:created",
              issueId: payload.new?.issue_id as string | undefined,
              reportId: payload.new?.report_id as string | undefined,
              payload: payload.new ?? {},
              timestamp: new Date().toISOString(),
            });
          }
        )
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "notifications" },
          (payload) => {
            emit({
              type: "notification:created",
              userId: payload.new?.user_id as string | undefined,
              payload: payload.new ?? {},
              timestamp: new Date().toISOString(),
            });
          }
        )
        .subscribe((status) => {
          setRealtimeConnected(status === "SUBSCRIBED");
        });

      return () => {
        supabase.removeChannel(channel);
        setRealtimeConnected(false);
      };
    }

    // In local dev mode, subscribe to in-process SSE stream
    const es = new EventSource("/api/realtime/stream");
    es.addEventListener("connected", () => {
      setRealtimeConnected(true);
    });
    es.addEventListener("civic", (msg) => {
      try {
        const evt = JSON.parse((msg as MessageEvent).data) as RealtimeEvent;
        emit(evt);
      } catch {
        // ignore parse errors
      }
    });
    es.onerror = () => {
      setRealtimeConnected(false);
    };
    return () => {
      es.close();
      setRealtimeConnected(false);
    };
  }, [authMode, refreshSession]);

  const subscribeRealtime = useCallback((listener: (event: RealtimeEvent) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  return (
    <AppContext.Provider
      value={{
        user,
        loading,
        authMode,
        phoneOtpEnabled,
        aiConfigured,
        unreadNotifications,
        theme,
        toggleTheme,
        refreshSession,
        logout,
        realtimeConnected,
        subscribeRealtime,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}
