from __future__ import annotations

from datetime import datetime, timezone

from django.test import SimpleTestCase

from routing.geometry import (
    build_corridor_grid,
    haversine_miles,
    sample_checkpoints,
)
from routing.risk import (
    RISK_HIGH,
    RISK_LOW,
    RISK_MODERATE,
    RISK_NO_TRAVEL,
    RISK_SEVERE,
    classify_checkpoint,
    classify_rain,
    classify_snow,
    classify_wind,
    rank_and_recommend_routes,
)


class RiskClassificationTests(SimpleTestCase):
    def test_wind_thresholds(self):
        self.assertEqual(classify_wind(0), RISK_LOW)
        self.assertEqual(classify_wind(24.9), RISK_LOW)
        self.assertEqual(classify_wind(25.0), RISK_MODERATE)
        self.assertEqual(classify_wind(34.9), RISK_MODERATE)
        self.assertEqual(classify_wind(35.0), RISK_HIGH)
        self.assertEqual(classify_wind(44.9), RISK_HIGH)
        self.assertEqual(classify_wind(45.0), RISK_SEVERE)
        self.assertEqual(classify_wind(54.9), RISK_SEVERE)
        self.assertEqual(classify_wind(55.0), RISK_NO_TRAVEL)
        self.assertEqual(classify_wind(80.0), RISK_NO_TRAVEL)

    def test_rain_thresholds(self):
        self.assertEqual(classify_rain(0.0), RISK_LOW)
        self.assertEqual(classify_rain(0.09), RISK_LOW)
        self.assertEqual(classify_rain(0.10), RISK_MODERATE)
        self.assertEqual(classify_rain(0.24), RISK_MODERATE)
        self.assertEqual(classify_rain(0.25), RISK_HIGH)
        self.assertEqual(classify_rain(0.49), RISK_HIGH)
        self.assertEqual(classify_rain(0.50), RISK_SEVERE)
        self.assertEqual(classify_rain(1.00), RISK_SEVERE)
        self.assertEqual(classify_rain(1.01), RISK_NO_TRAVEL)

    def test_snow_thresholds(self):
        self.assertEqual(classify_snow(0.0), RISK_LOW)
        self.assertEqual(classify_snow(0.49), RISK_LOW)
        self.assertEqual(classify_snow(0.5), RISK_MODERATE)
        self.assertEqual(classify_snow(0.99), RISK_MODERATE)
        self.assertEqual(classify_snow(1.0), RISK_HIGH)
        self.assertEqual(classify_snow(1.99), RISK_HIGH)
        self.assertEqual(classify_snow(2.0), RISK_SEVERE)
        self.assertEqual(classify_snow(3.0), RISK_SEVERE)
        self.assertEqual(classify_snow(3.01), RISK_NO_TRAVEL)

    def test_load_escalation_rules(self):
        # >=55 mph -> No Travel for any load (even 0 lb)
        r = classify_checkpoint(wind_mph=55.0, rain_in_hr=0, snow_in_hr=0, load_weight_lb=0)
        self.assertEqual(r.level, RISK_NO_TRAVEL)

        # 45-54 mph: <=30,000 lb stays Severe, >30,000 lb escalates to No Travel
        r_light = classify_checkpoint(wind_mph=48.0, rain_in_hr=0, snow_in_hr=0, load_weight_lb=30_000)
        self.assertEqual(r_light.level, RISK_SEVERE)
        self.assertFalse(r_light.load_escalated)

        r_heavy = classify_checkpoint(wind_mph=48.0, rain_in_hr=0, snow_in_hr=0, load_weight_lb=30_001)
        self.assertEqual(r_heavy.level, RISK_NO_TRAVEL)
        self.assertTrue(r_heavy.load_escalated)
        self.assertIn("30,000", r_heavy.reason)

        # 35-44 mph: <=40,000 lb stays High, >40,000 lb escalates to Severe
        r_med = classify_checkpoint(wind_mph=40.0, rain_in_hr=0, snow_in_hr=0, load_weight_lb=40_000)
        self.assertEqual(r_med.level, RISK_HIGH)
        self.assertFalse(r_med.load_escalated)

        r_max = classify_checkpoint(wind_mph=40.0, rain_in_hr=0, snow_in_hr=0, load_weight_lb=45_000)
        self.assertEqual(r_max.level, RISK_SEVERE)
        self.assertTrue(r_max.load_escalated)
        self.assertIn("40,000", r_max.reason)

    def test_combined_checkpoint_takes_worst_hazard(self):
        r = classify_checkpoint(wind_mph=10, rain_in_hr=0.60, snow_in_hr=0.2, load_weight_lb=20_000)
        self.assertEqual(r.level, RISK_SEVERE)
        self.assertEqual(r.primary_hazard, "rain")

    def test_route_ranking_priority(self):
        routes = [
            {
                "id": "fast_severe",
                "duration_seconds": 3600,
                "risk_summary": {
                    "no_travel_miles": 0,
                    "severe_miles": 25,
                    "high_miles": 0,
                    "avg_risk_score": 0.4,
                },
            },
            {
                "id": "no_severe_high",
                "duration_seconds": 5000,
                "risk_summary": {
                    "no_travel_miles": 0,
                    "severe_miles": 0,
                    "high_miles": 50,
                    "avg_risk_score": 0.5,
                },
            },
            {
                "id": "best",
                "duration_seconds": 5400,
                "risk_summary": {
                    "no_travel_miles": 0,
                    "severe_miles": 0,
                    "high_miles": 25,
                    "avg_risk_score": 0.5,
                },
            },
        ]
        ranked = rank_and_recommend_routes(routes)
        self.assertEqual([r["id"] for r in ranked], ["best", "no_severe_high", "fast_severe"])
        self.assertTrue(ranked[0]["is_recommended"])
        self.assertFalse(ranked[1]["is_recommended"])

    def test_route_ranking_avoids_no_travel(self):
        routes = [
            {
                "id": "impassable",
                "duration_seconds": 1000,
                "risk_summary": {
                    "no_travel_miles": 10,
                    "severe_miles": 0,
                    "high_miles": 0,
                    "avg_risk_score": 0.2,
                },
            },
            {
                "id": "passable_but_slow",
                "duration_seconds": 8000,
                "risk_summary": {
                    "no_travel_miles": 0,
                    "severe_miles": 25,
                    "high_miles": 25,
                    "avg_risk_score": 1.2,
                },
            },
        ]
        ranked = rank_and_recommend_routes(routes)
        self.assertEqual(ranked[0]["id"], "passable_but_slow")


class GeometryTests(SimpleTestCase):
    def test_haversine_sanity(self):
        # Denver to Chicago is roughly 920 miles straight line
        d = haversine_miles(39.7392, -104.9903, 41.8781, -87.6298)
        self.assertGreater(d, 880)
        self.assertLess(d, 960)

    def test_checkpoint_sampling_and_segment_sum(self):
        coords = [[-105.0, 40.0], [-103.0, 40.0]]  # ~106 miles east
        dist = haversine_miles(40.0, -105.0, 40.0, -103.0)
        dep = datetime(2026, 12, 23, 12, 0, tzinfo=timezone.utc)
        cps = sample_checkpoints(coords, dist, 7200, dep, 25)
        self.assertEqual(cps[0]["mile"], 0.0)
        self.assertTrue(cps[0]["is_origin"])
        self.assertTrue(cps[-1]["is_destination"])
        seg_sum = sum(cp["segment_miles"] for cp in cps)
        self.assertAlmostEqual(seg_sum, dist, delta=0.5)
        # Destination ETA should match departure + 2 hours
        self.assertAlmostEqual(cps[-1]["eta_hours_from_departure"], 2.0, delta=0.05)

    def test_corridor_grid_non_empty(self):
        grid = build_corridor_grid([[[-105.0, 40.0], [-102.0, 41.0]]], target_points=48)
        self.assertGreater(len(grid), 15)
        self.assertLess(len(grid), 120)

    def test_missing_weather_series_raises_guardrail(self):
        from routing.services import _sample_series_at_time

        dep = datetime(2026, 12, 26, 12, 0, tzinfo=timezone.utc)
        with self.assertRaises(RuntimeError):
            _sample_series_at_time(
                {"times": [], "wind_mph": [], "gusts_mph": [], "rain_in_hr": [], "snow_in_hr": [], "temp_f": []},
                dep,
            )
