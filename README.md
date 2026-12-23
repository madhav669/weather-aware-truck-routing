# Weather-Aware Truck Routing

A **React + Django** web application that helps truck drivers pick the safest route based on **real-time weather forecasts, gross load weight, and travel time**.

Built for the **Spotter Full Stack Developer** assessment using 100% **free, zero-key, open-source APIs**.

---

## Features

- **3 Drivable Route Options**: Queries OSRM and deterministically explores perpendicular offset waypoints if fewer than 3 distinct alternatives are returned, deduplicating overlapping geometries.
- **ETA-Aligned Weather Sampling**: Places checkpoints every **10 / 25 / 50 miles** along each route, computes each checkpoint's estimated arrival time (ETA), and samples hourly weather from **Open-Meteo** in batched multi-coordinate requests.
- **Exact Risk & Load-Weight Escalation Rules**:
  | Condition | Low (0) | Moderate (1) | High (2) | Severe (3) | No Travel (4) |
  |---|---|---|---|---|---|
  | **Wind** | `<25 mph` | `25–34` | `35–44` | `45–54` | `≥55 mph` |
  | **Rain** | `<0.10 in/hr` | `0.10–0.25` | `0.25–0.50` | `0.50–1.00` | `>1.00` |
  | **Snow** | `<0.5 in/hr` | `0.5–1.0` | `1.0–2.0` | `2.0–3.0` | `>3.0` |

  **Load rules (wind escalation):**
  - `≥55 mph` → **No Travel** (any load)
  - `45–54 mph` + `>30,000 lb` → **No Travel**
  - `35–44 mph` + `>40,000 lb` → **Severe**

- **Deterministic Route Recommendation** (tie-breaker order):
  1. Avoid **No Travel** miles
  2. Fewest **Severe** miles
  3. Fewest **High** miles
  4. Lowest distance-weighted **average risk**
  5. Shortest **travel time**
- **Interactive WebGL Map & Smooth 0–48h Corridor Heatmap**:
  - Built with **MapLibre GL JS** + CartoDB Dark Matter basemap
  - All 3 routes plotted simultaneously with click-to-select comparison
  - Risk-colored checkpoint markers with detailed hover/click popups (mile marker, ETA, wind, gusts, rain, snow, temperature, load escalation reason)
  - **Zero-latency 0–48 hour forecast slider** with **Play/Pause** animation and metric switcher (`Combined Risk`, `Wind`, `Rain`, `Snow`) powered by a pre-fetched corridor grid

---

## Tech Stack (Zero API Keys Required)

- **Backend**: Django 5, Django REST Framework, `django-cors-headers`, `requests`, `gunicorn`, `whitenoise`
- **Frontend**: React, Vite, TypeScript, Tailwind CSS, MapLibre GL JS, Lucide Icons
- **External APIs**:
  - Geocoding: **Photon** (`photon.komoot.io`) with **Nominatim** fallback
  - Routing: **OSRM** (`router.project-osrm.org`)
  - Weather: **Open-Meteo** (`api.open-meteo.com/v1/forecast`)

---

## Local Development

### 1. Backend (Django)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python manage.py runserver 8000
```

Run unit tests:
```bash
python manage.py test routing --verbosity=2
```

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173`. By default the frontend proxies/connects to `http://127.0.0.1:8000` (configurable via `VITE_API_BASE_URL`).

---

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/health/` | Health check |
| `GET` | `/api/geocode/?q=<query>` | Cached location autocomplete |
| `POST` | `/api/routes/analyze/` | Generate 3 routes, ETA-aligned weather checkpoints, risk summaries, recommendation, and 0–48h corridor heatmap |

Example request body for `POST /api/routes/analyze/`:
```json
{
  "origin": { "label": "Denver, CO", "lat": 39.7392, "lon": -104.9903 },
  "destination": { "label": "Chicago, IL", "lat": 41.8781, "lon": -87.6298 },
  "departure_time": "2026-12-23T12:00:00Z",
  "load_weight_lb": 42000,
  "interval_miles": 25
}
```

---

## Deployment Guide

### Frontend → Vercel
1. Import this GitHub repository into **Vercel**.
2. Set **Root Directory** to `frontend`.
3. Add environment variable `VITE_API_BASE_URL` = your deployed backend URL (e.g., `https://your-app.ondigitalocean.app`).
4. Deploy. (`vercel.json` handles SPA routing automatically.)

### Backend → DigitalOcean App Platform (or Render / Railway)
1. Create a new Web Service from this repository with **Root Directory** `backend`.
2. DigitalOcean detects `backend/Dockerfile` automatically (listens on `$PORT`).
3. Set environment variables:
   - `DJANGO_SECRET_KEY`: strong random string
   - `DJANGO_DEBUG`: `false`
   - `DJANGO_ALLOWED_HOSTS`: your backend domain
   - `CORS_ALLOWED_ORIGINS`: your Vercel frontend URL (e.g., `https://your-app.vercel.app`)

---

## Loom Walkthrough Outline (5–10 min)
1. **Intro & Demo** (1–2 min): Enter origin/destination (or pick a preset), departure time, load weight, and interval (`25 mi`). Show the 3 routes and why one is recommended.
2. **Load Escalation & Interval Demo** (1–2 min): Toggle load weight between `Empty` and `45,000 lb`, switch between `10 / 25 / 50 mi`, show checkpoint popups & risk miles updating.
3. **0–48h Corridor Heatmap** (1–2 min): Scrub and play the forecast slider; toggle `Combined Risk` / `Wind` / `Rain` / `Snow` to demonstrate 60fps smoothness.
4. **Architecture & Risk Logic Walkthrough** (2–3 min): Show `backend/routing/risk.py`, `backend/routing/geometry.py`, batched Open-Meteo sampling in `services.py`, and passing unit tests.
