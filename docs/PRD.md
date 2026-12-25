# PRD: SIGAP-PENS

**Sistem GIS Analisis & Prediksi Risiko Kecelakaan Lalu Lintas Real-Time**
Proyek Akhir PENS: *Rancang Bangun Sistem Prediksi Risiko Kecelakaan Lalu Lintas Secara Real-Time Berbasis IoT dengan Integrasi Computer Vision dan Machine Learning*

| Atribut | Nilai |
| :--- | :--- |
| Versi dokumen | 1.1 |
| Tanggal | 25 Desember 2026 |
| Pemilik | Naufal (Palz21) |
| Repositori | https://github.com/Palz21/SIGAP-PENS |
| URL Produksi | https://sigap-pens.vercel.app (Vercel Hobby, HTTPS) |
| Status | Tahap 1 selesai & terdeploy di Vercel. Tahap 2 dan 3 menunggu dataset dan perangkat keras. |

Dokumen terkait:
- [DESIGN.md](../DESIGN.md): sistem visual, warna risiko, tipografi, layout
- [API_AND_MQTT_CONTRACT.md](API_AND_MQTT_CONTRACT.md): skema JSON MQTT, WebSocket, REST
- [supabase_schema.sql](supabase_schema.sql): skema PostgreSQL, index, RLS

---

## 1. Latar Belakang & Masalah

Titik rawan kecelakaan (*blackspot*) di koridor Surabaya, seperti Jl. Raya ITS depan PENS, MERR, dan Ahmad Yani, menjadi berbahaya ketika beberapa kondisi terjadi bersamaan: hujan membuat aspal licin, cahaya rendah memperpendek jarak pandang, dan kendaraan melaju di atas batas kecepatan atau arus menjadi padat.

Masalah yang ada saat ini:
1. **Peringatan bersifat statis.** Rambu "rawan kecelakaan" menyala sama saja saat cerah maupun badai, sehingga pengendara terbiasa mengabaikannya.
2. **Tidak ada fusi data.** Data cuaca dan data lalu lintas dipantau terpisah (kalau dipantau sama sekali). Tidak ada sistem yang menggabungkan keduanya menjadi satu tingkat risiko.
3. **Respons terlambat.** Petugas baru tahu kondisi berbahaya setelah ada laporan atau kejadian.
4. **Tidak ada data historis terstruktur** yang bisa dipakai untuk keputusan rekayasa jalan (lampu jalan, *rumble strip*, rambu).

## 2. Tujuan Produk

| ID | Tujuan | Ukuran keberhasilan |
| :--- | :--- | :--- |
| G-1 | Memprediksi tingkat risiko kecelakaan per titik secara real-time dari 6 parameter fusi | Inferensi berjalan 1 Hz per node, F1-score makro model ≥ 0,85 pada data uji |
| G-2 | Memberi peringatan langsung ke pengendara di lokasi | LED Warning Board dan Buzzer menyala otomatis sesuai Tabel 3.2 |
| G-3 | Memberi petugas satu layar pemantauan multi-titik | Dashboard GIS menampilkan semua node, risiko, dan alasan prediksi |
| G-4 | Tahan terhadap gangguan sensor dan jaringan | Sensor drop tidak menyebabkan crash. Nilai imputasi ditandai `IMPUTED` |
| G-5 | Menghasilkan data uji lapangan untuk Bab 4 | Ekspor CSV/JSON dengan kolom baku, tanpa nilai kosong yang tidak tertandai |

### Bukan tujuan (di luar cakupan)
- Integrasi resmi dengan sistem Dishub, SITS Surabaya, atau ATCS.
- Aplikasi mobile native untuk pengendara. Pengendara menerima peringatan lewat LED dan Buzzer fisik, bukan lewat HP.
- Penegakan hukum, tilang otomatis, atau pembacaan plat nomor.
- Prediksi jangka panjang (harian/mingguan). Sistem hanya memprediksi kondisi saat ini.

## 3. Pengguna

| Persona | Kebutuhan | Cara berinteraksi |
| :--- | :--- | :--- |
| **Pengendara** di sekitar blackspot | Tahu bahaya 50 sampai 100 m sebelum titik rawan, tanpa melihat HP | LED Warning Board dan Buzzer di tepi jalan |
| **Operator / petugas pemantau** | Melihat semua titik sekaligus, memahami alasan prediksi, menguji aktuator | Web Dashboard GIS, Mode Operator |
| **Petugas lapangan / peneliti** | Kalibrasi sensor dan kamera, menguji skenario tanpa menunggu hujan sungguhan | Dashboard di HP/tablet, Simulator, Manual Override |
| **Masyarakat umum** | Mengecek kondisi koridor sebelum berangkat | Dashboard Mode Publik (read-only) |
| **Dosen penguji** | Memverifikasi dasar klasifikasi, ketahanan sistem, dan data uji | Panel Explainability, Fault Injection, ekspor Bab 4 |

## 4. Arsitektur Sistem

```mermaid
flowchart LR
  subgraph Lapangan["Node Lapangan (Tahap 3)"]
    ESP["ESP32 + DHT22, LDR, Raindrops"]
    CV["Edge CV: Kamera + YOLO + DeepSORT"]
    ACT["ESP32 Aktuator: LED Board + Buzzer"]
  end
  subgraph Server["Fusion Server (Tahap 2)"]
    MQ["Mosquitto MQTT"]
    FU["FastAPI: Time-Window Fusion + Imputasi"]
    ML["Model RF / XGBoost"]
    DB[("PostgreSQL / Supabase (opsional)")]
  end
  WEB["Web Dashboard GIS SIGAP-PENS (Tahap 1)"]

  ESP -- "traffic/blackspot/weather" --> MQ
  CV -- "traffic/blackspot/vision" --> MQ
  MQ --> FU --> ML --> FU
  FU -- "traffic/blackspot/alert" --> MQ --> ACT
  FU -- "WebSocket /ws/telemetry" --> WEB
  WEB -- "REST /api/v1/*" --> FU
  FU --> DB
```

## 5. Spesifikasi Data Inti

### 5.1 Vektor fusi `X = [T, RH, L, R, D, St]` (Tabel 3.1)

| Simbol | Parameter | Satuan | Sumber | Rentang valid |
| :--- | :--- | :--- | :--- | :--- |
| `T` | Suhu udara | °C | DHT22 | -10 s.d. 70 |
| `RH` | Kelembapan relatif | % | DHT22 | 0 s.d. 100 |
| `L` | Intensitas cahaya | Lux + ADC 0–4095 | LDR | 0 s.d. 120.000 |
| `R` | Curah hujan | mm/jam + level | Raindrops | 0 s.d. 150 |
| `D` | Kepadatan | kendaraan/segmen ROI | YOLO | 0 s.d. 250 |
| `St` | Kecepatan rata-rata | km/jam | DeepSORT | 0 s.d. 160 |

`St = (Δd / Δt) × 3.6`, dengan `Δd` adalah panjang ROI kamera dalam meter (default 20 m, dapat dikalibrasi per node pada rentang 5,0 s.d. 200,0 m).

### 5.2 Matriks risiko (Tabel 3.2)

| Level | Warna | Kondisi tipikal | Tindakan sistem |
| :--- | :--- | :--- | :--- |
| Low | Hijau | Kering, terang, arus lancar, kecepatan aman | Pemantauan normal di dashboard |
| Moderate | Kuning | Hujan ringan atau kepadatan meningkat | Update marker + log peringatan dini |
| High | Oranye | Hujan sedang–lebat, licin, atau padat dengan fluktuasi kecepatan | Notifikasi prioritas + LED Warning Board aktif |
| Critical | Merah | Hujan deras, visibilitas minim, kepadatan kritis atau kecepatan tinggi | Peringatan darurat + LED dan Buzzer aktif bersamaan |

## 6. Kebutuhan Fungsional

Status: ✅ selesai, 🔶 sebagian (tersedia di sisi web, menunggu backend/hardware), ⬜ belum.

### 6.1 Tahap 1: Web Dashboard GIS

| ID | Kebutuhan | Kriteria penerimaan | Status |
| :--- | :--- | :--- | :---: |
| F-MAP-01 | Peta GIS multi-blackspot | 4 titik default Surabaya/PENS dengan polilin multi-vertex mengikuti jalan asli + `fitBounds` proporsional & casing koridor kontras tinggi (Dark/Daylight) | ✅ |
| F-MAP-02 | Warna marker real-time | Warna berubah sesuai level tanpa remount peta. High/Critical berdenyut (pulse) + label `symbol` anti-overlap | ✅ |
| F-MAP-03 | Basemap gratis tanpa API key | OpenFreeMap (`dark`, `liberty`) dengan fallback saat offline + layer bangunan 3D (`fill-extrusion`, toggle `2D/3D` pitch 45°) | ✅ |
| F-MAP-04 | Toggle Dark Command / Daylight | Satu klik, kamera peta tidak ter-reset | ✅ |
| F-MAP-05 | Panel detail segmen & HUD Kartografi | Klik marker memilih node; HUD Zoom `+/-`, Kompas/Reset North, `Expand Map`, `ScaleControl`, koordinat kursor live (`IBM Plex Mono`) | ✅ |
| F-MAP-06 | Layer Switcher, Buffer & Camera FOV | Popover toggle 4 layer: `Koridor Risiko`, `Zona Buffer (180m-280m)`, `Kerucut FOV Kamera (ROI Δd)`, dan `Bangunan 3D` | ✅ |
| F-TEL-01 | Kartu 6 parameter | Strip horizontal 6 kolom `tabular-nums`, sparkline 24 sampel, tren 10 sampel, bar kepatuhan batas kecepatan `St`, sumber sensor | ✅ |
| F-TEL-02 | Transparansi imputasi | Field hasil imputasi diberi badge `IMPUTED` + banner penjelasan | ✅ |
| F-TEL-03 | Kecepatan vs batas segmen | Kartu `St` menampilkan status aman atau `+X km/jam di atas batas` | ✅ |
| F-TEL-04 | Referensi fisik ROI | `ROI Δd` dalam meter tampil di kartu `D`, `St`, dan panel kamera | ✅ |
| F-TEL-05 | Grafik time-series | Rolling window 60 sampel, 4 pasangan (R–St, D–St, T–RH, L–St) | ✅ |
| F-TEL-06 | Komposisi kendaraan YOLO | Breakdown `motor`, `mobil`, `truk_bus` | ✅ |
| F-TEL-07 | Pratinjau kamera Edge CV | Mendukung URL MJPEG/snapshot, overlay reticle kalibrasi `ROI Δd`, fallback informatif + tombol muat ulang | ✅ |
| F-TEL-08 | Cuaca Sekitar (Anti-Halusinasi) | Data Open-Meteo (tanpa API key, timeout 5 dtk, cache 10 mnt, `STALE` >30 mnt, `UNAVAILABLE` >2 jam, atribusi Open-Meteo) ditampilkan terpisah dari `Sensor lokasi` & tidak masuk ke vektor ML | ✅ |
| F-ML-01 | Status risiko aktif | Level, confidence %, nama model | ✅ |
| F-ML-02 | Probabilitas 4 kelas | Bar distribusi Low/Moderate/High/Critical | ✅ |
| F-ML-03 | Faktor pemicu | Daftar `contributing_factors` dengan skor dampak | ✅ |
| F-ACT-01 | Cermin LED Warning Board | Tampilan dot-matrix menampilkan pesan aktual | ✅ |
| F-ACT-02 | Status Buzzer | ON/OFF, menyala otomatis hanya pada Critical | ✅ |
| F-ACT-03 | Manual Override 2 langkah | Form → dialog konfirmasi (focus trap, Escape) → kirim `MANUAL_OVERRIDE` | ✅ |
| F-ACT-04 | Reset ke AUTO_ML | Mode LIVE memanggil `POST /api/v1/alerts/reset` | ✅ |
| F-ACT-05 | Log downlink | Riwayat perintah `traffic/blackspot/alert` per node | ✅ |
| F-ENG-01 | Mode LIVE | WebSocket dengan exponential backoff (1 s → maks 30 s) + indikator koneksi | ✅ |
| F-ENG-02 | Sanitasi payload | Payload rusak, `NaN`, `null`, frame terlambat (out-of-order) ditolak dengan aman | ✅ |
| F-ENG-03 | Mode Simulator | 4 preset risiko + tangga eskalasi otomatis | ✅ |
| F-ENG-04 | Fault Injection | DHT22 drop, ESP32 offline, Edge CV 0 FPS, latency spike, WebSocket putus | ✅ |
| F-ENG-05 | Adapter Supabase opsional | Aktif hanya bila env diisi. Menulis data hanya di mode LIVE | ✅ |
| F-OPS-01 | Monitor kesehatan node & Pipeline Strip | Heartbeat ESP32, status/FPS Edge CV, status MQTT, latensi e2e, serta mini-strip pipeline `ESP32 -> Edge CV -> XGBoost -> Aktuator` | ✅ |
| F-OPS-02 | Editor titik blackspot | Tambah/edit nama, koordinat, batas kecepatan, ROI, URL kamera. Validasi + persistensi `localStorage` | ✅ |
| F-OPS-03 | Log insiden | Filter level, node, pencarian teks | ✅ |
| F-OPS-04 | Ekspor Bab 4 | CSV 18 kolom (RFC 4180) dan JSON bundle (`sigap-pens-bab4-*`) | ✅ |
| F-OPS-05 | Header 2 baris padat | Baris 1: identitas + role switch + toggle `[SIMULASI \| LIVE WS]` tergabung latensi + `Jeda` + cuaca `SBY XX°C` + tema; Baris 2: 4 tab + quick switcher `BS-01..04` (`flyTo`) + badge bahaya global + jam live WIB | ✅ |
| F-SEC-01 | Mode Publik Map-First / Operator | Mode Publik menyembunyikan sensor mentah/grafik/kontrol teknis, menyajikan 1 floating panel ramping + pencarian koridor + `Lokasi Saya` (Geolocation Haversine ke blackspot terdekat). Kembali ke Operator butuh PIN `2026` | ✅ |

### 6.2 Tahap 2: Fusion Server & Model ML

| ID | Kebutuhan | Kriteria penerimaan | Status |
| :--- | :--- | :--- | :---: |
| F-SRV-01 | Broker MQTT | Mosquitto menerima topik `weather`, `vision`, `health/{device_id}` (LWT) | ⬜ |
| F-SRV-02 | Time-window fusion | Paket weather + vision per `node_id` digabung dalam jendela 2–5 s tanpa blocking | ⬜ |
| F-SRV-03 | Imputasi | LOCF / median 5 sampel, TTL 30 s, field dicatat di `imputed_fields` | ⬜ |
| F-SRV-04 | Inferensi ML | RF dan XGBoost, output sesuai kontrak `ml_prediction` | ⬜ |
| F-SRV-05 | Hysteresis aktuator | Naik ke Critical setelah 3 sampel berturut-turut. LED/Buzzer ditahan minimal 10–15 s sebelum turun | ⬜ |
| F-SRV-06 | WebSocket stream | `/ws/telemetry` mengirim `telemetry_fused` 1 Hz + heartbeat 5 s | ⬜ |
| F-SRV-07 | REST API | Semua endpoint di kontrak §5 | ⬜ |
| F-SRV-08 | Autentikasi operator | Endpoint override/reset/nodes hanya untuk operator terautentikasi | ⬜ |
| F-SRV-09 | Persistensi | Telemetri, insiden, dan perintah aktuator tersimpan sesuai `supabase_schema.sql` | 🔶 |
| F-ML-10 | Dataset berlabel | Label berdasarkan ambang rujukan (BMKG untuk hujan, SNI pencahayaan jalan, PKJI/MKJI untuk kecepatan-kepadatan) | ⬜ |
| F-ML-11 | Evaluasi model | Perbandingan RF vs XGBoost: accuracy, precision, recall, F1 per kelas, confusion matrix | ⬜ |
| F-ML-12 | Explainability | `contributing_factors` dari feature importance atau SHAP | ⬜ |

### 6.3 Tahap 3: Node IoT & Edge CV

| ID | Kebutuhan | Kriteria penerimaan | Status |
| :--- | :--- | :--- | :---: |
| F-IOT-01 | Firmware node cuaca | ESP32 membaca DHT22, LDR, Raindrops dan publish 1 Hz. Sensor gagal dikirim sebagai `null` | ⬜ |
| F-IOT-02 | LWT & heartbeat | Broker mengirim status OFFLINE saat node putus | ⬜ |
| F-IOT-03 | Node aktuator | Subscribe `traffic/blackspot/alert`, menampilkan `led_message`, mengendalikan buzzer | ⬜ |
| F-CV-01 | Deteksi kendaraan | YOLO menghitung `D` + breakdown kelas di dalam ROI | ⬜ |
| F-CV-02 | Estimasi kecepatan | DeepSORT melacak ID kendaraan dan menghitung `St` dari `Δd` terkalibrasi | ⬜ |
| F-CV-03 | Stream kamera | Snapshot/MJPEG tersedia untuk panel dashboard | ⬜ |

## 7. Kebutuhan Non-Fungsional

| ID | Kategori | Kebutuhan | Status Tahap 1 |
| :--- | :--- | :--- | :--- |
| NF-01 | Performa | Peta dan panel diperbarui 1 Hz tanpa patah (target 60 FPS) | ✅ GeoJSON `setData`, tanpa remount |
| NF-02 | Performa | First Contentful Paint < 1,5 s di desktop | ✅ 692 ms (build produksi + GIS 3D & Cuaca) |
| NF-03 | Memori | Stream berjalan lama tidak bocor | ✅ +0,89 MB setelah 60 s pada 1 Hz (ring buffer) |
| NF-04 | Latensi | Latensi end-to-end sensor → dashboard/LED < 2 s | 🔶 Diukur dan ditampilkan. Nilai nyata menunggu Tahap 2–3 |
| NF-05 | Keandalan | Sensor drop dan jaringan putus tidak menyebabkan crash | ✅ Diuji lewat fault injection |
| NF-06 | Aksesibilitas | Kontras WCAG AA, navigasi keyboard, target sentuh ≥ 44 px | ✅ |
| NF-07 | Responsif | Desktop 1440 px, tablet 768 px, HP 390 px tanpa overflow horizontal | ✅ |
| NF-08 | Keterbacaan outdoor | Mode Daylight kontras tinggi untuk layar di bawah matahari | ✅ Diuji di emulasi. Uji fisik di lapangan belum |
| NF-09 | Biaya | Tidak ada layanan berbayar wajib. Basemap gratis, Supabase opsional | ✅ |
| NF-10 | Keamanan | Kontrol aktuator tidak bisa diakses publik | 🔶 Kunci di sisi web (PIN). Penegakan di server menunggu F-SRV-08 |

## 8. Metrik Keberhasilan (untuk Bab 4)

| Metrik | Target | Cara ukur |
| :--- | :--- | :--- |
| F1-score makro model | ≥ 0,85 | Data uji terpisah (hold-out / k-fold) |
| Akurasi hitung kendaraan YOLO | Error ≤ 10% | Bandingkan dengan hitungan manual dari rekaman |
| Akurasi kecepatan DeepSORT | Error ≤ 15% | Bandingkan dengan speedometer kendaraan uji yang melintasi ROI |
| Latensi end-to-end | Rata-rata < 2 s | Kolom `e2e_latency_ms` pada ekspor CSV |
| Ketersediaan data | ≥ 95% sampel tanpa imputasi pada kondisi normal | Kolom `imputed_fields` pada ekspor CSV |
| Ketepatan aktuator | 100% sesuai Tabel 3.2 | Log `actuator_commands` vs `risk_level` |
| Ketahanan | 0 crash selama uji gangguan | Skenario fault injection dan cabut sensor fisik |

## 9. Rencana Rilis

```mermaid
flowchart LR
  T1["Tahap 1: Web Dashboard GIS (selesai)"] --> T2["Tahap 2: FastAPI + MQTT + ML"]
  T2 --> T3["Tahap 3: ESP32 + Edge CV"]
  T3 --> T4["Integrasi & Uji Lapangan"]
  T4 --> B4["Penulisan Bab 4"]
```

| Tahap | Keluaran | Ketergantungan |
| :--- | :--- | :--- |
| 1 | Dashboard (live di https://sigap-pens.vercel.app), kontrak API/MQTT, skema DB, simulator, cuaca Open-Meteo | Tidak ada (selesai) |
| 2 | Server fusi berjalan dengan model terlatih | Dataset berlabel |
| 3 | Node cuaca, node aktuator, dan Edge CV mengirim data nyata | Perangkat keras terpasang |
| 4 | Data uji lapangan, metrik di §8 | Tahap 2 dan 3 |

## 10. Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
| :--- | :--- | :--- |
| Dataset kecelakaan berlabel sulit didapat | Model tidak valid | Label berbasis ambang rujukan (BMKG, SNI, PKJI) dan didokumentasikan sebagai asumsi |
| Kelas Critical jarang muncul (data tidak seimbang) | Recall Critical rendah | SMOTE / class weighting, evaluasi per kelas, bukan hanya akurasi |
| Status bolak-balik di ambang batas | Buzzer berkedip, pengendara bingung | Hysteresis dan hold-time (F-SRV-05) |
| Kamera terganggu hujan atau malam | `D` dan `St` tidak akurat | Imputasi + penanda IMPUTED. Uji akurasi terpisah siang/malam/hujan |
| Raindrops sensor hanya mengukur level, bukan mm/jam presisi | `R` kasar | Kalibrasi terhadap data BMKG terdekat atau penakar manual. Nyatakan sebagai keterbatasan |
| Koneksi internet di lapangan putus | Basemap hilang, WebSocket putus | Fallback basemap offline, auto-reconnect, aktuator tetap berjalan lokal |
| Kontrol aktuator disalahgunakan | Peringatan palsu di jalan | PIN di web (sudah). Auth server + RLS di Tahap 2 |

## 11. Asumsi & Pertanyaan Terbuka

Asumsi:
- Setiap blackspot memiliki satu node cuaca, satu kamera, dan satu node aktuator.
- Frekuensi data 1 Hz cukup untuk kebutuhan peringatan dini.
- Server fusi dan dashboard dapat diakses dalam satu jaringan (LAN/VPN) saat uji lapangan.

Pertanyaan terbuka:
1. Sumber dataset untuk melatih model: data historis publik, data rekaman sendiri, atau gabungan?
2. Berapa titik yang benar-benar dipasang perangkat saat uji lapangan (1 titik atau lebih)?
3. Jarak pemasangan LED Warning Board dari titik blackspot (rekomendasi 50–100 m sebelum titik)?
4. Edge CV berjalan di perangkat apa (laptop, Jetson Nano, Raspberry Pi + akselerator)? Ini menentukan FPS dan pilihan versi YOLO.
5. Apakah Supabase akan dipakai, atau cukup PostgreSQL lokal di server fusi?
