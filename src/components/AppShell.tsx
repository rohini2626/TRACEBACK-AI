"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  BarChart3,
  Bell,
  Compass,
  LogOut,
  MapPin,
  Moon,
  Plus,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { TracebackLogo } from "@/components/TracebackLogo";

const NAV_ITEMS = [
  { href: "/", label: "Feed", icon: Compass },
  { href: "/nearby", label: "Nearby", icon: MapPin },
  { href: "/live", label: "Live", icon: Activity },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const {
    user,
    loading: authLoading,
    unreadNotifications,
    theme,
    toggleTheme,
    logout,
    authMode,
    realtimeConnected,
  } = useApp();

  const isModerator =
    user?.role === "authority" || user?.role === "moderator" || user?.role === "admin";

  return (
    <div className="min-h-screen flex flex-col pb-20 md:pb-0">
      {!authLoading && authMode === "development" && (
        <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-900/70 px-4 py-1.5 text-center text-xs text-amber-900 dark:text-amber-200">
          <span className="font-semibold">Development Mode:</span> Using local SQLite &amp; dev OTP auth. Set Supabase credentials and{" "}
          <code className="font-mono bg-amber-100/80 dark:bg-amber-900/60 px-1 rounded">ENABLE_DEV_MODE=false</code> before public deployment.
        </div>
      )}
      {!authLoading && authMode === "unconfigured" && (
        <div className="bg-rose-50 dark:bg-rose-950/50 border-b border-rose-200 dark:border-rose-900/70 px-4 py-1.5 text-center text-xs text-rose-900 dark:text-rose-200">
          <span className="font-semibold">Production Setup Incomplete:</span> Configure{" "}
          <code className="font-mono bg-rose-100/80 dark:bg-rose-900/60 px-1 rounded">NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
          <code className="font-mono bg-rose-100/80 dark:bg-rose-900/60 px-1 rounded">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
          <code className="font-mono bg-rose-100/80 dark:bg-rose-900/60 px-1 rounded">SUPABASE_SERVICE_ROLE_KEY</code> in your deployment settings.
        </div>
      )}

      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--bg-card)]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-6">
            <TracebackLogo showTagline />
            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                        : "text-slate-600 hover:bg-slate-100/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-200"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                    {item.href === "/live" && realtimeConnected && (
                      <span
                        title="Live updates connected"
                        className="ml-0.5 h-2 w-2 rounded-full bg-emerald-500 animate-pulse-soft"
                      />
                    )}
                  </Link>
                );
              })}
              {isModerator && (
                <Link
                  href="/authority"
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                    pathname === "/authority" || pathname === "/moderation"
                      ? "bg-slate-100 text-slate-900 dark:bg-slate-800 dark:text-slate-100"
                      : "text-slate-600 hover:bg-slate-100/70 dark:text-slate-400 dark:hover:bg-slate-800/60"
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" />
                  Authority
                </Link>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <Link
              href="/report"
              className="hidden sm:inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl bg-[#0F52BA] px-3.5 py-2 text-sm font-medium text-white shadow-sm hover:bg-[#0C449C] transition-colors"
            >
              <Plus className="h-4 w-4 shrink-0" />
              Report Issue
            </Link>

            {user ? (
              <>
                <Link
                  href="/profile?tab=notifications"
                  aria-label="Notifications"
                  className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifications > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </span>
                  )}
                </Link>
                <Link
                  href="/profile"
                  className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 transition-colors"
                >
                  <UserIcon className="h-4 w-4" />
                  <span className="hidden sm:inline max-w-[110px] truncate">{user.displayName}</span>
                </Link>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-subtle)] text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 transition-colors"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            ) : (
              <Link
                href="/auth"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-white dark:bg-slate-900 px-3.5 py-2 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 inset-x-0 z-40 flex items-center justify-around border-t border-[var(--border-subtle)] bg-[var(--bg-card)]/95 backdrop-blur-md py-2 md:hidden"
      >
        <Link
          href="/"
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium ${
            pathname === "/" ? "text-[#0F52BA] dark:text-[#4D8DFF]" : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <Compass className="h-5 w-5" />
          Feed
        </Link>
        <Link
          href="/nearby"
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium ${
            pathname === "/nearby" ? "text-[#0F52BA] dark:text-[#4D8DFF]" : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <MapPin className="h-5 w-5" />
          Nearby
        </Link>
        <Link
          href="/report"
          className="flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-semibold text-[#0F52BA] dark:text-[#4D8DFF]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0F52BA] text-white shadow">
            <Plus className="h-5 w-5" />
          </span>
          Report
        </Link>
        <Link
          href="/analytics"
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium ${
            pathname === "/analytics"
              ? "text-[#0F52BA] dark:text-[#4D8DFF]"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <BarChart3 className="h-5 w-5" />
          Insights
        </Link>
        {isModerator && (
          <Link
            href="/authority"
            className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[11px] font-medium ${
              pathname === "/authority" || pathname === "/moderation"
                ? "text-[#0F52BA] dark:text-[#4D8DFF]"
                : "text-slate-500 dark:text-slate-400"
            }`}
          >
            <ShieldCheck className="h-5 w-5" />
            Authority
          </Link>
        )}
        <Link
          href={user ? "/profile" : "/auth"}
          className={`flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium ${
            pathname === "/profile" || pathname === "/auth"
              ? "text-[#0F52BA] dark:text-[#4D8DFF]"
              : "text-slate-500 dark:text-slate-400"
          }`}
        >
          <UserIcon className="h-5 w-5" />
          {user ? "Profile" : "Sign in"}
        </Link>
      </nav>
    </div>
  );
}
