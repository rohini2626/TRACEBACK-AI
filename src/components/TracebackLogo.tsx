import Link from "next/link";

export function TracebackLogo({
  showTagline = false,
  compact = false,
}: {
  showTagline?: boolean;
  compact?: boolean;
}) {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 group focus:outline-none">
      <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F52BA] text-white shadow-sm transition-transform duration-200 group-hover:scale-[1.03]">
        <svg viewBox="0 0 40 40" className="h-5 w-5" fill="none" aria-hidden="true">
          <circle cx="20" cy="18" r="10" stroke="currentColor" strokeOpacity="0.32" strokeWidth="2.2" />
          <path
            d="M20 7.5c-5.2 0-9.5 4.2-9.5 9.5 0 7.1 9.5 15.8 9.5 15.8s9.5-8.7 9.5-15.8c0-5.3-4.3-9.5-9.5-9.5z"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="17" r="2.8" fill="currentColor" />
          <circle cx="11.5" cy="29.5" r="2" fill="#93C5FD" />
          <circle cx="28.5" cy="29.5" r="2" fill="#93C5FD" />
        </svg>
      </div>
      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="text-[16px] font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Traceback <span className="text-[#0F52BA] dark:text-[#4D8DFF]">AI</span>
          </span>
          {showTagline && (
            <span className="mt-0.5 text-[11px] font-medium tracking-wide text-slate-500 dark:text-slate-400">
              See it. Share it. Trace it.
            </span>
          )}
        </div>
      )}
    </Link>
  );
}
