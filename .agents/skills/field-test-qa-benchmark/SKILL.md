---
name: field-test-qa-benchmark
description: >-
  Use this skill when verifying field-test readiness, running stress tests,
  auditing resilience against sensor dropouts, or validating CSV/JSON telemetry
  exports required for Bab 4 (Eksperimen dan Analisis) of the thesis.
---

# Field-Test QA & Bab 4 Telemetry Benchmarking

Defines the acceptance gate the web application and system pipeline must pass
before field deployment and thesis evaluation.

## 1. Mandatory Field-Test Scenarios

Verify every scenario end-to-end before declaring a build ready:
1. **Risk Escalation Ladder**: Transition cleanly through `Low → Moderate → High → Critical` and back to `Low`, confirming:
   - GIS marker color & pulse update immediately.
   - `High` activates LED Warning Board preview/downlink while keeping Buzzer OFF.
   - `Critical` activates BOTH Buzzer and LED Warning Board simultaneously.
   - Incident log records every state transition with exact timestamp and triggering features.
2. **Sensor Dropout / Imputation Resilience**:
   - Simulate ESP32 `DHT22` returning `null`/`NaN` or Edge CV stream pausing.
   - UI must stay crash-free, flag the affected metric as *Imputed* or *Stale*, and show degraded node health.
3. **Network Interruption**:
   - Simulate WebSocket disconnect → verify visible offline indicator + automatic reconnect without losing buffered incident logs.
4. **Manual Override Safety**:
   - Trigger manual Buzzer/LED test from the dashboard → require explicit 2-step confirmation, log `triggered_by: "MANUAL_OVERRIDE"`, and allow immediate reset/clear.

## 2. Bab 4 (Eksperimen & Analisis) Data Export Standard

The CSV/JSON export feature MUST produce clean, analysis-ready columns for
thesis tables and charts (Excel / Python / pandas):
- `timestamp_iso`, `node_id`, `location_name`
- `temp_c`, `humidity_pct`, `light_lux`, `rain_mm_h`
- `density_veh`, `motor_count`, `car_count`, `truck_bus_count`, `avg_speed_kmh`
- `risk_level`, `confidence_pct`, `imputed_fields`
- `buzzer_active`, `led_message`, `e2e_latency_ms`

Verify UTF-8 encoding, proper CSV escaping (for commas in LED messages), and
zero `undefined`/`[object Object]` cells.

## 3. Build, Viewport & Performance Gate

Before finishing any release milestone, run and verify:
1. Static checks: `typecheck`, `lint`, and production `build` succeed with zero errors.
2. Viewport checks: inspect Desktop (`1440×900`), Tablet (`768×1024`), and Mobile (`390×844`) in both Dark Command and Daylight modes with zero horizontal overflow.
3. Sustained load check: run 1 Hz simulator stream for at least 60 seconds and confirm zero console errors, stable memory, and responsive UI interactions.
