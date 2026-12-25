import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BLACKSPOTS } from "@/config/blackspots";
import { BAB4_CSV_HEADERS, buildBab4Csv, escapeCsvCell } from "@/lib/exportBab4";
import {
  applyRiskHysteresis,
  buildActuatorPayload,
  evaluateRiskML,
  evaluateSpeedCompliance,
  fuseAndImputeFeatures,
  IMPUTATION_STALENESS_TTL_MS,
  sanitizeIncomingLiveMessage,
} from "@/lib/fusionEngine";
import { buildBab4JsonBundle } from "@/lib/exportBab4";
import {
  buildCameraFovConePolygon,
  buildCirclePolygon,
  computeSegmentBearingDeg,
  formatDistanceId,
  haversineDistanceMeters,
} from "@/lib/geoSpatial";
import { pushRingBuffer } from "@/lib/ringBuffer";
import { generateSimulatorTick } from "@/lib/simulatorEngine";
import {
  computeBackoffDelayMs,
  dispatchLiveActuatorReset,
} from "@/lib/transport/websocketClient";
import {
  DEFAULT_OPERATOR_PIN,
  LEGACY_NODES_STORAGE_KEY,
  NODES_STORAGE_KEY,
  useTrafficStore,
} from "@/store/useTrafficStore";
import type { BlackspotNode, FaultInjectionState } from "@/types/telemetry";

describe("Ring Buffer Memory Bounds", () => {
  it("caps length at configured capacity and retains newest samples", () => {
    let buf: number[] = [];
    for (let i = 1; i <= 1000; i += 1) {
      buf = pushRingBuffer(buf, i, 600);
    }
    expect(buf).toHaveLength(600);
    expect(buf[0]).toBe(401);
    expect(buf[599]).toBe(1000);
  });

  it("handles zero capacity gracefully", () => {
    expect(pushRingBuffer([1, 2], 3, 0)).toEqual([]);
  });
});

describe("Data Fusion & Missing Value Imputation", () => {
  it("applies LOCF within 30s TTL when DHT22 drops T and RH to null/NaN", () => {
    const t0 = 1_700_000_000_000;
    const initial = fuseAndImputeFeatures({
      weather: { T: 31.4, RH: 76.2, L: 18000, R: 0.0 },
      vision: { D: 15, St: 44.5 },
      cache: {},
      nowMs: t0,
    });
    expect(initial.imputedFields).toEqual([]);
    expect(initial.method).toBe("NONE");

    const dropped = fuseAndImputeFeatures({
      weather: { T: null, RH: Number.NaN, L: 17500, R: 0.2 },
      vision: { D: 16, St: 43.0 },
      cache: initial.nextCache,
      nowMs: t0 + 10_000,
    });

    expect(dropped.imputedFields).toEqual(["T", "RH"]);
    expect(dropped.method).toBe("LOCF");
    expect(dropped.features.T).toBe(31.4);
    expect(dropped.features.RH).toBe(76.2);
  });

  it("falls back to safe physical defaults after staleness TTL expires and rejects out-of-range values", () => {
    const t0 = 1_700_000_000_000;
    const seeded = fuseAndImputeFeatures({
      weather: { T: 29.0, RH: 80.0, L: 5000, R: 2.0 },
      vision: { D: 20, St: 40.0 },
      cache: {},
      nowMs: t0,
    });

    const stale = fuseAndImputeFeatures({
      weather: { T: 199.5, RH: -12, L: 5000, R: 2.0 },
      vision: { D: 20, St: 40.0 },
      cache: seeded.nextCache,
      nowMs: t0 + IMPUTATION_STALENESS_TTL_MS + 5_000,
    });

    expect(stale.imputedFields).toEqual(["T", "RH"]);
    expect(stale.method).toBe("DEFAULT_FALLBACK");
    expect(stale.features.T).toBe(30.0);
    expect(stale.features.RH).toBe(72.0);
  });

  it("sanitizes malformed or partial live WebSocket payloads without throwing", () => {
    expect(sanitizeIncomingLiveMessage(null, {}, {}, {})).toBeNull();
    expect(sanitizeIncomingLiveMessage("invalid-json", {}, {}, {})).toBeNull();
    expect(sanitizeIncomingLiveMessage({ T: 30 }, {}, {}, {})).toBeNull();

    const partial = sanitizeIncomingLiveMessage(
      { node_id: "BS-PENS-01", T: null, RH: 82, R: 12.5 },
      {},
      { "BS-PENS-01": 50 },
      {}
    );
    expect(partial).not.toBeNull();
    expect(partial!.frame.fusion_meta.imputed_fields).toContain("T");
    expect(partial!.frame.fusion_meta.imputed_fields).toContain("L");
    expect(partial!.frame.fusion_meta.imputed_fields).toContain("D");
    expect(partial!.frame.fusion_meta.imputed_fields).toContain("St");
  });

  it("preserves valid server actuator payload, respects features.fps=0, ignores heartbeats, and sanitizes corrupt ML subfields", () => {
    // Heartbeat / pong control frames must be ignored cleanly
    expect(
      sanitizeIncomingLiveMessage({ type: "heartbeat", timestamp: "2026-12-05T15:30:00Z" }, {}, {}, {})
    ).toBeNull();
    expect(sanitizeIncomingLiveMessage({ type: "pong" }, {}, {}, {})).toBeNull();

    // Valid server actuator + features.fps=0 + malformed contributing_factors & NaN probabilities
    const result = sanitizeIncomingLiveMessage(
      {
        type: "telemetry_fused",
        payload: {
          node_id: "BS-PENS-01",
          sensor_timestamp: "2026-12-05T15:30:05.000Z",
          features: {
            T: 26.2,
            RH: 88.0,
            L: 350,
            R: 18.0,
            D: 40,
            St: 48.0,
            fps: 0,
          },
          ml_prediction: {
            model_name: "XGBoost-Live",
            risk_level: "High",
            confidence: 89.5,
            probabilities: {
              Low: Number.NaN,
              Moderate: 10.5,
              High: 89.5,
              Critical: Number.POSITIVE_INFINITY,
            },
            contributing_factors: [
              null,
              { feature: "INVALID_KEY", label: "bad", impact_score: 0.5 },
              { feature: "R", label: "Hujan deras dari server", impact_score: 0.42 },
            ],
          },
          actuator: {
            command_id: "srv-cmd-42",
            node_id: "BS-PENS-01",
            risk_level: "Critical",
            buzzer_active: true,
            led_message: "PENUTUPAN JALUR DARURAT OLEH SERVER",
            triggered_by: "MANUAL_OVERRIDE",
            timestamp: "2026-12-05T15:30:05.000Z",
          },
        },
      },
      {},
      { "BS-PENS-01": 50 },
      {}
    );

    expect(result).not.toBeNull();
    // Must preserve server actuator when no local override is active
    expect(result!.frame.actuator.command_id).toBe("srv-cmd-42");
    expect(result!.frame.actuator.buzzer_active).toBe(true);
    expect(result!.frame.actuator.led_message).toBe("PENUTUPAN JALUR DARURAT OLEH SERVER");
    expect(result!.frame.actuator.triggered_by).toBe("MANUAL_OVERRIDE");

    // Must respect features.fps = 0 instead of hardcoding 22.0
    expect(result!.frame.node_health.edge_cv_fps).toBe(0);

    // Must filter malformed contributing_factors and non-finite probabilities
    expect(result!.frame.ml_prediction.contributing_factors).toHaveLength(1);
    expect(result!.frame.ml_prediction.contributing_factors[0]!.feature).toBe("R");
    expect(Number.isFinite(result!.frame.ml_prediction.probabilities.Low)).toBe(true);
    expect(Number.isFinite(result!.frame.ml_prediction.probabilities.Critical)).toBe(true);
  });
});

describe("ML Risk Escalation & Actuator Rules (Tabel 3.2)", () => {
  it("classifies Low -> Moderate -> High -> Critical and enforces buzzer rules", () => {
    const low = evaluateRiskML(
      {
        T: 31.5,
        RH: 64,
        L: 20000,
        L_adc: 3600,
        R: 0,
        rain_level: "KERING",
        D: 11,
        vehicle_breakdown: { motor: 7, mobil: 3, truk_bus: 1 },
        St: 42,
      },
      50
    );
    expect(low.risk_level).toBe("Low");

    const moderate = evaluateRiskML(
      {
        T: 29.0,
        RH: 80,
        L: 3200,
        L_adc: 2800,
        R: 3.2,
        rain_level: "GERIMIS",
        D: 30,
        vehicle_breakdown: { motor: 18, mobil: 9, truk_bus: 3 },
        St: 36,
      },
      50
    );
    expect(moderate.risk_level).toBe("Moderate");

    const high = evaluateRiskML(
      {
        T: 26.5,
        RH: 89,
        L: 520,
        L_adc: 2200,
        R: 18.5,
        rain_level: "SEDANG",
        D: 43,
        vehicle_breakdown: { motor: 25, mobil: 13, truk_bus: 5 },
        St: 51,
      },
      50
    );
    expect(high.risk_level).toBe("High");

    const critical = evaluateRiskML(
      {
        T: 24.5,
        RH: 96,
        L: 120,
        L_adc: 1650,
        R: 38.0,
        rain_level: "LEBAT",
        D: 58,
        vehicle_breakdown: { motor: 34, mobil: 17, truk_bus: 7 },
        St: 66,
      },
      50
    );
    expect(critical.risk_level).toBe("Critical");

    // Verify probabilities sum to 100%
    const sum =
      critical.probabilities.Low +
      critical.probabilities.Moderate +
      critical.probabilities.High +
      critical.probabilities.Critical;
    expect(Math.round(sum)).toBe(100);

    // Tabel 3.2 actuator verification: High => LED only (buzzer OFF), Critical => LED + Buzzer ON
    const highActuator = buildActuatorPayload({
      nodeId: "BS-PENS-01",
      riskLevel: "High",
      features: {
        T: 26.5,
        RH: 89,
        L: 520,
        L_adc: 2200,
        R: 18.5,
        rain_level: "SEDANG",
        D: 43,
        vehicle_breakdown: { motor: 25, mobil: 13, truk_bus: 5 },
        St: 51,
      },
      timestamp: "2026-12-05T15:00:00.000Z",
    });
    expect(highActuator.buzzer_active).toBe(false);
    expect(highActuator.led_message.length).toBeGreaterThan(10);

    const critActuator = buildActuatorPayload({
      nodeId: "BS-PENS-01",
      riskLevel: "Critical",
      features: {
        T: 24.5,
        RH: 96,
        L: 120,
        L_adc: 1650,
        R: 38.0,
        rain_level: "LEBAT",
        D: 58,
        vehicle_breakdown: { motor: 34, mobil: 17, truk_bus: 7 },
        St: 66,
      },
      timestamp: "2026-12-05T15:00:00.000Z",
    });
    expect(critActuator.buzzer_active).toBe(true);
  });

  it("suppresses Critical acoustic buzzer on empty road (D=0) during heavy rain while keeping LED warning active", () => {
    const emptyRoadStormFeatures = {
      T: 24.5,
      RH: 96,
      L: 120,
      L_adc: 1650,
      R: 38.0,
      rain_level: "LEBAT" as const,
      D: 0,
      vehicle_breakdown: { motor: 0, mobil: 0, truk_bus: 0 },
      St: 0,
    };

    const ml = evaluateRiskML(emptyRoadStormFeatures, 50);
    expect(ml.risk_level).toBe("High");
    expect(ml.probabilities.Critical).toBe(0);

    const actuator = buildActuatorPayload({
      nodeId: "BS-PENS-01",
      riskLevel: ml.risk_level,
      features: emptyRoadStormFeatures,
      timestamp: "2026-12-25T15:00:00.000Z",
      speedLimitKmh: 50,
    });
    expect(actuator.buzzer_active).toBe(false);
    expect(actuator.led_message).toBe("WASPADA JALAN LICIN - KURANGI KECEPATAN");
  });

  it("applies 3-tick temporal hysteresis and 10s cooldown on speeding vehicle (D>=1, St>60) in heavy rain", () => {
    const singleSpeedingMotorStorm = {
      T: 25.0,
      RH: 94,
      L: 180,
      L_adc: 1750,
      R: 32.0,
      rain_level: "LEBAT" as const,
      D: 1,
      vehicle_breakdown: { motor: 1, mobil: 0, truk_bus: 0 },
      St: 65.0,
    };

    const ml = evaluateRiskML(singleSpeedingMotorStorm, 50);
    expect(ml.risk_level).toBe("Critical");

    // Ticks 1 & 2 stay High to suppress single-frame tracking glitches
    const t1 = applyRiskHysteresis({ rawRisk: ml.risk_level, vehicleCount: 1, nowMs: 1_000 });
    expect(t1.effectiveRisk).toBe("High");
    const t2 = applyRiskHysteresis({
      rawRisk: ml.risk_level,
      vehicleCount: 1,
      nowMs: 2_000,
      prev: t1.nextState,
    });
    expect(t2.effectiveRisk).toBe("High");

    // Tick 3 promotes to Critical
    const t3 = applyRiskHysteresis({
      rawRisk: ml.risk_level,
      vehicleCount: 1,
      nowMs: 3_000,
      prev: t2.nextState,
    });
    expect(t3.effectiveRisk).toBe("Critical");

    // Cooldown holds Critical while vehicles remain present within 10s window
    const t4 = applyRiskHysteresis({
      rawRisk: "High",
      vehicleCount: 2,
      nowMs: 8_000,
      prev: t3.nextState,
    });
    expect(t4.effectiveRisk).toBe("Critical");

    // Empty road (D=0) releases Critical immediately to avoid empty-road buzzer alarm
    const t5 = applyRiskHysteresis({
      rawRisk: "High",
      vehicleCount: 0,
      nowMs: 9_000,
      prev: t4.nextState,
    });
    expect(t5.effectiveRisk).toBe("High");
  });
});

describe("Field-Test Simulator & Fault Injections", () => {
  const noFaults: FaultInjectionState = {
    dht22Drop: false,
    esp32Offline: false,
    edgeCvPaused: false,
    latencySpike: false,
    wsDisconnected: false,
  };

  it("injects DHT22 dropout, ESP32 offline, Edge CV pause, and latency spike cleanly", () => {
    const t0 = 1_700_000_000_000;
    const base = generateSimulatorTick({
      nodes: DEFAULT_BLACKSPOTS,
      selectedNodeId: "BS-PENS-01",
      preset: "LOW",
      faults: noFaults,
      tick: 1,
      caches: {},
      lastSeenByNode: {},
      manualOverrides: {},
      nowMs: t0,
    });

    const faulted = generateSimulatorTick({
      nodes: DEFAULT_BLACKSPOTS,
      selectedNodeId: "BS-PENS-01",
      preset: "HIGH",
      faults: {
        ...noFaults,
        dht22Drop: true,
        esp32Offline: true,
        edgeCvPaused: true,
        latencySpike: true,
      },
      tick: 2,
      caches: base.nextCaches,
      lastSeenByNode: base.nextLastSeen,
      manualOverrides: {},
      nowMs: t0 + 1000,
    });

    const targetFrame = faulted.frames.find((f) => f.node_id === "BS-PENS-01")!;
    expect(targetFrame.fusion_meta.imputed_fields).toEqual(
      expect.arrayContaining(["T", "RH", "L", "R", "D", "St"])
    );
    expect(targetFrame.node_health.esp32_status).toBe("OFFLINE");
    expect(targetFrame.node_health.edge_cv_fps).toBe(0);
    expect(targetFrame.fusion_meta.e2e_latency_ms).toBeGreaterThanOrEqual(860);
  });

  it("maps every simulator preset consistently across 10 consecutive ticks", () => {
    const expected = [
      ["LOW", "Low", false],
      ["MODERATE", "Moderate", false],
      ["HIGH", "High", false],
      ["CRITICAL", "Critical", true],
    ] as const;

    for (const [preset, riskLevel, buzzerExpected] of expected) {
      for (let tick = 0; tick < 10; tick += 1) {
        const res = generateSimulatorTick({
          nodes: DEFAULT_BLACKSPOTS,
          selectedNodeId: "BS-PENS-01",
          preset,
          faults: noFaults,
          tick,
          caches: {},
          lastSeenByNode: {},
          manualOverrides: {},
        });
        const frame = res.frames.find((f) => f.node_id === "BS-PENS-01")!;
        expect(frame.ml_prediction.risk_level).toBe(riskLevel);
        expect(frame.actuator.buzzer_active).toBe(buzzerExpected);
      }
    }
  });
});

describe("Bab 4 CSV Export Standard & WebSocket Backoff", () => {
  it("exports exact 18 columns with RFC 4180 escaping and zero undefined cells", () => {
    const tick = generateSimulatorTick({
      nodes: DEFAULT_BLACKSPOTS,
      selectedNodeId: "BS-PENS-01",
      preset: "CRITICAL",
      faults: {
        dht22Drop: false,
        esp32Offline: false,
        edgeCvPaused: false,
        latencySpike: false,
        wsDisconnected: false,
      },
      tick: 1,
      caches: {},
      lastSeenByNode: {},
      manualOverrides: {
        "BS-PENS-01": {
          active: true,
          risk_level: "Critical",
          buzzer_active: true,
          led_message: 'AWAS, JALAN "LICIN", KURANGI KECEPATAN',
          activated_at: "2026-12-05T15:00:00.000Z",
          operator_note: "Test",
        },
      },
    });

    const nodesById: Record<string, BlackspotNode> = {};
    for (const n of DEFAULT_BLACKSPOTS) nodesById[n.node_id] = n;

    const csv = buildBab4Csv(tick.frames, nodesById);
    const lines = csv.split("\r\n");
    expect(lines[0]).toBe(BAB4_CSV_HEADERS.join(","));
    expect(BAB4_CSV_HEADERS).toHaveLength(18);
    expect(csv).not.toContain("undefined");
    expect(csv).not.toContain("[object Object]");
    expect(csv).toContain('"AWAS, JALAN ""LICIN"", KURANGI KECEPATAN"');
    expect(escapeCsvCell(undefined)).toBe("");
    expect(escapeCsvCell(Number.NaN)).toBe("");
  });

  it("computes bounded exponential backoff delays up to 30s", () => {
    const d0 = computeBackoffDelayMs(0, undefined, 0.5);
    const d1 = computeBackoffDelayMs(1, undefined, 0.5);
    const d2 = computeBackoffDelayMs(2, undefined, 0.5);
    const d10 = computeBackoffDelayMs(10, undefined, 0.5);
    expect(d0).toBe(1000);
    expect(d1).toBe(2000);
    expect(d2).toBe(4000);
    expect(d10).toBe(30_000);
  });
});

describe("LIVE Mode Store Resilience & Actuator Reset Dispatch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useTrafficStore.setState({
      nodes: DEFAULT_BLACKSPOTS,
      selectedNodeId: DEFAULT_BLACKSPOTS[0]!.node_id,
      accessMode: "OPERATOR",
      pinModalOpen: false,
      mode: "SIMULATOR",
      latestByNode: {},
      historyByNode: {},
      incidentLogs: [],
      actuatorCommands: [],
      manualOverrides: {},
      imputationCaches: {},
      apiUrl: "http://localhost:8000",
      wsUrl: "ws://localhost:8000/ws/telemetry",
    });
  });

  it("drops out-of-order stale LIVE frames instead of overwriting newer Critical alerts", () => {
    const store = useTrafficStore.getState();
    store.setMode("LIVE");

    // Newer Critical frame at T+10s
    store.ingestRawLiveMessage({
      type: "telemetry_fused",
      payload: {
        node_id: "BS-PENS-01",
        sensor_timestamp: "2026-12-05T15:30:10.000Z",
        features: { T: 24.5, RH: 96, L: 110, R: 40.0, D: 58, St: 66 },
        ml_prediction: {
          model_name: "XGBoost-Live",
          risk_level: "Critical",
          confidence: 95.0,
          probabilities: { Low: 1, Moderate: 1, High: 3, Critical: 95 },
          contributing_factors: [{ feature: "R", label: "Hujan deras", impact_score: 0.6 }],
        },
        actuator: {
          command_id: "srv-crit-10",
          node_id: "BS-PENS-01",
          risk_level: "Critical",
          buzzer_active: true,
          led_message: "BAHAYA KRITIS",
          triggered_by: "AUTO_ML",
          timestamp: "2026-12-05T15:30:10.000Z",
        },
      },
    });

    // Delayed out-of-order Low frame at T+2s
    store.ingestRawLiveMessage({
      type: "telemetry_fused",
      payload: {
        node_id: "BS-PENS-01",
        sensor_timestamp: "2026-12-05T15:30:02.000Z",
        features: { T: 31.5, RH: 64, L: 20000, R: 0.0, D: 10, St: 40 },
        ml_prediction: {
          model_name: "XGBoost-Live",
          risk_level: "Low",
          confidence: 92.0,
          probabilities: { Low: 92, Moderate: 5, High: 2, Critical: 1 },
          contributing_factors: [{ feature: "T", label: "Cerah", impact_score: 0.1 }],
        },
      },
    });

    const latest = useTrafficStore.getState().latestByNode["BS-PENS-01"]!;
    expect(latest.ml_prediction.risk_level).toBe("Critical");
    expect(latest.actuator.buzzer_active).toBe(true);
    expect(latest.sensor_timestamp).toBe("2026-12-05T15:30:10.000Z");
    expect(useTrafficStore.getState().incidentLogs).toHaveLength(0);
  });

  it("dispatches POST /api/v1/alerts/reset when resetting manual override in LIVE mode", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);

    const directRes = await dispatchLiveActuatorReset("http://127.0.0.1:8000/", "BS-PENS-01");
    expect(directRes.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/api/v1/alerts/reset",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ node_id: "BS-PENS-01" }),
      })
    );

    fetchMock.mockClear();
    const store = useTrafficStore.getState();
    store.setMode("LIVE");
    store.setBackendEndpoints("ws://127.0.0.1:8000/ws/telemetry", "http://127.0.0.1:8000");

    await store.resetManualOverride("BS-PENS-01");
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8000/api/v1/alerts/reset",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ node_id: "BS-PENS-01" }),
      })
    );
    expect(useTrafficStore.getState().overrideFeedback).toContain("AUTO_ML");
  });

  it("evaluates St vs speed_limit_kmh accurately including exact and rounding boundaries", () => {
    // Within limit & exact boundary
    expect(evaluateSpeedCompliance(42.3, 50)).toMatchObject({
      isOverLimit: false,
      deltaKmh: -7.7,
      severity: "SAFE",
      detailText: "Dalam batas aman (50 km/jam)",
    });
    expect(evaluateSpeedCompliance(50.0, 50)).toMatchObject({
      isOverLimit: false,
      deltaKmh: 0,
      severity: "SAFE",
    });
    // Float 50.04 rounds to 50.0 -> must NOT falsely report +0.0 km/jam over limit
    expect(evaluateSpeedCompliance(50.04, 50).isOverLimit).toBe(false);

    // Warning overspeed (< 10 km/jam above limit)
    expect(evaluateSpeedCompliance(56.4, 50)).toMatchObject({
      isOverLimit: true,
      deltaKmh: 6.4,
      severity: "WARNING",
      detailText: "+6.4 km/jam di atas batas (50 km/jam)",
    });

    // Severe overspeed (>= 10 km/jam above limit) + invalid speed limit fallback
    expect(evaluateSpeedCompliance(64.2, 50)).toMatchObject({
      isOverLimit: true,
      deltaKmh: 14.2,
      severity: "SEVERE",
      detailText: "+14.2 km/jam di atas batas (50 km/jam)",
    });
    expect(evaluateSpeedCompliance(55.0, Number.NaN).speedLimitKmh).toBe(50);

    // Dry-corridor severe overspeed escalates ML risk above Low and surfaces St explainability
    const dryOverspeed = evaluateRiskML(
      {
        T: 31.2,
        RH: 64,
        L: 18500,
        L_adc: 3550,
        R: 0,
        rain_level: "KERING",
        D: 14,
        vehicle_breakdown: { motor: 9, mobil: 4, truk_bus: 1 },
        St: 72.0,
      },
      50
    );
    expect(dryOverspeed.risk_level).not.toBe("Low");
    expect(
      dryOverspeed.contributing_factors.some(
        (f) => f.feature === "St" && f.label.includes("+22.0 km/jam di atas batas 50 km/jam")
      )
    ).toBe(true);
  });

  it("migrates legacy sigap_its_nodes_v1 storage to sigap_pens_nodes_v1 and sanitizes roi_distance_m", () => {
    const storeMap = new Map<string, string>();
    const localStorageMock = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
    };
    vi.stubGlobal("window", { localStorage: localStorageMock });

    storeMap.set(
      LEGACY_NODES_STORAGE_KEY,
      JSON.stringify([
        {
          node_id: "BS-PENS-01",
          location_name: "Jl. Raya ITS (Depan Kampus PENS)",
          corridor_name: "Koridor Sukolilo - ITS",
          latitude: -7.2758,
          longitude: 112.7939,
          speed_limit_kmh: 45,
          // Missing roi_distance_m -> should inherit BS-PENS-01 default (20m)
        },
        {
          node_id: "BS-CUSTOM-99",
          location_name: "Uji Kalibrasi ROI Custom",
          latitude: -7.28,
          longitude: 112.79,
          speed_limit_kmh: 55,
          roi_distance_m: 23.5,
        },
      ])
    );

    useTrafficStore.getState().hydrateStoredNodes();
    const hydrated = useTrafficStore.getState().nodes;
    expect(hydrated).toHaveLength(2);
    expect(hydrated[0]!.speed_limit_kmh).toBe(45);
    expect(hydrated[0]!.roi_distance_m).toBe(20);
    expect(hydrated[1]!.roi_distance_m).toBe(23.5);
    expect(storeMap.has(NODES_STORAGE_KEY)).toBe(true);
    expect(storeMap.has(LEGACY_NODES_STORAGE_KEY)).toBe(false);

    const bundle = buildBab4JsonBundle({
      frames: [],
      nodes: hydrated,
      incidents: [],
      actuatorCommands: [],
    });
    expect(bundle.system_name).toBe("SIGAP-PENS");
  });

  it("recovers from corrupt primary localStorage, deduplicates node_id, sanitizes segment_coordinates, and seeds nodes added while paused", () => {
    const storeMap = new Map<string, string>();
    const localStorageMock = {
      getItem: (k: string) => storeMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storeMap.set(k, v);
      },
      removeItem: (k: string) => {
        storeMap.delete(k);
      },
    };
    vi.stubGlobal("window", { localStorage: localStorageMock });

    // Seed frames BEFORE hydration to verify post-seed hydration sync
    useTrafficStore.getState().initializeSeedFrame();

    // Corrupt primary JSON + valid legacy array containing duplicate IDs, out-of-range ROI, and bogus segment_coordinates
    storeMap.set(NODES_STORAGE_KEY, "{corrupt-json");
    storeMap.set(
      LEGACY_NODES_STORAGE_KEY,
      JSON.stringify([
        {
          node_id: "BS-PENS-01",
          location_name: "Koridor PENS Utama",
          latitude: -7.2758,
          longitude: 112.7939,
          speed_limit_kmh: 50,
          roi_distance_m: -15,
          segment_coordinates: [
            [999, 999],
            [1000, 1000],
          ],
        },
        {
          node_id: "bs-pens-01",
          location_name: "Duplicate Case-Insensitive",
          latitude: -7.276,
          longitude: 112.794,
          speed_limit_kmh: 60,
          roi_distance_m: 30,
        },
        {
          node_id: "BS-HYDRATED-88",
          location_name: "Hydrated Custom Node",
          latitude: -7.281,
          longitude: 112.785,
          speed_limit_kmh: 45,
          roi_distance_m: 22.3,
        },
      ])
    );

    useTrafficStore.getState().hydrateStoredNodes();
    const afterHydrate = useTrafficStore.getState();
    expect(afterHydrate.nodes).toHaveLength(2);
    expect(afterHydrate.nodes[0]!.roi_distance_m).toBe(20);
    expect(
      afterHydrate.nodes[0]!.segment_coordinates.every(
        (pt) => pt[0] >= -180 && pt[0] <= 180 && pt[1] >= -90 && pt[1] <= 90
      )
    ).toBe(true);
    expect(afterHydrate.nodes[1]!.roi_distance_m).toBe(22.3);
    expect(afterHydrate.latestByNode["BS-HYDRATED-88"]).toBeDefined();
    expect(storeMap.has(LEGACY_NODES_STORAGE_KEY)).toBe(false);

    // Adding a node while 1 Hz stream is paused must still seed its initial frame immediately
    useTrafficStore.getState().setStreamPaused(true);
    useTrafficStore.getState().addBlackspotNode({
      node_id: "BS-PAUSED-09",
      location_name: "Simpang Uji Saat Jeda",
      corridor_name: "Koridor PENS",
      latitude: -7.277,
      longitude: 112.792,
      speed_limit_kmh: 40,
      roi_distance_m: 18.7,
      camera_stream_url: "",
      esp32_device_id: "esp32-paused-09",
      edge_cv_device_id: "edge-cv-paused-09",
      segment_coordinates: [
        [112.79, -7.277],
        [112.792, -7.277],
      ],
    });
    expect(useTrafficStore.getState().latestByNode["BS-PAUSED-09"]).toBeDefined();
    useTrafficStore.getState().setStreamPaused(false);

    // resetDefaultNodes must be blocked in PUBLIC mode and restore 4 defaults in OPERATOR mode
    useTrafficStore.getState().switchToPublicMode();
    useTrafficStore.getState().resetDefaultNodes();
    expect(useTrafficStore.getState().nodes).toHaveLength(3);

    useTrafficStore.getState().unlockOperatorMode(DEFAULT_OPERATOR_PIN);
    useTrafficStore.getState().resetDefaultNodes();
    expect(useTrafficStore.getState().nodes).toHaveLength(DEFAULT_BLACKSPOTS.length);
    expect(storeMap.has(NODES_STORAGE_KEY)).toBe(false);
  });

  it("generates accurate LED messages for dry-corridor overspeed and low-light without rain", () => {
    const drySpeedLed = buildActuatorPayload({
      nodeId: "BS-PENS-01",
      riskLevel: "High",
      features: {
        T: 31.0,
        RH: 65.0,
        L: 450,
        L_adc: 2100,
        R: 0.0,
        rain_level: "KERING",
        D: 12,
        vehicle_breakdown: { motor: 7, mobil: 4, truk_bus: 1 },
        St: 74.0,
      },
      timestamp: "2026-12-06T03:00:00.000Z",
      speedLimitKmh: 50,
    });
    expect(drySpeedLed.led_message).toContain("KECEPATAN TINGGI");
    expect(drySpeedLed.buzzer_active).toBe(false);

    const dryDarkCritLed = buildActuatorPayload({
      nodeId: "BS-PENS-01",
      riskLevel: "Critical",
      features: {
        T: 27.0,
        RH: 82.0,
        L: 140,
        L_adc: 1700,
        R: 0.0,
        rain_level: "KERING",
        D: 52,
        vehicle_breakdown: { motor: 32, mobil: 15, truk_bus: 5 },
        St: 68.0,
      },
      timestamp: "2026-12-06T03:00:00.000Z",
      speedLimitKmh: 50,
    });
    expect(dryDarkCritLed.led_message).not.toContain("HUJAN DERAS");
    expect(dryDarkCritLed.buzzer_active).toBe(true);
  });

  it("enforces Mode Publik (Read-Only) mutation locks and unlocks only with valid Operator PIN", async () => {
    const store = useTrafficStore.getState();
    store.initializeSeedFrame();
    expect(store.accessMode).toBe("OPERATOR");

    // Seed an incident log so we can verify clearIncidentLogs is also blocked in PUBLIC mode
    useTrafficStore.getState().setSimPreset("CRITICAL");
    expect(useTrafficStore.getState().incidentLogs.length).toBeGreaterThan(0);
    const logsCountBefore = useTrafficStore.getState().incidentLogs.length;

    // Switch to Mode Publik (Read-Only)
    useTrafficStore.getState().switchToPublicMode();
    expect(useTrafficStore.getState().accessMode).toBe("PUBLIC");

    // Every mutating action must be rejected while in PUBLIC mode
    useTrafficStore.getState().setMode("LIVE");
    expect(useTrafficStore.getState().mode).toBe("SIMULATOR");

    useTrafficStore.getState().setSimPreset("LOW");
    expect(useTrafficStore.getState().simPreset).toBe("CRITICAL");

    useTrafficStore.getState().toggleFault("dht22Drop");
    expect(useTrafficStore.getState().faults.dht22Drop).toBe(false);

    useTrafficStore.getState().setBackendEndpoints("ws://evil:9999/ws", "http://evil:9999");
    expect(useTrafficStore.getState().wsUrl).toBe("ws://localhost:8000/ws/telemetry");

    await useTrafficStore.getState().activateManualOverride({
      nodeId: "BS-PENS-01",
      riskLevel: "Critical",
      buzzerActive: true,
      ledMessage: "UNAUTHORIZED",
      operatorNote: "",
    });
    expect(useTrafficStore.getState().manualOverrides["BS-PENS-01"]).toBeUndefined();

    useTrafficStore.getState().updateBlackspotNode("BS-PENS-01", { roi_distance_m: 99 });
    expect(
      useTrafficStore.getState().nodes.find((n) => n.node_id === "BS-PENS-01")!.roi_distance_m
    ).toBe(20);

    useTrafficStore.getState().clearIncidentLogs();
    expect(useTrafficStore.getState().incidentLogs.length).toBe(logsCountBefore);

    // Passive 1 Hz simulator stream & node selection must continue working in PUBLIC mode
    const tickBefore = useTrafficStore.getState().simTick;
    useTrafficStore.getState().stepSimulator();
    expect(useTrafficStore.getState().simTick).toBe(tickBefore + 1);
    useTrafficStore.getState().setSelectedNodeId("BS-MERR-02");
    expect(useTrafficStore.getState().selectedNodeId).toBe("BS-MERR-02");

    // Invalid PINs must be rejected; valid PIN (2026) unlocks OPERATOR mode
    expect(useTrafficStore.getState().unlockOperatorMode("")).toBe(false);
    expect(useTrafficStore.getState().unlockOperatorMode("0000")).toBe(false);
    expect(useTrafficStore.getState().accessMode).toBe("PUBLIC");

    expect(useTrafficStore.getState().unlockOperatorMode(` ${DEFAULT_OPERATOR_PIN} `)).toBe(true);
    expect(useTrafficStore.getState().accessMode).toBe("OPERATOR");
  });

  it("computes accurate Haversine distance, road bearing, Risk Buffer, and Camera FOV cone polygons", () => {
    const pens = DEFAULT_BLACKSPOTS[0]!;
    const merr = DEFAULT_BLACKSPOTS[1]!;

    // Real distance between PENS (-7.2758, 112.7939) and MERR (-7.2815, 112.7812) is ~1.53 km
    const dist = haversineDistanceMeters(pens.latitude, pens.longitude, merr.latitude, merr.longitude);
    expect(dist).toBeGreaterThan(1400);
    expect(dist).toBeLessThan(1700);
    expect(formatDistanceId(420)).toBe("420 m");
    expect(formatDistanceId(1530)).toBe("1.53 km");

    // Bearing along MERR (north-to-south) should be roughly southbound (~170..190 deg)
    const merrBearing = computeSegmentBearingDeg(merr.segment_coordinates, merr.longitude, merr.latitude);
    expect(merrBearing).toBeGreaterThan(165);
    expect(merrBearing).toBeLessThan(195);

    // Risk buffer circle closes properly and has radius ~180m
    const bufPoly = buildCirclePolygon(pens.latitude, pens.longitude, 180, 24);
    const bufRing = bufPoly.coordinates[0]!;
    expect(bufRing).toHaveLength(25);
    expect(bufRing[0]).toEqual(bufRing[24]);
    const edgeDist = haversineDistanceMeters(
      pens.latitude,
      pens.longitude,
      bufRing[0]![1]!,
      bufRing[0]![0]!
    );
    expect(edgeDist).toBeGreaterThan(175);
    expect(edgeDist).toBeLessThan(185);

    // Camera FOV cone scales proportionally with ROI Δd
    const cone20 = buildCameraFovConePolygon(pens.latitude, pens.longitude, 20, 90, 50, 10);
    const cone100 = buildCameraFovConePolygon(pens.latitude, pens.longitude, 100, 90, 50, 10);
    const mid20 = cone20.coordinates[0]![6]!;
    const mid100 = cone100.coordinates[0]![6]!;
    const range20 = haversineDistanceMeters(pens.latitude, pens.longitude, mid20[1]!, mid20[0]!);
    const range100 = haversineDistanceMeters(pens.latitude, pens.longitude, mid100[1]!, mid100[0]!);
    expect(range20).toBeGreaterThan(18);
    expect(range20).toBeLessThan(22);
    expect(range100).toBeGreaterThan(96);
    expect(range100).toBeLessThan(104);
  });

  it("upgrades legacy 3-point cached default corridors to multi-vertex real Surabaya road geometry", () => {
    const legacy3Point = DEFAULT_BLACKSPOTS.map((n) => ({
      ...n,
      segment_coordinates: [
        [n.longitude - 0.002, n.latitude],
        [n.longitude, n.latitude],
        [n.longitude + 0.002, n.latitude],
      ] as [number, number][],
    }));

    const storageMap = new Map<string, string>([
      [NODES_STORAGE_KEY, JSON.stringify(legacy3Point)],
    ]);
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storageMap.set(k, v);
        },
      },
    });

    try {
      useTrafficStore.getState().hydrateStoredNodes();
      const upgraded = useTrafficStore.getState().nodes.find((n) => n.node_id === "BS-PENS-01")!;
      expect(upgraded.segment_coordinates.length).toBeGreaterThanOrEqual(6);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
