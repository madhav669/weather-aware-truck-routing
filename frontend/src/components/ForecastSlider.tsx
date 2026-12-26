import { Pause, Play } from "lucide-react";
import { Button } from "./ui";
import type { HeatmapMetric } from "../types";

interface ForecastSliderProps {
  timestamps: string[];
  hourOffset: number;
  onHourChange: (hour: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  metric: HeatmapMetric;
  onMetricChange: (metric: HeatmapMetric) => void;
  showHeatmap: boolean;
  onToggleHeatmap: () => void;
}

const METRICS: { key: HeatmapMetric; label: string }[] = [
  { key: "risk", label: "Risk" },
  { key: "wind", label: "Wind" },
  { key: "rain", label: "Rain" },
  { key: "snow", label: "Snow" },
];

function formatTimestamp(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ForecastSlider({
  timestamps,
  hourOffset,
  onHourChange,
  isPlaying,
  onTogglePlay,
  metric,
  onMetricChange,
  showHeatmap,
  onToggleHeatmap,
}: ForecastSliderProps) {
  const maxHour = Math.max(0, timestamps.length - 1);
  const currentIso = timestamps[hourOffset];

  return (
    <div className="pointer-events-auto rounded-2xl border border-[var(--m3-outline)] bg-[var(--m3-surface-elevated)] px-4 py-3 shadow-2xl backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            variant="primary"
            iconOnly
            onClick={onTogglePlay}
            className="shrink-0"
            aria-label={isPlaying ? "Pause forecast playback" : "Play 48-hour forecast"}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="ml-0.5 h-3.5 w-3.5" />}
          </Button>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="whitespace-nowrap font-mono text-xs font-semibold text-[var(--m3-on-surface)]">
              +{hourOffset}h Forecast
            </span>
            <span className="truncate text-xs text-[var(--m3-on-surface-variant)]">
              {formatTimestamp(currentIso)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            active={showHeatmap}
            size="sm"
            onClick={onToggleHeatmap}
            className="font-medium"
          >
            Heatmap {showHeatmap ? "ON" : "OFF"}
          </Button>

          <div className="flex items-center gap-0.5 rounded-full bg-[var(--m3-track)] p-0.5 ring-1 ring-inset ring-[var(--m3-outline-strong)]/60">
            {METRICS.map(({ key, label }) => {
              const active = metric === key;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onMetricChange(key)}
                  className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-all ${
                    active
                      ? "bg-[var(--m3-primary)] text-white shadow-sm"
                      : "text-[var(--m3-on-surface-variant)] hover:bg-white/80 hover:text-[var(--m3-on-surface)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2.5">
        <span className="font-mono text-[11px] text-[var(--m3-on-surface-variant)]">0h</span>
        <input
          type="range"
          min={0}
          max={maxHour}
          step={1}
          value={hourOffset}
          onChange={(e) => onHourChange(Number(e.target.value))}
          className="forecast-slider flex-1"
          aria-label="Forecast hour offset"
        />
        <span className="font-mono text-[11px] text-[var(--m3-on-surface-variant)]">{maxHour}h</span>
      </div>
    </div>
  );
}
