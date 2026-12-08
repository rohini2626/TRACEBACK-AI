"use client";

import React, { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, Search } from "lucide-react";
import type { LocationSuggestion } from "@/lib/location/geocoding";

interface AddressAutocompleteProps {
  value?: string;
  placeholder?: string;
  onSelect: (suggestion: LocationSuggestion) => void;
  className?: string;
}

export function AddressAutocomplete({
  value = "",
  placeholder = "Search street, neighbourhood, or city...",
  onSelect,
  className = "",
}: AddressAutocompleteProps) {
  const [query, setQuery] = useState(value);
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }

    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/location/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = (await res.json()) as { suggestions: LocationSuggestion[] };
          setSuggestions(data.suggestions);
        }
      } catch {
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          aria-label="Address search"
          className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] pl-9 pr-9 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#0F52BA]/30"
        />
        {loading && (
          <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" />
        )}
      </div>

      {open && suggestions.length > 0 && (
        <ul
          role="listbox"
          className="absolute z-30 mt-1.5 max-h-60 w-full overflow-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] py-1 shadow-lg"
        >
          {suggestions.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => {
                  setQuery(s.displayName);
                  setOpen(false);
                  onSelect(s);
                }}
                className="flex w-full items-start gap-2.5 px-3 py-2 text-left text-xs hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#0F52BA] dark:text-[#4D8DFF]" />
                <div className="min-w-0">
                  <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                    {s.neighbourhood}
                    {s.city && s.city !== s.neighbourhood ? `, ${s.city}` : ""}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">{s.displayName}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
