"""External API clients for geocoding (Photon/Nominatim), routing (OSRM), and weather (Open-Meteo).

All services are free, zero-key, and wrapped with Django caching + sensible timeouts.
"""

from __future__ import annotations

import hashlib
import logging
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any

import requests
from django.core.cache import cache

from routing.geometry import (
    METERS_PER_MILE,
    build_corridor_grid,
    downsample_geojson,
    generate_offset_waypoints,
    is_route_duplicate,
    sample_checkpoints,
)
from routing.risk import (
    classify_checkpoint,
    rank_and_recommend_routes,
    summarize_route_risk,
)

logger = logging.getLogger(__name__)

USER_AGENT = "SpotterWeatherAwareTruckRouting/1.0 (https://github.com/madhav669/weather-aware-truck-routing)"
PHOTON_URL = "https://photon.komoot.io/api/"
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
OSRM_BASE_URL = "https://router.project-osrm.org/route/v1/driving"
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
MET_NO_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"

CM_TO_INCHES = 1.0 / 2.54
MM_TO_INCHES = 1.0 / 25.4
MS_TO_MPH = 2.23693629


def _cache_key(prefix: str, payload: str) -> str:
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()[:24]
    return f"{prefix}:{digest}"


# ---------------------------------------------------------------------------
# Geocoding (Photon primary, Nominatim fallback)
# ---------------------------------------------------------------------------

def geocode_search(query: str, limit: int = 6) -> list[dict[str, Any]]:
    """Search places via Photon (OSM-based, no key) with Nominatim fallback."""
    q = query.strip()
    if len(q) < 2:
        return []

    ck = _cache_key("geo", f"{q.lower()}:{limit}")
    cached = cache.get(ck)
    if cached is not None:
        return cached

    results: list[dict[str, Any]] = []
    try:
        resp = requests.get(
            PHOTON_URL,
            params={"q": q, "limit": limit, "lang": "en"},
            headers={"User-Agent": USER_AGENT},
            timeout=8,
        )
        resp.raise_for_status()
        data = resp.json()
        for feat in data.get("features", []):
            props = feat.get("properties", {})
            geom = feat.get("geometry", {})
            coords = geom.get("coordinates", [])
            if len(coords) < 2:
                continue
            lon, lat = float(coords[0]), float(coords[1])
            parts = [
                props.get("name"),
                props.get("city") if props.get("city") != props.get("name") else None,
                props.get("state"),
                props.get("country"),
            ]
            label = ", ".join(str(p) for p in parts if p)
            if not label:
                continue
            results.append(
                {
                    "label": label,
                    "lat": round(lat, 5),
                    "lon": round(lon, 5),
                    "city": props.get("city") or props.get("name") or "",
                    "state": props.get("state") or "",
                    "country": props.get("country") or "",
                }
            )
    except Exception as exc:
        logger.warning("Photon geocoding failed for %r: %s", q, exc)

    if not results:
        try:
            resp = requests.get(
                NOMINATIM_URL,
                params={"q": q, "format": "json", "limit": limit, "addressdetails": 1},
                headers={"User-Agent": USER_AGENT},
                timeout=8,
            )
            resp.raise_for_status()
            for item in resp.json():
                addr = item.get("address", {})
                results.append(
                    {
                        "label": item.get("display_name", q),
                        "lat": round(float(item["lat"]), 5),
                        "lon": round(float(item["lon"]), 5),
                        "city": addr.get("city") or addr.get("town") or addr.get("village") or "",
                        "state": addr.get("state") or "",
                        "country": addr.get("country") or "",
                    }
                )
        except Exception as exc:
            logger.warning("Nominatim fallback failed for %r: %s", q, exc)

    if results:
        cache.set(ck, results, timeout=3600)
    return results


# ---------------------------------------------------------------------------
# Routing (OSRM + deterministic offset-waypoint alternatives)
# ---------------------------------------------------------------------------

# Shared session for HTTP keep-alive pooling (big speedup on Render)
_HTTP = requests.Session()
_HTTP.headers.update({"User-Agent": USER_AGENT})


def _osrm_request(coords_str: str, alternatives: bool = False) -> list[dict[str, Any]]:
    params = {
        "overview": "simplified",
        "geometries": "geojson",
        "alternatives": "3" if alternatives else "false",
    }
    url = f"{OSRM_BASE_URL}/{coords_str}"
    resp = _HTTP.get(url, params=params, timeout=12)
    resp.raise_for_status()
    data = resp.json()
    if data.get("code") != "Ok":
        return []
    return data.get("routes", [])


def fetch_three_routes(
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
) -> list[dict[str, Any]]:
    """Fetch 3 distinct drivable route options from OSRM."""
    ck = _cache_key("osrm3", f"{origin_lat:.4f},{origin_lon:.4f}->{dest_lat:.4f},{dest_lon:.4f}")
    cached = cache.get(ck)
    if cached is not None:
        return cached

    direct_str = f"{origin_lon},{origin_lat};{dest_lon},{dest_lat}"
    raw_routes: list[dict[str, Any]] = []
    seen_coords: list[list[list[float]]] = []

    try:
        candidates = _osrm_request(direct_str, alternatives=True)
    except Exception as exc:
        logger.warning("OSRM primary routing failed: %s", exc)
        raise RuntimeError("Routing service is temporarily unavailable. Please try again.") from exc

    for idx, r in enumerate(candidates):
        coords = r.get("geometry", {}).get("coordinates", [])
        if len(coords) < 2:
            continue
        if not seen_coords or not is_route_duplicate(coords, seen_coords):
            raw_routes.append(
                {
                    "geometry": coords,
                    "distance_meters": float(r["distance"]),
                    "duration_seconds": float(r["duration"]),
                    "source": "primary" if idx == 0 else "alternative",
                }
            )
            seen_coords.append(coords)
        if len(raw_routes) >= 3:
            break

    # If OSRM returned fewer than 3 distinct routes, probe offset waypoints IN PARALLEL
    if len(raw_routes) < 3:
        candidates_wp = generate_offset_waypoints(origin_lat, origin_lon, dest_lat, dest_lon)

        def _fetch_wp(wp: tuple[float, float]) -> dict[str, Any] | None:
            wp_lat, wp_lon = wp
            via_str = f"{origin_lon},{origin_lat};{wp_lon},{wp_lat};{dest_lon},{dest_lat}"
            try:
                via_routes = _osrm_request(via_str, alternatives=False)
                return via_routes[0] if via_routes else None
            except Exception as exc:
                logger.debug("Offset waypoint route failed (%s, %s): %s", wp_lat, wp_lon, exc)
                return None

        with ThreadPoolExecutor(max_workers=4) as pool:
            via_results = list(pool.map(_fetch_wp, candidates_wp))

        for vr in via_results:
            if len(raw_routes) >= 3:
                break
            if not vr:
                continue
            coords = vr.get("geometry", {}).get("coordinates", [])
            if len(coords) < 2:
                continue
            if not is_route_duplicate(coords, seen_coords):
                raw_routes.append(
                    {
                        "geometry": coords,
                        "distance_meters": float(vr["distance"]),
                        "duration_seconds": float(vr["duration"]),
                        "source": "alternate_corridor",
                    }
                )
                seen_coords.append(coords)

    if not raw_routes:
        raise RuntimeError("No drivable route found between the selected locations.")

    # Cache for 30 minutes
    cache.set(ck, raw_routes, timeout=1800)
    return raw_routes


# ---------------------------------------------------------------------------
# Weather (Open-Meteo batched hourly forecast)
# ---------------------------------------------------------------------------

def _normalize_hourly_series(location_payload: dict[str, Any]) -> dict[str, Any]:
    """Extract hourly weather arrays guaranteed to be in (mph, in/hr, in/hr)."""
    hourly = location_payload.get("hourly", {})
    units = location_payload.get("hourly_units", {})

    times: list[str] = hourly.get("time", [])
    wind_raw = hourly.get("wind_speed_10m", [])
    gusts_raw = hourly.get("wind_gusts_10m", [])
    rain_raw = hourly.get("rain", [])
    snow_raw = hourly.get("snowfall", [])
    temp_raw = hourly.get("temperature_2m", [])

    # Defensive unit conversion checks
    rain_unit = str(units.get("rain", "inch")).lower()
    rain_factor = MM_TO_INCHES if "mm" in rain_unit else (CM_TO_INCHES if "cm" in rain_unit else 1.0)

    snow_unit = str(units.get("snowfall", "inch")).lower()
    snow_factor = CM_TO_INCHES if "cm" in snow_unit else (MM_TO_INCHES if "mm" in snow_unit else 1.0)

    wind_unit = str(units.get("wind_speed_10m", "mph")).lower()
    wind_factor = 0.621371 if "km/h" in wind_unit else 1.0

    def _clean(arr: list[Any], factor: float = 1.0) -> list[float]:
        return [round(float(v) * factor, 3) if v is not None else 0.0 for v in arr]

    return {
        "times": times,
        "wind_mph": _clean(wind_raw, wind_factor),
        "gusts_mph": _clean(gusts_raw, wind_factor),
        "rain_in_hr": _clean(rain_raw, rain_factor),
        "snow_in_hr": _clean(snow_raw, snow_factor),
        "temp_f": [round(float(v), 1) if v is not None else 0.0 for v in temp_raw],
    }


def _friendly_weather_error(exc: Exception) -> str:
    """Convert upstream Open-Meteo failures into clean, user-safe messages (no raw URLs)."""
    if isinstance(exc, requests.HTTPError) and exc.response is not None:
        code = exc.response.status_code
        if code == 429:
            return (
                "Weather provider is temporarily rate-limited. "
                "Please wait 30–60 seconds and try again."
            )
        return f"Weather forecast service returned HTTP {code}. Please try again shortly."
    if isinstance(exc, requests.Timeout):
        return "Weather forecast service timed out. Please try again."
    if isinstance(exc, requests.ConnectionError):
        return "Unable to reach weather forecast service. Please try again."
    return "Weather forecast service is temporarily unavailable. Please try again."


def _fetch_met_no_point(lat: float, lon: float) -> dict[str, Any]:
    """Fetch and normalize hourly weather from MET Norway (zero-key global fallback)."""
    resp = _HTTP.get(
        MET_NO_URL,
        params={"lat": f"{lat:.2f}", "lon": f"{lon:.2f}"},
        timeout=10,
    )
    resp.raise_for_status()
    payload = resp.json()
    timeseries = payload.get("properties", {}).get("timeseries", [])
    if not timeseries:
        raise RuntimeError("MET Norway returned empty timeseries.")

    times: list[str] = []
    wind_mph: list[float] = []
    gusts_mph: list[float] = []
    rain_in_hr: list[float] = []
    snow_in_hr: list[float] = []
    temp_f: list[float] = []

    for entry in timeseries:
        t = entry.get("time", "")
        # Normalize ISO timestamp to match Open-Meteo format ("YYYY-MM-DDTHH:MM")
        times.append(t[:16])
        data = entry.get("data", {})
        inst = data.get("instant", {}).get("details", {})
        w_ms = float(inst.get("wind_speed") or 0.0)
        g_ms = float(inst.get("wind_speed_of_gust") or w_ms * 1.25)
        t_c = float(inst.get("air_temperature") or 10.0)

        next1 = data.get("next_1_hours", {})
        next6 = data.get("next_6_hours", {})
        precip_mm = float(next1.get("details", {}).get("precipitation_amount") or 0.0)
        if precip_mm == 0.0 and not next1:
            precip_mm = float(next6.get("details", {}).get("precipitation_amount") or 0.0) / 6.0
        symbol = str(
            next1.get("summary", {}).get("symbol_code")
            or next6.get("summary", {}).get("symbol_code")
            or ""
        ).lower()

        is_snow = "snow" in symbol or "sleet" in symbol or t_c <= 0.0
        precip_in = precip_mm * MM_TO_INCHES

        wind_mph.append(round(w_ms * MS_TO_MPH, 2))
        gusts_mph.append(round(g_ms * MS_TO_MPH, 2))
        rain_in_hr.append(0.0 if is_snow else round(precip_in, 3))
        # Use conservative 10:1 snow-to-liquid ratio when falling as snow
        snow_in_hr.append(round(precip_in * 10.0, 3) if (is_snow and precip_in > 0) else 0.0)
        temp_f.append(round(t_c * 9.0 / 5.0 + 32.0, 1))

    return {
        "times": times,
        "wind_mph": wind_mph,
        "gusts_mph": gusts_mph,
        "rain_in_hr": rain_in_hr,
        "snow_in_hr": snow_in_hr,
        "temp_f": temp_f,
    }


def _fetch_met_no_chunk(chunk: list[tuple[float, float]]) -> list[dict[str, Any]]:
    """Fetch a chunk of coordinates from MET Norway concurrently with coarser deduplication."""
    # Round to 0.6° (~35 mi) for MET Norway fallback so a 1,000-mi corridor needs ~30 calls instead of ~120
    coarse_buckets = [(round(lat / 0.6) * 0.6, round(lon / 0.6) * 0.6) for lat, lon in chunk]
    unique_coarse = list(dict.fromkeys(coarse_buckets))

    by_coarse: dict[tuple[float, float], dict[str, Any]] = {}
    missing_coarse: list[tuple[float, float]] = []
    for cb in unique_coarse:
        ck = _cache_key("met_c", f"{cb[0]:.2f},{cb[1]:.2f}")
        cached = cache.get(ck)
        if cached is not None:
            by_coarse[cb] = cached
        else:
            missing_coarse.append(cb)

    if missing_coarse:
        with ThreadPoolExecutor(max_workers=16) as pool:
            fetched = list(pool.map(lambda c: _fetch_met_no_point(c[0], c[1]), missing_coarse))
        for cb, ser in zip(missing_coarse, fetched):
            ck = _cache_key("met_c", f"{cb[0]:.2f},{cb[1]:.2f}")
            cache.set(ck, ser, timeout=2700)
            by_coarse[cb] = ser

    return [by_coarse[cb] for cb in coarse_buckets]


def fetch_open_meteo_batch(
    coords_lat_lon: list[tuple[float, float]],
    start_date: str,
    end_date: str,
    batch_size: int = 80,
) -> tuple[list[dict[str, Any]], str]:
    """Fetch hourly weather for many (lat, lon) points efficiently with deduplication & caching.

    Uses Open-Meteo as primary provider and automatically falls back to MET Norway
    (`api.met.no`, zero-key global) when Open-Meteo rate-limits (429) a shared host IP.
    Returns (list_of_series, source_label).
    """
    if not coords_lat_lon:
        return [], "Open-Meteo Hourly Forecast"

    # Map each input coordinate to a deduplicated ~0.25° (~15 mi) weather bucket
    def _bucket(lat: float, lon: float) -> tuple[float, float]:
        return (round(lat * 4.0) / 4.0, round(lon * 4.0) / 4.0)

    buckets: list[tuple[float, float]] = [_bucket(lat, lon) for lat, lon in coords_lat_lon]
    unique_buckets: list[tuple[float, float]] = list(dict.fromkeys(buckets))

    series_by_bucket: dict[tuple[float, float], dict[str, Any]] = {}
    missing_buckets: list[tuple[float, float]] = []

    # Check per-point cache first (45 min TTL)
    for b in unique_buckets:
        ck = _cache_key("om_pt", f"{start_date}:{end_date}:{b[0]:.3f},{b[1]:.3f}")
        cached = cache.get(ck)
        if cached is not None:
            series_by_bucket[b] = cached
        else:
            missing_buckets.append(b)

    used_fallback = False
    # Respect a 10-min circuit breaker cooldown when Open-Meteo rate-limits this host IP
    open_meteo_rate_limited = bool(cache.get("om_429_cooldown"))

    for i in range(0, len(missing_buckets), batch_size):
        chunk = missing_buckets[i : i + batch_size]
        normalized: list[dict[str, Any]] | None = None

        if not open_meteo_rate_limited:
            lat_str = ",".join(f"{lat:.3f}" for lat, _ in chunk)
            lon_str = ",".join(f"{lon:.3f}" for _, lon in chunk)
            params = {
                "latitude": lat_str,
                "longitude": lon_str,
                "hourly": "wind_speed_10m,wind_gusts_10m,rain,snowfall,temperature_2m",
                "wind_speed_unit": "mph",
                "precipitation_unit": "inch",
                "temperature_unit": "fahrenheit",
                "timezone": "UTC",
                "start_date": start_date,
                "end_date": end_date,
            }

            try:
                resp = _HTTP.get(OPEN_METEO_URL, params=params, timeout=10)
                if resp.status_code == 429:
                    logger.warning(
                        "Open-Meteo returned 429 (shared IP rate limit); enabling 10-min cooldown & MET Norway fallback."
                    )
                    cache.set("om_429_cooldown", True, timeout=600)
                    open_meteo_rate_limited = True
                else:
                    resp.raise_for_status()
                    payload = resp.json()
                    items = payload if isinstance(payload, list) else [payload]
                    if len(items) == len(chunk):
                        cand = [_normalize_hourly_series(item) for item in items]
                        if all(s["times"] and s["wind_mph"] for s in cand):
                            normalized = cand
            except Exception as exc:
                logger.warning("Open-Meteo batch failed (%s); switching to MET Norway fallback.", exc)
                cache.set("om_429_cooldown", True, timeout=300)
                open_meteo_rate_limited = True

        # Automatic zero-key fallback: MET Norway (api.met.no)
        if normalized is None:
            try:
                normalized = _fetch_met_no_chunk(chunk)
                used_fallback = True
            except Exception as fallback_exc:
                logger.warning("MET Norway fallback failed: %s", fallback_exc)
                raise RuntimeError(_friendly_weather_error(fallback_exc)) from fallback_exc

        for b, ser in zip(chunk, normalized):
            ck = _cache_key("om_pt", f"{start_date}:{end_date}:{b[0]:.3f},{b[1]:.3f}")
            cache.set(ck, ser, timeout=2700)  # 45 min TTL
            series_by_bucket[b] = ser

    source_label = (
        "MET Norway Locationforecast (fallback)"
        if used_fallback
        else "Open-Meteo Hourly Forecast"
    )
    return [series_by_bucket[b] for b in buckets], source_label


def _sample_series_at_time(series: dict[str, Any], target_utc: datetime) -> dict[str, float]:
    """Pick the nearest hourly forecast slot (UTC) for a target timestamp."""
    times = series["times"]
    if not times or not series["wind_mph"]:
        raise RuntimeError("Missing hourly weather forecast series for checkpoint ETA.")

    # Open-Meteo timestamps are ISO strings like "2026-12-23T14:00" in UTC
    best_idx = 0
    best_diff = float("inf")
    for idx, ts in enumerate(times):
        try:
            dt = datetime.fromisoformat(ts).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        diff = abs((dt - target_utc).total_seconds())
        if diff < best_diff:
            best_diff = diff
            best_idx = idx
        elif diff > best_diff:
            break

    return {
        "wind_mph": series["wind_mph"][best_idx] if best_idx < len(series["wind_mph"]) else 0.0,
        "gusts_mph": series["gusts_mph"][best_idx] if best_idx < len(series["gusts_mph"]) else 0.0,
        "rain_in_hr": series["rain_in_hr"][best_idx] if best_idx < len(series["rain_in_hr"]) else 0.0,
        "snow_in_hr": series["snow_in_hr"][best_idx] if best_idx < len(series["snow_in_hr"]) else 0.0,
        "temp_f": series["temp_f"][best_idx] if best_idx < len(series["temp_f"]) else 50.0,
    }


def _extract_48h_window(series: dict[str, Any], start_utc: datetime) -> tuple[list[str], int]:
    """Find the starting index for the 49-hour window (0..48h from departure)."""
    times = series["times"]
    start_idx = 0
    best_diff = float("inf")
    for idx, ts in enumerate(times):
        try:
            dt = datetime.fromisoformat(ts).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        diff = abs((dt - start_utc).total_seconds())
        if diff < best_diff:
            best_diff = diff
            start_idx = idx
        elif diff > best_diff:
            break

    window_times = [times[min(start_idx + h, len(times) - 1)] for h in range(49)] if times else []
    return window_times, start_idx


# ---------------------------------------------------------------------------
# Full Route Analysis Orchestrator
# ---------------------------------------------------------------------------

ROUTE_COLORS = ["#1a73e8", "#7c3aed", "#00897b"]
ROUTE_NAMES = ["Route A", "Route B", "Route C"]


def analyze_routes(
    origin: dict[str, Any],
    destination: dict[str, Any],
    departure_utc: datetime,
    load_weight_lb: float,
    interval_miles: int,
) -> dict[str, Any]:
    """Fetch 3 routes, sample ETA-aligned weather, classify risk, rank, and build 0–48h heatmap."""
    dep_utc = departure_utc.astimezone(timezone.utc)

    raw_routes = fetch_three_routes(
        float(origin["lat"]),
        float(origin["lon"]),
        float(destination["lat"]),
        float(destination["lon"]),
    )

    # Sample checkpoints for each route
    all_checkpoints: list[list[dict[str, Any]]] = []
    max_eta = dep_utc + timedelta(hours=49)
    for r in raw_routes:
        total_miles = r["distance_meters"] / METERS_PER_MILE
        cps = sample_checkpoints(
            r["geometry"],
            total_miles,
            r["duration_seconds"],
            dep_utc,
            interval_miles,
        )
        all_checkpoints.append(cps)
        if cps and cps[-1]["eta_utc"] > max_eta:
            max_eta = cps[-1]["eta_utc"]

    # Determine Open-Meteo date range covering departure..max(ETA, dep+48h)
    # Clamp gracefully to Open-Meteo's ~15-day forecast horizon
    now_utc = datetime.now(timezone.utc)
    max_allowed = now_utc + timedelta(days=14)
    clamped_start = min(max(dep_utc, now_utc - timedelta(days=1)), max_allowed)
    clamped_end = min(max(max_eta + timedelta(hours=2), clamped_start + timedelta(hours=50)), max_allowed + timedelta(days=1))
    start_date = clamped_start.strftime("%Y-%m-%d")
    end_date = clamped_end.strftime("%Y-%m-%d")

    # Build corridor heatmap grid points (compact for fast rendering & fewer API calls)
    grid_points = build_corridor_grid([r["geometry"] for r in raw_routes], target_points=48)

    # Single batched weather fetch across all checkpoints + corridor grid!
    coord_list: list[tuple[float, float]] = []
    route_slices: list[tuple[int, int]] = []
    for cps in all_checkpoints:
        start_i = len(coord_list)
        for cp in cps:
            coord_list.append((cp["lat"], cp["lon"]))
        route_slices.append((start_i, len(coord_list)))

    grid_start_i = len(coord_list)
    coord_list.extend(grid_points)

    weather_series_list, weather_source = fetch_open_meteo_batch(coord_list, start_date, end_date)

    # Assemble analyzed routes
    analyzed_routes: list[dict[str, Any]] = []
    for r_idx, raw in enumerate(raw_routes):
        total_miles = raw["distance_meters"] / METERS_PER_MILE
        duration_sec = raw["duration_seconds"]
        s_start, s_end = route_slices[r_idx]
        cps = all_checkpoints[r_idx]
        r_series = weather_series_list[s_start:s_end]

        formatted_cps: list[dict[str, Any]] = []
        for cp, series in zip(cps, r_series):
            wx = _sample_series_at_time(series, cp["eta_utc"])
            risk = classify_checkpoint(
                wind_mph=wx["wind_mph"],
                rain_in_hr=wx["rain_in_hr"],
                snow_in_hr=wx["snow_in_hr"],
                load_weight_lb=load_weight_lb,
            )
            formatted_cps.append(
                {
                    "index": cp["index"],
                    "mile": cp["mile"],
                    "segment_miles": cp["segment_miles"],
                    "lat": cp["lat"],
                    "lon": cp["lon"],
                    "eta_utc": cp["eta_utc"].isoformat(),
                    "eta_hours_from_departure": cp["eta_hours_from_departure"],
                    "is_origin": cp["is_origin"],
                    "is_destination": cp["is_destination"],
                    "weather": {
                        "wind_mph": round(wx["wind_mph"], 1),
                        "gusts_mph": round(wx["gusts_mph"], 1),
                        "rain_in_hr": round(wx["rain_in_hr"], 2),
                        "snow_in_hr": round(wx["snow_in_hr"], 2),
                        "temp_f": round(wx["temp_f"], 0),
                    },
                    "risk": risk.to_dict(),
                }
            )

        risk_summary = summarize_route_risk(formatted_cps, total_miles)
        analyzed_routes.append(
            {
                "id": f"route-{r_idx + 1}",
                "name": ROUTE_NAMES[r_idx] if r_idx < len(ROUTE_NAMES) else f"Route {r_idx + 1}",
                "color": ROUTE_COLORS[r_idx % len(ROUTE_COLORS)],
                "source": raw["source"],
                "distance_miles": round(total_miles, 1),
                "duration_seconds": round(duration_sec),
                "duration_hours": round(duration_sec / 3600.0, 2),
                "geometry": {
                    "type": "LineString",
                    "coordinates": downsample_geojson(raw["geometry"], max_points=320),
                },
                "checkpoints": formatted_cps,
                "risk_summary": risk_summary,
            }
        )

    ranked_routes = rank_and_recommend_routes(analyzed_routes)
    # Assign clean labels A/B/C in ranked order so Recommended is Route A or clearly highlighted
    for idx, route in enumerate(ranked_routes):
        route["name"] = ROUTE_NAMES[idx] if idx < len(ROUTE_NAMES) else f"Route {idx + 1}"

    # Build compact 0–48h corridor heatmap payload
    grid_series = weather_series_list[grid_start_i:]
    heatmap_timestamps: list[str] = []
    heatmap_points: list[dict[str, Any]] = []

    if grid_series:
        window_times, start_h = _extract_48h_window(grid_series[0], dep_utc)
        heatmap_timestamps = [t + "Z" if not t.endswith("Z") else t for t in window_times]

        for (lat, lon), series in zip(grid_points, grid_series):
            n_t = len(series["wind_mph"])
            if n_t == 0:
                continue
            risk_arr: list[int] = []
            wind_arr: list[float] = []
            rain_arr: list[float] = []
            snow_arr: list[float] = []
            for h in range(49):
                idx = min(start_h + h, n_t - 1)
                w = series["wind_mph"][idx]
                r = series["rain_in_hr"][idx]
                s = series["snow_in_hr"][idx]
                c = classify_checkpoint(w, r, s, load_weight_lb)
                risk_arr.append(c.level)
                wind_arr.append(round(w, 1))
                rain_arr.append(round(r, 2))
                snow_arr.append(round(s, 2))
            heatmap_points.append(
                {
                    "lat": lat,
                    "lon": lon,
                    "risk": risk_arr,
                    "wind": wind_arr,
                    "rain": rain_arr,
                    "snow": snow_arr,
                }
            )

    return {
        "routes": ranked_routes,
        "corridor_heatmap": {
            "timestamps": heatmap_timestamps,
            "points": heatmap_points,
        },
        "meta": {
            "origin": origin,
            "destination": destination,
            "departure_utc": dep_utc.isoformat(),
            "load_weight_lb": load_weight_lb,
            "interval_miles": interval_miles,
            "route_count": len(ranked_routes),
            "total_weather_points_sampled": len(coord_list),
            "sources": {
                "routing": "OSRM (OpenStreetMap)",
                "geocoding": "Photon / Nominatim (OpenStreetMap)",
                "weather": weather_source,
            },
        },
    }
