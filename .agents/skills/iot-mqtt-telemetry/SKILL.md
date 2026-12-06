---
name: iot-mqtt-telemetry
description: >-
  Use this skill when designing, implementing, or debugging real-time IoT sensor
  telemetry, MQTT topic contracts, WebSocket streaming, time-window data fusion,
  missing value imputation, or actuator downlink commands for the Traffic
  Accident Risk Prediction System.
---

# Real-Time IoT, MQTT & Data Fusion Engineering

Enforces production-grade telemetry contracts and resilience patterns matching
Bab 3 of the Traffic Accident Risk Prediction System proposal.

## 1. Canonical MQTT Topics & Feature Vector

All producers, brokers, backends, and frontend adapters MUST adhere strictly to:

- `traffic/blackspot/weather` (ESP32 Node):
  - `T` (float, °C, DHT22)
  - `RH` (float, %, DHT22)
  - `L` (float, Lux / ADC, LDR)
  - `R` (float, mm/jam or rain level, Raindrops sensor)
- `traffic/blackspot/vision` (Edge CV — YOLO + DeepSORT):
  - `D` (int, vehicles/segment) + breakdown `{ motor, mobil, truk_bus }`
  - `St` (float, km/jam, calculated via `St = (Δd / Δt) * 3.6`)
  - `fps` (float, current inference frame rate)
- `traffic/blackspot/alert` (Server Downlink → Local Actuator):
  - `node_id`, `risk_level` (`Low | Moderate | High | Critical`)
  - `buzzer_active` (boolean — true on `Critical` or manual override)
  - `led_message` (string — e.g. `"WASPADA JALAN LICIN & PADAT – KURANGI KECEPATAN"`)
  - `triggered_by` (`AUTO_ML | MANUAL_OVERRIDE`), `timestamp` (ISO-8601 UTC)

Unified ML input vector: `X = [T, RH, L, R, D, St]`.

## 2. Time-Window Fusion & Missing Value Imputation

Field sensors frequently drop packets or output `NaN` (especially DHT22/LDR outdoors):
1. **Time-Window Synchronization (`Δt`)**: Align weather and vision streams inside a configurable window (default `2000–5000 ms`). Never block the pipeline indefinitely waiting for one node.
2. **Missing Value Imputation**:
   - If a sensor field is null/NaN/out-of-physical-range (e.g., `T < -10` or `T > 70`, `RH < 0` or `RH > 100`), apply last-observation-carried-forward (LOCF) or rolling-median imputation within a max staleness TTL (e.g., `30 s`).
   - Always attach `imputed_fields: string[]` in the fused payload so the Web Dashboard visibly badges imputed values instead of silently faking live readings.
3. **Node Heartbeat & LWT**:
   - Configure MQTT Last Will and Testament (LWT) on ESP32 and Edge CV clients.
   - Mark a node `DEGRADED` after 10 s without heartbeat and `OFFLINE` after 30 s.

## 3. Frontend WebSocket & Memory Resilience

1. **Exponential Backoff Reconnect**: Reconnect WebSocket with jitter (`1s → 2s → 4s → 8s → max 30s`) and surface exact connection state (`CONNECTED`, `RECONNECTING`, `OFFLINE`, `SIMULATOR`).
2. **Bounded Ring Buffers**: Cap in-memory time-series history (e.g., last 300–900 samples per node) so a dashboard left open for an 8-hour field test never leaks memory or degrades frame rate.
3. **End-to-End Latency Tracking**: Compute `e2e_latency_ms = client_received_at - sensor_timestamp` (or server inference latency when clocks differ) and expose it for Bab 4 evaluation.

## 4. Verification Checklist

- [ ] Sending malformed or partial JSON (`T: null`) does not crash the UI or backend.
- [ ] Disconnecting the WebSocket triggers automatic reconnection and visible status banner.
- [ ] Switching between `LIVE` and `SIMULATOR` mode requires zero page reload and cleanly stops previous timers/sockets.
