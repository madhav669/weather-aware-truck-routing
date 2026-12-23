export type RiskKey = "low" | "moderate" | "high" | "severe" | "no_travel";

export type HeatmapMetric = "risk" | "wind" | "rain" | "snow";

export interface LocationPoint {
  label: string;
  lat: number;
  lon: number;
  city?: string;
  state?: string;
  country?: string;
}

export interface CheckpointWeather {
  wind_mph: number;
  gusts_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
  temp_f: number;
}

export interface CheckpointRisk {
  level: number;
  label: string;
  key: RiskKey;
  wind_risk: number;
  rain_risk: number;
  snow_risk: number;
  load_escalated: boolean;
  primary_hazard: string;
  reason: string;
}

export interface Checkpoint {
  index: number;
  mile: number;
  segment_miles: number;
  lat: number;
  lon: number;
  eta_utc: string;
  eta_hours_from_departure: number;
  is_origin: boolean;
  is_destination: boolean;
  weather: CheckpointWeather;
  risk: CheckpointRisk;
}

export interface RiskSummary {
  low_miles: number;
  moderate_miles: number;
  high_miles: number;
  severe_miles: number;
  no_travel_miles: number;
  avg_risk_score: number;
  max_risk_level: number;
  max_risk_label: string;
  max_risk_key: RiskKey;
  has_no_travel: boolean;
}

export interface AnalyzedRoute {
  id: string;
  name: string;
  color: string;
  source: string;
  distance_miles: number;
  duration_seconds: number;
  duration_hours: number;
  rank: number;
  is_recommended: boolean;
  recommendation_reason: string;
  geometry: {
    type: "LineString";
    coordinates: [number, number][];
  };
  checkpoints: Checkpoint[];
  risk_summary: RiskSummary;
}

export interface HeatmapPoint {
  lat: number;
  lon: number;
  risk: number[];
  wind: number[];
  rain: number[];
  snow: number[];
}

export interface CorridorHeatmap {
  timestamps: string[];
  points: HeatmapPoint[];
}

export interface AnalyzeResponse {
  routes: AnalyzedRoute[];
  corridor_heatmap: CorridorHeatmap;
  meta: {
    origin: LocationPoint;
    destination: LocationPoint;
    departure_utc: string;
    load_weight_lb: number;
    interval_miles: number;
    route_count: number;
    total_weather_points_sampled: number;
    sources: {
      routing: string;
      geocoding: string;
      weather: string;
    };
  };
}

export const RISK_COLORS: Record<RiskKey, string> = {
  low: "#1e8e3e",
  moderate: "#b06000",
  high: "#e8710a",
  severe: "#d93025",
  no_travel: "#c2185b",
};

export const RISK_LABELS: Record<RiskKey, string> = {
  low: "Low",
  moderate: "Moderate",
  high: "High",
  severe: "Severe",
  no_travel: "No Travel",
};

export const RISK_LEVEL_COLORS: Record<number, string> = {
  0: RISK_COLORS.low,
  1: RISK_COLORS.moderate,
  2: RISK_COLORS.high,
  3: RISK_COLORS.severe,
  4: RISK_COLORS.no_travel,
};

export const SPOTTER_MAP_COLORS = {
  casing: "#ffffff",
  endpointStroke: "#ffffff",
  origin: "#1e8e3e",
  destination: "#ee675c",
} as const;
