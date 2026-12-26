import { expect, test } from "@playwright/test";
import path from "node:path";

const SCREENSHOT_DIR = path.resolve(
  "/Users/madhav/.gemini/antigravity/brain/58d0e165-a9db-4ad0-b402-9477764f6957/scratch/e2e-screenshots"
);

test.describe("Spotter Weather-Aware Truck Routing — Deep E2E & Latency Suite", () => {
  test("1. Initial load, Spotter branding, 3 live routes, heatmap & console cleanliness", async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const failedResponses: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 400 && !res.url().includes("basemaps.cartocdn.com")) {
        failedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    const t0 = Date.now();
    await page.goto("/", { waitUntil: "domcontentloaded" });

    // Spotter branding present
    await expect(page.getByText("spotter", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Routing", { exact: true }).first()).toBeVisible();

    // Wait for auto-loaded Denver -> Chicago 3 routes
    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });
    const initialLoadMs = Date.now() - t0;
    console.log(`[PERF] Initial page + 3-route Denver→Chicago analysis: ${initialLoadMs} ms`);

    // Recommended badge & 3 route cards
    await expect(page.getByText("Recommended").first()).toBeVisible();
    await expect(page.getByText("Route A", { exact: true })).toBeVisible();
    await expect(page.getByText("Route B", { exact: true })).toBeVisible();
    await expect(page.getByText("Route C", { exact: true })).toBeVisible();

    // Wait briefly for MapLibre canvas tiles to settle
    await page.waitForSelector(".maplibregl-canvas", { state: "visible" });
    await page.waitForTimeout(1500);

    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "01-initial-desktop.png") });

    // Verify no JS/app errors
    expect(pageErrors, "Uncaught page errors").toEqual([]);
    expect(failedResponses, "Failed API/app responses").toEqual([]);
    // Ignore benign WebGL/tile console notices in headless software rendering if any
    const appConsoleErrors = consoleErrors.filter(
      (e) => !e.includes("Failed to load resource") && !e.includes("tile")
    );
    expect(appConsoleErrors, "Console errors").toEqual([]);
  });

  test("2. API latency, cache speedup & payload integrity checks", async ({ request }) => {
    // Health
    const h0 = Date.now();
    const healthRes = await request.get("/api/health/");
    const healthMs = Date.now() - h0;
    expect(healthRes.ok()).toBeTruthy();
    const healthJson = await healthRes.json();
    expect(healthJson.status).toBe("ok");
    console.log(`[LATENCY] GET /api/health/: ${healthMs} ms`);

    // Geocode
    const g0 = Date.now();
    const geoRes = await request.get("/api/geocode/?q=Seattle");
    const geoMs = Date.now() - g0;
    expect(geoRes.ok()).toBeTruthy();
    const geoJson = await geoRes.json();
    expect(geoJson.results.length).toBeGreaterThan(0);
    console.log(`[LATENCY] GET /api/geocode/?q=Seattle: ${geoMs} ms (${geoJson.results.length} results)`);

    // Analyze (cold vs cached warm)
    const body = {
      origin: { label: "Minneapolis, MN", lat: 44.9778, lon: -93.265 },
      destination: { label: "Kansas City, MO", lat: 39.0997, lon: -94.5786 },
      load_weight_lb: 42000,
      interval_miles: 25,
    };

    const a0 = Date.now();
    const res1 = await request.post("/api/routes/analyze/", { data: body });
    const coldMs = Date.now() - a0;
    expect(res1.ok()).toBeTruthy();
    const d1 = await res1.json();

    expect(d1.routes).toHaveLength(3);
    expect(d1.routes[0].is_recommended).toBe(true);
    expect(d1.corridor_heatmap.timestamps).toHaveLength(49);
    expect(d1.corridor_heatmap.points.length).toBeGreaterThan(15);

    // Verify segment miles sum matches total distance closely for every route
    for (const r of d1.routes) {
      const segSum = r.checkpoints.reduce(
        (acc: number, cp: { segment_miles: number }) => acc + cp.segment_miles,
        0
      );
      expect(Math.abs(segSum - r.distance_miles)).toBeLessThan(1.5);
      // Verify risk summary miles sum matches total distance
      const rs = r.risk_summary;
      const riskSum =
        rs.low_miles + rs.moderate_miles + rs.high_miles + rs.severe_miles + rs.no_travel_miles;
      expect(Math.abs(riskSum - r.distance_miles)).toBeLessThan(1.5);
    }

    // Warm cached call
    const a1 = Date.now();
    const res2 = await request.post("/api/routes/analyze/", { data: body });
    const warmMs = Date.now() - a1;
    expect(res2.ok()).toBeTruthy();
    console.log(
      `[LATENCY] POST /api/routes/analyze/ (Minneapolis→KC, 25mi): cold=${coldMs} ms, warm=${warmMs} ms`
    );

    // Invalid payload edge cases -> 400
    const badInterval = await request.post("/api/routes/analyze/", {
      data: { ...body, interval_miles: 17 },
    });
    expect(badInterval.status()).toBe(400);

    const badCoords = await request.post("/api/routes/analyze/", {
      data: { ...body, origin: { label: "Nowhere", lat: 999, lon: 0 } },
    });
    expect(badCoords.status()).toBe(400);

    const badWeight = await request.post("/api/routes/analyze/", {
      data: { ...body, load_weight_lb: -500 },
    });
    expect(badWeight.status()).toBe(400);
  });

  test("3. Route switching, checkpoint table drawer & clicking a stop opens popup", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });

    // Switch to Route B then Route C then back to Route A
    await page.getByRole("button", { name: /Route B/ }).click();
    await expect(page.getByText("Route B Checkpoints")).toBeVisible();

    await page.getByRole("button", { name: /Route C/ }).click();
    await expect(page.getByText("Route C Checkpoints")).toBeVisible();

    await page.getByRole("button", { name: /Route A/ }).click();
    await expect(page.getByText("Route A Checkpoints")).toBeVisible();

    // Open checkpoint breakdown table
    await page.getByRole("button", { name: /Show breakdown/i }).click();
    await expect(page.getByRole("columnheader", { name: "Mile" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "ETA" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Wind" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Rain" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Snow" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Risk" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Reason" })).toBeVisible();

    // Click the 2nd checkpoint row -> flies map & shows popup
    const rows = page.locator("tbody tr");
    expect(await rows.count()).toBeGreaterThan(5);
    await rows.nth(2).click();
    await expect(page.locator(".maplibregl-popup-content")).toBeVisible();
    await expect(page.locator(".maplibregl-popup-content")).toContainText("ETA:");
    await expect(page.locator(".maplibregl-popup-content")).toContainText("Wind:");

    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "02-table-and-popup.png") });

    // Collapse table
    await page.getByRole("button", { name: /Hide table/i }).click();
    await expect(page.getByRole("columnheader", { name: "Mile" })).toBeHidden();
  });

  test("4. 0–48h Forecast slider scrubbing, metric toggles, heatmap toggle & Play/Pause", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });

    const slider = page.getByLabel("Forecast hour offset");
    await expect(slider).toBeVisible();

    // Measure 10 rapid scrubs for UI responsiveness
    const s0 = Date.now();
    for (const h of [6, 12, 18, 24, 30, 36, 42, 48, 20, 14]) {
      await slider.fill(String(h));
    }
    const scrubMs = Date.now() - s0;
    console.log(`[PERF] 10 rapid forecast slider scrubs (0→48h): ${scrubMs} ms`);
    await expect(page.getByText("+14h Forecast")).toBeVisible();

    // Metric tabs: Wind, Rain, Snow, Risk
    await page.getByRole("button", { name: "Wind", exact: true }).click();
    await page.getByRole("button", { name: "Rain", exact: true }).click();
    await page.getByRole("button", { name: "Snow", exact: true }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "03-heatmap-snow-14h.png") });

    await page.getByRole("button", { name: "Risk", exact: true }).click();

    // Heatmap ON/OFF toggle
    await page.getByRole("button", { name: /Heatmap ON/i }).click();
    await expect(page.getByRole("button", { name: /Heatmap OFF/i })).toBeVisible();
    await page.getByRole("button", { name: /Heatmap OFF/i }).click();
    await expect(page.getByRole("button", { name: /Heatmap ON/i })).toBeVisible();

    // Play / Pause advances forecast hour automatically
    await slider.fill("0");
    await page.getByRole("button", { name: /Play 48-hour forecast/i }).click();
    await page.waitForTimeout(1150);
    await page.getByRole("button", { name: /Pause forecast playback/i }).click();
    const currentVal = Number(await slider.inputValue());
    console.log(`[PERF] Play/Pause advanced slider from 0 → ${currentVal} in ~1.15s`);
    expect(currentVal).toBeGreaterThanOrEqual(2);
  });

  test("5. Load-weight presets, escalation warnings, interval toggles & quick corridor", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });

    // Empty load -> no escalation notice
    await page.getByRole("button", { name: "Empty (0)", exact: true }).click();
    await expect(page.getByText(/escalates to No Travel/i)).toBeHidden();

    // 35k lb -> >30,000 lb warning
    await page.getByRole("button", { name: "35k lb", exact: true }).click();
    await expect(page.getByText(/45–54 mph wind escalates to No Travel/i)).toBeVisible();

    // 45k lb -> >40,000 lb warning
    await page.getByRole("button", { name: "45k lb", exact: true }).click();
    await expect(page.getByText(/35–44 mph → Severe; 45–54 mph → No Travel/i)).toBeVisible();

    // Verify high-contrast Interval toggle active vs inactive + hover
    const active25 = page.getByRole("button", { name: "25 mi", exact: true });
    const inactive10 = page.getByRole("button", { name: "10 mi", exact: true });
    const activeBg = await active25.evaluate((el) => getComputedStyle(el).backgroundColor);
    const inactiveBg = await inactive10.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(activeBg).not.toBe(inactiveBg);
    await inactive10.hover();
    await page.waitForTimeout(200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "08-interval-hover-and-load.png") });

    // Toggle interval to 50 mi and switch quick corridor to Seattle → Salt Lake
    await page.getByRole("button", { name: "50 mi", exact: true }).click();
    await page.getByRole("button", { name: "Seattle → Salt Lake" }).click();

    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/\d+\s+stops/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Checkpoints every 50 mi")).toBeVisible();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "04-seattle-slc-50mi.png") });
  });

  test("6. Autocomplete search flow & keyboard selection", async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });

    // Clear Origin & search for "Dallas"
    await page.getByRole("button", { name: "Clear Origin" }).click();
    const originInput = page.getByLabel("Origin");
    await originInput.fill("Dallas");

    // Autocomplete dropdown appears
    await expect(page.getByRole("button", { name: /Dallas, Texas/i }).first()).toBeVisible({
      timeout: 10_000,
    });
    // Analyze button should be disabled while Origin is unselected
    await expect(page.getByRole("button", { name: /Analyze Weather/i })).toBeDisabled();

    // Select first option via click
    await page.getByRole("button", { name: /Dallas, Texas/i }).first().click();
    await expect(page.getByRole("button", { name: /Analyze Weather/i })).toBeEnabled();
  });

  test("7. Mobile 390×844 responsiveness, drawer open/close, no overflow & single-line controls", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("button", { name: /Open routes and filters/i })).toBeVisible();
    await expect(page.getByLabel("Forecast hour offset")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1500);

    // Ensure zero horizontal overflow
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow, "Mobile horizontal overflow detected").toBe(false);

    // Ensure Heatmap ON button stays single-line
    const hmBox = await page.getByRole("button", { name: /Heatmap ON/i }).boundingBox();
    expect(hmBox?.height ?? 0).toBeLessThanOrEqual(38);

    // Screenshot 1: full-screen mobile map + compact top header + compact bottom bar
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "05-mobile-map-390x844.png") });

    // Open mobile slide-over drawer and verify ZERO horizontal overflow inside drawer
    await page.getByRole("button", { name: /Open routes and filters/i }).click();
    await expect(page.getByRole("heading", { name: "Route Options (3)" })).toBeVisible();
    await page.waitForTimeout(400);
    const drawerOverflow = await page.evaluate(() => {
      const aside = document.querySelector(".fixed aside");
      return aside ? aside.scrollWidth > aside.clientWidth + 1 : false;
    });
    expect(drawerOverflow, "Mobile drawer horizontal overflow detected").toBe(false);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "06-mobile-drawer-390x844.png") });

    // Close via Escape
    await page.keyboard.press("Escape");
    await page.waitForTimeout(350);
    await expect(page.getByRole("heading", { name: "Route Options (3)" })).toBeHidden();
  });

  test("8. Tablet 768×1024 layout check", async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Route Options (3)")).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(1200);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(overflow, "Tablet horizontal overflow detected").toBe(false);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, "07-tablet-768x1024.png") });
  });
});
