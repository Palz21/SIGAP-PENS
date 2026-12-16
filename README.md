# SIGAP-PENS

**Sistem GIS Analisis & Prediksi Risiko Kecelakaan Lalu Lintas Secara Real-Time**
Proyek Akhir Politeknik Elektronika Negeri Surabaya (PENS): *"Rancang Bangun Sistem Prediksi Risiko Kecelakaan Lalu Lintas Secara Real-Time Berbasis IoT dengan Integrasi Computer Vision dan Machine Learning"*.

---

## Ringkasan Arsitektur

SIGAP-PENS menggabungkan 6 parameter fusi `X = [T, RH, L, R, D, St]` dari node lingkungan IoT dan node Edge Computer Vision untuk mengklasifikasikan risiko kecelakaan ke dalam 4 tingkat secara real-time (1 Hz):

- **Node IoT Lingkungan (ESP32, `traffic/blackspot/weather`):** Suhu Udara `T` (°C, DHT22), Kelembapan Relatif `RH` (%, DHT22), Intensitas Cahaya `L` (Lux & ADC, LDR), Curah Hujan `R` (mm/jam & level, Raindrops).
- **Node Edge Computer Vision (YOLO + DeepSORT, `traffic/blackspot/vision`):** Kepadatan Lalu Lintas `D` (kendaraan/segmen + breakdown `motor`, `mobil`, `truk_bus`) dan Kecepatan Rata-Rata `St = (Δd / Δt) × 3.6` (km/jam, dengan kalibrasi panjang ROI kamera `Δd` dalam meter).
- **Klasifikasi Risiko ML (Random Forest / XGBoost):**
  - `Low` (Hijau): Pemantauan status normal di Web Dashboard GIS.
  - `Moderate` (Kuning): Pembaruan marker GIS + log peringatan dini.
  - `High` (Oranye): Notifikasi prioritas + aktivasi LED Warning Board.
  - `Critical` (Merah): Peringatan darurat + aktivasi simultan Buzzer dan LED Warning Board (`traffic/blackspot/alert`).

---

## Tech Stack (Tahap 1: Web Dashboard GIS)

- **Framework:** Next.js 15 (App Router), React 19, TypeScript (strict)
- **Styling:** Tailwind CSS v4, custom CSS design tokens (Dark Command & High-Contrast Daylight), `IBM Plex Sans` + `IBM Plex Mono` (`tabular-nums`)
- **GIS Map:** MapLibre GL JS + OpenFreeMap vector tiles (`styles/dark` & `styles/liberty`, gratis tanpa API key, dilengkapi fallback offline)
- **State & Real-Time:** Zustand (isolated selectors, ring-buffer memori), WebSocket auto-reconnect (exponential backoff), REST client, dan adapter Supabase Realtime/PostgreSQL opsional
- **Testing & QA:** Vitest (unit test) + Playwright (E2E, responsif, memory profiling)

---

## Fitur Utama Antarmuka (UI/UX)

1. **Peta GIS Taktis (`TacticalGisMap`):** Multi-titik blackspot koridor Surabaya/PENS (`BS-PENS-01` s.d. `BS-AYAN-04`), garis koridor berwarna real-time, animasi pulse untuk `High`/`Critical`, toggle 1-klik **Dark Command** ↔ **High-Contrast Daylight**.
2. **Panel ML Explainability (`MlExplainabilityPanel`):** Status risiko aktif, confidence %, distribusi probabilitas 4 kelas, daftar `contributing_factors`, dan protokol tindakan Tabel 3.2.
3. **Kartu 6 Parameter Fusi (`TelemetryGrid`):** Nilai real-time `tabular-nums`, tren 10 sampel, badge transparan `IMPUTED` saat sensor drop (`NaN`), perbandingan `St` terhadap batas kecepatan segmen (`speed_limit_kmh`), serta referensi fisik `ROI Δd` meter.
4. **Cermin Aktuator Lokal (`ActuatorMirrorPanel`):** Visualisasi dot-matrix LED Warning Board, status Buzzer ON/OFF, log downlink `traffic/blackspot/alert`, dan Manual Override dengan konfirmasi 2 langkah + Reset ke `AUTO_ML`.
5. **Dek Bawah Multi-Tab:**
   - **Grafik Time-Series & Edge CV (`TelemetryAnalyticsDeck`):** Rolling window 60 sampel (R vs St, D vs St, T vs RH, L vs St), komposisi kendaraan YOLO, dan pratinjau kamera MJPEG/snapshot.
   - **Simulator & Fault Injection (`FieldTestSimulatorPanel`):** 4 preset risiko, tangga eskalasi otomatis, dan 5 simulasi gangguan (DHT22 drop, ESP32 offline, Edge CV 0 FPS, latency spike, putus WebSocket).
   - **Log Insiden & Export Bab 4 (`IncidentLogExportPanel`):** Filter risiko/node/pencarian serta ekspor CSV (18 kolom RFC 4180) dan JSON bundle.
   - **Kesehatan Node & Koordinat (`NodeHealthAndEditorPanel`):** Monitor heartbeat ESP32/Edge CV dan editor tambah/ubah titik blackspot (koordinat, batas kecepatan, jarak ROI `Δd`, URL kamera).
6. **Kontrol Akses Header (`CommandHeader`):** Switch **Mode Operator** ↔ **Mode Publik (Read-Only)** dengan PIN pembuka (default `2026`), tombol Jeda/Lanjut aliran 1 Hz, dan navigasi bawah khusus mobile (`< 768px`, target sentuh ≥ 44px).

---

## Struktur Folder

```text
e:\Project_TA
├── DESIGN.md                                 # Spesifikasi visual, warna risiko, tipografi & layout
├── docs/
│   ├── PRD.md                                # Product Requirements Document (Tahap 1–4)
│   ├── API_AND_MQTT_CONTRACT.md              # Kontrak JSON MQTT, WebSocket & REST API
│   └── supabase_schema.sql                   # Skema PostgreSQL + index + RLS + Realtime
├── scripts/
│   └── verify-field-test.mjs                 # Suite uji otomatis Playwright (E2E + 60s heap check)
└── src/
    ├── app/                                  # Next.js App Router (layout.tsx, page.tsx, globals.css)
    ├── config/blackspots.ts                  # Koridor default Surabaya/PENS & metadata risiko
    ├── hooks/useTelemetryRuntime.ts          # Orkestrasi WebSocket LIVE, Simulator & Supabase
    ├── store/useTrafficStore.ts              # Zustand store, ring-buffer & persistensi node
    ├── types/telemetry.ts                    # Kontrak TypeScript strict
    ├── lib/                                  # fusionEngine, simulatorEngine, exportBab4, transport, supabase
    └── components/
        ├── DashboardShell.tsx                # Layout utama Desktop / Tablet / Mobile bottom nav
        ├── layout/CommandHeader.tsx          # Header, status koneksi, Mode Publik/Operator, tema
        ├── map/TacticalGisMap.tsx            # Peta GIS MapLibre GL JS (OpenFreeMap)
        ├── ml/MlExplainabilityPanel.tsx      # Probabilitas 4 kelas & faktor pemicu
        ├── telemetry/TelemetryGrid.tsx       # 6 kartu parameter X = [T, RH, L, R, D, St]
        ├── actuator/ActuatorMirrorPanel.tsx  # LED dot-matrix, Buzzer & Manual Override 2 langkah
        ├── charts/TelemetryAnalyticsDeck.tsx # Grafik time-series, breakdown YOLO & pratinjau CV
        ├── simulator/FieldTestSimulatorPanel.tsx
        ├── logs/IncidentLogExportPanel.tsx
        └── nodes/NodeHealthAndEditorPanel.tsx
```

---

## Menjalankan Secara Lokal

```bash
npm install
npm run dev
# Buka http://localhost:3000
```

Verifikasi kualitas:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Salin `.env.example` ke `.env.local` jika ingin menghubungkan ke Backend Fusion Server (Tahap 2) atau Supabase Realtime (opsional; tanpa env, aplikasi berjalan penuh dalam mode lokal/simulator).
