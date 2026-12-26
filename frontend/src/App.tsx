import { useCallback, useEffect, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { analyzeRoutes } from "./api/client";
import { CheckpointTable } from "./components/CheckpointTable";
import { ControlPanel, DEMO_PRESETS, type DemoPreset } from "./components/ControlPanel";
import { ForecastSlider } from "./components/ForecastSlider";
import { RouteMap } from "./components/RouteMap";
import { SpotterLogo } from "./components/SpotterLogo";
import type {
  AnalyzeResponse,
  Checkpoint,
  HeatmapMetric,
  LocationPoint,
} from "./types";

function getDefaultLocalDateTime(): string {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => n.toString().padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:00`;
}

export default function App() {
  const [origin, setOrigin] = useState<LocationPoint | null>(DEMO_PRESETS[0].origin);
  const [destination, setDestination] = useState<LocationPoint | null>(DEMO_PRESETS[0].destination);
  const [departureLocal, setDepartureLocal] = useState<string>(getDefaultLocalDateTime);
  const [loadWeightLb, setLoadWeightLb] = useState<number>(35000);
  const [intervalMiles, setIntervalMiles] = useState<10 | 25 | 50>(25);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalyzeResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const [hourOffset, setHourOffset] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [metric, setMetric] = useState<HeatmapMetric>("risk");
  const [showHeatmap, setShowHeatmap] = useState(true);

  const [tableExpanded, setTableExpanded] = useState(false);
  const [focusedCheckpoint, setFocusedCheckpoint] = useState<Checkpoint | null>(null);
  const [mobilePanelOpen, setMobilePanelOpen] = useState(false);

  const runAnalysis = useCallback(
    async (
      o: LocationPoint | null = origin,
      d: LocationPoint | null = destination,
      dep: string = departureLocal,
      weight: number = loadWeightLb,
      interval: 10 | 25 | 50 = intervalMiles
    ) => {
      if (!o || !d) return;
      setLoading(true);
      setError(null);
      setIsPlaying(false);
      setFocusedCheckpoint(null);

      try {
        const isoDep = dep ? new Date(dep).toISOString() : new Date().toISOString();
        const res = await analyzeRoutes({
          origin: o,
          destination: d,
          departure_time: isoDep,
          load_weight_lb: weight,
          interval_miles: interval,
        });
        setAnalysis(res);
        setSelectedRouteId(res.routes[0]?.id ?? null);
        setHourOffset(0);
        setMobilePanelOpen(false);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to analyze routes.");
      } finally {
        setLoading(false);
      }
    },
    [origin, destination, departureLocal, loadWeightLb, intervalMiles]
  );

  useEffect(() => {
    void runAnalysis(
      DEMO_PRESETS[0].origin,
      DEMO_PRESETS[0].destination,
      departureLocal,
      loadWeightLb,
      intervalMiles
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isPlaying || !analysis?.corridor_heatmap.timestamps.length) return;
    const maxHour = analysis.corridor_heatmap.timestamps.length - 1;
    const timer = window.setInterval(() => {
      setHourOffset((prev) => (prev >= maxHour ? 0 : prev + 1));
    }, 320);
    return () => window.clearInterval(timer);
  }, [isPlaying, analysis]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!mobilePanelOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobilePanelOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobilePanelOpen]);

  const handleApplyPreset = (preset: DemoPreset) => {
    setOrigin(preset.origin);
    setDestination(preset.destination);
    void runAnalysis(preset.origin, preset.destination, departureLocal, loadWeightLb, intervalMiles);
  };

  const routes = analysis?.routes ?? [];
  const selectedRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0] ?? null;

  return (
    <div className="fixed inset-0 flex overflow-hidden bg-[var(--m3-surface)]">
      {/* Desktop persistent sidebar */}
      <div className="hidden h-full md:block">
        <ControlPanel
          origin={origin}
          destination={destination}
          departureLocal={departureLocal}
          loadWeightLb={loadWeightLb}
          intervalMiles={intervalMiles}
          loading={loading}
          error={error}
          routes={routes}
          selectedRouteId={selectedRouteId}
          onOriginChange={setOrigin}
          onDestinationChange={setDestination}
          onDepartureChange={setDepartureLocal}
          onLoadWeightChange={setLoadWeightLb}
          onIntervalChange={setIntervalMiles}
          onAnalyze={() => void runAnalysis()}
          onApplyPreset={handleApplyPreset}
          onSelectRoute={setSelectedRouteId}
        />
      </div>

      {/* Mobile slide-over drawer (always mounted for silky GPU slide animation) */}
      <div
        aria-hidden={!mobilePanelOpen}
        className={`fixed inset-0 z-50 md:hidden ${
          mobilePanelOpen ? "pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <button
          type="button"
          tabIndex={mobilePanelOpen ? 0 : -1}
          aria-label="Close route drawer"
          onClick={() => setMobilePanelOpen(false)}
          className={`absolute inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-250 ${
            mobilePanelOpen ? "opacity-100" : "opacity-0"
          }`}
        />
        <div
          className={`absolute bottom-0 left-0 top-0 h-full w-[min(92vw,372px)] max-w-full shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
            mobilePanelOpen ? "translate-x-0" : "-translate-x-full"
          }`}
        >
          <ControlPanel
            origin={origin}
            destination={destination}
            departureLocal={departureLocal}
            loadWeightLb={loadWeightLb}
            intervalMiles={intervalMiles}
            loading={loading}
            error={error}
            routes={routes}
            selectedRouteId={selectedRouteId}
            onOriginChange={setOrigin}
            onDestinationChange={setDestination}
            onDepartureChange={setDepartureLocal}
            onLoadWeightChange={setLoadWeightLb}
            onIntervalChange={setIntervalMiles}
            onAnalyze={() => void runAnalysis()}
            onApplyPreset={handleApplyPreset}
            onSelectRoute={(id) => {
              setSelectedRouteId(id);
              setMobilePanelOpen(false);
            }}
            onCloseMobile={() => setMobilePanelOpen(false)}
          />
        </div>
      </div>

      {/* Map Workspace */}
      <main className="relative h-full min-w-0 flex-1 overflow-hidden">
        {/* Compact mobile top bar */}
        <header
          className="absolute left-3 right-3 z-20 flex items-center justify-between rounded-2xl bg-[var(--m3-brand-header)] px-3.5 py-2.5 text-white shadow-xl md:hidden"
          style={{ top: "max(0.75rem, env(safe-area-inset-top, 0px))" }}
        >
          <SpotterLogo inverted />
          <button
            type="button"
            onClick={() => setMobilePanelOpen(true)}
            className="flex min-h-[36px] items-center gap-1.5 rounded-full bg-white/15 px-3.5 text-xs font-semibold text-white transition-all hover:bg-white/25 active:scale-95"
            aria-label="Open routes and filters"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Routes
          </button>
        </header>

        <RouteMap
          routes={routes}
          selectedRouteId={selectedRouteId}
          onSelectRoute={setSelectedRouteId}
          heatmap={analysis?.corridor_heatmap ?? null}
          hourOffset={hourOffset}
          metric={metric}
          showHeatmap={showHeatmap}
          focusedCheckpoint={focusedCheckpoint}
        />

        {/* Bottom floating controls */}
        {analysis && (
          <div
            className="pointer-events-none absolute left-3 right-3 z-10 mx-auto flex max-w-4xl flex-col gap-2 md:left-4 md:right-4"
            style={{ bottom: "max(1.75rem, env(safe-area-inset-bottom, 0px))" }}
          >
            {selectedRoute && (
              <CheckpointTable
                route={selectedRoute}
                expanded={tableExpanded}
                onToggleExpand={() => setTableExpanded((prev) => !prev)}
                onSelectCheckpoint={(cp) => setFocusedCheckpoint(cp)}
              />
            )}

            {analysis.corridor_heatmap.timestamps.length > 0 && (
              <ForecastSlider
                timestamps={analysis.corridor_heatmap.timestamps}
                hourOffset={hourOffset}
                onHourChange={(h) => {
                  setIsPlaying(false);
                  setHourOffset(h);
                }}
                isPlaying={isPlaying}
                onTogglePlay={() => setIsPlaying((prev) => !prev)}
                metric={metric}
                onMetricChange={setMetric}
                showHeatmap={showHeatmap}
                onToggleHeatmap={() => setShowHeatmap((prev) => !prev)}
              />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
