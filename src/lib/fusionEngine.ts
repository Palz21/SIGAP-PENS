import {
  DEFAULT_SPEED_LIMIT_KMH,
  MIN_SPEED_LIMIT_KMH,
  PHYSICAL_BOUNDS,
  RISK_METADATA,
} from "@/config/blackspots";
import type {
  ActuatorPayload,
  ContributingFactor,
  FeatureKey,
  FusedFeatures,
  FusedTelemetryFrame,
  FusionMeta,
  ManualOverrideState,
  MLPrediction,
  NodeConnectionStatus,
  RainLevel,
  RiskLevel,
  RiskProbabilities,
  TransportMode,
  VehicleBreakdown,
  VisionSensorPayload,
  WeatherSensorPayload,
} from "@/types/telemetry";

export const IMPUTATION_STALENESS_TTL_MS = 30_000;
export const HEARTBEAT_DEGRADED_MS = 10_000;
export const HEARTBEAT_OFFLINE_MS = 30_000;
export const CRITICAL_PERSISTENCE_TICKS = 3;
export const CRITICAL_COOLDOWN_MS = 10_000;

export interface RiskHysteresisState {
  effectiveRisk: RiskLevel;
  consecutiveCriticalTicks: number;
  criticalHoldUntilMs: number;
}

/**
 * Temporal hysteresis / debouncing for continuous 1 Hz telemetry streams.
 * Prevents 1-second single-vehicle outliers or DeepSORT tracking glitches from triggering
 * Critical buzzer blasts, and prevents rapid LED/Buzzer flickering via cooldown hold.
 */
export function applyRiskHysteresis(params: {
  rawRisk: RiskLevel;
  vehicleCount: number;
  nowMs: number;
  prev?: RiskHysteresisState;
  persistenceTicks?: number;
  cooldownMs?: number;
}): { effectiveRisk: RiskLevel; nextState: RiskHysteresisState } {
  const {
    rawRisk,
    vehicleCount,
    nowMs,
    prev,
    persistenceTicks = CRITICAL_PERSISTENCE_TICKS,
    cooldownMs = CRITICAL_COOLDOWN_MS,
  } = params;

  // Zero-vehicle guard: never hold or escalate Critical acoustic alarm on an empty road
  const gatedRisk: RiskLevel =
    rawRisk === "Critical" && vehicleCount <= 0 ? "High" : rawRisk;

  const prevEffective: RiskLevel = prev?.effectiveRisk ?? "Low";
  const prevTicks = prev?.consecutiveCriticalTicks ?? 0;
  const prevHoldUntil = prev?.criticalHoldUntilMs ?? 0;

  if (gatedRisk === "Critical") {
    const nextTicks = prevTicks + 1;
    if (prevEffective === "Critical" || nextTicks >= persistenceTicks) {
      const nextState: RiskHysteresisState = {
        effectiveRisk: "Critical",
        consecutiveCriticalTicks: nextTicks,
        criticalHoldUntilMs: nowMs + cooldownMs,
      };
      return { effectiveRisk: "Critical", nextState };
    }
    const nextState: RiskHysteresisState = {
      effectiveRisk: "High",
      consecutiveCriticalTicks: nextTicks,
      criticalHoldUntilMs: prevHoldUntil,
    };
    return { effectiveRisk: "High", nextState };
  }

  // Cooldown hold when stepping down from active Critical while vehicles are present
  if (prevEffective === "Critical" && vehicleCount > 0 && nowMs < prevHoldUntil) {
    const nextState: RiskHysteresisState = {
      effectiveRisk: "Critical",
      consecutiveCriticalTicks: 0,
      criticalHoldUntilMs: prevHoldUntil,
    };
    return { effectiveRisk: "Critical", nextState };
  }

  const nextState: RiskHysteresisState = {
    effectiveRisk: gatedRisk,
    consecutiveCriticalTicks: 0,
    criticalHoldUntilMs: 0,
  };
  return { effectiveRisk: gatedRisk, nextState };
}

export interface LastValidReading {
  value: number;
  timestampMs: number;
}

export type NodeImputationCache = Partial<Record<FeatureKey, LastValidReading>>;

export function isPhysicallyValid(key: FeatureKey, value: unknown): value is number {
  if (typeof value !== "number" || !Number.isFinite(value)) return false;
  const bounds = PHYSICAL_BOUNDS[key];
  return value >= bounds.min && value <= bounds.max;
}

export function deriveRainLevel(rainMmH: number): RainLevel {
  if (rainMmH < 0.5) return "KERING";
  if (rainMmH < 5.0) return "GERIMIS";
  if (rainMmH < 20.0) return "SEDANG";
  return "LEBAT";
}

export function luxToAdc12Bit(lux: number): number {
  const clamped = Math.max(0, Math.min(100000, lux));
  const normalized = Math.log10(clamped + 1) / 5;
  return Math.round(Math.max(0, Math.min(4095, normalized * 4095)));
}

export function computeNodeStatusFromHeartbeat(
  lastSeenIso: string,
  nowMs: number,
  hasImputedFields: boolean
): NodeConnectionStatus {
  const seenMs = Date.parse(lastSeenIso);
  if (!Number.isFinite(seenMs)) return "OFFLINE";
  const ageMs = Math.max(0, nowMs - seenMs);
  if (ageMs >= HEARTBEAT_OFFLINE_MS) return "OFFLINE";
  if (ageMs >= HEARTBEAT_DEGRADED_MS || hasImputedFields) return "DEGRADED";
  return "ONLINE";
}

/**
 * Validates all 6 feature inputs X = [T, RH, L, R, D, St] and applies LOCF imputation
 * within the 30s staleness TTL when a field is null, NaN, or outside physical bounds.
 */
export function fuseAndImputeFeatures(params: {
  weather: Partial<WeatherSensorPayload>;
  vision: Partial<VisionSensorPayload>;
  cache: NodeImputationCache;
  nowMs: number;
}): {
  features: FusedFeatures;
  imputedFields: FeatureKey[];
  method: FusionMeta["imputation_method"];
  nextCache: NodeImputationCache;
} {
  const { weather, vision, cache, nowMs } = params;
  const nextCache: NodeImputationCache = { ...cache };
  const imputedFields: FeatureKey[] = [];
  let usedLocf = false;
  let usedDefault = false;

  const resolveField = (key: FeatureKey, raw: unknown): number => {
    if (isPhysicallyValid(key, raw)) {
      nextCache[key] = { value: raw, timestampMs: nowMs };
      return raw;
    }
    imputedFields.push(key);
    const cached = cache[key];
    if (cached && nowMs - cached.timestampMs <= IMPUTATION_STALENESS_TTL_MS) {
      usedLocf = true;
      return cached.value;
    }
    usedDefault = true;
    return PHYSICAL_BOUNDS[key].fallback;
  };

  const T = resolveField("T", weather.T);
  const RH = resolveField("RH", weather.RH);
  const L = resolveField("L", weather.L);
  const R = resolveField("R", weather.R);
  const D = Math.round(resolveField("D", vision.D));
  const St = resolveField("St", vision.St);

  const rawBreakdown = vision.vehicle_breakdown;
  const hasValidBreakdown =
    rawBreakdown &&
    typeof rawBreakdown.motor === "number" &&
    typeof rawBreakdown.mobil === "number" &&
    typeof rawBreakdown.truk_bus === "number" &&
    Number.isFinite(rawBreakdown.motor) &&
    Number.isFinite(rawBreakdown.mobil) &&
    Number.isFinite(rawBreakdown.truk_bus);

  const vehicle_breakdown: VehicleBreakdown = hasValidBreakdown
    ? {
        motor: Math.max(0, Math.round(rawBreakdown.motor as number)),
        mobil: Math.max(0, Math.round(rawBreakdown.mobil as number)),
        truk_bus: Math.max(0, Math.round(rawBreakdown.truk_bus as number)),
      }
    : {
        motor: Math.round(D * 0.62),
        mobil: Math.round(D * 0.28),
        truk_bus: Math.max(0, D - Math.round(D * 0.62) - Math.round(D * 0.28)),
      };

  const L_adc =
    typeof weather.L_adc === "number" && Number.isFinite(weather.L_adc)
      ? Math.max(0, Math.min(4095, Math.round(weather.L_adc)))
      : luxToAdc12Bit(L);

  const rain_level: RainLevel =
    weather.rain_level && !imputedFields.includes("R")
      ? weather.rain_level
      : deriveRainLevel(R);

  let method: FusionMeta["imputation_method"] = "NONE";
  if (imputedFields.length > 0) {
    method = usedLocf && !usedDefault ? "LOCF" : "DEFAULT_FALLBACK";
  }

  return {
    features: {
      T: Number(T.toFixed(1)),
      RH: Number(RH.toFixed(1)),
      L: Number(L.toFixed(0)),
      L_adc,
      R: Number(R.toFixed(1)),
      rain_level,
      D,
      vehicle_breakdown,
      St: Number(St.toFixed(1)),
    },
    imputedFields,
    method,
    nextCache,
  };
}

export interface SpeedComplianceResult {
  speedKmh: number;
  speedLimitKmh: number;
  deltaKmh: number;
  isOverLimit: boolean;
  severity: "SAFE" | "WARNING" | "SEVERE";
  badgeText: string;
  detailText: string;
}

/**
 * Compares real-time average speed St against the blackspot segment's legal/safe speed limit.
 * Rounds to 0.1 km/jam first so badge state and displayed St never diverge on boundary floats.
 */
export function evaluateSpeedCompliance(
  avgSpeedKmh: number,
  speedLimitKmh: number
): SpeedComplianceResult {
  const speedKmh = Number.isFinite(avgSpeedKmh) ? Number(avgSpeedKmh.toFixed(1)) : 0;
  const normalizedLimit =
    Number.isFinite(speedLimitKmh) && speedLimitKmh >= MIN_SPEED_LIMIT_KMH
      ? Math.round(speedLimitKmh)
      : DEFAULT_SPEED_LIMIT_KMH;
  const deltaKmh = Number((speedKmh - normalizedLimit).toFixed(1));
  const isOverLimit = deltaKmh > 0;
  const severity: SpeedComplianceResult["severity"] = !isOverLimit
    ? "SAFE"
    : deltaKmh >= 10
      ? "SEVERE"
      : "WARNING";

  return {
    speedKmh,
    speedLimitKmh: normalizedLimit,
    deltaKmh,
    isOverLimit,
    severity,
    badgeText: isOverLimit ? "MELEBIHI BATAS" : "DALAM BATAS",
    detailText: isOverLimit
      ? `+${deltaKmh.toFixed(1)} km/jam di atas batas (${normalizedLimit} km/jam)`
      : `Dalam batas aman (${normalizedLimit} km/jam)`,
  };
}

/**
 * Deterministic Random Forest / XGBoost-equivalent scoring model aligned with Tabel 3.2.
 * Produces calibrated 4-class probabilities and ranked explainability factors.
 */
export function evaluateRiskML(
  features: FusedFeatures,
  speedLimitKmh: number = DEFAULT_SPEED_LIMIT_KMH
): MLPrediction {
  const { T, RH, L, R, D, St } = features;
  const speedCheck = evaluateSpeedCompliance(St, speedLimitKmh);
  const effectiveLimit = speedCheck.speedLimitKmh;

  // Domain-calibrated nonlinear risk contributions [0..1] aligned with Tabel 3.2
  // Initial rain (0.5-5 mm/jam) creates slick oil-water film; >20 mm/jam risks aquaplaning
  const rainScore =
    R < 0.5
      ? 0
      : R < 5
        ? 0.28 + ((R - 0.5) / 4.5) * 0.22
        : Math.min(1, 0.5 + ((R - 5) / 30) * 0.5);

  const visibilityScore =
    L >= 6000
      ? 0
      : L >= 1000
        ? ((6000 - L) / 5000) * 0.28
        : 0.28 + Math.min(0.72, ((1000 - L) / 920) * 0.72);

  const fogScore = RH > 76 ? Math.min(1, (RH - 76) / 22) : 0;

  const densityScore =
    D <= 16
      ? (D / 16) * 0.12
      : D <= 36
        ? 0.25 + ((D - 16) / 20) * 0.4
        : Math.min(1, 0.65 + ((D - 36) / 24) * 0.35);

  const excessSpeed = Math.max(0, St - effectiveLimit * 0.88);
  const speedRiskBase = Math.min(1, excessSpeed / 25);
  const overLimitRatio = speedCheck.isOverLimit ? Math.min(1, speedCheck.deltaKmh / 22) : 0;
  // Dry-corridor speeding penalty so severe overspeed alone escalates risk even without rain
  const dryOverspeedScore = (1 - rainScore) * overLimitRatio * 0.22;
  // Wet road + elevated speed compounds aquaplaning & stopping distance dramatically
  const wetSpeedInteraction = rainScore * Math.min(1, St / 55);
  const heatSlipScore = T > 36 ? Math.min(0.2, (T - 36) / 20) : 0;

  const compositeIndex =
    rainScore * 0.34 +
    densityScore * 0.25 +
    visibilityScore * 0.16 +
    fogScore * 0.08 +
    wetSpeedInteraction * 0.16 +
    speedRiskBase * 0.1 +
    dryOverspeedScore +
    heatSlipScore * 0.03;

  // Compute class logits centered on Tabel 3.2 thresholds
  const centers: Record<RiskLevel, number> = {
    Low: 0.1,
    Moderate: 0.38,
    High: 0.68,
    Critical: 0.94,
  };
  const temperature = 0.125;

  const rawExp: Record<RiskLevel, number> = {
    Low: Math.exp(-Math.pow(compositeIndex - centers.Low, 2) / (2 * temperature * temperature)),
    Moderate: Math.exp(-Math.pow(compositeIndex - centers.Moderate, 2) / (2 * temperature * temperature)),
    High: Math.exp(-Math.pow(compositeIndex - centers.High, 2) / (2 * temperature * temperature)),
    Critical: Math.exp(-Math.pow(compositeIndex - centers.Critical, 2) / (2 * temperature * temperature)),
  };

  // Enforce domain safety guardrails for extreme weather/traffic combinations (Tabel 3.2)
  // Zero-vehicle suppression (D === 0): keep environmental warning at High (LED only), never Critical acoustic alarm
  if (D >= 1 && R >= 28 && (L <= 250 || St >= 58 || D >= 48)) {
    rawExp.Critical *= 4.0;
  } else if (D === 0 && R >= 20) {
    rawExp.High += rawExp.Critical;
    rawExp.Critical = 0;
    rawExp.High *= 2.8;
  } else if (R >= 12 && (D >= 32 || St >= 45)) {
    rawExp.High *= 2.8;
  } else if (R < 0.5 && D <= 18 && L >= 5000 && !speedCheck.isOverLimit) {
    rawExp.Low *= 2.8;
  }

  if (D === 0 && rawExp.Critical > 0) {
    rawExp.High += rawExp.Critical;
    rawExp.Critical = 0;
  }

  const total = rawExp.Low + rawExp.Moderate + rawExp.High + rawExp.Critical || 1;
  const probabilities: RiskProbabilities = {
    Low: Number(((rawExp.Low / total) * 100).toFixed(1)),
    Moderate: Number(((rawExp.Moderate / total) * 100).toFixed(1)),
    High: Number(((rawExp.High / total) * 100).toFixed(1)),
    Critical: Number(((rawExp.Critical / total) * 100).toFixed(1)),
  };

  // Normalize rounding error onto dominant class so sum = 100.0
  const entries = Object.entries(probabilities) as Array<[RiskLevel, number]>;
  entries.sort((a, b) => b[1] - a[1]);
  const [risk_level, topProb] = entries[0] ?? ["Low", 100];
  const probSum =
    probabilities.Low + probabilities.Moderate + probabilities.High + probabilities.Critical;
  probabilities[risk_level] = Number((topProb + (100 - probSum)).toFixed(1));

  // Build explainable contributing factors
  const candidates: ContributingFactor[] = [];

  if (R >= 20) {
    candidates.push({
      feature: "R",
      label: `Hujan lebat (${R.toFixed(1)} mm/jam) meningkatkan risiko aquaplaning`,
      impact_score: Number((rainScore * 0.48).toFixed(2)),
    });
  } else if (R >= 5) {
    candidates.push({
      feature: "R",
      label: `Hujan sedang (${R.toFixed(1)} mm/jam) membuat permukaan aspal licin`,
      impact_score: Number((rainScore * 0.36).toFixed(2)),
    });
  } else if (R >= 0.5) {
    candidates.push({
      feature: "R",
      label: `Gerimis ringan (${R.toFixed(1)} mm/jam) menurunkan gesekan awal ban`,
      impact_score: Number((rainScore * 0.22).toFixed(2)),
    });
  }

  if (D >= 42) {
    candidates.push({
      feature: "D",
      label: `Kepadatan kritis (${D} kend/segmen) mempersempit jarak pengereman`,
      impact_score: Number((densityScore * 0.34).toFixed(2)),
    });
  } else if (D >= 24) {
    candidates.push({
      feature: "D",
      label: `Kepadatan tinggi (${D} kend/segmen) memicu antrean dinamis`,
      impact_score: Number((densityScore * 0.26).toFixed(2)),
    });
  }

  if (L < 300) {
    candidates.push({
      feature: "L",
      label: `Pencahayaan sangat rendah (${L} Lux) membatasi jarak pandang pengemudi`,
      impact_score: Number((visibilityScore * 0.3).toFixed(2)),
    });
  } else if (L < 800) {
    candidates.push({
      feature: "L",
      label: `Intensitas cahaya redup (${L} Lux) menurunkan visibilitas marka`,
      impact_score: Number((visibilityScore * 0.2).toFixed(2)),
    });
  }

  if (speedCheck.isOverLimit || (R >= 10 && St >= 45)) {
    const speedImpact = Math.max(
      speedRiskBase * 0.32,
      wetSpeedInteraction * 0.32,
      overLimitRatio * 0.3
    );
    candidates.push({
      feature: "St",
      label:
        speedCheck.isOverLimit && R >= 10
          ? `Kecepatan ${St.toFixed(1)} km/jam (+${speedCheck.deltaKmh.toFixed(1)} km/jam di atas batas ${effectiveLimit} km/jam) pada aspal basah`
          : speedCheck.isOverLimit
            ? `Kecepatan rata-rata ${St.toFixed(1)} km/jam (+${speedCheck.deltaKmh.toFixed(1)} km/jam di atas batas ${effectiveLimit} km/jam)`
            : `Kecepatan ${St.toFixed(1)} km/jam terlalu tinggi untuk kondisi aspal basah`,
      impact_score: Number(Math.max(0.12, speedImpact).toFixed(2)),
    });
  }

  if (RH >= 88) {
    candidates.push({
      feature: "RH",
      label: `Kelembapan tinggi (${RH.toFixed(1)}%) mengindikasikan potensi kabut tipis`,
      impact_score: Number((fogScore * 0.2).toFixed(2)),
    });
  }

  if (candidates.length === 0) {
    candidates.push({
      feature: "T",
      label: `Cuaca kering (${T.toFixed(1)} °C, cahaya ${L} Lux) dengan arus terkendali`,
      impact_score: 0.12,
    });
    candidates.push({
      feature: "St",
      label: `Kecepatan rata-rata ${St.toFixed(1)} km/jam dalam batas aman (${effectiveLimit} km/jam)`,
      impact_score: 0.09,
    });
  }

  candidates.sort((a, b) => b.impact_score - a.impact_score);

  return {
    model_name: "XGBoost-Fusion-v1",
    risk_level,
    confidence: probabilities[risk_level],
    probabilities,
    contributing_factors: candidates.slice(0, 4),
  };
}

export function buildActuatorPayload(params: {
  nodeId: string;
  riskLevel: RiskLevel;
  features: FusedFeatures;
  timestamp: string;
  speedLimitKmh?: number;
  manualOverride?: ManualOverrideState;
}): ActuatorPayload {
  const { nodeId, riskLevel, features, timestamp, speedLimitKmh, manualOverride } = params;

  if (manualOverride?.active) {
    return {
      command_id: `ovr-${nodeId}-${Date.parse(manualOverride.activated_at) || Date.now()}`,
      node_id: nodeId,
      risk_level: manualOverride.risk_level,
      buzzer_active: manualOverride.buzzer_active,
      led_message: manualOverride.led_message,
      triggered_by: "MANUAL_OVERRIDE",
      timestamp: manualOverride.activated_at,
      operator_note: manualOverride.operator_note,
    };
  }

  const meta = RISK_METADATA[riskLevel];
  let ledMessage = meta.defaultLedMessage;
  const isOverSpeed =
    speedLimitKmh !== undefined
      ? evaluateSpeedCompliance(features.St, speedLimitKmh).isOverLimit
      : false;

  if (riskLevel === "High") {
    if (features.R >= 10 && features.D === 0) {
      ledMessage = "WASPADA JALAN LICIN - KURANGI KECEPATAN";
    } else if (features.R >= 10) {
      ledMessage = "WASPADA JALAN LICIN & PADAT - KURANGI KECEPATAN";
    } else if (isOverSpeed && features.D < 24) {
      ledMessage = "PERINGATAN KECEPATAN TINGGI - PATUHI BATAS SEGMEN";
    } else {
      ledMessage = "KEPADATAN TINGGI DI DEPAN - JAGA JARAK & PELANKAN";
    }
  } else if (riskLevel === "Critical") {
    if (features.R >= 15 && features.L < 300) {
      ledMessage = "BAHAYA KRITIS: HUJAN DERAS & VISIBILITAS RENDAH - PELANKAN";
    } else if (features.L < 300) {
      ledMessage = "BAHAYA KRITIS: VISIBILITAS SANGAT RENDAH - PELANKAN SEGERA";
    } else {
      ledMessage = "BAHAYA KRITIS BLACKSPOT - AKTIVASI PERINGATAN DARURAT";
    }
  }

  return {
    command_id: `auto-${nodeId}-${Date.now()}`,
    node_id: nodeId,
    risk_level: riskLevel,
    buzzer_active: meta.activatesBuzzer && features.D > 0,
    led_message: ledMessage,
    triggered_by: "AUTO_ML",
    timestamp,
  };
}

/**
 * Safely parses raw JSON payloads from WebSocket/Supabase without throwing on partial/malformed inputs.
 * Missing or null fields pass through fuseAndImputeFeatures so the UI marks them IMPUTED instead of crashing.
 */
export function sanitizeIncomingLiveMessage(
  rawData: unknown,
  cacheByNode: Record<string, NodeImputationCache>,
  speedLimitByNode: Record<string, number>,
  manualOverrides: Record<string, ManualOverrideState>,
  sourceMode: TransportMode = "LIVE"
): { frame: FusedTelemetryFrame; nextCache: NodeImputationCache } | null {
  if (!rawData || typeof rawData !== "object") return null;
  const envelope = rawData as Record<string, unknown>;

  // Cleanly ignore non-telemetry WebSocket control envelopes (heartbeat, ping/pong, ack)
  if (
    typeof envelope.type === "string" &&
    envelope.type !== "telemetry_fused" &&
    !envelope.node_id
  ) {
    return null;
  }

  const payload =
    envelope.type === "telemetry_fused" && envelope.payload && typeof envelope.payload === "object"
      ? (envelope.payload as Record<string, unknown>)
      : envelope;

  const nodeId = typeof payload.node_id === "string" && payload.node_id.trim() ? payload.node_id.trim() : null;
  if (!nodeId) return null;

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const sensorTs =
    typeof payload.sensor_timestamp === "string"
      ? payload.sensor_timestamp
      : typeof payload.timestamp === "string"
        ? payload.timestamp
        : nowIso;

  const rawFeatures = (payload.features && typeof payload.features === "object"
    ? (payload.features as Record<string, unknown>)
    : payload) as Record<string, unknown>;

  const weatherInput: Partial<WeatherSensorPayload> = {
    node_id: nodeId,
    T: typeof rawFeatures.T === "number" ? rawFeatures.T : null,
    RH: typeof rawFeatures.RH === "number" ? rawFeatures.RH : null,
    L: typeof rawFeatures.L === "number" ? rawFeatures.L : null,
    L_adc: typeof rawFeatures.L_adc === "number" ? rawFeatures.L_adc : null,
    R: typeof rawFeatures.R === "number" ? rawFeatures.R : null,
  };

  const rawVb =
    rawFeatures.vehicle_breakdown && typeof rawFeatures.vehicle_breakdown === "object"
      ? (rawFeatures.vehicle_breakdown as Partial<VehicleBreakdown>)
      : null;

  const visionInput: Partial<VisionSensorPayload> = {
    node_id: nodeId,
    D: typeof rawFeatures.D === "number" ? rawFeatures.D : null,
    St: typeof rawFeatures.St === "number" ? rawFeatures.St : null,
    vehicle_breakdown: rawVb,
    fps: typeof rawFeatures.fps === "number" ? rawFeatures.fps : null,
  };

  const { features, imputedFields, method, nextCache } = fuseAndImputeFeatures({
    weather: weatherInput,
    vision: visionInput,
    cache: cacheByNode[nodeId] ?? {},
    nowMs,
  });

  // Merge server-declared imputed fields with locally detected ones
  const serverMeta =
    payload.fusion_meta && typeof payload.fusion_meta === "object"
      ? (payload.fusion_meta as Record<string, unknown>)
      : {};
  const serverImputed = Array.isArray(serverMeta.imputed_fields)
    ? (serverMeta.imputed_fields.filter(
        (k): k is FeatureKey =>
          k === "T" || k === "RH" || k === "L" || k === "R" || k === "D" || k === "St"
      ) as FeatureKey[])
    : [];
  const FEATURE_ORDER: FeatureKey[] = ["T", "RH", "L", "R", "D", "St"];
  const imputedSet = new Set<FeatureKey>([...imputedFields, ...serverImputed]);
  const combinedImputed = FEATURE_ORDER.filter((k) => imputedSet.has(k));

  const nodeSpeedLimit = speedLimitByNode[nodeId] ?? DEFAULT_SPEED_LIMIT_KMH;
  // Use server ML prediction if structurally complete, otherwise run local fallback inference
  let mlPrediction: MLPrediction = evaluateRiskML(features, nodeSpeedLimit);
  if (payload.ml_prediction && typeof payload.ml_prediction === "object") {
    const ml = payload.ml_prediction as Record<string, unknown>;
    const validRisk =
      ml.risk_level === "Low" ||
      ml.risk_level === "Moderate" ||
      ml.risk_level === "High" ||
      ml.risk_level === "Critical";
    if (validRisk && typeof ml.confidence === "number" && Number.isFinite(ml.confidence)) {
      const probs = (ml.probabilities && typeof ml.probabilities === "object"
        ? ml.probabilities
        : {}) as Record<string, unknown>;
      const validFactors: ContributingFactor[] = Array.isArray(ml.contributing_factors)
        ? ml.contributing_factors
            .filter((item): item is ContributingFactor => {
              if (!item || typeof item !== "object") return false;
              const rec = item as Record<string, unknown>;
              const validFeat =
                rec.feature === "T" ||
                rec.feature === "RH" ||
                rec.feature === "L" ||
                rec.feature === "R" ||
                rec.feature === "D" ||
                rec.feature === "St";
              return (
                validFeat &&
                typeof rec.label === "string" &&
                rec.label.trim().length > 0 &&
                typeof rec.impact_score === "number" &&
                Number.isFinite(rec.impact_score)
              );
            })
            .slice(0, 4)
        : [];

      const safeProb = (raw: unknown, fallback: number): number =>
        typeof raw === "number" && Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : fallback;

      mlPrediction = {
        model_name:
          typeof ml.model_name === "string" && ml.model_name.trim()
            ? ml.model_name
            : "XGBoost-Fusion-v1",
        risk_level: ml.risk_level as RiskLevel,
        confidence: Math.max(0, Math.min(100, ml.confidence)),
        probabilities: {
          Low: safeProb(probs.Low, mlPrediction.probabilities.Low),
          Moderate: safeProb(probs.Moderate, mlPrediction.probabilities.Moderate),
          High: safeProb(probs.High, mlPrediction.probabilities.High),
          Critical: safeProb(probs.Critical, mlPrediction.probabilities.Critical),
        },
        contributing_factors:
          validFactors.length > 0 ? validFactors : mlPrediction.contributing_factors,
      };
    }
  }

  const parsedSensorMs = Date.parse(sensorTs);
  const computedLatency = Number.isFinite(parsedSensorMs)
    ? Math.max(0, Math.min(60_000, nowMs - parsedSensorMs))
    : 0;
  const e2eLatency =
    typeof serverMeta.e2e_latency_ms === "number" && Number.isFinite(serverMeta.e2e_latency_ms)
      ? Math.max(0, Math.round(serverMeta.e2e_latency_ms))
      : Math.round(computedLatency);

  const deltaTSec =
    typeof serverMeta.delta_t_sec === "number" && Number.isFinite(serverMeta.delta_t_sec)
      ? Math.max(0, Number(serverMeta.delta_t_sec.toFixed(2)))
      : 0.12;

  // Preserve valid server actuator payload unless a local manual override is actively holding control
  const localOverride = manualOverrides[nodeId];
  let actuator: ActuatorPayload | null = null;
  if (!localOverride?.active && payload.actuator && typeof payload.actuator === "object") {
    const rawAct = payload.actuator as Record<string, unknown>;
    const actRisk =
      rawAct.risk_level === "Low" ||
      rawAct.risk_level === "Moderate" ||
      rawAct.risk_level === "High" ||
      rawAct.risk_level === "Critical"
        ? (rawAct.risk_level as RiskLevel)
        : mlPrediction.risk_level;
    const actLed =
      typeof rawAct.led_message === "string" && rawAct.led_message.trim()
        ? rawAct.led_message.trim()
        : null;
    if (typeof rawAct.buzzer_active === "boolean" && actLed) {
      actuator = {
        command_id:
          typeof rawAct.command_id === "string" && rawAct.command_id.trim()
            ? rawAct.command_id.trim()
            : `srv-${nodeId}-${nowMs}`,
        node_id: nodeId,
        risk_level: actRisk,
        buzzer_active: rawAct.buzzer_active,
        led_message: actLed,
        triggered_by:
          rawAct.triggered_by === "MANUAL_OVERRIDE" ? "MANUAL_OVERRIDE" : "AUTO_ML",
        timestamp:
          typeof rawAct.timestamp === "string" && rawAct.timestamp.trim()
            ? rawAct.timestamp
            : nowIso,
        operator_note:
          typeof rawAct.operator_note === "string" && rawAct.operator_note.trim()
            ? rawAct.operator_note.trim()
            : undefined,
      };
    }
  }

  if (!actuator) {
    actuator = buildActuatorPayload({
      nodeId,
      riskLevel: mlPrediction.risk_level,
      features,
      timestamp: nowIso,
      speedLimitKmh: nodeSpeedLimit,
      manualOverride: localOverride,
    });
  }

  const rawHealth =
    payload.node_health && typeof payload.node_health === "object"
      ? (payload.node_health as Record<string, unknown>)
      : {};

  const esp32LastSeen =
    typeof rawHealth.esp32_last_seen === "string" ? rawHealth.esp32_last_seen : sensorTs;
  const edgeCvLastSeen =
    typeof rawHealth.edge_cv_last_seen === "string" ? rawHealth.edge_cv_last_seen : sensorTs;
  const edgeCvFps =
    typeof rawHealth.edge_cv_fps === "number" && Number.isFinite(rawHealth.edge_cv_fps)
      ? Math.max(0, rawHealth.edge_cv_fps)
      : typeof rawFeatures.fps === "number" && Number.isFinite(rawFeatures.fps)
        ? Math.max(0, rawFeatures.fps)
        : 22.0;

  const frame: FusedTelemetryFrame = {
    node_id: nodeId,
    timestamp: nowIso,
    sensor_timestamp: sensorTs,
    features,
    ml_prediction: mlPrediction,
    actuator,
    fusion_meta: {
      delta_t_sec: deltaTSec,
      imputed_fields: combinedImputed,
      e2e_latency_ms: e2eLatency,
      imputation_method:
        combinedImputed.length > 0 && method === "NONE" ? "LOCF" : method,
    },
    node_health: {
      esp32_status:
        rawHealth.esp32_status === "ONLINE" ||
        rawHealth.esp32_status === "DEGRADED" ||
        rawHealth.esp32_status === "OFFLINE"
          ? rawHealth.esp32_status
          : computeNodeStatusFromHeartbeat(
              esp32LastSeen,
              nowMs,
              combinedImputed.some((k) => k === "T" || k === "RH" || k === "L" || k === "R")
            ),
      esp32_last_seen: esp32LastSeen,
      edge_cv_status:
        rawHealth.edge_cv_status === "ONLINE" ||
        rawHealth.edge_cv_status === "DEGRADED" ||
        rawHealth.edge_cv_status === "OFFLINE"
          ? rawHealth.edge_cv_status
          : computeNodeStatusFromHeartbeat(
              edgeCvLastSeen,
              nowMs,
              combinedImputed.some((k) => k === "D" || k === "St")
            ),
      edge_cv_last_seen: edgeCvLastSeen,
      edge_cv_fps: edgeCvFps,
      mqtt_connected: typeof rawHealth.mqtt_connected === "boolean" ? rawHealth.mqtt_connected : true,
      battery_v:
        typeof rawHealth.battery_v === "number" && Number.isFinite(rawHealth.battery_v)
          ? rawHealth.battery_v
          : 12.2,
      rssi_dbm:
        typeof rawHealth.rssi_dbm === "number" && Number.isFinite(rawHealth.rssi_dbm)
          ? rawHealth.rssi_dbm
          : -64,
    },
    source_mode: sourceMode,
  };

  return { frame, nextCache };
}
