from __future__ import annotations

from datetime import datetime, timezone

from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.response import Response

from routing.serializers import AnalyzeRouteRequestSerializer
from routing.services import analyze_routes, geocode_search


@api_view(["GET"])
def health(request):
    return Response({"status": "ok", "service": "weather-aware-truck-routing"})


@api_view(["GET"])
def geocode(request):
    query = request.query_params.get("q", "").strip()
    if len(query) < 2:
        return Response({"results": []})
    results = geocode_search(query, limit=6)
    return Response({"results": results})


@api_view(["POST"])
def analyze(request):
    serializer = AnalyzeRouteRequestSerializer(data=request.data)
    if not serializer.is_valid():
        return Response(
            {"error": "Invalid request parameters.", "details": serializer.errors},
            status=status.HTTP_400_BAD_REQUEST,
        )

    data = serializer.validated_data
    origin = data["origin"]
    destination = data["destination"]
    departure_utc = data.get("departure_time") or datetime.now(timezone.utc)
    load_weight_lb = float(data["load_weight_lb"])
    interval_miles = int(data["interval_miles"])

    try:
        result = analyze_routes(
            origin=origin,
            destination=destination,
            departure_utc=departure_utc,
            load_weight_lb=load_weight_lb,
            interval_miles=interval_miles,
        )
        return Response(result, status=status.HTTP_200_OK)
    except RuntimeError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_502_BAD_GATEWAY)
    except ValueError as exc:
        return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
