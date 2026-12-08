import Link from "next/link";
import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <div className="mx-auto max-w-md py-16 text-center space-y-4">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
        <WifiOff className="h-7 w-7" />
      </div>
      <h1 className="text-xl font-semibold">You are currently offline</h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        Traceback AI requires an internet connection to sync live civic reports and analyze photos.
        Reconnect to continue tracking community issues.
      </p>
      <Link
        href="/"
        className="inline-flex items-center justify-center rounded-xl bg-[#0F52BA] px-4 py-2 text-sm font-medium text-white"
      >
        Retry connection
      </Link>
    </div>
  );
}
