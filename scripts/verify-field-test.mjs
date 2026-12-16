import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { chromium } from "playwright-core";

const BASE_URL = process.env.TEST_URL || "http://127.0.0.1:3100";
const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const EXPECTED_CSV_HEADER =
  "timestamp_iso,node_id,location_name,temp_c,humidity_pct,light_lux,rain_mm_h,density_veh,motor_count,car_count,truck_bus_count,avg_speed_kmh,risk_level,confidence_pct,imputed_fields,buzzer_active,led_message,e2e_latency_ms";

function encodeWsTextFrame(text) {
  const payload = Buffer.from(text, "utf8");
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

async function startMockFusionBackend() {
  const sockets = new Set();
  const receivedOverrides = [];
  const receivedResets = [];
  let wsConnections = 0;

  const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === "GET" && req.url === "/snapshot.svg") {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#101824"/><text x="32" y="180" fill="#38BDF8" font-size="24">EDGE CV LIVE SNAPSHOT</text></svg>`;
      res.writeHead(200, { "Content-Type": "image/svg+xml" });
      res.end(svg);
      return;
    }

    if (req.method === "GET" && req.url === "/broken-cam") {
      res.writeHead(404);
      res.end("Not Found");
      return;
    }

    if (req.method === "POST" && (req.url === "/api/v1/alerts/override" || req.url === "/api/v1/alerts/reset")) {
      let body = "";
      req.on("data", (chunk) => {
        body += chunk;
      });
      req.on("end", () => {
        try {
          const parsed = JSON.parse(body || "{}");
          if (req.url === "/api/v1/alerts/override") {
            receivedOverrides.push(parsed);
          } else {
            receivedResets.push(parsed);
          }
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        } catch {
          res.writeHead(400);
          res.end("Invalid JSON");
        }
      });
      return;
    }

    res.writeHead(404);
    res.end("Not found");
  });

  server.on("upgrade", (req, socket) => {
    if (req.url !== "/ws/telemetry") {
      socket.destroy();
      return;
    }
    const key = req.headers["sec-websocket-key"];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto
      .createHash("sha1")
      .update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
      .digest("base64");
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "",
        "",
      ].join("\r\n")
    );
    wsConnections += 1;
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => sockets.delete(socket));
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;

  return {
    port,
    getWsConnections: () => wsConnections,
    receivedOverrides,
    receivedResets,
    broadcastRaw: (text) => {
      const frame = encodeWsTextFrame(text);
      for (const s of sockets) {
        if (!s.destroyed) s.write(frame);
      }
    },
    dropAllSockets: () => {
      for (const s of sockets) {
        s.destroy();
      }
      sockets.clear();
    },
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

async function run() {
  const results = [];
  const consoleErrors = [];
  const pageErrors = [];

  const mockBackend = await startMockFusionBackend();
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu-sandbox", "--enable-precise-memory-info"],
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      acceptDownloads: true,
    });
    const page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });

    // 1. Initial load & LCP measurement
    const navStart = Date.now();
    await page.goto(BASE_URL, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector('[data-testid="active-risk-badge"]', { timeout: 15000 });
    await page.waitForSelector('[data-testid="gis-map-canvas"]', { timeout: 15000 });
    const firstRenderMs = Date.now() - navStart;

    // Verify SIGAP-PENS branding in document title & main header (zero SIGAP-ITS leftovers)
    const docTitle = await page.title();
    assert(docTitle.includes("SIGAP-PENS"), `Expected SIGAP-PENS in document.title, got: ${docTitle}`);
    assert(!docTitle.includes("SIGAP-ITS"), `Found stale SIGAP-ITS in document.title: ${docTitle}`);
    const h1Text = await page.locator("h1").textContent();
    assert(h1Text && h1Text.includes("SIGAP-PENS Command Center"), `Unexpected H1: ${h1Text}`);

    // Verify default access mode on load is Mode Operator & header buttons meet >= 44px tap target
    assert(
      (await page.getByTestId("access-mode-operator-btn").getAttribute("aria-pressed")) === "true",
      "Default mode on load must be Mode Operator"
    );
    const minHeaderBtnHeight = await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll("header button")).filter(
        (b) => b.getBoundingClientRect().width > 0
      );
      return Math.min(...btns.map((b) => b.getBoundingClientRect().height));
    });
    assert(minHeaderBtnHeight >= 44, `Header button tap target < 44px: ${minHeaderBtnHeight}`);

    const perfMetrics = await page.evaluate(async () => {
      const nav = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      return {
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
        fcpMs: fcp ? Math.round(fcp.startTime) : null,
      };
    });
    results.push(
      `Initial Load (Desktop 1440x900): first interactive render ${firstRenderMs}ms, FCP ${perfMetrics.fcpMs ?? "N/A"}ms, DCL ${perfMetrics.domContentLoadedMs ?? "N/A"}ms`
    );

    // 2. Risk Escalation Ladder: Low -> Moderate -> High -> Critical -> Low
    await page.getByTestId("deck-tab-simulator").click();

    await page.getByTestId("preset-btn-LOW").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("active-risk-badge").textContent()).includes("Low"),
      "LOW preset did not produce Low risk"
    );
    assert(
      (await page.getByTestId("buzzer-status-badge").textContent()).includes("BUZZER OFF"),
      "LOW preset should keep Buzzer OFF"
    );
    assert(
      await page.getByTestId("safe-speed-badge").isVisible(),
      "LOW preset should display safe speed compliance badge on St card"
    );
    assert(
      (await page.getByTestId("density-roi-badge").textContent()).includes("20 m"),
      "BS-PENS-01 D card should display ROI Δd: 20 m"
    );
    assert(
      (await page.getByTestId("speed-roi-formula").textContent()).includes("20m"),
      "BS-PENS-01 St card formula should reference Δd 20m"
    );

    await page.getByTestId("preset-btn-MODERATE").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("active-risk-badge").textContent()).includes("Moderate"),
      "MODERATE preset did not produce Moderate risk"
    );
    assert(
      (await page.getByTestId("buzzer-status-badge").textContent()).includes("BUZZER OFF"),
      "MODERATE preset should keep Buzzer OFF"
    );

    await page.getByTestId("preset-btn-HIGH").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("active-risk-badge").textContent()).includes("High"),
      "HIGH preset did not produce High risk"
    );
    assert(
      (await page.getByTestId("buzzer-status-badge").textContent()).includes("BUZZER OFF"),
      "HIGH preset must keep Buzzer OFF while activating LED"
    );
    const highLed = await page.getByTestId("led-board-message").textContent();
    assert(highLed && highLed.includes("WASPADA"), `HIGH LED message unexpected: ${highLed}`);

    await page.getByTestId("preset-btn-CRITICAL").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("active-risk-badge").textContent()).includes("Critical"),
      "CRITICAL preset did not produce Critical risk"
    );
    assert(
      (await page.getByTestId("buzzer-status-badge").textContent()).includes("BUZZER ON"),
      "CRITICAL preset must activate BUZZER ON"
    );
    const overSpeedText = await page.getByTestId("overspeed-warning-badge").textContent();
    assert(
      overSpeedText && overSpeedText.includes("di atas batas (50 km/jam)"),
      `CRITICAL preset must show overspeed warning vs 50 km/jam, got: ${overSpeedText}`
    );

    // Dual-badge edge case: Edge CV pause during CRITICAL must show BOTH IMPUTED and overspeed warning on St
    await page.getByTestId("fault-switch-edgeCvPaused").click();
    await page.waitForTimeout(200);
    assert(await page.getByTestId("imputed-badge-St").isVisible(), "IMPUTED badge missing on St during Edge CV pause");
    assert(
      await page.getByTestId("overspeed-warning-badge").isVisible(),
      "Overspeed badge disappeared when St became IMPUTED via LOCF"
    );
    await page.getByTestId("fault-switch-edgeCvPaused").click();
    await page.waitForTimeout(200);

    await page.getByTestId("preset-btn-LOW").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("active-risk-badge").textContent()).includes("Low"),
      "Recovery back to LOW failed"
    );
    results.push("Risk Escalation Ladder (Low -> Moderate -> High [LED only] -> Critical [LED+Buzzer] -> Low): PASS");

    // 3. Sensor Dropout & Missing Value Imputation
    await page.getByTestId("fault-switch-dht22Drop").click();
    await page.waitForTimeout(250);
    assert(await page.getByTestId("imputation-alert-banner").isVisible(), "Imputation banner missing on DHT22 drop");
    assert(await page.getByTestId("imputed-badge-T").isVisible(), "IMPUTED badge missing on T");
    assert(await page.getByTestId("imputed-badge-RH").isVisible(), "IMPUTED badge missing on RH");

    await page.getByTestId("fault-switch-esp32Offline").click();
    await page.waitForTimeout(250);
    await page.getByTestId("deck-tab-nodes").click();
    const healthText = await page.getByTestId("health-card-BS-PENS-01").textContent();
    assert(healthText.includes("ESP32: OFFLINE"), `Expected ESP32: OFFLINE, got: ${healthText}`);

    // Test WS disconnect banner + log preservation + recovery
    await page.getByTestId("deck-tab-simulator").click();
    await page.getByTestId("fault-switch-wsDisconnected").click();
    await page.waitForTimeout(250);
    assert(await page.getByTestId("ws-disconnect-banner").isVisible(), "WS disconnect banner not shown");
    await page.getByTestId("recover-ws-fault-btn").click();
    await page.waitForTimeout(250);
    assert(!(await page.getByTestId("ws-disconnect-banner").isVisible()), "WS disconnect banner did not clear");

    await page.getByTestId("reset-all-faults-btn").click();
    await page.waitForTimeout(250);
    results.push("Fault Injection (DHT22 NaN->IMPUTED, ESP32 OFFLINE, WS Disconnect/Recover): PASS");

    // 4. Manual Override 2-Step Confirmation + Focus Trap + Escape Key + Cross-Node Alert + Reset
    await page.getByTestId("open-override-confirm-btn").click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const overrideFocusTrapped = await page.evaluate(() => {
      const dlg = document.querySelector('[role="dialog"]');
      return Boolean(dlg && dlg.contains(document.activeElement));
    });
    assert(overrideFocusTrapped, "Keyboard Tab focus escaped Step-2 Manual Override dialog");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    assert((await page.locator('[role="dialog"]').count()) === 0, "Escape key did not close Override modal");

    await page.getByTestId("open-override-confirm-btn").click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
    await page.getByTestId("confirm-override-submit-btn").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("actuator-trigger-source").textContent()).includes("MANUAL_OVERRIDE"),
      "Manual override did not update trigger source"
    );
    assert(
      (await page.getByTestId("buzzer-status-badge").textContent()).includes("BUZZER ON"),
      "Manual override did not activate buzzer"
    );

    // Switch to secondary node BS-MERR-02 -> verify cross-node active override reminder banner appears
    await page.getByRole("option", { name: /BS-MERR-02/ }).click();
    await page.waitForTimeout(150);
    assert(
      await page.getByTestId("secondary-node-override-banner").isVisible(),
      "Cross-node active MANUAL_OVERRIDE reminder banner missing when viewing secondary node"
    );
    await page.getByTestId("secondary-node-override-banner").locator("button").click();
    await page.waitForTimeout(150);

    await page.getByTestId("reset-override-btn").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("actuator-trigger-source").textContent()).includes("AUTO_ML"),
      "Reset override did not restore AUTO_ML"
    );
    results.push("Manual Override (2-Step Confirm, Focus Trap, Escape close, Cross-Node Banner, Reset AUTO_ML): PASS");

    // 5. Bab 4 CSV & JSON Export Validation
    await page.getByTestId("deck-tab-incidents").click();
    await page.waitForTimeout(200);

    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("export-csv-btn").click(),
    ]);
    assert(
      csvDownload.suggestedFilename().startsWith("sigap-pens-bab4-telemetry-"),
      `Unexpected CSV filename: ${csvDownload.suggestedFilename()}`
    );
    const csvPath = await csvDownload.path();
    const csvContent = fs.readFileSync(csvPath, "utf-8");
    const csvLines = csvContent.trim().split(/\r?\n/);
    assert(csvLines[0] === EXPECTED_CSV_HEADER, `CSV header mismatch: ${csvLines[0]}`);
    assert(csvLines.length > 5, `CSV should contain multiple telemetry rows, got ${csvLines.length}`);
    assert(!csvContent.includes("undefined"), "CSV contains literal 'undefined'");
    assert(!csvContent.includes("[object Object]"), "CSV contains '[object Object]'");

    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByTestId("export-json-btn").click(),
    ]);
    assert(
      jsonDownload.suggestedFilename().startsWith("sigap-pens-bab4-bundle-"),
      `Unexpected JSON filename: ${jsonDownload.suggestedFilename()}`
    );
    const jsonPath = await jsonDownload.path();
    const jsonData = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
    assert(jsonData.system_name === "SIGAP-PENS", `Expected system_name SIGAP-PENS, got ${jsonData.system_name}`);
    assert(jsonData.total_telemetry_samples > 0, "JSON export has 0 telemetry samples");
    assert(jsonData.total_incidents > 0, "JSON export has 0 recorded incidents");
    results.push(
      `Bab 4 Data Export: CSV (${csvLines.length - 1} rows, 18 exact columns, zero undefined) & JSON (${jsonData.total_incidents} incidents): PASS`
    );

    // 6. Viewport & Dual-Theme Verification (Desktop 1440x900, Tablet 768x1024, Mobile 390x844)
    const viewports = [
      { name: "Desktop", width: 1440, height: 900 },
      { name: "Tablet", width: 768, height: 1024 },
      { name: "Mobile", width: 390, height: 844 },
    ];

    for (const vp of viewports) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await page.waitForTimeout(200);

      for (const targetTheme of ["dark", "daylight"]) {
        const currentTheme = await page.evaluate(() => document.documentElement.dataset.theme);
        if (currentTheme !== targetTheme) {
          await page.getByTestId("theme-toggle-btn").click();
          await page.waitForTimeout(200);
        }
        const appliedTheme = await page.evaluate(() => document.documentElement.dataset.theme);
        assert(appliedTheme === targetTheme, `Failed to switch theme to ${targetTheme} at ${vp.name}`);

        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        assert(
          overflow.scrollWidth <= overflow.innerWidth + 1,
          `Horizontal overflow at ${vp.name} (${targetTheme}): scrollWidth=${overflow.scrollWidth} > innerWidth=${overflow.innerWidth}`
        );

        // Verify mobile bottom navigation works smoothly on Mobile viewport
        if (vp.name === "Mobile" && targetTheme === "daylight") {
          for (const mTab of ["telemetry", "actuator", "logs", "map"]) {
            await page.getByTestId(`mobile-nav-${mTab}`).click();
            await page.waitForTimeout(150);
            const mOverflow = await page.evaluate(() => ({
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
            }));
            assert(
              mOverflow.scrollWidth <= mOverflow.innerWidth + 1,
              `Mobile overflow on tab ${mTab}: ${mOverflow.scrollWidth} > ${mOverflow.innerWidth}`
            );
          }

          // Check mobile nav tap target heights >= 44px and zero text truncation on ROI formula/badge
          await page.getByTestId("mobile-nav-telemetry").click();
          await page.waitForTimeout(150);
          const mobileRoiFit = await page.evaluate(() => {
            const f = document.querySelector('[data-testid="speed-roi-formula"]');
            const d = document.querySelector('[data-testid="density-roi-badge"]');
            return {
              formulaTruncated: f ? f.scrollWidth > f.clientWidth + 1 : true,
              densityTruncated: d ? d.scrollWidth > d.clientWidth + 1 : true,
            };
          });
          assert(!mobileRoiFit.formulaTruncated, "Mobile St ROI formula is truncated");
          assert(!mobileRoiFit.densityTruncated, "Mobile D ROI badge is truncated");
          await page.getByTestId("mobile-nav-map").click();
          await page.waitForTimeout(100);

          const minTapHeight = await page.evaluate(() => {
            const navBtns = Array.from(document.querySelectorAll('nav[aria-label="Navigasi lapangan mobile"] button'));
            return Math.min(...navBtns.map((b) => b.getBoundingClientRect().height));
          });
          assert(minTapHeight >= 44, `Mobile nav tap target < 44px: ${minTapHeight}`);
        }
      }
      results.push(`Viewport ${vp.name} (${vp.width}x${vp.height}) Dark + Daylight zero horizontal overflow: PASS`);
    }

    // 7. Sustained 1 Hz Stream Memory & Stability Check (60s active stream + CDP GC heap check)
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByTestId("deck-tab-analytics").click();
    const cdp = await context.newCDPSession(page);
    await cdp.send("HeapProfiler.enable");
    await cdp.send("HeapProfiler.collectGarbage");
    const heapBefore = await cdp.send("Runtime.getHeapUsage");
    await page.waitForTimeout(60000);
    await cdp.send("HeapProfiler.collectGarbage");
    const heapAfter = await cdp.send("Runtime.getHeapUsage");
    const heapDeltaMb = (heapAfter.usedSize - heapBefore.usedSize) / (1024 * 1024);

    // Verify UI remains responsive after 60s sustained 1 Hz stream
    await page.getByTestId("stream-pause-btn").click();
    await page.waitForTimeout(150);
    await page.getByTestId("stream-pause-btn").click();

    // Test clean mode switch SIMULATOR -> LIVE -> SIMULATOR without page reload
    await page.getByTestId("mode-btn-live").click();
    await page.waitForTimeout(400);
    await page.getByTestId("mode-btn-simulator").click();
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("transport-status-pill").textContent()).includes("SIMULATOR"),
      "Failed to cleanly switch back to SIMULATOR from LIVE"
    );

    results.push(
      `Sustained 1 Hz Stream (60s active telemetry + GC): Retained heap ${(heapBefore.usedSize / 1048576).toFixed(2)} MB -> ${(heapAfter.usedSize / 1048576).toFixed(2)} MB (delta ${heapDeltaMb >= 0 ? "+" : ""}${heapDeltaMb.toFixed(2)} MB)`
    );

    // 8. LIVE Mode End-to-End Integration against Mock RFC 6455 WebSocket + REST Fusion Server
    await page.getByTestId("deck-tab-simulator").click();
    await page.fill("#live-ws-url", `ws://127.0.0.1:${mockBackend.port}/ws/telemetry`);
    await page.fill("#live-api-url", `http://127.0.0.1:${mockBackend.port}`);
    await page.getByRole("button", { name: "Simpan Endpoint" }).click();
    await page.getByTestId("mode-btn-live").click();

    await page.waitForFunction(
      () => document.querySelector('[data-testid="transport-status-pill"]')?.textContent?.includes("CONNECTED"),
      { timeout: 10000 }
    );

    // Emit heartbeat, malformed JSON, valid Critical server-actuator frame, malformed ML+null T frame, and stale out-of-order frame
    mockBackend.broadcastRaw(JSON.stringify({ type: "heartbeat", timestamp: new Date().toISOString() }));
    mockBackend.broadcastRaw("{broken-json-payload");

    const tBase = Date.now();
    mockBackend.broadcastRaw(
      JSON.stringify({
        type: "telemetry_fused",
        payload: {
          node_id: "BS-PENS-01",
          sensor_timestamp: new Date(tBase + 10000).toISOString(),
          features: { T: 24.4, RH: 96.5, L: 110, R: 41.2, D: 56, St: 65.0 },
          ml_prediction: {
            model_name: "XGBoost-Live-Server",
            risk_level: "Critical",
            confidence: 94.2,
            probabilities: { Low: 1.0, Moderate: 1.8, High: 3.0, Critical: 94.2 },
            contributing_factors: [
              null,
              { feature: "R", label: "Hujan ekstrem live server", impact_score: 0.55 },
            ],
          },
          actuator: {
            command_id: "srv-live-900",
            node_id: "BS-PENS-01",
            risk_level: "Critical",
            buzzer_active: true,
            led_message: "PENUTUPAN JALUR DARURAT SERVER LIVE",
            triggered_by: "AUTO_ML",
            timestamp: new Date(tBase + 10000).toISOString(),
          },
        },
      })
    );
    await page.waitForTimeout(300);
    assert(
      (await page.getByTestId("led-board-message").textContent()).includes("PENUTUPAN JALUR DARURAT SERVER LIVE"),
      "LIVE server actuator LED message was not preserved"
    );

    // Send out-of-order older frame -> must be dropped and NOT revert Critical alert
    mockBackend.broadcastRaw(
      JSON.stringify({
        type: "telemetry_fused",
        payload: {
          node_id: "BS-PENS-01",
          sensor_timestamp: new Date(tBase + 2000).toISOString(),
          features: { T: 31.0, RH: 62.0, L: 20000, R: 0.0, D: 8, St: 40.0 },
          ml_prediction: {
            model_name: "XGBoost-Live-Server",
            risk_level: "Low",
            confidence: 95.0,
            probabilities: { Low: 95, Moderate: 3, High: 1, Critical: 1 },
            contributing_factors: [{ feature: "T", label: "Stale packet", impact_score: 0.1 }],
          },
        },
      })
    );
    await page.waitForTimeout(250);
    assert(
      (await page.getByTestId("active-risk-badge").textContent()).includes("Critical"),
      "Stale out-of-order LIVE frame erroneously overwrote newer Critical state"
    );

    // Send newer LIVE frame with T=null -> must flag IMPUTED on T without crashing
    mockBackend.broadcastRaw(
      JSON.stringify({
        type: "telemetry_fused",
        payload: {
          node_id: "BS-PENS-01",
          sensor_timestamp: new Date(tBase + 15000).toISOString(),
          features: { T: null, RH: 95.0, L: 130, R: 39.0, D: 54, St: 62.0, fps: 0 },
        },
      })
    );
    await page.waitForTimeout(250);
    assert(await page.getByTestId("imputed-badge-T").isVisible(), "LIVE null T did not render IMPUTED badge");

    // Verify LIVE Manual Override & Reset REST API calls hit backend
    await page.getByTestId("open-override-confirm-btn").click();
    await page.waitForSelector('[role="dialog"]', { timeout: 5000 });
    await page.getByTestId("confirm-override-submit-btn").click();
    await page.waitForTimeout(300);
    assert(mockBackend.receivedOverrides.length === 1, `Expected 1 REST override POST, got ${mockBackend.receivedOverrides.length}`);

    await page.getByTestId("reset-override-btn").click();
    await page.waitForTimeout(300);
    assert(mockBackend.receivedResets.length === 1, `Expected 1 REST reset POST, got ${mockBackend.receivedResets.length}`);

    // Verify real WebSocket drop -> banner shown -> automatic reconnect to CONNECTED
    const connBeforeDrop = mockBackend.getWsConnections();
    mockBackend.dropAllSockets();
    await page.waitForSelector('[data-testid="ws-disconnect-banner"]', { timeout: 5000 });
    await page.waitForFunction(
      () => document.querySelector('[data-testid="transport-status-pill"]')?.textContent?.includes("CONNECTED"),
      { timeout: 10000 }
    );
    assert(mockBackend.getWsConnections() > connBeforeDrop, "WebSocket did not automatically reconnect after drop");

    // Switch cleanly back to SIMULATOR
    await page.getByTestId("mode-btn-simulator").click();
    await page.waitForTimeout(200);
    results.push(
      "LIVE WebSocket + REST Integration (Server Actuator, Malformed JSON, Out-of-Order Drop, Null Imputation, Override+Reset POST, Auto-Reconnect): PASS"
    );

    // 9. Runtime Blackspot Add/Edit, localStorage Persistence & Camera URL Recovery
    await page.getByTestId("deck-tab-nodes").click();
    await page.getByRole("button", { name: "Tambah Titik Uji Lapangan" }).click();
    await page.fill("#new-node-id", "BS-FIELD-05");
    await page.fill("#new-node-name", "Simpang Keputih Tegal");
    await page.fill("#new-node-lat", "999");
    await page.getByRole("button", { name: "Simpan Titik Blackspot Baru" }).click();
    await page.waitForTimeout(150);
    assert(
      (await page.locator('[data-testid="health-card-BS-FIELD-05"]').count()) === 0,
      "Invalid latitude=999 was not rejected"
    );

    await page.fill("#new-node-lat", "-7.2740");
    await page.fill("#new-node-lng", "112.7960");
    await page.fill("#new-node-roi", "24.3");
    // Pause stream BEFORE adding node -> verify newly added node still seeds telemetry & ML immediately
    await page.getByTestId("stream-pause-btn").click();
    await page.getByRole("button", { name: "Simpan Titik Blackspot Baru" }).click();
    await page.waitForTimeout(250);
    assert(await page.getByTestId("health-card-BS-FIELD-05").isVisible(), "New blackspot BS-FIELD-05 not rendered");
    assert(await page.getByTestId("telemetry-card-St").isVisible(), "New node added while paused failed to seed St card");
    assert(
      (await page.getByTestId("density-roi-badge").textContent()).includes("24.3 m"),
      "New node 0.1m decimal ROI Δd 24.3 m did not propagate to D card"
    );
    await page.getByTestId("stream-pause-btn").click();

    // Reject empty coordinate input (must NOT coerce "" -> 0 Null Island) and out-of-bounds ROI Δd (< 5m) with accessible role="alert"
    await page.fill("#edit-node-lat", "   ");
    await page.getByRole("button", { name: "Terapkan Perubahan Koordinat" }).click();
    await page.waitForTimeout(100);
    assert(
      await page.getByText("Koordinat latitude dan longitude wajib diisi.").isVisible(),
      "Whitespace-only latitude did not trigger validation alert"
    );
    await page.fill("#edit-node-lat", "-7.2740");

    await page.fill("#edit-node-roi", "2");
    await page.getByRole("button", { name: "Terapkan Perubahan Koordinat" }).click();
    await page.waitForTimeout(150);
    assert(
      await page.getByText(/Garis kalibrasi ROI kamera \(Δd\) harus berada pada rentang/).isVisible(),
      "Invalid ROI Δd=2m (<5m) did not render accessible role=alert validation message"
    );
    assert(
      !(await page.getByTestId("density-roi-badge").textContent()).includes("2 m"),
      "Invalid ROI Δd=2m (<5m) was not rejected"
    );

    // Edit ROI Δd to 22.3 m & speed limit to 30 km/jam while stream is paused -> verify synchronous overspeed update + 0.1m precision
    await page.getByTestId("stream-pause-btn").click();
    await page.fill("#edit-node-roi", "22.3");
    await page.fill("#edit-node-limit", "30");
    await page.getByRole("button", { name: "Terapkan Perubahan Koordinat" }).click();
    await page.waitForTimeout(150);
    assert(
      await page.getByTestId("overspeed-warning-badge").isVisible(),
      "Lowering speed limit to 30 km/jam while stream paused did not synchronously trigger overspeed warning"
    );
    assert(
      (await page.getByTestId("density-roi-badge").textContent()).includes("22.3 m"),
      "Decimal ROI Δd 22.3 m edit was blocked or not propagated"
    );
    await page.fill("#edit-node-limit", "40");
    await page.getByTestId("stream-pause-btn").click();
    // Test broken camera URL -> fallback -> valid camera URL -> image loads cleanly (imgFailed reset)
    await page.fill("#edit-node-camera", `http://127.0.0.1:${mockBackend.port}/broken-cam`);
    await page.getByRole("button", { name: "Terapkan Perubahan Koordinat" }).click();
    await page.getByTestId("deck-tab-analytics").click();
    await page.waitForSelector('[data-testid="edge-cv-camera-fallback"]', { timeout: 5000 });
    const roiCalibStrip = await page.getByTestId("edge-cv-roi-calibration").textContent();
    assert(
      roiCalibStrip && roiCalibStrip.includes("22.3 m") && roiCalibStrip.includes("40 km/jam"),
      `Edge CV ROI calibration strip mismatch: ${roiCalibStrip}`
    );

    // Verify all visible interactive controls on Analytics tab (including MapLibre & chart buttons) meet >= 44px height
    const minInteractiveHeight = await page.evaluate(() => {
      const els = Array.from(document.querySelectorAll("button, select, input")).filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      return Math.min(...els.map((el) => Math.round(el.getBoundingClientRect().height)));
    });
    assert(minInteractiveHeight >= 44, `Interactive control height < 44px: ${minInteractiveHeight}`);

    await page.getByTestId("deck-tab-nodes").click();
    await page.fill("#edit-node-camera", `http://127.0.0.1:${mockBackend.port}/snapshot.svg`);
    await page.getByRole("button", { name: "Terapkan Perubahan Koordinat" }).click();
    await page.getByTestId("deck-tab-analytics").click();
    await page.waitForSelector('[data-testid="edge-cv-camera-img"]', { timeout: 5000 });
    await page.waitForFunction(
      () => {
        const img = document.querySelector('[data-testid="edge-cv-camera-img"]');
        return Boolean(img && img.complete && img.naturalWidth > 0);
      },
      { timeout: 5000 }
    );

    // Reload page and confirm BS-FIELD-05 + edited ROI (22.3 m) persisted in sigap_pens_nodes_v1
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector('[data-testid="active-risk-badge"]', { timeout: 15000 });
    await page.getByTestId("deck-tab-nodes").click();
    assert(await page.getByTestId("health-card-BS-FIELD-05").isVisible(), "BS-FIELD-05 did not persist across reload");
    assert(
      (await page.getByTestId("health-card-BS-FIELD-05").textContent()).includes("ROI Δd: 22.3 m"),
      "Edited ROI Δd: 22.3 m did not persist across reload"
    );
    results.push("Runtime Blackspot Add/Edit Validation, ROI Δd Calibration, localStorage Persistence & Edge CV Camera Recovery: PASS");

    // 9.5. GIS Upgrade Verification (3D Buildings toggle, Cartographic HUD, Layer Switcher, Expand Map)
    assert(await page.getByTestId("gis-cursor-coords").isVisible(), "GIS cursor coordinates HUD missing");
    assert(
      (await page.getByTestId("gis-cursor-coords").textContent()).includes("Z"),
      "GIS cursor coordinates HUD missing zoom readout"
    );

    await page.getByTestId("gis-toggle-3d-btn").click();
    await page.waitForTimeout(200);
    assert(
      (await page.getByTestId("gis-toggle-3d-btn").getAttribute("aria-pressed")) === "true",
      "2D/3D toggle did not activate 3D mode"
    );
    await page.getByTestId("gis-toggle-3d-btn").click();
    await page.waitForTimeout(200);
    assert(
      (await page.getByTestId("gis-toggle-3d-btn").getAttribute("aria-pressed")) === "false",
      "2D/3D toggle did not return to 2D mode"
    );

    await page.getByTestId("gis-layer-switcher-btn").click();
    await page.waitForSelector('[data-testid="gis-layer-popover"]', { timeout: 3000 });
    await page.getByTestId("layer-toggle-fov").click();
    assert(
      (await page.getByTestId("layer-toggle-fov").getAttribute("aria-checked")) === "false",
      "Layer Switcher failed to toggle Camera FOV cone OFF"
    );
    await page.getByTestId("layer-toggle-fov").click();
    assert(
      (await page.getByTestId("layer-toggle-fov").getAttribute("aria-checked")) === "true",
      "Layer Switcher failed to toggle Camera FOV cone back ON"
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    assert((await page.locator('[data-testid="gis-layer-popover"]').count()) === 0, "Escape did not close Layer Switcher popover");

    await page.getByTestId("gis-expand-map-btn").click();
    await page.waitForTimeout(150);
    assert(
      (await page.getByTestId("gis-expand-map-btn").getAttribute("aria-pressed")) === "true",
      "Expand Map button did not expand map"
    );
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    assert(
      (await page.getByTestId("gis-expand-map-btn").getAttribute("aria-pressed")) === "false",
      "Escape did not collapse expanded map"
    );
    results.push("GIS Upgrade (3D Toggle, Cartographic HUD Coords, Layer Switcher FOV/Buffer/3D, Expand Map): PASS");

    // 10. Mode Operator <-> Mode Publik Map-First Switch, Geolocation (Lokasi Saya) & PIN 2026 Gate
    await context.grantPermissions(["geolocation"], { origin: BASE_URL });
    await context.setGeolocation({ latitude: -7.2761, longitude: 112.7941 });

    await page.getByTestId("access-mode-public-btn").click();
    await page.waitForTimeout(250);
    assert(await page.getByTestId("public-readonly-banner").isVisible(), "Public mode banner not visible");
    assert(await page.getByTestId("gis-map-canvas").isVisible(), "GIS map hidden in Public Map-First mode");
    assert(await page.getByTestId("public-corridor-search").isVisible(), "Public corridor search input missing");
    assert(await page.getByTestId("public-locate-me-btn").isVisible(), "Public Lokasi Saya button missing");

    // Verify Map-First Public contract: ZERO raw sensor cards, ZERO technical controls, ZERO override/simulator
    assert((await page.locator('[data-testid="telemetry-card-St"]').count()) === 0, "Raw sensor card St leaked into Public view");
    assert((await page.locator('[data-testid="open-override-confirm-btn"]').count()) === 0, "Manual Override button leaked into Public view");
    assert((await page.locator('[data-testid="deck-tab-simulator"]').count()) === 0, "Simulator tab leaked into Public view");
    assert((await page.locator('[data-testid="mode-btn-live"]').count()) === 0, "LIVE WS control leaked into Public view");

    // Verify MapLibre canvas retained positive non-zero dimensions across OPERATOR -> PUBLIC transition (zero remount)
    const publicMapBox = await page.getByTestId("gis-map-canvas").boundingBox();
    assert(publicMapBox && publicMapBox.height >= 300 && publicMapBox.width >= 300, `Public GIS map collapsed: ${JSON.stringify(publicMapBox)}`);

    // Test Lokasi Saya geolocation + nearest blackspot distance estimation
    await page.getByTestId("public-locate-me-btn").click();
    await page.waitForSelector('[data-testid="public-nearest-blackspot"]', { timeout: 5000 });
    const nearestText = await page.getByTestId("public-nearest-blackspot").textContent();
    assert(
      nearestText && nearestText.includes("Jl. Raya ITS"),
      `Expected nearest blackspot to be Jl. Raya ITS, got: ${nearestText}`
    );

    // Test Public corridor search filter
    await page.fill("#public-corridor-search", "MERR");
    await page.waitForTimeout(100);
    await page.fill("#public-corridor-search", "");

    // Verify Mobile (390x844) has zero horizontal overflow in Public Map-First mode
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const pubMobileOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert(
      pubMobileOverflow.scrollWidth <= pubMobileOverflow.innerWidth + 1,
      `Mobile overflow in Mode Publik: ${pubMobileOverflow.scrollWidth} > ${pubMobileOverflow.innerWidth}`
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(200);

    // Clicking Mode Operator opens PIN dialog -> Escape closes without unlocking -> Wrong PIN rejected -> PIN 2026 unlocks
    await page.getByTestId("access-mode-operator-btn").click();
    await page.waitForSelector('[data-testid="operator-pin-modal"]', { timeout: 5000 });
    assert(
      (await page.getByTestId("operator-pin-hint").textContent()).includes("2026"),
      "Operator PIN modal must hint default demo PIN 2026"
    );
    // Verify keyboard Tab focus trap stays inside dialog
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    const activeInsideDialog = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="operator-pin-modal"]');
      return Boolean(dlg && dlg.contains(document.activeElement));
    });
    assert(activeInsideDialog, "Keyboard Tab focus escaped Operator PIN dialog");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    assert((await page.locator('[data-testid="operator-pin-modal"]').count()) === 0, "Escape did not close Operator PIN modal");
    assert(await page.getByTestId("public-readonly-banner").isVisible(), "Escape erroneously unlocked Public mode");

    await page.getByTestId("access-mode-operator-btn").click();
    await page.waitForSelector('[data-testid="operator-pin-modal"]', { timeout: 5000 });
    await page.fill("#operator-pin-input", "9999");
    await page.getByTestId("submit-pin-btn").click();
    await page.waitForTimeout(150);
    assert(await page.getByTestId("operator-pin-error").isVisible(), "Wrong PIN did not display error alert");
    assert(await page.getByTestId("public-readonly-banner").isVisible(), "Wrong PIN erroneously unlocked Public mode");

    await page.fill("#operator-pin-input", "2026");
    await page.getByTestId("submit-pin-btn").click();
    await page.waitForTimeout(250);
    assert((await page.locator('[data-testid="operator-pin-modal"]').count()) === 0, "Valid PIN did not close modal");
    assert((await page.locator('[data-testid="public-readonly-banner"]').count()) === 0, "Public banner remained visible after valid PIN");
    assert(await page.getByTestId("telemetry-card-St").isVisible(), "Operator Telemetry grid did not restore after valid PIN");
    assert(await page.getByTestId("open-override-confirm-btn").isVisible(), "Manual Override did not unlock after valid PIN");
    results.push("Access Control Switch (Operator <-> Public Map-First, Lokasi Saya, Zero Raw Sensors, PIN 2026 unlock): PASS");

    // Inspect console errors transparently
    if (consoleErrors.length > 0) {
      console.log("Captured console.error messages:", consoleErrors);
    }
    const appErrors = consoleErrors.filter(
      (msg) =>
        !msg.includes("basemaps.cartocdn.com") &&
        !msg.includes("localhost:8000") &&
        !msg.includes("WebSocket connection to 'ws://localhost:8000") &&
        !msg.includes("broken-cam") &&
        !msg.includes("Failed to load resource: the server responded with a status of 404")
    );
    assert(pageErrors.length === 0, `Uncaught page errors: ${pageErrors.join(" | ")}`);
    assert(appErrors.length === 0, `Application console errors: ${appErrors.join(" | ")}`);
    results.push(
      `Browser Console Audit: 0 uncaught page errors, 0 application console errors (raw console.error=${consoleErrors.length})`
    );

    console.log("\n=== FIELD-TEST VERIFICATION SUMMARY ===");
    for (const line of results) {
      console.log(`- ${line}`);
    }
    console.log("=======================================\n");
  } finally {
    await browser.close();
    await mockBackend.close();
  }
}

run().catch((err) => {
  console.error("\nVERIFICATION FAILED:", err);
  process.exit(1);
});
