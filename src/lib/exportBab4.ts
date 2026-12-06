import { DEFAULT_ROI_DISTANCE_M, DEFAULT_SPEED_LIMIT_KMH } from "@/config/blackspots";
import { evaluateSpeedCompliance } from "@/lib/fusionEngine";
import type {
  ActuatorPayload,
  BlackspotNode,
  FusedTelemetryFrame,
  IncidentLogEntry,
} from "@/types/telemetry";

export const BAB4_CSV_HEADERS = [
  "timestamp_iso",
  "node_id",
  "location_name",
  "temp_c",
  "humidity_pct",
  "light_lux",
  "rain_mm_h",
  "density_veh",
  "motor_count",
  "car_count",
  "truck_bus_count",
  "avg_speed_kmh",
  "risk_level",
  "confidence_pct",
  "imputed_fields",
  "buzzer_active",
  "led_message",
  "e2e_latency_ms",
] as const;

/**
 * RFC 4180 CSV cell escaping with strict defense against undefined, null, NaN, and objects.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  const str = typeof value === "string" ? value : JSON.stringify(value);
  const needsQuotes =
    str.includes(",") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r");
  if (!needsQuotes) return str;
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildBab4Csv(
  frames: readonly FusedTelemetryFrame[],
  nodesById: Readonly<Record<string, BlackspotNode>>
): string {
  const rows: string[] = [BAB4_CSV_HEADERS.join(",")];

  for (const frame of frames) {
    const node = nodesById[frame.node_id];
    const locationName = node?.location_name ?? frame.node_id;
    const f = frame.features;
    const cells: unknown[] = [
      frame.timestamp,
      frame.node_id,
      locationName,
      Number(f.T.toFixed(2)),
      Number(f.RH.toFixed(2)),
      Number(f.L.toFixed(1)),
      Number(f.R.toFixed(2)),
      Math.round(f.D),
      Math.round(f.vehicle_breakdown.motor),
      Math.round(f.vehicle_breakdown.mobil),
      Math.round(f.vehicle_breakdown.truk_bus),
      Number(f.St.toFixed(2)),
      frame.ml_prediction.risk_level,
      Number(frame.ml_prediction.confidence.toFixed(1)),
      frame.fusion_meta.imputed_fields.join(";"),
      frame.actuator.buzzer_active,
      frame.actuator.led_message,
      Math.round(frame.fusion_meta.e2e_latency_ms),
    ];
    rows.push(cells.map(escapeCsvCell).join(","));
  }

  return rows.join("\r\n");
}

export interface Bab4JsonExportBundle {
  system_name: "SIGAP-PENS";
  exported_at_iso: string;
  schema_version: "1.0.0";
  total_telemetry_samples: number;
  total_incidents: number;
  total_actuator_commands: number;
  nodes: BlackspotNode[];
  telemetry_records: Array<{
    timestamp_iso: string;
    node_id: string;
    location_name: string;
    temp_c: number;
    humidity_pct: number;
    light_lux: number;
    rain_mm_h: number;
    density_veh: number;
    motor_count: number;
    car_count: number;
    truck_bus_count: number;
    avg_speed_kmh: number;
    speed_limit_kmh: number;
    is_over_speed: boolean;
    roi_distance_m: number;
    risk_level: string;
    confidence_pct: number;
    imputed_fields: string[];
    buzzer_active: boolean;
    led_message: string;
    e2e_latency_ms: number;
    source_mode: string;
  }>;
  incident_logs: IncidentLogEntry[];
  actuator_commands: ActuatorPayload[];
}

export function buildBab4JsonBundle(params: {
  frames: readonly FusedTelemetryFrame[];
  nodes: readonly BlackspotNode[];
  incidents: readonly IncidentLogEntry[];
  actuatorCommands: readonly ActuatorPayload[];
}): Bab4JsonExportBundle {
  const nodesById: Record<string, BlackspotNode> = {};
  for (const n of params.nodes) {
    nodesById[n.node_id] = n;
  }

  return {
    system_name: "SIGAP-PENS",
    exported_at_iso: new Date().toISOString(),
    schema_version: "1.0.0",
    total_telemetry_samples: params.frames.length,
    total_incidents: params.incidents.length,
    total_actuator_commands: params.actuatorCommands.length,
    nodes: [...params.nodes],
    telemetry_records: params.frames.map((frame) => {
      const f = frame.features;
      const node = nodesById[frame.node_id];
      const speedLimitKmh = node?.speed_limit_kmh ?? DEFAULT_SPEED_LIMIT_KMH;
      const roiDistanceM = node?.roi_distance_m ?? DEFAULT_ROI_DISTANCE_M;
      const speedCheck = evaluateSpeedCompliance(f.St, speedLimitKmh);
      return {
        timestamp_iso: frame.timestamp,
        node_id: frame.node_id,
        location_name: node?.location_name ?? frame.node_id,
        temp_c: Number(f.T.toFixed(2)),
        humidity_pct: Number(f.RH.toFixed(2)),
        light_lux: Number(f.L.toFixed(1)),
        rain_mm_h: Number(f.R.toFixed(2)),
        density_veh: Math.round(f.D),
        motor_count: Math.round(f.vehicle_breakdown.motor),
        car_count: Math.round(f.vehicle_breakdown.mobil),
        truck_bus_count: Math.round(f.vehicle_breakdown.truk_bus),
        avg_speed_kmh: Number(f.St.toFixed(2)),
        speed_limit_kmh: speedCheck.speedLimitKmh,
        is_over_speed: speedCheck.isOverLimit,
        roi_distance_m: roiDistanceM,
        risk_level: frame.ml_prediction.risk_level,
        confidence_pct: Number(frame.ml_prediction.confidence.toFixed(1)),
        imputed_fields: [...frame.fusion_meta.imputed_fields],
        buzzer_active: frame.actuator.buzzer_active,
        led_message: frame.actuator.led_message,
        e2e_latency_ms: Math.round(frame.fusion_meta.e2e_latency_ms),
        source_mode: frame.source_mode,
      };
    }),
    incident_logs: [...params.incidents],
    actuator_commands: [...params.actuatorCommands],
  };
}

export function triggerBrowserDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
