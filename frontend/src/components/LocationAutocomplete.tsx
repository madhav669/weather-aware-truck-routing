import { useEffect, useRef, useState } from "react";
import { Loader2, MapPin, X } from "lucide-react";
import { searchLocations } from "../api/client";
import type { LocationPoint } from "../types";

interface LocationAutocompleteProps {
  label: string;
  placeholder: string;
  value: LocationPoint | null;
  onChange: (loc: LocationPoint | null) => void;
  dotColor?: string;
}

export function LocationAutocomplete({
  label,
  placeholder,
  value,
  onChange,
  dotColor = "var(--m3-primary)",
}: LocationAutocompleteProps) {
  const [query, setQuery] = useState(value?.label ?? "");
  const [results, setResults] = useState<LocationPoint[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const skipNextFetch = useRef(false);

  useEffect(() => {
    if (value?.label && value.label !== query) {
      skipNextFetch.current = true;
      setQuery(value.label);
    }
  }, [value?.label]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (skipNextFetch.current) {
      skipNextFetch.current = false;
      return;
    }
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    if (value && trimmed === value.label) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      try {
        const list = await searchLocations(trimmed, controller.signal);
        setResults(list);
        setActiveIndex(list.length > 0 ? 0 : -1);
        setOpen(true);
      } catch {
        // ignore abort
      } finally {
        setLoading(false);
      }
    }, 260);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const handleSelect = (item: LocationPoint) => {
    skipNextFetch.current = true;
    setQuery(item.label);
    onChange(item);
    setOpen(false);
    setResults([]);
  };

  const handleClear = () => {
    skipNextFetch.current = true;
    setQuery("");
    onChange(null);
    setResults([]);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative">
      <label className="mb-1 block text-xs font-medium text-[var(--m3-on-surface-variant)]">
        {label}
      </label>
      <div className="flex min-h-[42px] items-center gap-2.5 rounded-xl bg-[var(--m3-surface-container)] px-3 ring-1 ring-inset ring-[var(--m3-outline)] transition-all focus-within:ring-2 focus-within:ring-[var(--m3-primary)]">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: dotColor }}
        />
        <input
          type="text"
          value={query}
          placeholder={placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            if (value) onChange(null);
          }}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          onKeyDown={(e) => {
            if (!open || results.length === 0) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((prev) => (prev + 1) % results.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
            } else if (e.key === "Enter" && activeIndex >= 0) {
              e.preventDefault();
              handleSelect(results[activeIndex]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          className="w-full min-w-0 bg-transparent text-[13px] text-[var(--m3-on-surface)] placeholder-[var(--m3-on-surface-variant)]/65 outline-none"
          aria-label={label}
          autoComplete="off"
        />
        {loading && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--m3-primary)]" />}
        {!loading && query && (
          <button
            type="button"
            onClick={handleClear}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--m3-on-surface-variant)] hover:bg-white/10 hover:text-[var(--m3-on-surface)]"
            aria-label={`Clear ${label}`}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && results.length > 0 && (
        <ul className="absolute left-0 right-0 z-50 mt-1.5 max-h-56 overflow-y-auto rounded-2xl border border-[var(--m3-outline)] bg-white py-1.5 shadow-xl">
          {results.map((item, idx) => (
            <li key={`${item.lat}-${item.lon}-${idx}`}>
              <button
                type="button"
                onClick={() => handleSelect(item)}
                className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left text-xs transition-colors ${
                  idx === activeIndex
                    ? "bg-[var(--m3-primary-container)] text-[var(--m3-on-surface)]"
                    : "text-[var(--m3-on-surface)]/85 hover:bg-white/5"
                }`}
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--m3-on-surface-variant)]" />
                <span className="line-clamp-2">{item.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
