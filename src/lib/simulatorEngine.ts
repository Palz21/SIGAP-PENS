import {
  buildActuatorPayload,
  computeNodeStatusFromHeartbeat,
  deriveRainLevel,
  evaluateRiskML,
  fuseAndImputeFeatures,
  luxToAdc12Bit,
  type NodeImputationCache,
} from "@/lib/fusionEngine";
import type {
  BlackspotNode,
  FaultInjectionState,
  FusedTelemetryFrame,
  ManualOverrideState,
  SimulatorPreset,
  VisionSensorPayload,
  WeatherSensorPayload,
} from "@/types/telemetry";

interface PresetProfile {
  T: [number, number];
  RH: [number, number];
  L: [number, number];
  R: [number, number];
  D: [number, number];
  St: [number, number];
  fps: [number, number];
  latencyMs: [number, number];
}

const PRESET_PROFILES: Record<SimulatorPreset, PresetProfile> = {
  LOW: {
    T: [30.5, 32.8],
    RH: [60.0, 70.0],
    L: [14000, 24000],
    R: [0.0, 0.2],
    D: [8, 16],
    St: [38.0, 46.5],
    fps: [24.0, 28.5],
    latencyMs: [82, 138],
  },
  MODERATE: {
    T: [28.4, 30.2],
    RH: [75.0, 83.0],
    L: [2400, 5200],
    R: [1.8, 4.6],
    D: [24, 34],
    St: [30.0, 42.0],
    fps: [21.5, 26.0],
    latencyMs: [105, 175],
  },
  HIGH: {
    T: [25.6, 27.6],
    RH: [85.0, 92.0],
    L: [340, 720],
    R: [14.0, 22.5],
    D: [36, 48],
    St: [51.0, 57.5],
    fps: [19.0, 23.5],
    latencyMs: [130, 210],
  },
  CRITICAL: {
    T: [23.8, 25.4],
    RH: [93.0, 98.5],
    L: [75, 210],
    R: [32.0, 48.0],
    D: [48, 64],
    St: [62.5, 73.5],
    fps: [16.5, 21.0],
    latencyMs: [155, 245],
  },
};

// Slight per-node offset so all 4 Surabaya blackspots look distinct on the GIS map
const SECONDARY_NODE_PRESETS: SimulatorPreset[] = ["LOW", "MODERATE", "LOW", "HIGH"];

function smoothWave(
  min: number,
  max: number,
  tick: number,
  phase: number,
  jitterScale: number = 0.08
): number {
  const mid = (min + max) / 2;
  const amp = (max - min) / 2;
  const wave = Math.sin(tick * 0.35 + phase) * 0.65 + Math.cos(tick * 0.17 + phase * 1.7) * 0.35;
  const jitter = (Math.sin(tick * 1.9 + phase * 3.1) * jitterScale) * amp;
  return Math.max(min, Math.min(max, mid + wave * amp * 0.85 + jitter));
}

export interface SimulatorTickResult {
  frames: FusedTelemetryFrame[];
  nextCaches: Record<string, NodeImputationCache>;
  nextLastSeen: Record<string, { esp32: string; edgeCv: string }>;
}

/**
 * Generates one synchronized 1 Hz telemetry tick across all configured blackspot nodes.
 * Applies preset + fault injections to the selected primary node so evaluators can test
 * every scenario deterministically while secondary corridor nodes keep independent live motion.
 */
export function generateSimulatorTick(params: {
  nodes: readonly BlackspotNode[];
  selectedNodeId: string;
  preset: SimulatorPreset;
  faults: FaultInjectionState;
  tick: number;
  caches: Record<string, NodeImputationCache>;
  lastSeenByNode: Record<string, { esp32: string; edgeCv: string }>;
  manualOverrides: Record<string, ManualOverrideState>;
  nowMs?: number;
}): SimulatorTickResult {
  const {
    nodes,
    selectedNodeId,
    preset,
    faults,
    tick,
    caches,
    lastSeenByNode,
    manualOverrides,
    nowMs = Date.now(),
  } = params;

  const nowIso = new Date(nowMs).toISOString();
  const nextCaches: Record<string, NodeImputationCache> = { ...caches };
  const nextLastSeen: Record<string, { esp32: string; edgeCv: string }> = { ...lastSeenByNode };
  const frames: FusedTelemetryFrame[] = [];

  nodes.forEach((node, idx) => {
    const isTarget = node.node_id === selectedNodeId;
    const effectivePreset: SimulatorPreset = isTarget
      ? preset
      : SECONDARY_NODE_PRESETS[idx % SECONDARY_NODE_PRESETS.length] ?? "LOW";
    const profile = PRESET_PROFILES[effectivePreset];
    const phase = idx * 1.37 + 0.4;

    const prevSeen = lastSeenByNode[node.node_id] ?? { esp32: nowIso, edgeCv: nowIso };
    let esp32LastSeen = nowIso;
    let edgeCvLastSeen = nowIso;

    // Raw weather readings (ESP32)
    let rawT: number | null = Number(smoothWave(profile.T[0], profile.T[1], tick, phase).toFixed(1));
    let rawRH: number | null = Number(smoothWave(profile.RH[0], profile.RH[1], tick, phase + 0.5).toFixed(1));
    let rawL: number | null = Math.round(smoothWave(profile.L[0], profile.L[1], tick, phase + 1.1));
    let rawR: number | null = Number(smoothWave(profile.R[0], profile.R[1], tick, phase + 1.8).toFixed(1));

    // Raw vision readings (Edge CV YOLO + DeepSORT)
    let rawD: number | null = Math.round(smoothWave(profile.D[0], profile.D[1], tick, phase + 2.3));
    let rawSt: number | null = Number(smoothWave(profile.St[0], profile.St[1], tick, phase + 2.9).toFixed(1));
    let rawFps = Number(smoothWave(profile.fps[0], profile.fps[1], tick, phase + 0.9).toFixed(1));

    // Apply Field-Test Fault Injections on target node
    if (isTarget && faults.dht22Drop) {
      rawT = null;
      rawRH = null;
    }

    if (isTarget && faults.esp32Offline) {
      rawT = null;
      rawRH = null;
      rawL = null;
      rawR = null;
      // Age heartbeat past 30s OFFLINE threshold so health badge visibly turns OFFLINE
      esp32LastSeen = new Date(Math.min(Date.parse(prevSeen.esp32) || nowMs, nowMs - 34_000)).toISOString();
    }

    if (isTarget && faults.edgeCvPaused) {
      rawD = null;
      rawSt = null;
      rawFps = 0;
      edgeCvLastSeen = new Date(Math.min(Date.parse(prevSeen.edgeCv) || nowMs, nowMs - 16_000)).toISOString();
    }

    nextLastSeen[node.node_id] = { esp32: esp32LastSeen, edgeCv: edgeCvLastSeen };

    const motorRatio = 0.58 + Math.sin(tick * 0.2 + phase) * 0.05;
    const carRatio = 0.30;
    const motorCount = rawD !== null ? Math.round(rawD * motorRatio) : undefined;
    const carCount = rawD !== null ? Math.round(rawD * carRatio) : undefined;
    const truckCount =
      rawD !== null && motorCount !== undefined && carCount !== undefined
        ? Math.max(0, rawD - motorCount - carCount)
        : undefined;

    const weatherPayload: Partial<WeatherSensorPayload> = {
      node_id: node.node_id,
      device_id: node.esp32_device_id,
      timestamp: esp32LastSeen,
      T: rawT,
      RH: rawRH,
      L: rawL,
      L_adc: rawL !== null ? luxToAdc12Bit(rawL) : null,
      R: rawR,
      rain_level: rawR !== null ? deriveRainLevel(rawR) : null,
      battery_v: Number((12.3 - (idx * 0.1) + Math.sin(tick * 0.05) * 0.05).toFixed(2)),
      rssi_dbm: Math.round(-62 - idx * 3 + Math.sin(tick * 0.3) * 2),
    };

    const visionPayload: Partial<VisionSensorPayload> = {
      node_id: node.node_id,
      device_id: node.edge_cv_device_id,
      timestamp: edgeCvLastSeen,
      D: rawD,
      vehicle_breakdown:
        rawD !== null
          ? { motor: motorCount, mobil: carCount, truk_bus: truckCount }
          : null,
      St: rawSt,
      roi_distance_m: node.roi_distance_m,
      fps: rawFps,
    };

    const fused = fuseAndImputeFeatures({
      weather: weatherPayload,
      vision: visionPayload,
      cache: caches[node.node_id] ?? {},
      nowMs,
    });
    nextCaches[node.node_id] = fused.nextCache;

    const mlPrediction = evaluateRiskML(fused.features, node.speed_limit_kmh);
    const actuator = buildActuatorPayload({
      nodeId: node.node_id,
      riskLevel: mlPrediction.risk_level,
      features: fused.features,
      timestamp: nowIso,
      speedLimitKmh: node.speed_limit_kmh,
      manualOverride: manualOverrides[node.node_id],
    });

    const baseLatency = Math.round(
      smoothWave(profile.latencyMs[0], profile.latencyMs[1], tick, phase + 0.3, 0.12)
    );
    const e2eLatency = isTarget && faults.latencySpike ? baseLatency + 860 : baseLatency;
    const sensorTimestamp = new Date(nowMs - e2eLatency).toISOString();

    const esp32HasImputed = fused.imputedFields.some(
      (k) => k === "T" || k === "RH" || k === "L" || k === "R"
    );
    const visionHasImputed = fused.imputedFields.some((k) => k === "D" || k === "St");

    const esp32Status = isTarget && faults.esp32Offline
      ? "OFFLINE"
      : computeNodeStatusFromHeartbeat(esp32LastSeen, nowMs, esp32HasImputed);
    const edgeCvStatus = isTarget && faults.edgeCvPaused
      ? "DEGRADED"
      : computeNodeStatusFromHeartbeat(edgeCvLastSeen, nowMs, visionHasImputed);

    frames.push({
      node_id: node.node_id,
      timestamp: nowIso,
      sensor_timestamp: sensorTimestamp,
      features: fused.features,
      ml_prediction: mlPrediction,
      actuator,
      fusion_meta: {
        delta_t_sec: Number((0.08 + Math.abs(Math.sin(tick * 0.4 + phase)) * 0.24).toFixed(2)),
        imputed_fields: fused.imputedFields,
        e2e_latency_ms: e2eLatency,
        imputation_method: fused.method,
      },
      node_health: {
        esp32_status: esp32Status,
        esp32_last_seen: esp32LastSeen,
        edge_cv_status: edgeCvStatus,
        edge_cv_last_seen: edgeCvLastSeen,
        edge_cv_fps: rawFps,
        mqtt_connected: !(isTarget && faults.wsDisconnected),
        battery_v: weatherPayload.battery_v ?? 12.2,
        rssi_dbm: weatherPayload.rssi_dbm ?? -64,
      },
      source_mode: "SIMULATOR",
    });
  });

  return { frames, nextCaches, nextLastSeen };
}
