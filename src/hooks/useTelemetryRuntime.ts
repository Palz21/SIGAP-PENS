"use client";

import { useEffect } from "react";
import { subscribeSupabaseTelemetry } from "@/lib/supabase/adapter";
import { TelemetryWebSocketClient } from "@/lib/transport/websocketClient";
import { useTrafficStore } from "@/store/useTrafficStore";

/**
 * Manages the active telemetry engine (1 Hz Simulator or LIVE WebSocket + optional Supabase Realtime).
 * Switching between SIMULATOR and LIVE cleanly tears down previous timers/sockets with zero page reload.
 */
export function useTelemetryRuntime(): void {
  const mode = useTrafficStore((s) => s.mode);
  const wsUrl = useTrafficStore((s) => s.wsUrl);
  const initializeSeedFrame = useTrafficStore((s) => s.initializeSeedFrame);
  const hydrateStoredNodes = useTrafficStore((s) => s.hydrateStoredNodes);
  const stepSimulator = useTrafficStore((s) => s.stepSimulator);
  const ingestRawLiveMessage = useTrafficStore((s) => s.ingestRawLiveMessage);
  const setTransportMeta = useTrafficStore((s) => s.setTransportMeta);

  useEffect(() => {
    hydrateStoredNodes();
    initializeSeedFrame();
  }, [hydrateStoredNodes, initializeSeedFrame]);

  useEffect(() => {
    if (mode === "SIMULATOR") {
      const intervalId = window.setInterval(() => {
        stepSimulator();
      }, 1000);
      return () => {
        window.clearInterval(intervalId);
      };
    }

    const client = new TelemetryWebSocketClient(wsUrl, {
      onStateChange: (state, detail) => {
        if (useTrafficStore.getState().mode !== "LIVE") return;
        setTransportMeta(state, {
          attempt: detail?.attempt ?? 0,
          nextRetryMs: detail?.nextRetryMs ?? null,
          error: detail?.error ?? null,
        });
      },
      onMessage: (raw) => {
        if (useTrafficStore.getState().mode !== "LIVE") return;
        ingestRawLiveMessage(raw);
      },
    });
    client.connect();

    const unsubscribeSupabase = subscribeSupabaseTelemetry((record) => {
      if (useTrafficStore.getState().mode !== "LIVE") return;
      ingestRawLiveMessage({
        node_id: record.node_id,
        timestamp: record.recorded_at,
        sensor_timestamp: record.sensor_timestamp,
        features: {
          T: record.temp_c,
          RH: record.humidity_pct,
          L: record.light_lux,
          L_adc: record.light_adc,
          R: record.rain_mm_h,
          rain_level: record.rain_level,
          D: record.density_veh,
          St: record.avg_speed_kmh,
          vehicle_breakdown: {
            motor: record.motor_count,
            mobil: record.car_count,
            truk_bus: record.truck_bus_count,
          },
        },
        ml_prediction:
          record.risk_level && typeof record.confidence_pct === "number"
            ? {
                model_name: record.model_name,
                risk_level: record.risk_level,
                confidence: record.confidence_pct,
                probabilities: record.probabilities,
                contributing_factors: record.contributing_factors,
              }
            : undefined,
        actuator:
          typeof record.buzzer_active === "boolean" && typeof record.led_message === "string"
            ? {
                node_id: record.node_id,
                risk_level: record.risk_level,
                buzzer_active: record.buzzer_active,
                led_message: record.led_message,
                triggered_by: "AUTO_ML",
                timestamp: record.recorded_at,
              }
            : undefined,
        fusion_meta: {
          delta_t_sec: record.delta_t_sec,
          imputed_fields: record.imputed_fields,
          e2e_latency_ms: record.e2e_latency_ms,
        },
        node_health: {
          edge_cv_fps: record.edge_cv_fps,
        },
      });
    });

    return () => {
      client.disconnect();
      unsubscribeSupabase();
    };
  }, [mode, wsUrl, stepSimulator, ingestRawLiveMessage, setTransportMeta]);
}
