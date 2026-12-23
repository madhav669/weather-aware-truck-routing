import type { ReactNode } from "react";

export type BadgeTone = "success" | "neutral" | "custom";

export interface BadgeProps {
  tone?: BadgeTone;
  color?: string;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = "neutral", color, children, className = "" }: BadgeProps) {
  if (tone === "custom" && color) {
    return (
      <span
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${className}`}
        style={{ backgroundColor: `${color}1f`, color }}
      >
        {children}
      </span>
    );
  }

  const toneCls =
    tone === "success"
      ? "bg-[var(--m3-tertiary)]/14 text-[var(--m3-tertiary)]"
      : "bg-[var(--m3-surface-high)] text-[var(--m3-on-surface-variant)]";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${toneCls} ${className}`}
    >
      {children}
    </span>
  );
}
