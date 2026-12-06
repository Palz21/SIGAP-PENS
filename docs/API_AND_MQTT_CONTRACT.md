# SIGAP-PENS API & MQTT Telemetry Contract - Sistem Prediksi Risiko Kecelakaan Lalu Lintas Real-Time

Dokumen ini menjadi *Single Source of Truth* untuk integrasi antar-lapisan pada sistem **SIGAP-PENS** (Proyek Akhir PENS):
- **Tahap 1:** Web Dashboard GIS SIGAP-PENS (Next.js + MapLibre GL JS + OpenFreeMap)
- **Tahap 2:** Data Processing & Fusion Server (Python FastAPI + Mosquitto MQTT + Random Forest / XGBoost + Optional Supabase)
- **Tahap 3:** Node Sensor Lingkungan (ESP32) & Node Edge Computer Vision (YOLO + DeepSORT)

---

## 1. Kanonik Vektor Fitur Fusi (`X`)

Seluruh payload fusi ke mesin inferensi ML menggunakan vektor 6 parameter sesuai Tabel 3.1 Proposal:

```
X = [T, RH, L, R, D, St]
```

| Simbol | Parameter | Satuan | Sumber | Rentang Fisik Valid |
| :--- | :--- | :--- | :--- | :--- |
| `T` | Suhu Udara | °C | ESP32 + DHT22 | `-10.0` s.d. `70.0` |
| `RH` | Kelembapan Relatif | % | ESP32 + DHT22 | `0.0` s.d. `100.0` |
| `L` | Intensitas Cahaya | Lux (dan ADC 0–4095) | ESP32 + LDR | `0.0` s.d. `120000.0` |
| `R` | Intensitas Curah Hujan | mm/jam + level | ESP32 + Raindrops | `0.0` s.d. `150.0` |
| `D` | Kepadatan Lalu Lintas | kendaraan/segmen (`ROI Δd` meter) | Edge CV (YOLO) | `0` s.d. `250` |
| `St` | Kecepatan Rata-Rata | km/jam (`(Δd / Δt) * 3.6`, dibanding `speed_limit_kmh`) | Edge CV (DeepSORT) | `0.0` s.d. `160.0` |

Setiap titik *blackspot* memiliki dua parameter kalibrasi fisik segmen:
- `speed_limit_kmh` (`10` s.d. `140` km/jam): batas kecepatan aman/rambu segmen untuk deteksi *over-speed* (`+X.X km/jam di atas batas`) dan faktor *explainability* ML.
- `roi_distance_m` (`5.0` s.d. `200.0` meter, default `20`–`25` m): panjang garis kalibrasi *Region of Interest* (`Δd`) kamera di jalan raya yang menjadi pembilang fisik pada rumus `St = (Δd / Δt) * 3.6` serta acuan panjang segmen kepadatan `D` (`kendaraan / Δd meter`).

---

## 2. Kontrak Topik MQTT

Broker standar: Eclipse Mosquitto (TCP `1883`, WebSocket `9001` untuk debugging lokal). QoS rekomendasi: `1` untuk data telemetri dan perintah alert, `1` + `retain=true` untuk status LWT/kesehatan node.

### 2.1 Node Sensor IoT Lingkungan (ESP32)
- **Topic:** `traffic/blackspot/weather`
- **Frequency:** `1 Hz` (default, dapat diatur `0.5–2 Hz`)

```json
{
  "node_id": "BS-PENS-01",
  "device_id": "esp32-weather-01",
  "timestamp": "2026-12-05T15:30:01.120Z",
  "T": 29.4,
  "RH": 86.2,
  "L": 420.5,
  "L_adc": 1840,
  "R": 18.6,
  "rain_level": "SEDANG",
  "battery_v": 12.1,
  "rssi_dbm": -67
}
```

Catatan nilai hilang: jika DHT22 atau sensor lain gagal membaca, ESP32 wajib mengirim `null` (bukan angka acak atau `0` palsu) agar Fusion Server menjalankan *Missing Value Imputation*.

### 2.2 Node Edge Computer Vision (YOLO + DeepSORT)
- **Topic:** `traffic/blackspot/vision`
- **Frequency:** `1 Hz` agregasi segmen (dari inferensi kamera 15–30 FPS)

```json
{
  "node_id": "BS-PENS-01",
  "device_id": "edge-cv-01",
  "timestamp": "2026-12-05T15:30:01.210Z",
  "D": 42,
  "vehicle_breakdown": {
    "motor": 26,
    "mobil": 12,
    "truk_bus": 4
  },
  "St": 34.8,
  "roi_distance_m": 20.0,
  "fps": 24.5,
  "camera_status": "ONLINE",
  "snapshot_url": "http://192.168.1.50:8080/snapshot.jpg"
}
```

### 2.3 Downlink Aktuator Lokal (Server -> ESP32 LED Board & Buzzer)
- **Topic:** `traffic/blackspot/alert`
- **Triggered by:** `AUTO_ML` (otomatis dari klasifikasi risiko) atau `MANUAL_OVERRIDE` (operator lapangan)

```json
{
  "command_id": "cmd-1733412601250",
  "node_id": "BS-PENS-01",
  "risk_level": "High",
  "buzzer_active": false,
  "led_message": "WASPADA JALAN LICIN & PADAT - KURANGI KECEPATAN",
  "triggered_by": "AUTO_ML",
  "timestamp": "2026-12-05T15:30:01.250Z"
}
```

Aturan Aktuator (Tabel 3.2):
- `Low`: `buzzer_active = false`, LED menampilkan pesan normal/standby.
- `Moderate`: `buzzer_active = false`, LED menampilkan pesan waspada ringan (opsional) + log peringatan dini.
- `High`: `buzzer_active = false`, LED Warning Board **AKTIF** menampilkan pesan bahaya jalan licin/padat.
- `Critical`: `buzzer_active = true` **DAN** LED Warning Board **AKTIF** secara simultan.

### 2.4 Node Heartbeat & Last Will and Testament (LWT)
- **Topic:** `traffic/blackspot/health/{device_id}`
- **LWT Payload (otomatis dikirim broker jika perangkat terputus):**

```json
{
  "node_id": "BS-PENS-01",
  "device_id": "esp32-weather-01",
  "device_type": "ESP32_WEATHER",
  "status": "OFFLINE",
  "timestamp": "2026-12-05T15:31:00.000Z"
}
```

Ambang kesehatan node:
- `ONLINE`: heartbeat terakhir `< 10 detik`
- `DEGRADED`: heartbeat terakhir `10 s.d. 30 detik` atau ada field yang sedang diimputasi
- `OFFLINE`: heartbeat terakhir `> 30 detik` atau menerima pesan LWT

---

## 3. Aturan Time-Window Fusion & Missing Value Imputation

1. **Sinkronisasi Window (`Δt`):** Paket `weather` dan `vision` untuk `node_id` yang sama digabungkan dalam jendela waktu default `2000–5000 ms`. Pipeline tidak pernah memblokir tak terbatas jika salah satu node telat.
2. **Validasi Rentang Fisik:** Nilai `null`, `NaN`, atau di luar rentang fisik (misalnya `T < -10` atau `T > 70`, `RH > 100`) dianggap tidak valid.
3. **Imputasi LOCF / Rolling Median:** Nilai tidak valid diisi dengan bacaan valid terakhir (LOCF) atau median 5 sampel terakhir selama usia data belum melampaui TTL `30 detik`.
4. **Transparansi Frontend:** Setiap field yang diisi ulang wajib dicantumkan di `fusion_meta.imputed_fields` (contoh: `["T", "RH"]`) agar Web Dashboard menampilkan badge `IMPUTED`.
5. **Latensi End-to-End (`e2e_latency_ms`):** Dihitung dari selisih waktu diterimanya paket di dashboard/server terhadap stempel waktu sensor (`client_received_at - sensor_timestamp`), dicatat per sampel untuk evaluasi Bab 4.

---

## 4. Kontrak WebSocket Real-Time (Fusion Server -> Web Dashboard)

- **Endpoint:** `ws://<BACKEND_HOST>:8000/ws/telemetry` (env: `NEXT_PUBLIC_WS_URL`)
- **Reconnect Policy (Frontend):** Exponential backoff dengan jitter (`1s -> 2s -> 4s -> 8s -> 16s -> max 30s`).

### 4.1 Pesan Fused Telemetry Frame (`type: "telemetry_fused"`)

```json
{
  "type": "telemetry_fused",
  "payload": {
    "node_id": "BS-PENS-01",
    "timestamp": "2026-12-05T15:30:01.290Z",
    "sensor_timestamp": "2026-12-05T15:30:01.120Z",
    "features": {
      "T": 29.4,
      "RH": 86.2,
      "L": 420.5,
      "L_adc": 1840,
      "R": 18.6,
      "rain_level": "SEDANG",
      "D": 42,
      "vehicle_breakdown": {
        "motor": 26,
        "mobil": 12,
        "truk_bus": 4
      },
      "St": 34.8
    },
    "ml_prediction": {
      "model_name": "XGBoost-Fusion-v1",
      "risk_level": "High",
      "confidence": 87.4,
      "probabilities": {
        "Low": 2.1,
        "Moderate": 10.5,
        "High": 87.4,
        "Critical": 0.0
      },
      "contributing_factors": [
        {
          "feature": "R",
          "label": "Curah hujan sedang-lebat (18.6 mm/jam) menurunkan traksi ban",
          "impact_score": 0.44
        },
        {
          "feature": "D",
          "label": "Kepadatan tinggi (42 kendaraan/segmen) mempersempit jarak pengereman",
          "impact_score": 0.31
        }
      ]
    },
    "actuator": {
      "node_id": "BS-PENS-01",
      "risk_level": "High",
      "buzzer_active": false,
      "led_message": "WASPADA JALAN LICIN & PADAT - KURANGI KECEPATAN",
      "triggered_by": "AUTO_ML",
      "timestamp": "2026-12-05T15:30:01.250Z"
    },
    "fusion_meta": {
      "delta_t_sec": 0.09,
      "imputed_fields": [],
      "e2e_latency_ms": 170
    },
    "node_health": {
      "esp32_status": "ONLINE",
      "esp32_last_seen": "2026-12-05T15:30:01.120Z",
      "edge_cv_status": "ONLINE",
      "edge_cv_last_seen": "2026-12-05T15:30:01.210Z",
      "edge_cv_fps": 24.5,
      "mqtt_connected": true
    }
  }
}
```

### 4.2 Pesan Heartbeat / Ping
- Server mengirim `{"type": "heartbeat", "timestamp": "..."}` setiap `5 detik`.
- Client dapat mengirim `{"type": "ping"}` dan menerima `{"type": "pong"}`.

---

## 5. Kontrak REST API (FastAPI Backend)

Base URL: `NEXT_PUBLIC_API_URL` (contoh: `http://localhost:8000`).

| Method | Endpoint | Deskripsi |
| :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Status kesehatan Fusion Server, broker MQTT, dan model ML |
| `GET` | `/api/v1/nodes` | Daftar seluruh titik *blackspot* beserta koordinat, `speed_limit_kmh`, `roi_distance_m` (`Δd`), dan konfigurasi kamera |
| `POST` | `/api/v1/nodes` | Tambah titik *blackspot* baru (khusus **Mode Operator**) |
| `PATCH` | `/api/v1/nodes/{node_id}` | Ubah koordinat, `speed_limit_kmh`, `roi_distance_m` (`Δd`), nama jalan, atau URL snapshot kamera (khusus **Mode Operator**) |
| `GET` | `/api/v1/telemetry/latest` | Ambil frame fusi terbaru semua node (tersedia untuk Mode Operator & Mode Publik Read-Only) |
| `GET` | `/api/v1/incidents?node_id=&risk_level=&limit=100` | Ambil riwayat insiden & perubahan status risiko |
| `POST` | `/api/v1/alerts/override` | Kirim perintah manual downlink `traffic/blackspot/alert` (`MANUAL_OVERRIDE`, khusus **Mode Operator**) |
| `POST` | `/api/v1/alerts/reset` | Kembalikan aktuator node ke kendali otomatis (`AUTO_ML`, khusus **Mode Operator**) |

### Contoh Payload Konfigurasi Node (`GET / POST / PATCH /api/v1/nodes`)

```json
{
  "node_id": "BS-PENS-01",
  "location_name": "Jl. Raya ITS (Depan Kampus PENS)",
  "corridor_name": "Koridor Sukolilo - PENS",
  "latitude": -7.2758,
  "longitude": 112.7939,
  "speed_limit_kmh": 50,
  "roi_distance_m": 20.0,
  "camera_stream_url": "http://192.168.1.50:8080/video_feed",
  "esp32_device_id": "esp32-weather-01",
  "edge_cv_device_id": "edge-cv-01"
}
```

### Contoh Request `POST /api/v1/alerts/override`

```json
{
  "node_id": "BS-PENS-01",
  "risk_level": "Critical",
  "buzzer_active": true,
  "led_message": "UJI KALIBRASI LAPANGAN - AKTIVASI BUZZER & LED",
  "operator_note": "Pengujian jarak dengar buzzer 30 meter"
}
```

---

## 6. Standar Kolom Ekspor CSV (Bab 4 Eksperimen & Analisis)

Seluruh ekspor CSV dari Web Dashboard SIGAP-PENS (`sigap-pens-bab4-telemetry-*.csv`) menggunakan encoding UTF-8, escaping RFC 4180, tanpa nilai `undefined` atau `[object Object]`, dengan urutan kolom:

```
timestamp_iso,node_id,location_name,temp_c,humidity_pct,light_lux,rain_mm_h,density_veh,motor_count,car_count,truck_bus_count,avg_speed_kmh,risk_level,confidence_pct,imputed_fields,buzzer_active,led_message,e2e_latency_ms
```
