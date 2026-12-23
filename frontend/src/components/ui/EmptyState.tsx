import { MapPin } from "lucide-react";

interface EmptyStateProps {
  title: string;
  description: string;
}

export function EmptyState({ title, description }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--m3-outline-strong)] bg-[var(--m3-surface-container)]/70 px-4 py-8 text-center">
      <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-full bg-[var(--m3-primary-container)] text-[var(--m3-primary)]">
        <MapPin className="h-5 w-5" />
      </div>
      <p className="text-xs font-semibold text-[var(--m3-on-surface)]">{title}</p>
      <p className="mt-1 max-w-[230px] text-[11px] leading-relaxed text-[var(--m3-on-surface-variant)]">
        {description}
      </p>
    </div>
  );
}
