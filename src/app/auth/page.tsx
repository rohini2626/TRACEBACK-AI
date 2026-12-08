"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Mail, Phone, ShieldCheck } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { AddressAutocomplete } from "@/components/AddressAutocomplete";

export default function AuthPage() {
  const router = useRouter();
  const { authMode, phoneOtpEnabled, refreshSession } = useApp();
  const isPhoneUnavailable = authMode === "supabase" && !phoneOtpEnabled;
  const [channel, setChannel] = useState<"email" | "phone">("email");
  const [step, setStep] = useState<"identifier" | "verify">("identifier");
  const [countryCode, setCountryCode] = useState("+91");
  const [phone, setPhone] = useState("");
  const [submittedIdentifier, setSubmittedIdentifier] = useState("");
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
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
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

  const buildE164Phone = (rawInput: string, dialPrefix: string) => {
    const digits = rawInput.trim().replace(/[\s\-().]/g, "");
    if (!digits) return "";
    if (digits.startsWith("+")) return digits;
    if (dialPrefix === "custom") return `+${digits}`;
    if (dialPrefix === "+91" && /^0\d{10}$/.test(digits)) {
      return `+91${digits.slice(1)}`;
    }
    return `${dialPrefix}${digits}`;
  };

  const sendOtpRequest = async () => {
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      const normalizedPhone = buildE164Phone(phone, countryCode);
      const effectivePrefix = countryCode === "custom" ? "+91" : countryCode;
      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          channel === "email"
            ? { channel, email }
            : { channel, phone: normalizedPhone, countryCode: effectivePrefix }
        ),
      });
      const data = (await res.json()) as {
        error?: string;
        phone?: string;
        email?: string;
        devOtpPreview?: string;
        message?: string;
      };
      if (!res.ok) {
        setError(data.error ?? "Could not send verification code.");
        return;
      }
      if (data.phone) setSubmittedIdentifier(data.phone);
      if (data.email) {
        setEmail(data.email);
        setSubmittedIdentifier(data.email);
      }
      setDevPreviewCode(data.devOtpPreview ?? null);
      setInfo(data.message ?? "Verification code sent.");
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
      const verifyPhone = submittedIdentifier || buildE164Phone(phone, countryCode);
      const effectivePrefix = countryCode === "custom" ? "+91" : countryCode;
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel,
          ...(channel === "email"
            ? { email: submittedIdentifier || email }
            : { phone: verifyPhone, countryCode: effectivePrefix }),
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
      router.push(data.needsProfileCompletion ? "/profile?tab=settings" : "/");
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
      router.push("/moderation");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="civic-card p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">
            {channel === "email" ? (
              <Mail className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
            ) : (
              <Phone className="h-3.5 w-3.5 text-[#0F52BA] dark:text-[#4D8DFF]" />
            )}
            OTP Onboarding &amp; Account Recovery
          </div>
          <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
            {step === "identifier"
              ? "Sign in or join Traceback AI"
              : channel === "email"
              ? "Verify your email address"
              : "Verify your phone number"}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {step === "identifier"
              ? isPhoneUnavailable
                ? "Sign in or create an account with Email OTP. Phone SMS login is currently unavailable."
                : "Verify via Email OTP (works immediately without SMS setup) or Phone OTP."
              : channel === "email"
              ? `Enter the 6-digit verification code sent to ${submittedIdentifier || email}, or click the verification link inside the email.`
              : `Enter the verification code sent to ${submittedIdentifier || buildE164Phone(phone, countryCode)}.`}
          </p>
        </div>

        {step === "identifier" && (
          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-[var(--bg-subtle)] p-1 text-xs font-medium">
            <button
              type="button"
              onClick={() => {
                setChannel("email");
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                channel === "email"
                  ? "bg-[var(--bg-card)] text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              Email OTP
            </button>
            <button
              type="button"
              onClick={() => {
                setChannel("phone");
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-2 transition-colors ${
                channel === "phone"
                  ? "bg-[var(--bg-card)] text-slate-900 dark:text-slate-100 shadow-xs"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              <Phone className="h-3.5 w-3.5" />
              <span>{isPhoneUnavailable ? "Phone OTP (Unavailable)" : "Phone OTP"}</span>
            </button>
          </div>
        )}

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
            {channel === "email" ? (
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
            ) : isPhoneUnavailable ? (
              <div className="space-y-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200">
                <p className="font-semibold">Phone SMS OTP is unavailable</p>
                <p>
                  No SMS provider is configured for this Supabase project yet. Enable an SMS provider
                  (Twilio, MessageBird, or Vonage) in Supabase Auth and set{" "}
                  <code className="font-mono">NEXT_PUBLIC_ENABLE_PHONE_OTP=true</code> to activate phone
                  login.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setChannel("email");
                    setError(null);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F52BA] px-3 py-1.5 font-medium text-white hover:bg-[#0C449C] transition-colors"
                >
                  <Mail className="h-3.5 w-3.5" />
                  Switch to Email OTP
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Mobile Number {countryCode === "+91" ? "(10-digit Indian mobile)" : "(E.164 format)"}
                </label>
                <div className="flex gap-2">
                  <select
                    aria-label="Country dial code"
                    value={countryCode}
                    onChange={(e) => setCountryCode(e.target.value)}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
                  >
                    <option value="+91">+91 (IN)</option>
                    <option value="+1">+1 (US/CA)</option>
                    <option value="+44">+44 (UK)</option>
                    <option value="+61">+61 (AU)</option>
                    <option value="+971">+971 (UAE)</option>
                    <option value="custom">Other (+)</option>
                  </select>
                  <input
                    type="tel"
                    inputMode={countryCode === "+91" ? "numeric" : "tel"}
                    required
                    maxLength={countryCode === "+91" ? 10 : 18}
                    value={phone}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPhone(
                        countryCode === "+91" ? val.replace(/\D/g, "").slice(0, 10) : val
                      );
                    }}
                    placeholder={countryCode === "+91" ? "9876543210" : "4155550199"}
                    className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-transparent px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {countryCode === "+91"
                    ? `Defaults to India (+91). Normalized to ${buildE164Phone(phone || "9876543210", "+91")} before verification.`
                    : "Normalized to international E.164 format before verification."}
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || (channel === "phone" && isPhoneUnavailable)}
              className="w-full rounded-xl bg-[#0F52BA] py-2.5 text-sm font-medium text-white hover:bg-[#0C449C] disabled:opacity-50 transition-colors"
            >
              {loading ? "Sending code..." : "Send Verification Code"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                6-Digit Verification Code
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-transparent pl-9 pr-3 py-2.5 text-sm font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
                />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[11px]">
                <span className="text-slate-500 dark:text-slate-400">
                  Sent to {submittedIdentifier || (channel === "email" ? email : buildE164Phone(phone, countryCode))}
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
              Sign in as Development Moderator
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
