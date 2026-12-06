-- =============================================================================
-- SIGAP-PENS: PostgreSQL / Supabase Production Schema
-- Sistem Prediksi Risiko Kecelakaan Lalu Lintas Real-Time Berbasis IoT, CV & ML
-- Mengikuti Supabase Postgres Best Practices (indexing, types, RLS, realtime)
-- =============================================================================

-- Enable required extensions
create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. MASTER TABLE: blackspot_nodes
-- Menyimpan konfigurasi titik rawan kecelakaan (koordinat, segmen, kamera)
-- -----------------------------------------------------------------------------
create table if not exists public.blackspot_nodes (
  node_id text primary key check (char_length(node_id) between 3 and 64),
  location_name text not null,
  corridor_name text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  speed_limit_kmh smallint not null default 50 check (speed_limit_kmh between 10 and 140),
  roi_distance_m double precision not null default 25.0 check (roi_distance_m between 5.0 and 200.0),
  camera_stream_url text,
  esp32_device_id text,
  edge_cv_device_id text,
  segment_coordinates jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_blackspot_nodes_active
  on public.blackspot_nodes (is_active)
  where is_active = true;

-- Idempotent column migration for existing deployments upgrading to SIGAP-PENS ROI schema
alter table public.blackspot_nodes
  add column if not exists roi_distance_m double precision not null default 25.0
  check (roi_distance_m between 5.0 and 200.0);

-- -----------------------------------------------------------------------------
-- 2. TIME-SERIES TABLE: telemetry_records
-- Menyimpan hasil fusi vektor X = [T, RH, L, R, D, St], inferensi ML, & latensi
-- -----------------------------------------------------------------------------
create table if not exists public.telemetry_records (
  id bigint generated always as identity primary key,
  node_id text not null references public.blackspot_nodes (node_id) on delete cascade,
  recorded_at timestamptz not null default now(),
  sensor_timestamp timestamptz not null,

  -- Vektor 6 Parameter Fusi (Tabel 3.1)
  temp_c double precision not null check (temp_c between -10 and 70),
  humidity_pct double precision not null check (humidity_pct between 0 and 100),
  light_lux double precision not null check (light_lux >= 0),
  light_adc integer check (light_adc between 0 and 4095),
  rain_mm_h double precision not null check (rain_mm_h >= 0),
  rain_level text not null check (rain_level in ('KERING', 'GERIMIS', 'SEDANG', 'LEBAT')),
  density_veh integer not null check (density_veh >= 0),
  motor_count integer not null default 0 check (motor_count >= 0),
  car_count integer not null default 0 check (car_count >= 0),
  truck_bus_count integer not null default 0 check (truck_bus_count >= 0),
  avg_speed_kmh double precision not null check (avg_speed_kmh >= 0),

  -- Hasil Inferensi Machine Learning (Tabel 3.2)
  model_name text not null default 'XGBoost-Fusion-v1',
  risk_level text not null check (risk_level in ('Low', 'Moderate', 'High', 'Critical')),
  confidence_pct double precision not null check (confidence_pct between 0 and 100),
  probabilities jsonb not null default '{"Low":0,"Moderate":0,"High":0,"Critical":0}'::jsonb,
  contributing_factors jsonb not null default '[]'::jsonb,

  -- Metadata Fusi, Imputasi & Evaluasi Bab 4
  delta_t_sec double precision not null default 0 check (delta_t_sec >= 0),
  imputed_fields text[] not null default '{}',
  e2e_latency_ms integer not null check (e2e_latency_ms >= 0),
  edge_cv_fps double precision not null default 0 check (edge_cv_fps >= 0),
  buzzer_active boolean not null default false,
  led_message text not null default '',
  source_mode text not null default 'LIVE' check (source_mode in ('LIVE', 'SIMULATOR'))
);

-- Composite index for latest-by-node & rolling window queries
create index if not exists idx_telemetry_node_recorded_desc
  on public.telemetry_records (node_id, recorded_at desc);

-- BRIN index for large time-range exports (Bab 4 analysis) with minimal disk footprint
create index if not exists idx_telemetry_recorded_brin
  on public.telemetry_records using brin (recorded_at);

-- Partial index for rapid High/Critical audit queries
create index if not exists idx_telemetry_high_critical
  on public.telemetry_records (node_id, recorded_at desc)
  where risk_level in ('High', 'Critical');

-- -----------------------------------------------------------------------------
-- 3. INCIDENT & ALERT TRANSITION LOG: incident_logs
-- Mencatat setiap transisi risiko, fault sensor, dan manual override
-- -----------------------------------------------------------------------------
create table if not exists public.incident_logs (
  id bigint generated always as identity primary key,
  node_id text not null references public.blackspot_nodes (node_id) on delete cascade,
  occurred_at timestamptz not null default now(),
  event_type text not null check (
    event_type in ('RISK_ESCALATION', 'RISK_RECOVERY', 'SENSOR_FAULT', 'MANUAL_OVERRIDE', 'SYSTEM_EVENT')
  ),
  previous_risk_level text check (previous_risk_level in ('Low', 'Moderate', 'High', 'Critical')),
  risk_level text not null check (risk_level in ('Low', 'Moderate', 'High', 'Critical')),
  confidence_pct double precision not null check (confidence_pct between 0 and 100),
  summary text not null,
  trigger_features jsonb not null default '{}'::jsonb,
  imputed_fields text[] not null default '{}',
  buzzer_active boolean not null default false,
  led_message text not null default '',
  triggered_by text not null default 'AUTO_ML' check (triggered_by in ('AUTO_ML', 'MANUAL_OVERRIDE', 'SYSTEM')),
  e2e_latency_ms integer not null default 0 check (e2e_latency_ms >= 0),
  acknowledged_at timestamptz,
  acknowledged_by uuid
);

create index if not exists idx_incident_logs_node_occurred
  on public.incident_logs (node_id, occurred_at desc);

create index if not exists idx_incident_logs_risk_occurred
  on public.incident_logs (risk_level, occurred_at desc);

-- -----------------------------------------------------------------------------
-- 4. ACTUATOR DOWNLINK AUDIT: actuator_commands
-- Mencatat seluruh perintah downlink ke traffic/blackspot/alert
-- -----------------------------------------------------------------------------
create table if not exists public.actuator_commands (
  id bigint generated always as identity primary key,
  command_id text not null unique,
  node_id text not null references public.blackspot_nodes (node_id) on delete cascade,
  issued_at timestamptz not null default now(),
  risk_level text not null check (risk_level in ('Low', 'Moderate', 'High', 'Critical')),
  buzzer_active boolean not null default false,
  led_message text not null,
  triggered_by text not null check (triggered_by in ('AUTO_ML', 'MANUAL_OVERRIDE')),
  operator_note text,
  delivery_status text not null default 'PUBLISHED' check (delivery_status in ('PUBLISHED', 'ACKED', 'FAILED'))
);

create index if not exists idx_actuator_commands_node_issued
  on public.actuator_commands (node_id, issued_at desc);

-- -----------------------------------------------------------------------------
-- 5. AUTOMATIC updated_at TRIGGER
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_blackspot_nodes_updated_at on public.blackspot_nodes;
create trigger trg_blackspot_nodes_updated_at
  before update on public.blackspot_nodes
  for each row
  execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) — Supabase Security Best Practices
-- Catatan:
-- - Fusion Server (Python backend) menggunakan service_role key (bypass RLS).
-- - Operator dashboard yang login (authenticated) dapat membaca semua tabel
--   serta mengelola node & mengirim manual override.
-- - Mode read-only publik/demo (anon) hanya diizinkan SELECT bila diaktifkan;
--   hapus policy anon di lingkungan produksi tertutup.
-- -----------------------------------------------------------------------------
alter table public.blackspot_nodes enable row level security;
alter table public.telemetry_records enable row level security;
alter table public.incident_logs enable row level security;
alter table public.actuator_commands enable row level security;

-- Read policies (authenticated + optional anon read for demo/thesis defense)
drop policy if exists "read_blackspot_nodes" on public.blackspot_nodes;
create policy "read_blackspot_nodes"
  on public.blackspot_nodes for select
  to authenticated, anon
  using (true);

drop policy if exists "read_telemetry_records" on public.telemetry_records;
create policy "read_telemetry_records"
  on public.telemetry_records for select
  to authenticated, anon
  using (true);

drop policy if exists "read_incident_logs" on public.incident_logs;
create policy "read_incident_logs"
  on public.incident_logs for select
  to authenticated, anon
  using (true);

drop policy if exists "read_actuator_commands" on public.actuator_commands;
create policy "read_actuator_commands"
  on public.actuator_commands for select
  to authenticated, anon
  using (true);

-- Write policies restricted to authenticated operators (service_role bypasses RLS)
-- Split INSERT/UPDATE/DELETE to avoid overlapping permissive SELECT policies
drop policy if exists "manage_blackspot_nodes_authenticated" on public.blackspot_nodes;
drop policy if exists "insert_blackspot_nodes_authenticated" on public.blackspot_nodes;
create policy "insert_blackspot_nodes_authenticated"
  on public.blackspot_nodes for insert
  to authenticated
  with check ((select auth.uid()) is not null);

drop policy if exists "update_blackspot_nodes_authenticated" on public.blackspot_nodes;
create policy "update_blackspot_nodes_authenticated"
  on public.blackspot_nodes for update
  to authenticated
  using ((select auth.uid()) is not null)
  with check ((select auth.uid()) is not null);

drop policy if exists "delete_blackspot_nodes_authenticated" on public.blackspot_nodes;
create policy "delete_blackspot_nodes_authenticated"
  on public.blackspot_nodes for delete
  to authenticated
  using ((select auth.uid()) is not null);

drop policy if exists "insert_actuator_commands_authenticated" on public.actuator_commands;
create policy "insert_actuator_commands_authenticated"
  on public.actuator_commands for insert
  to authenticated
  with check ((select auth.uid()) is not null);

drop policy if exists "insert_incident_logs_authenticated" on public.incident_logs;
create policy "insert_incident_logs_authenticated"
  on public.incident_logs for insert
  to authenticated
  with check ((select auth.uid()) is not null);

-- -----------------------------------------------------------------------------
-- 7. SUPABASE REALTIME PUBLICATION
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.telemetry_records;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.incident_logs;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.actuator_commands;
    exception when duplicate_object then null;
    end;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 8. SEED DATA: Koridor Blackspot Default Surabaya / Sekitar PENS
-- -----------------------------------------------------------------------------
insert into public.blackspot_nodes (
  node_id, location_name, corridor_name, latitude, longitude, speed_limit_kmh, roi_distance_m, esp32_device_id, edge_cv_device_id, segment_coordinates
)
values
  ('BS-PENS-01', 'Jl. Raya ITS (Depan Kampus PENS)', 'Koridor Sukolilo - PENS', -7.2758, 112.7939, 50, 20.0, 'esp32-weather-01', 'edge-cv-01', '[[112.7905,-7.2759],[112.7939,-7.2758],[112.7978,-7.2757]]'::jsonb),
  ('BS-MERR-02', 'Simpang MERR Ir. Soekarno - Kertajaya', 'Koridor MERR Timur', -7.2815, 112.7812, 60, 25.0, 'esp32-weather-02', 'edge-cv-02', '[[112.7812,-7.2775],[112.7812,-7.2815],[112.7813,-7.2856]]'::jsonb),
  ('BS-KERT-03', 'Jl. Kertajaya Indah Timur (Bundaran ITS)', 'Koridor Kertajaya Indah', -7.2798, 112.7896, 50, 20.0, 'esp32-weather-03', 'edge-cv-03', '[[112.7854,-7.2799],[112.7896,-7.2798],[112.7932,-7.2782]]'::jsonb),
  ('BS-AYAN-04', 'Jl. Ahmad Yani (Segmen Flyover Wonokromo)', 'Koridor Arteri Selatan', -7.3021, 112.7376, 60, 25.0, 'esp32-weather-04', 'edge-cv-04', '[[112.7374,-7.2984],[112.7376,-7.3021],[112.7379,-7.3064]]'::jsonb)
on conflict (node_id) do nothing;
