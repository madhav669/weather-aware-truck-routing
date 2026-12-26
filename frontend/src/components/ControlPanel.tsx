import { AlertTriangle, Check, Navigation, X } from "lucide-react";
import { LocationAutocomplete } from "./LocationAutocomplete";
import { SpotterLogo } from "./SpotterLogo";
import { Badge, Button, EmptyState, RouteCardSkeleton } from "./ui";
import type { AnalyzedRoute, LocationPoint } from "../types";
import { RISK_COLORS } from "../types";

export interface DemoPreset {
  name: string;
  origin: LocationPoint;
  destination: LocationPoint;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    name: "Denver → Chicago",
    origin: { label: "Denver, Colorado, United States", lat: 39.7392, lon: -104.9903 },
    destination: { label: "Chicago, Illinois, United States", lat: 41.8781, lon: -87.6298 },
  },
  {
    name: "Minneapolis → KC",
    origin: { label: "Minneapolis, Minnesota, United States", lat: 44.9778, lon: -93.265 },
    destination: { label: "Kansas City, Missouri, United States", lat: 39.0997, lon: -94.5786 },
  },
  {
    name: "Seattle → Salt Lake",
    origin: { label: "Seattle, Washington, United States", lat: 47.6062, lon: -122.3321 },
    destination: { label: "Salt Lake City, Utah, United States", lat: 40.7608, lon: -111.891 },
  },
];

const LOAD_PRESETS = [
  { label: "Empty (0)", value: 0, title: "Unloaded trailer (0 lb)" },
  { label: "25k lb", value: 25000, title: "25,000 lb — standard base wind rules" },
  { label: "35k lb", value: 35000, title: "35,000 lb — >30k lb wind escalation active" },
  { label: "45k lb", value: 45000, title: "45,000 lb — >40k lb wind escalation active" },
];

const INTERVALS: (10 | 25 | 50)[] = [10, 25, 50];

interface ControlPanelProps {
  origin: LocationPoint | null;
  destination: LocationPoint | null;
  departureLocal: string;
  loadWeightLb: number;
  intervalMiles: 10 | 25 | 50;
  loading: boolean;
  error: string | null;
  routes: AnalyzedRoute[];
  selectedRouteId: string | null;
  onOriginChange: (loc: LocationPoint | null) => void;
  onDestinationChange: (loc: LocationPoint | null) => void;
  onDepartureChange: (val: string) => void;
  onLoadWeightChange: (val: number) => void;
  onIntervalChange: (val: 10 | 25 | 50) => void;
  onAnalyze: () => void;
  onApplyPreset: (preset: DemoPreset) => void;
  onSelectRoute: (routeId: string) => void;
  onCloseMobile?: () => void;
}

function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.round((seconds % 3600) / 60);
  return `${hrs}h ${mins.toString().padStart(2, "0")}m`;
}

export function ControlPanel({
  origin,
  destination,
  departureLocal,
  loadWeightLb,
  intervalMiles,
  loading,
  error,
  routes,
  selectedRouteId,
  onOriginChange,
  onDestinationChange,
  onDepartureChange,
  onLoadWeightChange,
  onIntervalChange,
  onAnalyze,
  onApplyPreset,
  onSelectRoute,
  onCloseMobile,
}: ControlPanelProps) {
  const canAnalyze = Boolean(origin && destination) && !loading;

  return (
    <aside className="drawer-scroll flex h-full w-full min-w-0 max-w-full flex-col overflow-y-auto border-r border-[var(--m3-outline)] bg-[var(--m3-surface-low)] md:w-[376px] md:shrink-0">
      {/* Brand Header */}
      <div
        className="sticky top-0 z-10 flex shrink-0 items-center justify-between bg-[var(--m3-brand-header)] px-4 pb-3.5 text-[var(--m3-brand-on-header)] md:px-5"
        style={{ paddingTop: "max(0.875rem, env(safe-area-inset-top, 0px))" }}
      >
        <SpotterLogo inverted />
        {onCloseMobile && (
          <Button
            variant="ghost"
            iconOnly
            onClick={onCloseMobile}
            className="text-white/80 hover:bg-white/10 hover:text-white md:hidden"
            aria-label="Close panel"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Trip Inputs Section */}
      <div className="min-w-0 space-y-3.5 px-4 pb-5 pt-4 md:px-5">
        <div>
          <p className="mb-1.5 text-xs font-medium text-[var(--m3-on-surface-variant)]">
            Sample routes
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_PRESETS.map((preset) => {
              const isActive =
                origin?.lat === preset.origin.lat &&
                origin?.lon === preset.origin.lon &&
                destination?.lat === preset.destination.lat &&
                destination?.lon === preset.destination.lon;
              return (
                <Button
                  key={preset.name}
                  variant="secondary"
                  active={isActive}
                  size="sm"
                  onClick={() => onApplyPreset(preset)}
                  className="font-medium"
                >
                  {preset.name}
                </Button>
              );
            })}
          </div>
        </div>

        <LocationAutocomplete
          label="Origin"
          placeholder="Search city or address"
          value={origin}
          onChange={onOriginChange}
          dotColor="var(--risk-low)"
        />

        <LocationAutocomplete
          label="Destination"
          placeholder="Search city or address"
          value={destination}
          onChange={onDestinationChange}
          dotColor="var(--m3-spotter-coral)"
        />

        <div className="min-w-0">
          <label className="mb-1 block text-xs font-medium text-[var(--m3-on-surface-variant)]">
            Departure
          </label>
          <input
            type="datetime-local"
            aria-label="Departure date and time"
            value={departureLocal}
            onChange={(e) => onDepartureChange(e.target.value)}
            className="min-h-[42px] w-full min-w-0 max-w-full appearance-none rounded-xl bg-[var(--m3-surface-container)] px-3 text-[13px] text-[var(--m3-on-surface)] ring-1 ring-inset ring-[var(--m3-outline)] outline-none transition-all focus:ring-2 focus:ring-[var(--m3-primary)] [color-scheme:light]"
          />
        </div>

        {/* Load Weight + Clearly Grouped Quick Presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="load-weight-input"
              className="text-xs font-medium text-[var(--m3-on-surface-variant)]"
            >
              Cargo load weight (lb)
            </label>
            <span className="font-mono text-[11px] font-medium text-[var(--m3-on-surface)]">
              {loadWeightLb.toLocaleString()} lb
            </span>
          </div>
          <input
            id="load-weight-input"
            type="number"
            aria-label="Load weight in pounds"
            min={0}
            max={120000}
            step={1000}
            value={loadWeightLb}
            onChange={(e) => onLoadWeightChange(Math.max(0, Number(e.target.value) || 0))}
            className="min-h-[42px] w-full rounded-xl bg-[var(--m3-surface-container)] px-3 font-mono text-[13px] text-[var(--m3-on-surface)] ring-1 ring-inset ring-[var(--m3-outline)] outline-none transition-all focus:ring-2 focus:ring-[var(--m3-primary)]"
          />
          <div className="grid min-w-0 grid-cols-4 gap-1" role="group" aria-label="Quick cargo load presets">
            {LOAD_PRESETS.map((p) => {
              const isSelected = loadWeightLb === p.value;
              return (
                <button
                  key={p.label}
                  type="button"
                  title={p.title}
                  onClick={() => onLoadWeightChange(p.value)}
                  className={`min-h-[32px] min-w-0 rounded-full border px-1 text-[10.5px] font-medium whitespace-nowrap transition-all active:scale-95 ${
                    isSelected
                      ? "border-[var(--m3-primary)] bg-[var(--m3-primary)] text-white shadow-sm"
                      : "border-[var(--m3-outline)] bg-[var(--m3-surface-container)] text-[var(--m3-on-surface-variant)] hover:border-[var(--m3-outline-strong)] hover:bg-white hover:text-[var(--m3-on-surface)]"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          {loadWeightLb > 40000 && (
            <p className="flex items-start gap-1.5 text-[11px] text-[var(--risk-moderate)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Active rule: 35–44 mph → Severe; 45–54 mph → No Travel</span>
            </p>
          )}
          {loadWeightLb > 30000 && loadWeightLb <= 40000 && (
            <p className="flex items-start gap-1.5 text-[11px] text-[var(--risk-moderate)]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Active rule: 45–54 mph wind escalates to No Travel</span>
            </p>
          )}
        </div>

        {/* Full-Width High-Contrast Sampling Interval Toggle */}
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label className="text-xs font-medium text-[var(--m3-on-surface-variant)]">
              Weather sampling interval
            </label>
            <span className="text-[11px] text-[var(--m3-on-surface-variant)]">
              Checkpoints every {intervalMiles} mi
            </span>
          </div>
          <div
            role="group"
            aria-label="Weather sampling interval"
            className="grid min-h-[40px] grid-cols-3 gap-1 rounded-full bg-[var(--m3-track)] p-1 ring-1 ring-inset ring-[var(--m3-outline-strong)]/60"
          >
            {INTERVALS.map((mi) => {
              const active = intervalMiles === mi;
              return (
                <button
                  key={mi}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onIntervalChange(mi)}
                  className={`rounded-full text-xs font-semibold transition-all ${
                    active
                      ? "bg-[var(--m3-primary)] text-white shadow-sm"
                      : "text-[var(--m3-on-surface-variant)] hover:bg-white/80 hover:text-[var(--m3-on-surface)]"
                  }`}
                >
                  {mi} mi
                </button>
              );
            })}
          </div>
        </div>

        <Button
          variant="primary"
          size="md"
          fullWidth
          loading={loading}
          disabled={!canAnalyze}
          onClick={onAnalyze}
        >
          {!loading && <Navigation className="h-4 w-4" />}
          {loading ? "Analyzing routes…" : "Analyze Weather & Routes"}
        </Button>

        {error && (
          <div className="break-words rounded-xl bg-[#fce8e6] px-3.5 py-2.5 text-xs leading-relaxed text-[var(--risk-severe)] ring-1 ring-[#f5c2c0]">
            {error}
          </div>
        )}
      </div>

      {/* Route Options (Skeleton / Empty / Results states) */}
      <div className="flex-1 space-y-2 border-t border-[var(--m3-outline)] px-4 py-4">
        {loading ? (
          <>
            <div className="px-1 pb-1 text-xs font-semibold text-[var(--m3-on-surface-variant)]">
              Fetching 3 routes &amp; weather…
            </div>
            <RouteCardSkeleton count={3} />
          </>
        ) : routes.length === 0 ? (
          <EmptyState
            title="Select a trip corridor"
            description="Choose an origin and destination above, or tap a quick corridor preset to compare weather risk across 3 routes."
          />
        ) : (
          <>
            <div className="flex items-center justify-between px-1 pb-1">
              <h2 className="text-xs font-semibold text-[var(--m3-on-surface-variant)]">
                Route Options ({routes.length})
              </h2>
              <span className="text-[11px] text-[var(--m3-on-surface-variant)]">
                Select to compare
              </span>
            </div>

            {routes.map((route) => {
              const selected = route.id === selectedRouteId;
              const s = route.risk_summary;
              const total = Math.max(route.distance_miles, 1);

              const segments = [
                { key: "low", miles: s.low_miles, color: RISK_COLORS.low },
                { key: "moderate", miles: s.moderate_miles, color: RISK_COLORS.moderate },
                { key: "high", miles: s.high_miles, color: RISK_COLORS.high },
                { key: "severe", miles: s.severe_miles, color: RISK_COLORS.severe },
                { key: "no_travel", miles: s.no_travel_miles, color: RISK_COLORS.no_travel },
              ];

              return (
                <button
                  key={route.id}
                  type="button"
                  onClick={() => onSelectRoute(route.id)}
                  style={{ animationDelay: `${routes.indexOf(route) * 45}ms` }}
                  className={`animate-route-in relative block w-full min-w-0 overflow-hidden rounded-2xl border p-3.5 text-left transition-all duration-150 active:scale-[0.985] ${
                    selected
                      ? "border-[var(--m3-primary)]/45 bg-[var(--m3-primary-container)] shadow-sm"
                      : "border-[var(--m3-outline)] bg-[var(--m3-surface-container)] hover:border-[var(--m3-outline-strong)] hover:shadow-xs"
                  }`}
                >
                  <span
                    className="absolute bottom-0 left-0 top-0 w-1"
                    style={{ backgroundColor: route.color, opacity: selected ? 1 : 0.45 }}
                  />

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: route.color }}
                      />
                      <span className="text-sm font-semibold text-[var(--m3-on-surface)]">
                        {route.name}
                      </span>
                      {route.is_recommended && (
                        <Badge tone="success">
                          <Check className="h-2.5 w-2.5" />
                          Recommended
                        </Badge>
                      )}
                    </div>
                    <Badge tone="custom" color={RISK_COLORS[s.max_risk_key]}>
                      {s.max_risk_label}
                    </Badge>
                  </div>

                  <div className="mt-2 flex items-baseline gap-2.5 text-[13px]">
                    <span className="font-semibold text-[var(--m3-on-surface)]">
                      {formatDuration(route.duration_seconds)}
                    </span>
                    <span className="font-mono text-xs text-[var(--m3-on-surface-variant)]">
                      {route.distance_miles.toFixed(0)} mi
                    </span>
                    <span
                      className="ml-auto font-mono text-[11px] text-[var(--m3-on-surface-variant)]"
                      title="Distance-weighted risk score (0 = Low, 1 = Moderate, 2 = High, 3 = Severe, 4 = No Travel)"
                    >
                      Risk {s.avg_risk_score.toFixed(2)}/4
                    </span>
                  </div>

                  <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--m3-surface)]">
                    {segments.map(
                      (seg) =>
                        seg.miles > 0 && (
                          <div
                            key={seg.key}
                            style={{
                              width: `${(seg.miles / total) * 100}%`,
                              backgroundColor: seg.color,
                            }}
                            title={`${seg.key}: ${seg.miles} mi`}
                          />
                        )
                    )}
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-[var(--m3-on-surface-variant)]">
                    <span className="font-medium text-[var(--risk-low)]">
                      Low {s.low_miles.toFixed(0)} mi
                    </span>
                    {s.no_travel_miles > 0 && (
                      <span className="font-semibold text-[var(--risk-no-travel)]">
                        No travel {s.no_travel_miles} mi
                      </span>
                    )}
                    <span className={s.severe_miles > 0 ? "font-semibold text-[var(--risk-severe)]" : ""}>
                      Sev {s.severe_miles}
                    </span>
                    <span className={s.high_miles > 0 ? "font-semibold text-[var(--risk-high)]" : ""}>
                      High {s.high_miles}
                    </span>
                    <span className={s.moderate_miles > 0 ? "font-medium text-[var(--risk-moderate)]" : ""}>
                      Mod {s.moderate_miles}
                    </span>
                  </div>

                  <p className="mt-1.5 text-[11px] text-[var(--m3-on-surface-variant)]">
                    {route.recommendation_reason}
                  </p>
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Subtle footer legend */}
      <div className="mt-auto border-t border-[var(--m3-outline)] px-5 py-3">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--m3-on-surface-variant)]">
          {(
            [
              ["Low (0)", RISK_COLORS.low],
              ["Mod (1)", RISK_COLORS.moderate],
              ["High (2)", RISK_COLORS.high],
              ["Sev (3)", RISK_COLORS.severe],
              ["No Travel (4)", RISK_COLORS.no_travel],
            ] as const
          ).map(([label, color]) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
              {label}
            </span>
          ))}
        </div>
      </div>
    </aside>
  );
}
