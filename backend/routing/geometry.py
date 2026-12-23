"""Geodesic math, checkpoint sampling, route deduplication, and corridor grid generation."""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from typing import Any

EARTH_RADIUS_MILES = 3958.7613
METERS_PER_MILE = 1609.344


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Great-circle distance in miles between two (lat, lon) points."""
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lon2 - lon1)

    a = (
        math.sin(dphi / 2.0) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_MILES * c


def sample_checkpoints(
    coordinates_lon_lat: list[list[float]],
    total_distance_miles: float,
    total_duration_seconds: float,
    departure_utc: datetime,
    interval_miles: int,
) -> list[dict[str, Any]]:
    """Sample evenly spaced checkpoints along a GeoJSON LineString ([lon, lat] pairs).

    Uses cumulative polyline distance to interpolate coordinate & ETA for each checkpoint.
    Assigns Voronoi-like `segment_miles` around each checkpoint so that the sum of
    `segment_miles` across all checkpoints equals `total_distance_miles`.
    """
    if not coordinates_lon_lat or len(coordinates_lon_lat) < 2:
        raise ValueError("Route geometry must contain at least 2 coordinates.")
    if interval_miles not in (10, 25, 50):
        raise ValueError("interval_miles must be one of 10, 25, or 50.")

    # Build cumulative Haversine distances along the polyline
    cum_dist = [0.0]
    for i in range(1, len(coordinates_lon_lat)):
        lon1, lat1 = coordinates_lon_lat[i - 1]
        lon2, lat2 = coordinates_lon_lat[i]
        cum_dist.append(cum_dist[-1] + haversine_miles(lat1, lon1, lat2, lon2))

    poly_total = cum_dist[-1]
    if poly_total <= 0:
        poly_total = max(total_distance_miles, 0.01)

    # Scale factor to keep mile markers aligned with authoritative routing distance
    effective_total = max(total_distance_miles, poly_total * 0.95)
    scale = effective_total / poly_total if poly_total > 0 else 1.0

    # Generate target mile markers: 0, interval, 2*interval, ..., effective_total
    targets: list[float] = [0.0]
    curr = float(interval_miles)
    while curr < effective_total - 0.5:
        targets.append(curr)
        curr += float(interval_miles)
    if effective_total > 0.5:
        targets.append(effective_total)

    # Cap extremely long cross-country 10-mile routes gracefully only if needed
    # (keep 10mi precision up to 2500 miles = ~250 pts; batch Open-Meteo handles this smoothly)

    raw_points: list[dict[str, Any]] = []
    seg_idx = 0
    num_coords = len(coordinates_lon_lat)

    for idx, mile in enumerate(targets):
        poly_target = mile / scale if scale > 0 else 0.0
        while seg_idx < num_coords - 2 and cum_dist[seg_idx + 1] < poly_target:
            seg_idx += 1

        d0 = cum_dist[seg_idx]
        d1 = cum_dist[seg_idx + 1] if seg_idx + 1 < num_coords else d0
        if d1 > d0:
            t = max(0.0, min(1.0, (poly_target - d0) / (d1 - d0)))
        else:
            t = 0.0

        lon0, lat0 = coordinates_lon_lat[seg_idx]
        lon1, lat1 = coordinates_lon_lat[min(seg_idx + 1, num_coords - 1)]
        lon = lon0 + (lon1 - lon0) * t
        lat = lat0 + (lat1 - lat0) * t

        frac = min(1.0, max(0.0, mile / effective_total)) if effective_total > 0 else 0.0
        eta_offset_sec = total_duration_seconds * frac
        eta_utc = departure_utc + timedelta(seconds=eta_offset_sec)

        raw_points.append(
            {
                "index": idx,
                "mile": round(mile, 1),
                "lat": round(lat, 5),
                "lon": round(lon, 5),
                "eta_utc": eta_utc,
                "eta_hours_from_departure": round(eta_offset_sec / 3600.0, 2),
                "is_origin": idx == 0,
                "is_destination": idx == len(targets) - 1,
            }
        )

    # Assign midpoint-bounded segment miles summing exactly to effective_total
    n = len(raw_points)
    for i, pt in enumerate(raw_points):
        if n == 1:
            seg_miles = effective_total
        elif i == 0:
            seg_miles = (targets[1] - targets[0]) / 2.0
        elif i == n - 1:
            seg_miles = (targets[-1] - targets[-2]) / 2.0
        else:
            seg_miles = (targets[i + 1] - targets[i - 1]) / 2.0
        pt["segment_miles"] = round(seg_miles, 2)

    return raw_points


def generate_offset_waypoints(
    origin_lat: float,
    origin_lon: float,
    dest_lat: float,
    dest_lon: float,
) -> list[tuple[float, float]]:
    """Generate deterministic perpendicular offset waypoints to force alternate OSRM routes."""
    mid_lat = (origin_lat + dest_lat) / 2.0
    mid_lon = (origin_lon + dest_lon) / 2.0

    cos_lat = max(0.2, math.cos(math.radians(mid_lat)))
    dx = (dest_lon - origin_lon) * cos_lat
    dy = dest_lat - origin_lat
    length = math.hypot(dx, dy)
    if length < 0.05:
        return []

    # Perpendicular unit vector
    px = -dy / length
    py = dx / length

    # Also try slight forward/back shifts so we can always discover 2 distinct alternatives
    candidates: list[tuple[float, float]] = []
    for fraction, along in [(0.14, 0.0), (-0.14, 0.0), (0.24, 0.0), (-0.24, 0.0), (0.18, 0.15), (-0.18, -0.15)]:
        offset = length * fraction
        base_lat = origin_lat + (dest_lat - origin_lat) * (0.5 + along)
        base_lon = origin_lon + (dest_lon - origin_lon) * (0.5 + along)
        wp_lat = max(-85.0, min(85.0, base_lat + py * offset))
        wp_lon = max(-179.0, min(179.0, base_lon + (px * offset) / cos_lat))
        candidates.append((round(wp_lat, 5), round(wp_lon, 5)))
    return candidates


def route_similarity_signature(coordinates_lon_lat: list[list[float]], samples: int = 12) -> list[tuple[float, float]]:
    """Downsample a route polyline into evenly spaced points for similarity comparison."""
    n = len(coordinates_lon_lat)
    if n == 0:
        return []
    step = max(1, n // samples)
    pts = [(coordinates_lon_lat[i][1], coordinates_lon_lat[i][0]) for i in range(0, n, step)]
    if pts[-1] != (coordinates_lon_lat[-1][1], coordinates_lon_lat[-1][0]):
        pts.append((coordinates_lon_lat[-1][1], coordinates_lon_lat[-1][0]))
    return pts


def is_route_duplicate(
    candidate_coords: list[list[float]],
    existing_coords_list: list[list[list[float]]],
    threshold_miles: float = 8.0,
) -> bool:
    """Return True if candidate route closely tracks any existing route."""
    cand_sig = route_similarity_signature(candidate_coords)
    if not cand_sig:
        return True

    for existing in existing_coords_list:
        ex_sig = route_similarity_signature(existing)
        if not ex_sig:
            continue
        # Dynamic threshold based on approximate trip span
        span = haversine_miles(cand_sig[0][0], cand_sig[0][1], cand_sig[-1][0], cand_sig[-1][1])
        dyn_thresh = max(1.5, min(threshold_miles * 3.0, span * 0.04))

        close_count = 0
        for clat, clon in cand_sig:
            min_d = min(haversine_miles(clat, clon, elat, elon) for elat, elon in ex_sig)
            if min_d <= dyn_thresh:
                close_count += 1
        if close_count / len(cand_sig) >= 0.80:
            return True
    return False


def build_corridor_grid(
    all_routes_coords: list[list[list[float]]],
    target_points: int = 72,
) -> list[tuple[float, float]]:
    """Build a compact evenly spaced lat/lon grid covering all 3 routes' bounding box.

    Used to render the smooth 0–48h WebGL weather heatmap without excessive API calls.
    """
    lats: list[float] = []
    lons: list[float] = []
    for coords in all_routes_coords:
        for lon, lat in coords:
            lats.append(lat)
            lons.append(lon)

    if not lats or not lons:
        return []

    min_lat, max_lat = min(lats), max(lats)
    min_lon, max_lon = min(lons), max(lons)

    lat_span = max(0.4, max_lat - min_lat)
    lon_span = max(0.4, max_lon - min_lon)

    # Pad corridor slightly so heatmap glows smoothly past route edges
    pad_lat = max(0.18, lat_span * 0.14)
    pad_lon = max(0.18, lon_span * 0.14)
    min_lat -= pad_lat
    max_lat += pad_lat
    min_lon -= pad_lon
    max_lon += pad_lon

    lat_span = max_lat - min_lat
    lon_span = max_lon - min_lon
    mid_lat = (min_lat + max_lat) / 2.0
    aspect = (lon_span * max(0.2, math.cos(math.radians(mid_lat)))) / max(0.1, lat_span)

    rows = max(4, min(10, round(math.sqrt(target_points / max(0.35, aspect)))))
    cols = max(4, min(14, round(target_points / rows)))

    points: list[tuple[float, float]] = []
    for r in range(rows):
        lat = min_lat + (lat_span * r) / max(1, rows - 1)
        for c in range(cols):
            lon = min_lon + (lon_span * c) / max(1, cols - 1)
            points.append((round(lat, 4), round(lon, 4)))

    return points


def downsample_geojson(coordinates_lon_lat: list[list[float]], max_points: int = 320) -> list[list[float]]:
    """Reduce huge polylines for snappier JSON payloads and WebGL rendering while keeping endpoints."""
    n = len(coordinates_lon_lat)
    if n <= max_points:
        return [[round(lon, 5), round(lat, 5)] for lon, lat in coordinates_lon_lat]
    step = (n - 1) / (max_points - 1)
    result = []
    for i in range(max_points):
        idx = round(i * step)
        lon, lat = coordinates_lon_lat[min(idx, n - 1)]
        result.append([round(lon, 5), round(lat, 5)])
    return result
