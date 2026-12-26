import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type {
  AnalyzedRoute,
  Checkpoint,
  CorridorHeatmap,
  HeatmapMetric,
} from "../types";
import { RISK_COLORS, SPOTTER_MAP_COLORS } from "../types";

// Explicitly point MapLibre 6 to the self-contained worker served from /public
maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs");

interface RouteMapProps {
  routes: AnalyzedRoute[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  heatmap: CorridorHeatmap | null;
  hourOffset: number;
  metric: HeatmapMetric;
  showHeatmap: boolean;
  focusedCheckpoint: Checkpoint | null;
}

const HEATMAP_SOURCE_ID = "corridor-heatmap-src";
const HEATMAP_LAYER_ID = "corridor-heatmap-layer";
const ROUTES_SOURCE_ID = "routes-src";
const ROUTES_CASING_ID = "routes-casing";
const ROUTES_LINE_ID = "routes-line";
const CHECKPOINTS_SOURCE_ID = "checkpoints-src";
const CHECKPOINTS_LAYER_ID = "checkpoints-layer";
const ENDPOINTS_SOURCE_ID = "endpoints-src";
const ENDPOINTS_LAYER_ID = "endpoints-layer";

const OPENFREEMAP_COLOR_STYLE = "https://tiles.openfreemap.org/styles/liberty";

interface PointFeature {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry: { type: "Point"; coordinates: [number, number] };
}

interface PointFeatureCollection {
  type: "FeatureCollection";
  features: PointFeature[];
}

function buildHeatmapGeoJSON(
  heatmap: CorridorHeatmap | null,
  hourOffset: number,
  metric: HeatmapMetric
): PointFeatureCollection {
  if (!heatmap || !heatmap.points.length) {
    return { type: "FeatureCollection", features: [] };
  }

  const features: PointFeature[] = [];
  for (const pt of heatmap.points) {
    const idx = Math.min(hourOffset, pt.risk.length - 1);
    let weight = 0;
    if (metric === "risk") {
      // Gentle atmospheric wash for clear corridor hours, vivid glow for Moderate–No Travel
      weight = pt.risk[idx] === 0 ? 0.22 : Math.min(1, pt.risk[idx] / 3.5 + 0.3);
    } else if (metric === "wind") {
      weight = Math.min(1, Math.max(0.12, pt.wind[idx] / 45));
    } else if (metric === "rain") {
      weight = Math.min(1, pt.rain[idx] / 0.6);
    } else if (metric === "snow") {
      weight = Math.min(1, pt.snow[idx] / 2.0);
    }
    if (weight <= 0.02) continue;
    features.push({
      type: "Feature",
      properties: { weight },
      geometry: { type: "Point", coordinates: [pt.lon, pt.lat] },
    });
  }
  return { type: "FeatureCollection", features };
}

function getHeatmapColorRamp(metric: HeatmapMetric): maplibregl.ExpressionSpecification {
  if (metric === "wind") {
    return [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      0, "rgba(0,0,0,0)",
      0.2, "rgba(56,189,248,0.22)",
      0.45, "rgba(14,165,233,0.42)",
      0.7, "rgba(249,115,22,0.62)",
      0.9, "rgba(239,68,68,0.78)",
      1, "rgba(217,70,239,0.88)",
    ];
  }
  if (metric === "rain") {
    return [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      0, "rgba(0,0,0,0)",
      0.2, "rgba(14,165,233,0.22)",
      0.5, "rgba(59,130,246,0.5)",
      0.8, "rgba(99,102,241,0.72)",
      1, "rgba(217,70,239,0.85)",
    ];
  }
  if (metric === "snow") {
    return [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      0, "rgba(0,0,0,0)",
      0.2, "rgba(186,230,253,0.25)",
      0.5, "rgba(125,211,252,0.52)",
      0.8, "rgba(56,189,248,0.74)",
      1, "rgba(240,249,255,0.92)",
    ];
  }
  // Combined risk ramp
  return [
    "interpolate",
    ["linear"],
    ["heatmap-density"],
    0, "rgba(0,0,0,0)",
    0.18, "rgba(34,197,94,0.16)",
    0.42, "rgba(234,179,8,0.38)",
    0.66, "rgba(249,115,22,0.58)",
    0.85, "rgba(239,68,68,0.74)",
    1, "rgba(217,70,239,0.86)",
  ];
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildPopupHTML(cp: Checkpoint): string {
  const color = RISK_COLORS[cp.risk.key];
  const etaStr = escapeHtml(
    new Date(cp.eta_utc).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })
  );
  const tag = cp.is_origin ? "Origin · " : cp.is_destination ? "Destination · " : "";
  const safeLabel = escapeHtml(cp.risk.label);
  const safeReason = escapeHtml(cp.risk.reason);
  const escalated = cp.risk.load_escalated
    ? `<div style="margin-top:6px;padding:4px 8px;border-radius:6px;background:#fce8e6;border:1px solid #f5c2c0;color:#c5221f;font-size:10px;font-weight:600;">⚠ Load Escalation Applied</div>`
    : "";

  return `
    <div style="min-width:205px;font-size:11px;line-height:1.45;color:#202124;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">
        <strong style="font-size:12px;color:#202124;">${tag}Mile ${cp.mile.toFixed(0)}</strong>
        <span style="padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700;background:${color}1f;color:${color};border:1px solid ${color}44;">${safeLabel}</span>
      </div>
      <div style="color:#5f6368;margin-bottom:6px;">ETA: <span style="color:#202124;font-weight:600;">${etaStr}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;font-family:ui-monospace,monospace;font-size:10.5px;color:#5f6368;">
        <div>Wind: <strong style="color:#202124;">${cp.weather.wind_mph.toFixed(1)} mph</strong></div>
        <div>Gusts: <strong style="color:#202124;">${cp.weather.gusts_mph.toFixed(1)} mph</strong></div>
        <div>Rain: <strong style="color:#202124;">${cp.weather.rain_in_hr.toFixed(2)} in/hr</strong></div>
        <div>Snow: <strong style="color:#202124;">${cp.weather.snow_in_hr.toFixed(2)} in/hr</strong></div>
        <div>Temp: <strong style="color:#202124;">${cp.weather.temp_f.toFixed(0)}°F</strong></div>
        <div>Seg: <strong style="color:#202124;">${cp.segment_miles.toFixed(0)} mi</strong></div>
      </div>
      <div style="margin-top:6px;padding-top:6px;border-top:1px solid #dadce0;color:#1a73e8;font-size:10.5px;font-weight:500;">
        ${safeReason}
      </div>
      ${escalated}
    </div>
  `;
}

export function RouteMap({
  routes,
  selectedRouteId,
  onSelectRoute,
  heatmap,
  hourOffset,
  metric,
  showHeatmap,
  focusedCheckpoint,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const [mapLoaded, setMapLoaded] = useState(false);
  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;

  // Store checkpoints for popup lookup
  const checkpointsByIdRef = useRef<Map<number, Checkpoint>>(new Map());

  // Initialize MapLibre once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_COLOR_STYLE,
      center: [-96.5, 39.8],
      zoom: 4,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    map.on("load", () => {
      // 1. WebGL Corridor Heatmap
      map.addSource(HEATMAP_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: HEATMAP_LAYER_ID,
        type: "heatmap",
        source: HEATMAP_SOURCE_ID,
        paint: {
          "heatmap-weight": ["get", "weight"],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 3, 1.15, 8, 1.9],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 52, 6, 78, 9, 105],
          "heatmap-opacity": 0.48,
          "heatmap-color": getHeatmapColorRamp("risk"),
        },
      });

      // 2. Routes source & layers
      map.addSource(ROUTES_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: ROUTES_CASING_ID,
        type: "line",
        source: ROUTES_SOURCE_ID,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": SPOTTER_MAP_COLORS.casing,
          "line-width": ["case", ["get", "selected"], 9, 5],
          "line-opacity": ["case", ["get", "selected"], 0.85, 0.35],
        },
      });
      map.addLayer({
        id: ROUTES_LINE_ID,
        type: "line",
        source: ROUTES_SOURCE_ID,
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": ["get", "color"],
          "line-width": ["case", ["get", "selected"], 5, 3],
          "line-opacity": ["case", ["get", "selected"], 0.98, 0.48],
        },
      });

      // 3. Checkpoints for selected route
      map.addSource(CHECKPOINTS_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: CHECKPOINTS_LAYER_ID,
        type: "circle",
        source: CHECKPOINTS_SOURCE_ID,
        paint: {
          "circle-radius": ["case", ["get", "important"], 7, 5],
          "circle-color": ["get", "color"],
          "circle-stroke-color": SPOTTER_MAP_COLORS.casing,
          "circle-stroke-width": 1.8,
        },
      });

      // 4. Origin & Destination endpoints
      map.addSource(ENDPOINTS_SOURCE_ID, {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      });
      map.addLayer({
        id: ENDPOINTS_LAYER_ID,
        type: "circle",
        source: ENDPOINTS_SOURCE_ID,
        paint: {
          "circle-radius": 8.5,
          "circle-color": ["get", "color"],
          "circle-stroke-color": SPOTTER_MAP_COLORS.endpointStroke,
          "circle-stroke-width": 2.5,
        },
      });

      // Click route line to switch selected route
      map.on("click", ROUTES_LINE_ID, (e: maplibregl.MapLayerMouseEvent) => {
        const rid = e.features?.[0]?.properties?.id;
        if (typeof rid === "string") {
          onSelectRouteRef.current(rid);
        }
      });
      map.on("mouseenter", ROUTES_LINE_ID, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", ROUTES_LINE_ID, () => {
        map.getCanvas().style.cursor = "";
      });

      // Checkpoint hover/click popup
      const showPopupForFeature = (e: maplibregl.MapLayerMouseEvent) => {
        const idx = e.features?.[0]?.properties?.cpIndex;
        if (typeof idx !== "number") return;
        const cp = checkpointsByIdRef.current.get(idx);
        if (!cp) return;

        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ offset: 12, closeButton: true })
          .setLngLat([cp.lon, cp.lat])
          .setHTML(buildPopupHTML(cp))
          .addTo(map);
      };

      map.on("click", CHECKPOINTS_LAYER_ID, showPopupForFeature);
      map.on("mouseenter", CHECKPOINTS_LAYER_ID, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", CHECKPOINTS_LAYER_ID, () => {
        map.getCanvas().style.cursor = "";
      });

      setMapLoaded(true);
    });

    mapRef.current = map;

    return () => {
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapLoaded(false);
    };
  }, []);

  // Update routes & checkpoints when selection/data changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const routesSrc = map.getSource(ROUTES_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const cpSrc = map.getSource(CHECKPOINTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    const epSrc = map.getSource(ENDPOINTS_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!routesSrc || !cpSrc || !epSrc) return;

    // Put selected route last so it renders on top
    const sortedForPaint = [...routes].sort((a, b) =>
      a.id === selectedRouteId ? 1 : b.id === selectedRouteId ? -1 : 0
    );

    routesSrc.setData({
      type: "FeatureCollection",
      features: sortedForPaint.map((r) => ({
        type: "Feature",
        properties: {
          id: r.id,
          color: r.color,
          selected: r.id === selectedRouteId,
        },
        geometry: r.geometry,
      })),
    });

    const activeRoute = routes.find((r) => r.id === selectedRouteId) ?? routes[0];
    checkpointsByIdRef.current.clear();

    if (activeRoute) {
      for (const cp of activeRoute.checkpoints) {
        checkpointsByIdRef.current.set(cp.index, cp);
      }
      cpSrc.setData({
        type: "FeatureCollection",
        features: activeRoute.checkpoints
          .filter((cp) => !cp.is_origin && !cp.is_destination)
          .map((cp) => ({
            type: "Feature",
            properties: {
              cpIndex: cp.index,
              color: RISK_COLORS[cp.risk.key],
              important: cp.risk.level >= 2,
            },
            geometry: { type: "Point", coordinates: [cp.lon, cp.lat] },
          })),
      });

      const first = activeRoute.checkpoints[0];
      const last = activeRoute.checkpoints[activeRoute.checkpoints.length - 1];
      const endpointFeatures: PointFeature[] = [];
      if (first) {
        endpointFeatures.push({
          type: "Feature",
          properties: { color: SPOTTER_MAP_COLORS.origin },
          geometry: { type: "Point", coordinates: [first.lon, first.lat] },
        });
      }
      if (last) {
        endpointFeatures.push({
          type: "Feature",
          properties: { color: SPOTTER_MAP_COLORS.destination },
          geometry: { type: "Point", coordinates: [last.lon, last.lat] },
        });
      }
      epSrc.setData({
        type: "FeatureCollection",
        features: endpointFeatures,
      });
    } else {
      cpSrc.setData({ type: "FeatureCollection", features: [] });
      epSrc.setData({ type: "FeatureCollection", features: [] });
    }
  }, [routes, selectedRouteId, mapLoaded]);

  // Fit bounds when a new route batch arrives
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded || routes.length === 0) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const r of routes) {
      for (const coord of r.geometry.coordinates) {
        bounds.extend(coord);
      }
    }
    if (!bounds.isEmpty()) {
      map.fitBounds(bounds, { padding: { top: 60, left: 60, right: 60, bottom: 165 }, duration: 700 });
    }
  }, [routes, mapLoaded]);

  // Fast 60fps heatmap update on slider / metric / toggle change
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapLoaded) return;

    const hmSrc = map.getSource(HEATMAP_SOURCE_ID) as maplibregl.GeoJSONSource | undefined;
    if (!hmSrc) return;

    map.setLayoutProperty(HEATMAP_LAYER_ID, "visibility", showHeatmap ? "visible" : "none");
    map.setPaintProperty(HEATMAP_LAYER_ID, "heatmap-color", getHeatmapColorRamp(metric));
    hmSrc.setData(buildHeatmapGeoJSON(heatmap, hourOffset, metric));
  }, [heatmap, hourOffset, metric, showHeatmap, mapLoaded]);

  // Focus checkpoint from table click
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusedCheckpoint) return;

    map.flyTo({ center: [focusedCheckpoint.lon, focusedCheckpoint.lat], zoom: Math.max(map.getZoom(), 7), duration: 550 });
    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({ offset: 12, closeButton: true })
      .setLngLat([focusedCheckpoint.lon, focusedCheckpoint.lat])
      .setHTML(buildPopupHTML(focusedCheckpoint))
      .addTo(map);
  }, [focusedCheckpoint]);

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}
