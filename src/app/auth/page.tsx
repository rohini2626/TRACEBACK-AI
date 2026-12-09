"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Mail, ShieldCheck } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AddressAutocomplete } from "@/components/AddressAutocomplete";

export default function AuthPage() {
  const router = useRouter();
  const { authMode, refreshSession } = useApp();
  const [step, setStep] = useState<"identifier" | "verify">("identifier");
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  const [displayName, setDisplayName] = useState("");
  const [homeCity, setHomeCity] = useState("");
  const [preferredArea, setPreferredArea] = useState("");
  const [preferredLat, setPreferredLat] = useState<number | null>(null);
  const [preferredLng, setPreferredLng] = useState<number | null>(null);
  const [devPreviewCode, setDevPreviewCode] = useState<string | null>(null);
  const [needsRegistration, setNeedsRegistration] = useState(true);
  const [loading, setLoading] = useState(false);
  const [nextPath, setNextPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const rawNext = params.get("next");
    if (rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")) {
      setNextPath(rawNext);
    }
    if (params.get("error") === "verification_failed") {
      setError(
        "Email verification link expired or could not be verified. Please request a fresh verification code."
      );
    }
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  const sendOtpRequest = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel: "email", email, next: nextPath ?? undefined }),
      });
      const data = (await res.json()) as {
        error?: string;
        email?: string;
        devOtpPreview?: string;
        message?: string;
        retryAfterSeconds?: number;
      };
      if (!res.ok) {
        if (typeof data.retryAfterSeconds === "number" && data.retryAfterSeconds > 0) {
          setResendCooldown(data.retryAfterSeconds);
        }
        setError(data.error ?? "Could not send verification email.");
        return;
      }
      if (data.email) {
        setEmail(data.email);
        setSubmittedEmail(data.email);
      }
      setDevPreviewCode(data.devOtpPreview ?? null);
      setInfo(data.message ?? "Verification email sent.");
      setResendCooldown(60);
      setStep("verify");
    } catch {
      setError("Network error while requesting verification code.");
    } finally {
      setLoading(false);
    }
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendOtpRequest();
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "email",
          email: submittedEmail || email,
          code,
          displayName: displayName.trim() || undefined,
          homeCity: homeCity.trim() || undefined,
          preferredArea: preferredArea.trim() || undefined,
          preferredLat,
          preferredLng,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        needsRegistration?: boolean;
        needsProfileCompletion?: boolean;
      };
      if (!res.ok) {
        if (data.needsRegistration) setNeedsRegistration(true);
        setError(data.error ?? "Verification failed.");
        return;
      }
      await refreshSession();
      router.push(nextPath ?? (data.needsProfileCompletion ? "/profile?tab=settings" : "/"));
    } catch {
      setError("Network error while verifying code.");
    } finally {
      setLoading(false);
    }
  };

  const handleDevModeratorLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/dev-moderator", { method: "POST" });
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setError(d.error ?? "Unable to start dev moderator session.");
        return;
      }
      await refreshSession();
      router.push(nextPath ?? "/authority");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="civic-card p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Mail className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
            Email OTP Onboarding &amp; Sign In
          </div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            {step === "identifier"
              ? "Sign in or join Traceback AI"
              : "Verify your email address"}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {step === "identifier"
              ? "Enter your email address to receive a verification code and sign-in link."
              : `Enter the verification code sent to ${submittedEmail || email}, or click the verification link inside the email.`}
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-300">
            {error}
          </div>
        )}

        {info && (
          <div className="rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/40 px-3.5 py-2.5 text-xs text-blue-900 dark:text-blue-200 space-y-1">
            <p>{info}</p>
            {devPreviewCode && (
              <p className="font-mono text-sm font-semibold">
                Dev OTP Code: <span className="select-all">{devPreviewCode}</span>
              </p>
            )}
          </div>
        )}

        {step === "identifier" ? (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="maya@example.com"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-[#0F52BA] py-2.5 text-sm font-medium text-white hover:bg-[#0C449C] disabled:opacity-50 transition-colors"
            >
              {loading ? "Sending code..." : "Send Verification Code"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Verification Code (6 or 8 digits)
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={12}
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="Enter code from email"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent pl-9 pr-3 py-2.5 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  Sent to {submittedEmail || email}
                </span>
                <button
                  type="button"
                  disabled={loading || resendCooldown > 0}
                  onClick={sendOtpRequest}
                  className="font-medium text-[#0F52BA] dark:text-[#4D8DFF] hover:underline disabled:text-slate-400 disabled:no-underline"
                >
                  {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : "Resend verification code"}
                </button>
              </div>
            </div>

            {needsRegistration && (
              <div className="space-y-3 rounded-xl bg-[var(--bg-subtle)] p-3.5">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  New to Traceback AI? Complete your civic profile (existing users can leave name blank to sign in):
                </p>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Your full name (e.g. Maya Patel)"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-sm"
                />
                <AddressAutocomplete
                  placeholder="Search your home city or neighbourhood (optional)..."
                  onSelect={(s) => {
                    if (s.city) setHomeCity(s.city);
                    setPreferredArea(s.neighbourhood);
                    setPreferredLat(s.lat);
                    setPreferredLng(s.lng);
                  }}
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={homeCity}
                    onChange={(e) => setHomeCity(e.target.value)}
                    placeholder="Home city"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    value={preferredArea}
                    onChange={(e) => setPreferredArea(e.target.value)}
                    placeholder="Preferred neighbourhood"
                    className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep("identifier");
                  setCode("");
                  setError(null);
                }}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-2.5 text-sm font-medium"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={loading}
                className="flex-1 rounded-xl bg-[#0F52BA] py-2.5 text-sm font-medium text-white hover:bg-[#0C449C] disabled:opacity-50"
              >
                {loading ? "Verifying..." : "Verify & Continue"}
              </button>
            </div>
          </form>
        )}

        {authMode === "development" && (
          <div className="border-t border-[var(--border-subtle)] pt-4 space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Development Testing Helper
            </p>
            <button
              type="button"
              onClick={handleDevModeratorLogin}
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 py-2 text-xs font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/50"
            >
              <ShieldCheck className="h-4 w-4" />
              Sign in as Development Authority Officer
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
