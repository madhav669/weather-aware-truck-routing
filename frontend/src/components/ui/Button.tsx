import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Loader2 } from "lucide-react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  iconOnly?: boolean;
  loading?: boolean;
  fullWidth?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-[var(--m3-primary)] text-[var(--m3-on-primary)] hover:brightness-105 active:opacity-90",
  secondary:
    "bg-[var(--m3-surface-container)] text-[var(--m3-on-surface-variant)] border border-[var(--m3-outline)] hover:border-[var(--m3-outline-strong)] hover:text-[var(--m3-on-surface)]",
  ghost:
    "bg-transparent text-[var(--m3-on-surface-variant)] hover:bg-[var(--m3-surface-high)]/70 hover:text-[var(--m3-on-surface)]",
  danger:
    "bg-[var(--risk-severe)] text-white hover:brightness-105 active:opacity-90",
};

const ACTIVE_SECONDARY_CLASS =
  "bg-[var(--m3-primary-container)] text-[var(--m3-primary)] border border-[var(--m3-primary)]/30 hover:brightness-97";

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "min-h-[30px] px-2.5 text-[11px] rounded-full",
  md: "min-h-[42px] px-4 text-[13px] rounded-full",
};

export function Button({
  variant = "secondary",
  size = "md",
  active = false,
  iconOnly = false,
  loading = false,
  fullWidth = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  const isDisabled = Boolean(disabled || loading);
  const variantCls =
    variant === "secondary" && active ? ACTIVE_SECONDARY_CLASS : VARIANT_CLASSES[variant];
  const sizeCls = iconOnly ? "h-9 w-9 min-h-0 p-0 rounded-full" : SIZE_CLASSES[size];

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={[
        "inline-flex items-center justify-center gap-1.5 font-semibold whitespace-nowrap transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--m3-primary)] disabled:cursor-not-allowed disabled:opacity-45",
        variantCls,
        sizeCls,
        fullWidth ? "w-full" : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...rest}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin shrink-0" />}
      {children}
    </button>
  );
}
