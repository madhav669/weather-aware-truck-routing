"""Pure, deterministic weather risk classification, load escalation, and route ranking logic.

Implements the exact Spotter assessment rules:

Base thresholds:
- Wind (mph):  Low <25, Moderate 25–34, High 35–44, Severe 45–54, No Travel >=55
- Rain (in/hr): Low <0.10, Moderate 0.10–0.25, High 0.25–0.50, Severe 0.50–1.00, No Travel >1.00
- Snow (in/hr): Low <0.5, Moderate 0.5–1.0, High 1.0–2.0, Severe 2.0–3.0, No Travel >3.0

Load rules (wind escalation):
- >=55 mph -> No Travel for any load
- 45–54 mph + >30,000 lb -> No Travel
- 35–44 mph + >40,000 lb -> Severe

Route recommendation priority:
1. Fewest No Travel miles (safety gate so an impassable route never beats a passable one)
2. Fewest Severe miles
3. Fewest High miles
4. Lowest average risk
5. Shortest travel time
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Iterable

RISK_LOW = 0
RISK_MODERATE = 1
RISK_HIGH = 2
RISK_SEVERE = 3
RISK_NO_TRAVEL = 4

RISK_LABELS: dict[int, str] = {
    RISK_LOW: "Low",
    RISK_MODERATE: "Moderate",
    RISK_HIGH: "High",
    RISK_SEVERE: "Severe",
    RISK_NO_TRAVEL: "No Travel",
}

RISK_KEYS: dict[int, str] = {
    RISK_LOW: "low",
    RISK_MODERATE: "moderate",
    RISK_HIGH: "high",
    RISK_SEVERE: "severe",
    RISK_NO_TRAVEL: "no_travel",
}


def classify_wind(wind_mph: float) -> int:
    """Classify wind speed (mph) before load-weight escalation."""
    w = max(0.0, float(wind_mph))
    if w >= 55.0:
        return RISK_NO_TRAVEL
    if w >= 45.0:
        return RISK_SEVERE
    if w >= 35.0:
        return RISK_HIGH
    if w >= 25.0:
        return RISK_MODERATE
    return RISK_LOW


def classify_rain(rain_in_hr: float) -> int:
    """Classify rain rate (in/hr)."""
    r = max(0.0, float(rain_in_hr))
    if r > 1.00:
        return RISK_NO_TRAVEL
    if r >= 0.50:
        return RISK_SEVERE
    if r >= 0.25:
        return RISK_HIGH
    if r >= 0.10:
        return RISK_MODERATE
    return RISK_LOW


def classify_snow(snow_in_hr: float) -> int:
    """Classify snowfall rate (in/hr)."""
    s = max(0.0, float(snow_in_hr))
    if s > 3.0:
        return RISK_NO_TRAVEL
    if s >= 2.0:
        return RISK_SEVERE
    if s >= 1.0:
        return RISK_HIGH
    if s >= 0.5:
        return RISK_MODERATE
    return RISK_LOW


def apply_load_escalation(wind_mph: float, load_weight_lb: float, base_wind_risk: int) -> tuple[int, str | None]:
    """Apply load-weight escalation rules based on wind speed and gross load weight.

    Returns (escalated_risk_level, escalation_note_or_none).
    """
    w = max(0.0, float(wind_mph))
    load = max(0.0, float(load_weight_lb))

    if w >= 55.0:
        return RISK_NO_TRAVEL, f"Wind {w:.1f} mph ≥ 55 mph → No Travel (any load)"

    if 45.0 <= w < 55.0 and load > 30_000.0:
        return (
            RISK_NO_TRAVEL,
            f"Wind {w:.1f} mph + load {load:,.0f} lb (>30,000 lb) → No Travel",
        )

    if 35.0 <= w < 45.0 and load > 40_000.0:
        return (
            RISK_SEVERE,
            f"Wind {w:.1f} mph + load {load:,.0f} lb (>40,000 lb) → Severe",
        )

    return base_wind_risk, None


@dataclass(frozen=True)
class CheckpointRisk:
    level: int
    label: str
    key: str
    wind_risk: int
    rain_risk: int
    snow_risk: int
    load_escalated: bool
    primary_hazard: str
    reason: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "level": self.level,
            "label": self.label,
            "key": self.key,
            "wind_risk": self.wind_risk,
            "rain_risk": self.rain_risk,
            "snow_risk": self.snow_risk,
            "load_escalated": self.load_escalated,
            "primary_hazard": self.primary_hazard,
            "reason": self.reason,
        }


def classify_checkpoint(
    wind_mph: float,
    rain_in_hr: float,
    snow_in_hr: float,
    load_weight_lb: float,
) -> CheckpointRisk:
    """Classify combined weather + load risk for a single checkpoint."""
    w = max(0.0, float(wind_mph))
    r = max(0.0, float(rain_in_hr))
    s = max(0.0, float(snow_in_hr))

    base_wind_risk = classify_wind(w)
    wind_risk, load_note = apply_load_escalation(w, load_weight_lb, base_wind_risk)
    rain_risk = classify_rain(r)
    snow_risk = classify_snow(s)

    load_escalated = wind_risk > base_wind_risk
    level = max(wind_risk, rain_risk, snow_risk)

    reasons: list[str] = []
    hazards: list[tuple[int, str]] = []

    if wind_risk == level and level > RISK_LOW:
        if load_note:
            reasons.append(load_note)
        else:
            reasons.append(f"Wind {w:.1f} mph ({RISK_LABELS[wind_risk]})")
        hazards.append((wind_risk, "wind"))

    if rain_risk == level and level > RISK_LOW:
        reasons.append(f"Rain {r:.2f} in/hr ({RISK_LABELS[rain_risk]})")
        hazards.append((rain_risk, "rain"))

    if snow_risk == level and level > RISK_LOW:
        reasons.append(f"Snow {s:.2f} in/hr ({RISK_LABELS[snow_risk]})")
        hazards.append((snow_risk, "snow"))

    if level == RISK_LOW:
        primary_hazard = "none"
        reason = "Clear / within safe limits"
    else:
        primary_hazard = hazards[0][1] if hazards else "weather"
        reason = " • ".join(reasons)

    return CheckpointRisk(
        level=level,
        label=RISK_LABELS[level],
        key=RISK_KEYS[level],
        wind_risk=wind_risk,
        rain_risk=rain_risk,
        snow_risk=snow_risk,
        load_escalated=load_escalated,
        primary_hazard=primary_hazard,
        reason=reason,
    )


def summarize_route_risk(checkpoints: Iterable[dict[str, Any]], total_miles: float) -> dict[str, Any]:
    """Aggregate segment-weighted risk miles and average risk score for a route."""
    miles_by_key = {
        "low": 0.0,
        "moderate": 0.0,
        "high": 0.0,
        "severe": 0.0,
        "no_travel": 0.0,
    }
    weighted_sum = 0.0
    total_segment_miles = 0.0
    max_risk_level = RISK_LOW

    for cp in checkpoints:
        seg_mi = float(cp.get("segment_miles", 0.0))
        risk_info = cp["risk"]
        lvl = int(risk_info["level"])
        key = risk_info["key"]

        miles_by_key[key] = miles_by_key.get(key, 0.0) + seg_mi
        weighted_sum += lvl * seg_mi
        total_segment_miles += seg_mi
        if lvl > max_risk_level:
            max_risk_level = lvl

    denom = total_segment_miles if total_segment_miles > 0 else max(total_miles, 1.0)
    avg_risk = weighted_sum / denom

    return {
        "low_miles": round(miles_by_key["low"], 1),
        "moderate_miles": round(miles_by_key["moderate"], 1),
        "high_miles": round(miles_by_key["high"], 1),
        "severe_miles": round(miles_by_key["severe"], 1),
        "no_travel_miles": round(miles_by_key["no_travel"], 1),
        "avg_risk_score": round(avg_risk, 3),
        "max_risk_level": max_risk_level,
        "max_risk_label": RISK_LABELS[max_risk_level],
        "max_risk_key": RISK_KEYS[max_risk_level],
        "has_no_travel": miles_by_key["no_travel"] > 0,
    }


def route_ranking_key(route: dict[str, Any]) -> tuple[float, float, float, float, float]:
    """Deterministic tie-breaker tuple for selecting the best route (lowest wins)."""
    summary = route["risk_summary"]
    return (
        round(float(summary["no_travel_miles"]), 2),
        round(float(summary["severe_miles"]), 2),
        round(float(summary["high_miles"]), 2),
        round(float(summary["avg_risk_score"]), 4),
        float(route["duration_seconds"]),
    )


def rank_and_recommend_routes(routes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Rank routes in place and attach `rank`, `is_recommended`, and `recommendation_reason`."""
    if not routes:
        return routes

    ordered = sorted(routes, key=route_ranking_key)
    best = ordered[0]
    runner_up = ordered[1] if len(ordered) > 1 else None

    for idx, route in enumerate(ordered, start=1):
        route["rank"] = idx
        route["is_recommended"] = idx == 1
        if idx == 1:
            route["recommendation_reason"] = _build_recommendation_reason(best, runner_up)
        else:
            route["recommendation_reason"] = _build_comparison_note(route, best)

    return ordered


def _build_recommendation_reason(best: dict[str, Any], runner_up: dict[str, Any] | None) -> str:
    bs = best["risk_summary"]
    if runner_up is None:
        return "Only available route."

    rs = runner_up["risk_summary"]
    if bs["no_travel_miles"] > 0:
        return "Least unsafe option — all routes include No Travel conditions. Consider delaying departure."

    if rs["no_travel_miles"] > bs["no_travel_miles"]:
        return (
            f"Avoids No Travel weather ({rs['no_travel_miles']:.0f} mi on next route)"
        )
    if rs["severe_miles"] > bs["severe_miles"]:
        return (
            f"Fewest Severe miles ({bs['severe_miles']:.0f} vs {rs['severe_miles']:.0f} mi)"
        )
    if rs["high_miles"] > bs["high_miles"]:
        return (
            f"Fewest High risk miles ({bs['high_miles']:.0f} vs {rs['high_miles']:.0f} mi)"
        )
    if rs["avg_risk_score"] > bs["avg_risk_score"]:
        fmt = ".3f" if (rs["avg_risk_score"] - bs["avg_risk_score"]) < 0.01 else ".2f"
        return (
            f"Lowest average risk ({bs['avg_risk_score']:{fmt}} vs {rs['avg_risk_score']:{fmt}})"
        )
    if bs["max_risk_level"] == 0 and rs["max_risk_level"] == 0:
        return "All checkpoints clear (Low risk) — fastest route"
    return "Fastest travel time with tied weather risk"


def _build_comparison_note(route: dict[str, Any], best: dict[str, Any]) -> str:
    s = route["risk_summary"]
    bs = best["risk_summary"]
    if s["no_travel_miles"] > 0:
        return f"Contains {s['no_travel_miles']:.0f} No Travel mi"
    if s["severe_miles"] > bs["severe_miles"]:
        diff = s["severe_miles"] - bs["severe_miles"]
        return f"+{diff:.0f} Severe mi vs recommended"
    if s["high_miles"] > bs["high_miles"]:
        diff = s["high_miles"] - bs["high_miles"]
        return f"+{diff:.0f} High mi vs recommended"
    if s["avg_risk_score"] > bs["avg_risk_score"]:
        fmt = ".3f" if (s["avg_risk_score"] - bs["avg_risk_score"]) < 0.01 else ".2f"
        return f"Higher avg risk ({s['avg_risk_score']:{fmt}} vs {bs['avg_risk_score']:{fmt}})"
    extra_min = max(0, round((route["duration_seconds"] - best["duration_seconds"]) / 60))
    return f"+{extra_min} min longer travel time"
