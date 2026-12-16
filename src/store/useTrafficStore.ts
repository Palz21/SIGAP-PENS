"use client";

import { create } from "zustand";
import {
  DEFAULT_BLACKSPOTS,
  DEFAULT_ROI_DISTANCE_M,
  DEFAULT_SPEED_LIMIT_KMH,
  MAX_ROI_DISTANCE_M,
  MAX_SPEED_LIMIT_KMH,
  MIN_ROI_DISTANCE_M,
  MIN_SPEED_LIMIT_KMH,
  RISK_METADATA,
} from "@/config/blackspots";
import {
  buildActuatorPayload,
  evaluateRiskML,
  sanitizeIncomingLiveMessage,
  type NodeImputationCache,
} from "@/lib/fusionEngine";
import { DEFAULT_RING_BUFFER_CAPACITY, pushRingBuffer } from "@/lib/ringBuffer";
import { generateSimulatorTick } from "@/lib/simulatorEngine";
import {
  persistActuatorCommandToSupabase,
  persistIncidentToSupabase,
} from "@/lib/supabase/adapter";
import {
  dispatchLiveActuatorOverride,
  dispatchLiveActuatorReset,
} from "@/lib/transport/websocketClient";
import type {
  AccessMode,
  ActuatorPayload,
  BlackspotNode,
  FaultInjectionState,
  FusedTelemetryFrame,
  IncidentLogEntry,
  ManualOverrideState,
  RiskLevel,
  SimulatorPreset,
  ThemeMode,
  TransportMode,
  TransportState,
} from "@/types/telemetry";

export const NODES_STORAGE_KEY = "sigap_pens_nodes_v1";
export const LEGACY_NODES_STORAGE_KEY = "sigap_its_nodes_v1";
export const DEFAULT_OPERATOR_PIN =
  process.env.NEXT_PUBLIC_OPERATOR_PIN?.trim() || "2026";
const MAX_INCIDENTS = 500;
const MAX_ACTUATOR_COMMANDS = 200;
const MAX_EXPORT_BUFFER = 2400;

export type BottomDeckTab = "analytics" | "simulator" | "incidents" | "nodes";
export type MobileNavTab = "map" | "telemetry" | "actuator" | "logs";

export interface TrafficStoreState {
  // Core domain state
  nodes: BlackspotNode[];
  selectedNodeId: string;
  latestByNode: Record<string, FusedTelemetryFrame>;
  historyByNode: Record<string, FusedTelemetryFrame[]>;
  exportBuffer: FusedTelemetryFrame[];
  incidentLogs: IncidentLogEntry[];
  actuatorCommands: ActuatorPayload[];
  manualOverrides: Record<string, ManualOverrideState>;

  // Fusion / Simulator internal state
  imputationCaches: Record<string, NodeImputationCache>;
  lastSeenByNode: Record<string, { esp32: string; edgeCv: string }>;
  simTick: number;
  simPreset: SimulatorPreset;
  simAutoLadder: boolean;
  streamPaused: boolean;
  faults: FaultInjectionState;

  // Transport & connectivity state
  mode: TransportMode;
  transportState: TransportState;
  reconnectAttempt: number;
  nextRetryMs: number | null;
  transportError: string | null;
  wsUrl: string;
  apiUrl: string;

  // UI, Access Role & Theme state
  theme: ThemeMode;
  accessMode: AccessMode;
  pinModalOpen: boolean;
  bottomTab: BottomDeckTab;
  mobileTab: MobileNavTab;
  overrideFeedback: string | null;

  // Actions
  initializeSeedFrame: () => void;
  hydrateStoredNodes: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  switchToPublicMode: () => void;
  openOperatorPinModal: () => void;
  closeOperatorPinModal: () => void;
  unlockOperatorMode: (pin: string) => boolean;
  setSelectedNodeId: (nodeId: string) => void;
  setBottomTab: (tab: BottomDeckTab) => void;
  setMobileTab: (tab: MobileNavTab) => void;
  setMode: (mode: TransportMode) => void;
  setStreamPaused: (paused: boolean) => void;
  setSimPreset: (preset: SimulatorPreset) => void;
  setSimAutoLadder: (enabled: boolean) => void;
  toggleFault: (faultKey: keyof FaultInjectionState) => void;
  resetAllFaults: () => void;
  setTransportMeta: (
    state: TransportState,
    detail?: { attempt?: number; nextRetryMs?: number | null; error?: string | null }
  ) => void;
  setBackendEndpoints: (wsUrl: string, apiUrl: string) => void;
  stepSimulator: () => void;
  ingestRawLiveMessage: (raw: unknown) => void;
  activateManualOverride: (params: {
    nodeId: string;
    riskLevel: RiskLevel;
    buzzerActive: boolean;
    ledMessage: string;
    operatorNote: string;
  }) => Promise<void>;
  resetManualOverride: (nodeId: string) => Promise<void>;
  addBlackspotNode: (node: BlackspotNode) => void;
  updateBlackspotNode: (nodeId: string, patch: Partial<BlackspotNode>) => void;
  resetDefaultNodes: () => void;
  clearIncidentLogs: () => void;
}

const DEFAULT_FAULTS: FaultInjectionState = {
  dht22Drop: false,
  esp32Offline: false,
  edgeCvPaused: false,
  latencySpike: false,
  wsDisconnected: false,
};

const LADDER_SEQUENCE: SimulatorPreset[] = ["LOW", "MODERATE", "HIGH", "CRITICAL"];

function saveNodesToStorage(nodes: BlackspotNode[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(NODES_STORAGE_KEY, JSON.stringify(nodes));
  } catch {
    // Ignore quota or privacy mode errors
  }
}

function parseValidStoredNodes(raw: string | null): BlackspotNode[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return [];
    const validNodes: BlackspotNode[] = [];
    const seenIds = new Set<string>();

    for (const rawNode of parsed) {
      if (!rawNode || typeof rawNode !== "object") continue;
      const n = rawNode as Partial<BlackspotNode>;
      const lat = n.latitude;
      const lng = n.longitude;
      if (
        typeof n.node_id !== "string" ||
        !n.node_id.trim() ||
        typeof lat !== "number" ||
        !Number.isFinite(lat) ||
        lat < -90 ||
        lat > 90 ||
        typeof lng !== "number" ||
        !Number.isFinite(lng) ||
        lng < -180 ||
        lng > 180
      ) {
        continue;
      }

      const cleanId = n.node_id.trim();
      const idKey = cleanId.toUpperCase();
      if (seenIds.has(idKey)) continue;
      seenIds.add(idKey);

      const defaultMatch = DEFAULT_BLACKSPOTS.find((d) => d.node_id.toUpperCase() === idKey);
      const rawValidCoords =
        Array.isArray(n.segment_coordinates) &&
        n.segment_coordinates.length >= 2 &&
        n.segment_coordinates.every(
          (pt) =>
            Array.isArray(pt) &&
            pt.length === 2 &&
            typeof pt[0] === "number" &&
            Number.isFinite(pt[0]) &&
            pt[0] >= -180 &&
            pt[0] <= 180 &&
            typeof pt[1] === "number" &&
            Number.isFinite(pt[1]) &&
            pt[1] >= -90 &&
            pt[1] <= 90
        )
          ? (n.segment_coordinates as [number, number][])
          : ([
              [Math.max(-180, lng - 0.0022), lat],
              [lng, lat],
              [Math.min(180, lng + 0.0022), lat],
            ] as [number, number][]);

      // Upgrade legacy 3-point cached default corridors to real multi-vertex road geometry
      const shouldUpgradeDefaultCoords =
        Boolean(defaultMatch) &&
        Math.abs(lat - defaultMatch!.latitude) < 0.0002 &&
        Math.abs(lng - defaultMatch!.longitude) < 0.0002 &&
        rawValidCoords.length <= 3;

      const validCoords = shouldUpgradeDefaultCoords
        ? defaultMatch!.segment_coordinates
        : rawValidCoords;

      const speedLimit =
        typeof n.speed_limit_kmh === "number" &&
        Number.isFinite(n.speed_limit_kmh) &&
        n.speed_limit_kmh >= MIN_SPEED_LIMIT_KMH &&
        n.speed_limit_kmh <= MAX_SPEED_LIMIT_KMH
          ? Math.round(n.speed_limit_kmh)
          : (defaultMatch?.speed_limit_kmh ?? DEFAULT_SPEED_LIMIT_KMH);

      const roiDistance =
        typeof n.roi_distance_m === "number" &&
        Number.isFinite(n.roi_distance_m) &&
        n.roi_distance_m >= MIN_ROI_DISTANCE_M &&
        n.roi_distance_m <= MAX_ROI_DISTANCE_M
          ? Number(n.roi_distance_m.toFixed(1))
          : (defaultMatch?.roi_distance_m ?? DEFAULT_ROI_DISTANCE_M);

      validNodes.push({
        node_id: cleanId,
        location_name:
          typeof n.location_name === "string" && n.location_name.trim()
            ? n.location_name.trim()
            : cleanId,
        corridor_name:
          typeof n.corridor_name === "string" && n.corridor_name.trim()
            ? n.corridor_name.trim()
            : "Koridor Uji Lapangan",
        latitude: lat,
        longitude: lng,
        speed_limit_kmh: speedLimit,
        roi_distance_m: roiDistance,
        camera_stream_url: typeof n.camera_stream_url === "string" ? n.camera_stream_url : "",
        esp32_device_id:
          typeof n.esp32_device_id === "string" && n.esp32_device_id.trim()
            ? n.esp32_device_id.trim()
            : `esp32-${cleanId.toLowerCase()}`,
        edge_cv_device_id:
          typeof n.edge_cv_device_id === "string" && n.edge_cv_device_id.trim()
            ? n.edge_cv_device_id.trim()
            : `edge-cv-${cleanId.toLowerCase()}`,
        segment_coordinates: validCoords,
      });
    }
    return validNodes;
  } catch {
    return [];
  }
}

function applyFramesToState(
  state: TrafficStoreState,
  incomingFrames: FusedTelemetryFrame[]
): Partial<TrafficStoreState> {
  const nextLatest = { ...state.latestByNode };
  const nextHistory = { ...state.historyByNode };
  let nextExport = state.exportBuffer;
  const newIncidents: IncidentLogEntry[] = [];
  const newCommands: ActuatorPayload[] = [];

  const nodesById: Record<string, BlackspotNode> = {};
  for (const n of state.nodes) {
    nodesById[n.node_id] = n;
  }

  for (const frame of incomingFrames) {
    const prev = state.latestByNode[frame.node_id];
    const locationName = nodesById[frame.node_id]?.location_name ?? frame.node_id;

    nextLatest[frame.node_id] = frame;
    nextHistory[frame.node_id] = pushRingBuffer(
      nextHistory[frame.node_id] ?? [],
      frame,
      DEFAULT_RING_BUFFER_CAPACITY
    );
    nextExport = pushRingBuffer(nextExport, frame, MAX_EXPORT_BUFFER);

    // Log risk state transitions
    if (prev && prev.ml_prediction.risk_level !== frame.ml_prediction.risk_level) {
      const prevRank = RISK_METADATA[prev.ml_prediction.risk_level].rank;
      const nextRank = RISK_METADATA[frame.ml_prediction.risk_level].rank;
      const isEscalation = nextRank > prevRank;
      const incident: IncidentLogEntry = {
        id: `inc-${frame.node_id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: frame.timestamp,
        node_id: frame.node_id,
        location_name: locationName,
        event_type: isEscalation ? "RISK_ESCALATION" : "RISK_RECOVERY",
        previous_risk_level: prev.ml_prediction.risk_level,
        risk_level: frame.ml_prediction.risk_level,
        confidence_pct: frame.ml_prediction.confidence,
        summary: isEscalation
          ? `Eskalasi risiko ${prev.ml_prediction.risk_level} ke ${frame.ml_prediction.risk_level}: ${frame.ml_prediction.contributing_factors[0]?.label ?? "anomali terdeteksi"}`
          : `Pemulihan risiko ${prev.ml_prediction.risk_level} ke ${frame.ml_prediction.risk_level}`,
        imputed_fields: [...frame.fusion_meta.imputed_fields],
        buzzer_active: frame.actuator.buzzer_active,
        led_message: frame.actuator.led_message,
        triggered_by: frame.actuator.triggered_by,
        e2e_latency_ms: frame.fusion_meta.e2e_latency_ms,
      };
      newIncidents.push(incident);
      if (state.mode === "LIVE") {
        void persistIncidentToSupabase(incident);
      }
    }

    // Log newly triggered sensor imputation / dropout
    const prevImputedKey = prev ? [...prev.fusion_meta.imputed_fields].sort().join(",") : "";
    const currImputedKey = [...frame.fusion_meta.imputed_fields].sort().join(",");
    if (currImputedKey && currImputedKey !== prevImputedKey) {
      const incident: IncidentLogEntry = {
        id: `flt-${frame.node_id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: frame.timestamp,
        node_id: frame.node_id,
        location_name: locationName,
        event_type: "SENSOR_FAULT",
        previous_risk_level: prev?.ml_prediction.risk_level ?? null,
        risk_level: frame.ml_prediction.risk_level,
        confidence_pct: frame.ml_prediction.confidence,
        summary: `Imputasi aktif (${frame.fusion_meta.imputation_method}) untuk field: ${frame.fusion_meta.imputed_fields.join(", ")}`,
        imputed_fields: [...frame.fusion_meta.imputed_fields],
        buzzer_active: frame.actuator.buzzer_active,
        led_message: frame.actuator.led_message,
        triggered_by: "SYSTEM",
        e2e_latency_ms: frame.fusion_meta.e2e_latency_ms,
      };
      newIncidents.push(incident);
      if (state.mode === "LIVE") {
        void persistIncidentToSupabase(incident);
      }
    }

    // Record downlink command on first frame or whenever actuator output changes
    const actuatorChanged =
      !prev ||
      prev.actuator.risk_level !== frame.actuator.risk_level ||
      prev.actuator.buzzer_active !== frame.actuator.buzzer_active ||
      prev.actuator.led_message !== frame.actuator.led_message ||
      prev.actuator.triggered_by !== frame.actuator.triggered_by;

    if (actuatorChanged) {
      newCommands.push(frame.actuator);
      if (prev && state.mode === "LIVE") {
        void persistActuatorCommandToSupabase(frame.actuator);
      }
    }
  }

  const incidentLogs =
    newIncidents.length > 0
      ? [...newIncidents.reverse(), ...state.incidentLogs].slice(0, MAX_INCIDENTS)
      : state.incidentLogs;

  const actuatorCommands =
    newCommands.length > 0
      ? [...newCommands.reverse(), ...state.actuatorCommands].slice(0, MAX_ACTUATOR_COMMANDS)
      : state.actuatorCommands;

  return {
    latestByNode: nextLatest,
    historyByNode: nextHistory,
    exportBuffer: nextExport,
    incidentLogs,
    actuatorCommands,
  };
}

export const useTrafficStore = create<TrafficStoreState>((set, get) => ({
  nodes: DEFAULT_BLACKSPOTS,
  selectedNodeId: DEFAULT_BLACKSPOTS[0]!.node_id,
  latestByNode: {},
  historyByNode: {},
  exportBuffer: [],
  incidentLogs: [],
  actuatorCommands: [],
  manualOverrides: {},

  imputationCaches: {},
  lastSeenByNode: {},
  simTick: 0,
  simPreset: "LOW",
  simAutoLadder: false,
  streamPaused: false,
  faults: { ...DEFAULT_FAULTS },

  mode: "SIMULATOR",
  transportState: "SIMULATOR",
  reconnectAttempt: 0,
  nextRetryMs: null,
  transportError: null,
  wsUrl: process.env.NEXT_PUBLIC_WS_URL || "ws://localhost:8000/ws/telemetry",
  apiUrl: process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000",

  theme: "dark",
  accessMode: "OPERATOR",
  pinModalOpen: false,
  bottomTab: "analytics",
  mobileTab: "map",
  overrideFeedback: null,

  initializeSeedFrame: () => {
    const state = get();
    if (Object.keys(state.latestByNode).length > 0) return;

    // Generate 12 deterministic warmup samples so charts and map render immediately on mount
    let caches = state.imputationCaches;
    let lastSeen = state.lastSeenByNode;
    const baseNow = Date.now();
    let workingState = state;
    let tick = 0;

    for (let i = 11; i >= 0; i -= 1) {
      const sampleTime = baseNow - i * 1000;
      const result = generateSimulatorTick({
        nodes: workingState.nodes,
        selectedNodeId: workingState.selectedNodeId,
        preset: workingState.simPreset,
        faults: workingState.faults,
        tick,
        caches,
        lastSeenByNode: lastSeen,
        manualOverrides: workingState.manualOverrides,
        nowMs: sampleTime,
      });
      caches = result.nextCaches;
      lastSeen = result.nextLastSeen;
      tick += 1;
      const patch = applyFramesToState(workingState, result.frames);
      workingState = { ...workingState, ...patch };
    }

    set({
      latestByNode: workingState.latestByNode,
      historyByNode: workingState.historyByNode,
      exportBuffer: workingState.exportBuffer,
      incidentLogs: workingState.incidentLogs,
      actuatorCommands: workingState.actuatorCommands,
      imputationCaches: caches,
      lastSeenByNode: lastSeen,
      simTick: tick,
    });
  },

  hydrateStoredNodes: () => {
    if (typeof window === "undefined") return;
    try {
      const primaryRaw = window.localStorage.getItem(NODES_STORAGE_KEY);
      let validNodes = parseValidStoredNodes(primaryRaw);
      let migratedFromLegacy = false;

      if (validNodes.length === 0) {
        const legacyRaw = window.localStorage.getItem(LEGACY_NODES_STORAGE_KEY);
        const legacyNodes = parseValidStoredNodes(legacyRaw);
        if (legacyNodes.length > 0) {
          validNodes = legacyNodes;
          migratedFromLegacy = true;
        } else if (primaryRaw !== null) {
          // Clean up corrupt/empty primary key so defaults stay consistent
          try {
            window.localStorage.removeItem(NODES_STORAGE_KEY);
          } catch {
            // Ignore cleanup error
          }
        }
      }

      if (validNodes.length === 0) return;

      if (migratedFromLegacy || (primaryRaw !== null && JSON.stringify(validNodes) !== primaryRaw)) {
        saveNodesToStorage(validNodes);
      }
      if (migratedFromLegacy) {
        try {
          window.localStorage.removeItem(LEGACY_NODES_STORAGE_KEY);
        } catch {
          // Ignore storage cleanup error
        }
      }

      const state = get();
      const nextSelectedId = validNodes.some((n) => n.node_id === state.selectedNodeId)
        ? state.selectedNodeId
        : validNodes[0]!.node_id;

      // If frames were already initialized before hydration, sync missing/updated nodes immediately
      if (Object.keys(state.latestByNode).length > 0 && state.mode === "SIMULATOR") {
        const seeded = generateSimulatorTick({
          nodes: validNodes,
          selectedNodeId: nextSelectedId,
          preset: state.simPreset,
          faults: state.faults,
          tick: state.simTick,
          caches: state.imputationCaches,
          lastSeenByNode: state.lastSeenByNode,
          manualOverrides: state.manualOverrides,
        });
        const nextStateBase: TrafficStoreState = {
          ...state,
          nodes: validNodes,
          selectedNodeId: nextSelectedId,
        };
        const patch = applyFramesToState(nextStateBase, seeded.frames);
        set({
          nodes: validNodes,
          selectedNodeId: nextSelectedId,
          ...patch,
          imputationCaches: seeded.nextCaches,
          lastSeenByNode: seeded.nextLastSeen,
        });
        return;
      }

      set({
        nodes: validNodes,
        selectedNodeId: nextSelectedId,
      });
    } catch {
      // Fall back safely to default Surabaya blackspots
    }
  },

  setTheme: (theme) => {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = theme;
    }
    set({ theme });
  },

  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "daylight" : "dark";
    get().setTheme(next);
  },

  switchToPublicMode: () => set({ accessMode: "PUBLIC", pinModalOpen: false }),

  openOperatorPinModal: () => {
    if (get().accessMode === "PUBLIC") {
      set({ pinModalOpen: true });
    }
  },

  closeOperatorPinModal: () => set({ pinModalOpen: false }),

  unlockOperatorMode: (pin) => {
    if (pin.trim() === DEFAULT_OPERATOR_PIN) {
      set({ accessMode: "OPERATOR", pinModalOpen: false });
      return true;
    }
    return false;
  },

  setSelectedNodeId: (nodeId) => set({ selectedNodeId: nodeId }),

  setBottomTab: (bottomTab) => set({ bottomTab }),

  setMobileTab: (mobileTab) => set({ mobileTab }),

  setMode: (mode) => {
    if (get().accessMode !== "OPERATOR") return;
    if (mode === "SIMULATOR") {
      set({
        mode: "SIMULATOR",
        transportState: get().faults.wsDisconnected ? "RECONNECTING" : "SIMULATOR",
        transportError: null,
        reconnectAttempt: 0,
        nextRetryMs: null,
      });
    } else {
      set({
        mode: "LIVE",
        transportState: "CONNECTING",
        transportError: null,
        reconnectAttempt: 0,
      });
    }
  },

  setStreamPaused: (streamPaused) => set({ streamPaused }),

  setSimPreset: (simPreset) => {
    if (get().accessMode !== "OPERATOR") return;
    set({ simPreset, simAutoLadder: false });
    // Immediately reflect preset change without waiting a full second
    if (get().mode === "SIMULATOR" && !get().faults.wsDisconnected) {
      get().stepSimulator();
    }
  },

  setSimAutoLadder: (simAutoLadder) => {
    if (get().accessMode !== "OPERATOR") return;
    set({ simAutoLadder });
  },

  toggleFault: (faultKey) => {
    if (get().accessMode !== "OPERATOR") return;
    const prevFaults = get().faults;
    const nextVal = !prevFaults[faultKey];
    const nextFaults: FaultInjectionState = { ...prevFaults, [faultKey]: nextVal };

    if (faultKey === "wsDisconnected") {
      if (nextVal) {
        const currentNode = get().nodes.find((n) => n.node_id === get().selectedNodeId);
        const latest = get().latestByNode[get().selectedNodeId];
        const disconnectLog: IncidentLogEntry = {
          id: `sys-ws-${Date.now()}`,
          timestamp: new Date().toISOString(),
          node_id: get().selectedNodeId,
          location_name: currentNode?.location_name ?? get().selectedNodeId,
          event_type: "SYSTEM_EVENT",
          previous_risk_level: latest?.ml_prediction.risk_level ?? null,
          risk_level: latest?.ml_prediction.risk_level ?? "Low",
          confidence_pct: latest?.ml_prediction.confidence ?? 0,
          summary: "Simulasi putus WebSocket aktif. Riwayat log dipertahankan dan reconnect backoff berjalan.",
          imputed_fields: latest?.fusion_meta.imputed_fields ?? [],
          buzzer_active: latest?.actuator.buzzer_active ?? false,
          led_message: latest?.actuator.led_message ?? "",
          triggered_by: "SYSTEM",
          e2e_latency_ms: latest?.fusion_meta.e2e_latency_ms ?? 0,
        };
        set((s) => ({
          faults: nextFaults,
          transportState: "RECONNECTING",
          reconnectAttempt: 1,
          nextRetryMs: 2000,
          transportError: "Simulasi koneksi WebSocket terputus (buffer log tetap aman)",
          incidentLogs: [disconnectLog, ...s.incidentLogs].slice(0, MAX_INCIDENTS),
        }));
        return;
      } else {
        set({
          faults: nextFaults,
          transportState: get().mode === "SIMULATOR" ? "SIMULATOR" : "CONNECTING",
          reconnectAttempt: 0,
          nextRetryMs: null,
          transportError: null,
        });
        if (get().mode === "SIMULATOR") {
          get().stepSimulator();
        }
        return;
      }
    }

    set({ faults: nextFaults });
    if (get().mode === "SIMULATOR" && !nextFaults.wsDisconnected) {
      get().stepSimulator();
    }
  },

  resetAllFaults: () => {
    if (get().accessMode !== "OPERATOR") return;
    set((s) => ({
      faults: { ...DEFAULT_FAULTS },
      transportState: s.mode === "SIMULATOR" ? "SIMULATOR" : s.transportState,
      reconnectAttempt: 0,
      nextRetryMs: null,
      transportError: null,
    }));
    if (get().mode === "SIMULATOR") {
      get().stepSimulator();
    }
  },

  setTransportMeta: (transportState, detail) =>
    set((s) => ({
      transportState,
      reconnectAttempt: detail?.attempt ?? s.reconnectAttempt,
      nextRetryMs: detail?.nextRetryMs !== undefined ? detail.nextRetryMs : s.nextRetryMs,
      transportError: detail?.error !== undefined ? detail.error : s.transportError,
    })),

  setBackendEndpoints: (wsUrl, apiUrl) => {
    if (get().accessMode !== "OPERATOR") return;
    set({ wsUrl, apiUrl });
  },

  stepSimulator: () => {
    const state = get();
    if (state.mode !== "SIMULATOR" || state.streamPaused) return;
    if (state.faults.wsDisconnected) {
      const nextAttempt = state.reconnectAttempt + 1;
      const nextDelay = Math.min(30_000, 1000 * Math.pow(2, Math.min(nextAttempt, 5)));
      set({
        transportState: "RECONNECTING",
        reconnectAttempt: nextAttempt,
        nextRetryMs: nextDelay,
      });
      return;
    }

    let activePreset = state.simPreset;
    if (state.simAutoLadder && state.simTick > 0 && state.simTick % 5 === 0) {
      const idx = LADDER_SEQUENCE.indexOf(state.simPreset);
      activePreset = LADDER_SEQUENCE[(idx + 1) % LADDER_SEQUENCE.length] ?? "LOW";
    }

    const result = generateSimulatorTick({
      nodes: state.nodes,
      selectedNodeId: state.selectedNodeId,
      preset: activePreset,
      faults: state.faults,
      tick: state.simTick,
      caches: state.imputationCaches,
      lastSeenByNode: state.lastSeenByNode,
      manualOverrides: state.manualOverrides,
    });

    const patch = applyFramesToState(state, result.frames);
    set({
      ...patch,
      simPreset: activePreset,
      simTick: state.simTick + 1,
      imputationCaches: result.nextCaches,
      lastSeenByNode: result.nextLastSeen,
    });
  },

  ingestRawLiveMessage: (raw) => {
    const state = get();
    if (state.streamPaused) return;

    const speedLimitByNode: Record<string, number> = {};
    for (const n of state.nodes) {
      speedLimitByNode[n.node_id] = n.speed_limit_kmh;
    }

    const sanitized = sanitizeIncomingLiveMessage(
      raw,
      state.imputationCaches,
      speedLimitByNode,
      state.manualOverrides,
      "LIVE"
    );
    if (!sanitized) return;

    // Reject stale out-of-order LIVE frames so delayed packets never overwrite newer alerts
    const prevFrame = state.latestByNode[sanitized.frame.node_id];
    if (prevFrame && prevFrame.source_mode === "LIVE") {
      const prevSensorMs = Date.parse(prevFrame.sensor_timestamp);
      const nextSensorMs = Date.parse(sanitized.frame.sensor_timestamp);
      if (
        Number.isFinite(prevSensorMs) &&
        Number.isFinite(nextSensorMs) &&
        nextSensorMs < prevSensorMs
      ) {
        return;
      }
    }

    const patch = applyFramesToState(state, [sanitized.frame]);
    set({
      ...patch,
      imputationCaches: {
        ...state.imputationCaches,
        [sanitized.frame.node_id]: sanitized.nextCache,
      },
    });
  },

  activateManualOverride: async ({ nodeId, riskLevel, buzzerActive, ledMessage, operatorNote }) => {
    const state = get();
    if (state.accessMode !== "OPERATOR") {
      set({ overrideFeedback: "Akses ditolak: Mode Publik (Read-Only) aktif." });
      return;
    }
    const nowIso = new Date().toISOString();
    const cleanMsg = ledMessage.trim() || RISK_METADATA[riskLevel].defaultLedMessage;

    const overrideState: ManualOverrideState = {
      active: true,
      risk_level: riskLevel,
      buzzer_active: buzzerActive,
      led_message: cleanMsg,
      activated_at: nowIso,
      operator_note: operatorNote.trim(),
    };

    const command: ActuatorPayload = {
      command_id: `ovr-${nodeId}-${Date.now()}`,
      node_id: nodeId,
      risk_level: riskLevel,
      buzzer_active: buzzerActive,
      led_message: cleanMsg,
      triggered_by: "MANUAL_OVERRIDE",
      timestamp: nowIso,
      operator_note: operatorNote.trim() || undefined,
    };

    const node = state.nodes.find((n) => n.node_id === nodeId);
    const currentFrame = state.latestByNode[nodeId];

    const incident: IncidentLogEntry = {
      id: `ovr-inc-${nodeId}-${Date.now()}`,
      timestamp: nowIso,
      node_id: nodeId,
      location_name: node?.location_name ?? nodeId,
      event_type: "MANUAL_OVERRIDE",
      previous_risk_level: currentFrame?.ml_prediction.risk_level ?? null,
      risk_level: riskLevel,
      confidence_pct: currentFrame?.ml_prediction.confidence ?? 100,
      summary: `Manual Override aktif (Buzzer: ${buzzerActive ? "ON" : "OFF"}). ${operatorNote.trim() || "Uji kalibrasi lapangan."}`,
      imputed_fields: currentFrame?.fusion_meta.imputed_fields ?? [],
      buzzer_active: buzzerActive,
      led_message: cleanMsg,
      triggered_by: "MANUAL_OVERRIDE",
      e2e_latency_ms: currentFrame?.fusion_meta.e2e_latency_ms ?? 0,
    };

    const nextLatest = { ...state.latestByNode };
    if (currentFrame) {
      nextLatest[nodeId] = {
        ...currentFrame,
        actuator: command,
      };
    }

    set((s) => ({
      manualOverrides: {
        ...s.manualOverrides,
        [nodeId]: overrideState,
      },
      latestByNode: nextLatest,
      actuatorCommands: [command, ...s.actuatorCommands].slice(0, MAX_ACTUATOR_COMMANDS),
      incidentLogs: [incident, ...s.incidentLogs].slice(0, MAX_INCIDENTS),
      overrideFeedback:
        s.mode === "LIVE"
          ? "Mengirim perintah Manual Override ke Fusion Server..."
          : "Manual Override aktif (Simulator Downlink traffic/blackspot/alert).",
    }));

    if (state.mode === "LIVE") {
      void persistActuatorCommandToSupabase(command);
      void persistIncidentToSupabase(incident);
      const res = await dispatchLiveActuatorOverride(state.apiUrl, command);
      set({ overrideFeedback: res.message });
    }
  },

  resetManualOverride: async (nodeId) => {
    const state = get();
    if (state.accessMode !== "OPERATOR") return;
    const nowIso = new Date().toISOString();
    const nextOverrides = { ...state.manualOverrides };
    delete nextOverrides[nodeId];

    const currentFrame = state.latestByNode[nodeId];
    const node = state.nodes.find((n) => n.node_id === nodeId);

    const nextLatest = { ...state.latestByNode };
    const nextCommands = [...state.actuatorCommands];

    if (currentFrame) {
      const restored = buildActuatorPayload({
        nodeId,
        riskLevel: currentFrame.ml_prediction.risk_level,
        features: currentFrame.features,
        timestamp: nowIso,
        speedLimitKmh: node?.speed_limit_kmh,
      });
      nextLatest[nodeId] = {
        ...currentFrame,
        actuator: restored,
      };
      nextCommands.unshift(restored);
      if (state.mode === "LIVE") {
        void persistActuatorCommandToSupabase(restored);
      }
    }

    const resetLog: IncidentLogEntry = {
      id: `rst-${nodeId}-${Date.now()}`,
      timestamp: nowIso,
      node_id: nodeId,
      location_name: node?.location_name ?? nodeId,
      event_type: "SYSTEM_EVENT",
      previous_risk_level: currentFrame?.ml_prediction.risk_level ?? null,
      risk_level: currentFrame?.ml_prediction.risk_level ?? "Low",
      confidence_pct: currentFrame?.ml_prediction.confidence ?? 0,
      summary: "Manual Override dibersihkan. Aktuator dikembalikan ke kendali otomatis AUTO_ML.",
      imputed_fields: currentFrame?.fusion_meta.imputed_fields ?? [],
      buzzer_active: nextLatest[nodeId]?.actuator.buzzer_active ?? false,
      led_message: nextLatest[nodeId]?.actuator.led_message ?? "",
      triggered_by: "AUTO_ML",
      e2e_latency_ms: currentFrame?.fusion_meta.e2e_latency_ms ?? 0,
    };

    set((s) => ({
      manualOverrides: nextOverrides,
      latestByNode: nextLatest,
      actuatorCommands: nextCommands.slice(0, MAX_ACTUATOR_COMMANDS),
      incidentLogs: [resetLog, ...s.incidentLogs].slice(0, MAX_INCIDENTS),
      overrideFeedback:
        s.mode === "LIVE"
          ? "Mengirim perintah reset AUTO_ML ke Fusion Server..."
          : "Aktuator kembali ke mode otomatis (AUTO_ML).",
    }));

    if (state.mode === "LIVE") {
      void persistIncidentToSupabase(resetLog);
      const res = await dispatchLiveActuatorReset(state.apiUrl, nodeId);
      set({ overrideFeedback: res.message });
    }
  },

  addBlackspotNode: (node) => {
    const state = get();
    if (state.accessMode !== "OPERATOR") return;
    const exists = state.nodes.some(
      (n) => n.node_id.toUpperCase() === node.node_id.toUpperCase()
    );
    if (exists) return;
    const nextNodes = [...state.nodes, node];
    saveNodesToStorage(nextNodes);

    // Seed initial simulator frame immediately even if 1 Hz stream is paused or WS fault is active
    if (state.mode === "SIMULATOR") {
      const seeded = generateSimulatorTick({
        nodes: [node],
        selectedNodeId: node.node_id,
        preset: state.simPreset,
        faults: state.faults,
        tick: state.simTick,
        caches: state.imputationCaches,
        lastSeenByNode: state.lastSeenByNode,
        manualOverrides: state.manualOverrides,
      });
      const baseWithNode: TrafficStoreState = {
        ...state,
        nodes: nextNodes,
        selectedNodeId: node.node_id,
      };
      const patch = applyFramesToState(baseWithNode, seeded.frames);
      set({
        nodes: nextNodes,
        selectedNodeId: node.node_id,
        ...patch,
        imputationCaches: seeded.nextCaches,
        lastSeenByNode: seeded.nextLastSeen,
      });
      return;
    }

    set({ nodes: nextNodes, selectedNodeId: node.node_id });
  },

  updateBlackspotNode: (nodeId, patch) => {
    if (get().accessMode !== "OPERATOR") return;
    const state = get();
    let updatedTarget: BlackspotNode | undefined;
    const nextNodes = state.nodes.map((n) => {
      if (n.node_id !== nodeId) return n;
      const lat = patch.latitude ?? n.latitude;
      const lng = patch.longitude ?? n.longitude;
      const moved =
        (patch.latitude !== undefined && patch.latitude !== n.latitude) ||
        (patch.longitude !== undefined && patch.longitude !== n.longitude);
      const merged: BlackspotNode = {
        ...n,
        ...patch,
        segment_coordinates:
          patch.segment_coordinates ??
          (moved
            ? [
                [Math.max(-180, lng - 0.0025), lat],
                [lng, lat],
                [Math.min(180, lng + 0.0025), lat],
              ]
            : n.segment_coordinates),
      };
      updatedTarget = merged;
      return merged;
    });
    saveNodesToStorage(nextNodes);

    const existingFrame = state.latestByNode[nodeId];
    const nextLatest = { ...state.latestByNode };
    if (
      updatedTarget &&
      existingFrame &&
      (existingFrame.source_mode === "SIMULATOR" ||
        existingFrame.ml_prediction.model_name === "XGBoost-Fusion-v1")
    ) {
      const refreshedMl = evaluateRiskML(existingFrame.features, updatedTarget.speed_limit_kmh);
      const refreshedActuator = buildActuatorPayload({
        nodeId,
        riskLevel: refreshedMl.risk_level,
        features: existingFrame.features,
        timestamp: existingFrame.timestamp,
        speedLimitKmh: updatedTarget.speed_limit_kmh,
        manualOverride: state.manualOverrides[nodeId],
      });
      nextLatest[nodeId] = {
        ...existingFrame,
        ml_prediction: refreshedMl,
        actuator: refreshedActuator,
      };
    }

    set({ nodes: nextNodes, latestByNode: nextLatest });
  },

  resetDefaultNodes: () => {
    const state = get();
    if (state.accessMode !== "OPERATOR") return;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(NODES_STORAGE_KEY);
        window.localStorage.removeItem(LEGACY_NODES_STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
    }
    const nextNodes = [...DEFAULT_BLACKSPOTS];
    const nextSelectedId = nextNodes.some((n) => n.node_id === state.selectedNodeId)
      ? state.selectedNodeId
      : nextNodes[0]!.node_id;

    if (state.mode === "SIMULATOR") {
      const seeded = generateSimulatorTick({
        nodes: nextNodes,
        selectedNodeId: nextSelectedId,
        preset: state.simPreset,
        faults: state.faults,
        tick: state.simTick,
        caches: state.imputationCaches,
        lastSeenByNode: state.lastSeenByNode,
        manualOverrides: state.manualOverrides,
      });
      const baseDefault: TrafficStoreState = {
        ...state,
        nodes: nextNodes,
        selectedNodeId: nextSelectedId,
      };
      const patch = applyFramesToState(baseDefault, seeded.frames);
      set({
        nodes: nextNodes,
        selectedNodeId: nextSelectedId,
        ...patch,
        imputationCaches: seeded.nextCaches,
        lastSeenByNode: seeded.nextLastSeen,
      });
      return;
    }

    set({ nodes: nextNodes, selectedNodeId: nextSelectedId });
  },

  clearIncidentLogs: () => {
    if (get().accessMode !== "OPERATOR") return;
    set({ incidentLogs: [] });
  },
}));
