export type RiskLevel = "Low" | "Moderate" | "High" | "Critical";

export type RainLevel = "KERING" | "GERIMIS" | "SEDANG" | "LEBAT";

export type FeatureKey = "T" | "RH" | "L" | "R" | "D" | "St";

export type NodeConnectionStatus = "ONLINE" | "DEGRADED" | "OFFLINE";

export type TransportMode = "SIMULATOR" | "LIVE";

export type TransportState =
  | "SIMULATOR"
  | "CONNECTED"
  | "CONNECTING"
  | "RECONNECTING"
  | "OFFLINE";

export type TriggerSource = "AUTO_ML" | "MANUAL_OVERRIDE";

export type ThemeMode = "dark" | "daylight";

export type AccessMode = "OPERATOR" | "PUBLIC";

export type SimulatorPreset = "LOW" | "MODERATE" | "HIGH" | "CRITICAL";

export interface VehicleBreakdown {
  motor: number;
  mobil: number;
  truk_bus: number;
}

export interface WeatherSensorPayload {
  node_id: string;
  device_id: string;
  timestamp: string;
  T: number | null;
  RH: number | null;
  L: number | null;
  L_adc?: number | null;
  R: number | null;
  rain_level?: RainLevel | null;
  battery_v?: number | null;
  rssi_dbm?: number | null;
}

export interface VisionSensorPayload {
  node_id: string;
  device_id: string;
  timestamp: string;
  D: number | null;
  vehicle_breakdown?: Partial<VehicleBreakdown> | null;
  St: number | null;
  roi_distance_m?: number | null;
  fps: number | null;
  camera_status?: NodeConnectionStatus;
  snapshot_url?: string | null;
}

export interface FusedFeatures {
  T: number;
  RH: number;
  L: number;
  L_adc: number;
  R: number;
  rain_level: RainLevel;
  D: number;
  vehicle_breakdown: VehicleBreakdown;
  St: number;
}

export interface RiskProbabilities {
  Low: number;
  Moderate: number;
  High: number;
  Critical: number;
}

export interface ContributingFactor {
  feature: FeatureKey;
  label: string;
  impact_score: number;
}

export interface MLPrediction {
  model_name: string;
  risk_level: RiskLevel;
  confidence: number;
  probabilities: RiskProbabilities;
  contributing_factors: ContributingFactor[];
}

export interface ActuatorPayload {
  command_id: string;
  node_id: string;
  risk_level: RiskLevel;
  buzzer_active: boolean;
  led_message: string;
  triggered_by: TriggerSource;
  timestamp: string;
  operator_note?: string;
}

export interface FusionMeta {
  delta_t_sec: number;
  imputed_fields: FeatureKey[];
  e2e_latency_ms: number;
  imputation_method: "NONE" | "LOCF" | "ROLLING_MEDIAN" | "DEFAULT_FALLBACK";
}

export interface NodeHealth {
  esp32_status: NodeConnectionStatus;
  esp32_last_seen: string;
  edge_cv_status: NodeConnectionStatus;
  edge_cv_last_seen: string;
  edge_cv_fps: number;
  mqtt_connected: boolean;
  battery_v?: number;
  rssi_dbm?: number;
}

export interface FusedTelemetryFrame {
  node_id: string;
  timestamp: string;
  sensor_timestamp: string;
  features: FusedFeatures;
  ml_prediction: MLPrediction;
  actuator: ActuatorPayload;
  fusion_meta: FusionMeta;
  node_health: NodeHealth;
  source_mode: TransportMode;
}

export interface BlackspotNode {
  node_id: string;
  location_name: string;
  corridor_name: string;
  latitude: number;
  longitude: number;
  speed_limit_kmh: number;
  roi_distance_m: number;
  camera_stream_url: string;
  esp32_device_id: string;
  edge_cv_device_id: string;
  segment_coordinates: [number, number][];
}

export type IncidentEventType =
  | "RISK_ESCALATION"
  | "RISK_RECOVERY"
  | "SENSOR_FAULT"
  | "MANUAL_OVERRIDE"
  | "SYSTEM_EVENT";

export interface IncidentLogEntry {
  id: string;
  timestamp: string;
  node_id: string;
  location_name: string;
  event_type: IncidentEventType;
  previous_risk_level: RiskLevel | null;
  risk_level: RiskLevel;
  confidence_pct: number;
  summary: string;
  imputed_fields: FeatureKey[];
  buzzer_active: boolean;
  led_message: string;
  triggered_by: TriggerSource | "SYSTEM";
  e2e_latency_ms: number;
}

export interface FaultInjectionState {
  dht22Drop: boolean;
  esp32Offline: boolean;
  edgeCvPaused: boolean;
  latencySpike: boolean;
  wsDisconnected: boolean;
}

export interface ManualOverrideState {
  active: boolean;
  risk_level: RiskLevel;
  buzzer_active: boolean;
  led_message: string;
  activated_at: string;
  operator_note: string;
}
