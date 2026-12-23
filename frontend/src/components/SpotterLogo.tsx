interface SpotterLogoProps {
  inverted?: boolean;
}

export function SpotterLogo({ inverted = false }: SpotterLogoProps) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="22"
        height="18"
        viewBox="0 0 26 20"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <circle cx="6.2" cy="7.5" r="5" fill="var(--m3-spotter-coral)" />
        <circle cx="14.5" cy="13.8" r="3.3" fill={inverted ? "var(--m3-brand-cyan)" : "var(--m3-primary)"} />
        <circle cx="21.5" cy="13.8" r="2.9" fill={inverted ? "var(--m3-brand-ice)" : "var(--m3-on-surface-variant)"} />
      </svg>
      <div className="flex items-baseline gap-1.5">
        <span
          className={`text-[16px] font-bold tracking-tight ${
            inverted ? "text-white" : "text-[var(--m3-on-surface)]"
          }`}
        >
          spotter
        </span>
        <span
          className={`text-[12px] font-medium ${
            inverted ? "text-[#b7d9e0]" : "text-[var(--m3-on-surface-variant)]"
          }`}
        >
          Routing
        </span>
      </div>
    </div>
  );
}
