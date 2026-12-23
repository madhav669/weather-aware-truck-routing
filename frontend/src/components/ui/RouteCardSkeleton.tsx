export function RouteCardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-2.5" aria-busy="true" aria-label="Loading route options">
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="animate-pulse rounded-2xl border border-[var(--m3-outline)] bg-[var(--m3-surface-container)] p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="h-2.5 w-2.5 rounded-full bg-[var(--m3-surface-high)]" />
              <div className="h-3.5 w-16 rounded bg-[var(--m3-surface-high)]" />
              {idx === 0 && <div className="h-4 w-20 rounded-full bg-[var(--m3-surface-high)]" />}
            </div>
            <div className="h-3 w-12 rounded bg-[var(--m3-surface-high)]" />
          </div>
          <div className="mt-3 flex items-center justify-between">
            <div className="h-3.5 w-28 rounded bg-[var(--m3-surface-high)]" />
            <div className="h-3 w-14 rounded bg-[var(--m3-surface-high)]" />
          </div>
          <div className="mt-3 h-1.5 w-full rounded-full bg-[var(--m3-surface-high)]" />
          <div className="mt-2.5 h-3 w-40 rounded bg-[var(--m3-surface-high)]" />
        </div>
      ))}
    </div>
  );
}
