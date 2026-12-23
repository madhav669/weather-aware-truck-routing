import type { AnalyzeResponse, LocationPoint } from "../types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "") || "";

export async function searchLocations(query: string, signal?: AbortSignal): Promise<LocationPoint[]> {
  if (query.trim().length < 2) return [];
  const res = await fetch(`${API_BASE}/api/geocode/?q=${encodeURIComponent(query.trim())}`, {
    signal,
  });
  if (!res.ok) {
    throw new Error(`Geocoding failed (${res.status})`);
  }
  const data = (await res.json()) as { results: LocationPoint[] };
  return data.results ?? [];
}

export interface AnalyzeParams {
  origin: LocationPoint;
  destination: LocationPoint;
  departure_time: string;
  load_weight_lb: number;
  interval_miles: 10 | 25 | 50;
}

export async function analyzeRoutes(params: AnalyzeParams): Promise<AnalyzeResponse> {
  const res = await fetch(`${API_BASE}/api/routes/analyze/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload?.error || `Route analysis failed (${res.status})`);
  }
  return payload as AnalyzeResponse;
}
