import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import type { ActuatorPayload, FusedTelemetryFrame, IncidentLogEntry } from "@/types/telemetry";

export interface SupabaseAdapterStatus {
  enabled: boolean;
  connected: boolean;
  reason: string;
}

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  return Boolean(url && key);
}

export function getOptionalSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (cachedClient) return cachedClient;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!.trim();
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!.trim();
  cachedClient = createClient(url, key, {
    auth: { persistSession: false },
  });
  return cachedClient;
}

export function getSupabaseStatus(): SupabaseAdapterStatus {
  if (!isSupabaseConfigured()) {
    return {
      enabled: false,
      connected: false,
      reason: "Opsional (env NEXT_PUBLIC_SUPABASE_URL belum diisi, mode lokal aktif)",
    };
  }
  return {
    enabled: true,
    connected: true,
    reason: "Terhubung ke Supabase Realtime & PostgreSQL",
  };
}

/**
 * Plug-and-play Realtime subscription for telemetry_records when Supabase env is provided.
 * Returns a clean unsubscribe callback; safely no-ops when Supabase is not configured.
 */
export function subscribeSupabaseTelemetry(
  onRecord: (record: Record<string, unknown>) => void
): () => void {
  const client = getOptionalSupabaseClient();
  if (!client) return () => {};

  const channel: RealtimeChannel = client
    .channel("sigap-pens-telemetry-stream")
    .on(
      "postgres_changes",
      { event: "INSERT", schema: "public", table: "telemetry_records" },
      (payload) => {
        if (payload.new && typeof payload.new === "object") {
          onRecord(payload.new as Record<string, unknown>);
        }
      }
    )
    .subscribe();

  return () => {
    void client.removeChannel(channel);
  };
}

export async function persistIncidentToSupabase(entry: IncidentLogEntry): Promise<void> {
  const client = getOptionalSupabaseClient();
  if (!client) return;
  try {
    await client.from("incident_logs").insert({
      node_id: entry.node_id,
      occurred_at: entry.timestamp,
      event_type: entry.event_type,
      previous_risk_level: entry.previous_risk_level,
      risk_level: entry.risk_level,
      confidence_pct: entry.confidence_pct,
      summary: entry.summary,
      imputed_fields: entry.imputed_fields,
      buzzer_active: entry.buzzer_active,
      led_message: entry.led_message,
      triggered_by: entry.triggered_by,
      e2e_latency_ms: entry.e2e_latency_ms,
    });
  } catch {
    // Non-blocking optional cloud persistence
  }
}

export async function persistActuatorCommandToSupabase(cmd: ActuatorPayload): Promise<void> {
  const client = getOptionalSupabaseClient();
  if (!client) return;
  try {
    await client.from("actuator_commands").insert({
      command_id: cmd.command_id,
      node_id: cmd.node_id,
      issued_at: cmd.timestamp,
      risk_level: cmd.risk_level,
      buzzer_active: cmd.buzzer_active,
      led_message: cmd.led_message,
      triggered_by: cmd.triggered_by,
      operator_note: cmd.operator_note ?? null,
    });
  } catch {
    // Non-blocking optional cloud persistence
  }
}

export async function persistTelemetrySampleToSupabase(frame: FusedTelemetryFrame): Promise<void> {
  const client = getOptionalSupabaseClient();
  if (!client) return;
  try {
    await client.from("telemetry_records").insert({
      node_id: frame.node_id,
      recorded_at: frame.timestamp,
      sensor_timestamp: frame.sensor_timestamp,
      temp_c: frame.features.T,
      humidity_pct: frame.features.RH,
      light_lux: frame.features.L,
      light_adc: frame.features.L_adc,
      rain_mm_h: frame.features.R,
      rain_level: frame.features.rain_level,
      density_veh: frame.features.D,
      motor_count: frame.features.vehicle_breakdown.motor,
      car_count: frame.features.vehicle_breakdown.mobil,
      truck_bus_count: frame.features.vehicle_breakdown.truk_bus,
      avg_speed_kmh: frame.features.St,
      model_name: frame.ml_prediction.model_name,
      risk_level: frame.ml_prediction.risk_level,
      confidence_pct: frame.ml_prediction.confidence,
      probabilities: frame.ml_prediction.probabilities,
      contributing_factors: frame.ml_prediction.contributing_factors,
      delta_t_sec: frame.fusion_meta.delta_t_sec,
      imputed_fields: frame.fusion_meta.imputed_fields,
      e2e_latency_ms: frame.fusion_meta.e2e_latency_ms,
      edge_cv_fps: frame.node_health.edge_cv_fps,
      buzzer_active: frame.actuator.buzzer_active,
      led_message: frame.actuator.led_message,
      source_mode: frame.source_mode,
    });
  } catch {
    // Non-blocking optional cloud persistence
  }
}
