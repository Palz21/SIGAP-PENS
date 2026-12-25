# DESIGN.md — Sistem Prediksi Risiko Kecelakaan Lalu Lintas Real-Time (GIS Command Center)

## 1. Identitas Produk & Arah Visual

**Nama Sistem:** SIGAP-PENS (Sistem Informasi Geografis Analisis & Prediksi Risiko Lalu Lintas PENS) - Proyek Akhir PENS.
**Peran Antarmuka:** Tactical Traffic Command Center berbasis GIS untuk pemantauan segmen *blackspot* secara real-time, inspeksi fusi data sensor IoT + Edge Computer Vision (termasuk komparasi kecepatan `St` terhadap batas segmen `speed_limit_kmh` dan kalibrasi fisik kamera `ROI Δd` dalam meter), interpretasi prediksi Machine Learning, kontrol aktuator lokal (LED Warning Board & Buzzer), pemisahan akses **Mode Operator** dan **Mode Publik (Read-Only)** ber-PIN, serta perekaman data uji lapangan Bab 4.

**Arah Estetika:** *Tactical Highway Instrumentation*. Terinspirasi dari konsol kendali lalu lintas jalan tol (ATMS) dan instrumen navigasi lapangan. Bukan dashboard SaaS ungu generik, bukan tiruan Linear/Vercel/Stripe, dan bukan grid dekoratif kosong.

### Antislop Dials
- **ENERGY: 2 (Balanced-Assertive)** — Fokus operasional tajam; warna risiko hanya aktif pada elemen yang membawa status nyata.
- **RHYTHM: 2 (Structured Tactical Split)** — Peta GIS mendominasi layar utama sebagai pusat keputusan spasial, dipasangkan dengan panel inspeksi kanan yang terstruktur dan dek analitik/log di bawah yang dapat diganti per fungsi.
- **MOTION: 2 (Purposeful Operational Motion)** — Transisi cepat 150ms pada perpindahan tab/drawer dan denyut (*pulse*) geospasial khusus pada marker `High` dan `Critical`. Seluruh animasi menghormati `prefers-reduced-motion: reduce`, dan aliran 1 Hz memiliki tombol Jeda (*Pause*).

---

## 2. Alasan Pemilihan Palet Warna (R-01, R-21, R-25, R-29)

Sistem wajib mendukung dua kondisi kerja fisik yang bertolak belakang:
1. **Dark Command Mode (Ruang Kendali / Sidang Proyek Akhir):** Mengurangi kelelahan mata pada layar besar dalam ruangan redup dan membuat titik risiko `High`/`Critical` menonjol instan.
2. **High-Contrast Daylight Mode (Uji Lapangan di Bawah Terik Matahari):** Latar putih-abu cerah dengan teks hitam pekat dan batas tegas agar tetap terbaca pada layar HP/tablet di pinggir jalan.

### Token Permukaan & Teks

| Token | Dark Command Mode | Daylight Outdoor Mode | Alasan Penggunaan |
| :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#111214` | `#F5F4F0` | Grafit hangat matte / kertas mineral arsitektural (bebas warna biru-slate Tailwind generik) |
| `--bg-surface` | `#17191C` | `#FFFFFF` | Panel fungsional kontras tinggi |
| `--bg-elevated` | `#1F2227` | `#FAF9F6` | Baris aktif, kontrol, dan input |
| `--border-subtle` | `#272A30` | `#E4E1DA` | Garis pemisah tipis (*hairline*) tegas tanpa box-in-box |
| `--border-strong` | `#3A3F48` | `#C8C4BA` | Batas kontrol interaktif & fokus |
| `--text-primary` | `#F2F1ED` | `#141517` | Rasio kontras > 13:1 (WCAG AAA) |
| `--text-secondary` | `#A6A9B2` | `#4A4D54` | Label parameter & metadata, rasio > 6.5:1 (WCAG AA+) |
| `--text-muted` | `#7C808B` | `#676A72` | Satuan dan stempel waktu, tetap >= 4.5:1 |
| `--accent-signal` | `#4F86F7` | `#1D4ED8` | Aksen tunggal kobalt terukur (bukan neon cyan AI) untuk fokus & seleksi |

### Simbologi Risiko Kanonik (Tabel 3.2)

Setiap tingkat risiko wajib dipasangkan antara warna + label teks + ikon bentuk (tidak pernah warna saja):

| Tingkat Risiko | Warna Marker / Bar | Teks Dark Mode | Teks Daylight Mode | Latar Badge Dark | Latar Badge Daylight | Perilaku Visual |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Low (Rendah)** | `#16A34A` / `#22C55E` | `#4ADE80` | `#166534` | `rgba(22,163,74,0.16)` | `#DCFCE7` | Marker stabil tanpa denyut |
| **Moderate (Sedang)** | `#CA8A04` / `#EAB308` | `#FACC15` | `#854D0E` | `rgba(234,179,8,0.18)` | `#FEF9C3` | Cincin statis indikator waspada |
| **High (Tinggi)** | `#EA580C` / `#F97316` | `#FB923C` | `#9A3412` | `rgba(234,88,12,0.20)` | `#FFEDD5` | Halo berdenyut + aktivasi LED |
| **Critical (Kritis)** | `#DC2626` / `#EF4444` | `#F87171` | `#991B1B` | `rgba(220,38,38,0.22)` | `#FEE2E2` | Denyut ganda darurat + LED & Buzzer |

### Status Data Khusus
- **Badge IMPUTED:** Amber-Cyan terpisah (`#D97706` / `#FEF3C7` di Daylight, `#FBBF24` / `rgba(217,119,6,0.2)` di Dark) dengan label eksplisit `IMPUTED` agar operator tidak pernah mengira nilai hasil *imputation* sebagai bacaan sensor langsung.
- **LED Warning Board Mirror:** Panel matriks gelap permanen `#0A0D10` dengan teks dot-matrix bercahaya amber `#FBBF24` (High/Moderate), merah `#F87171` (Critical), atau hijau `#4ADE80` (Low) untuk meniru tampilan papan LED fisik di tepi jalan pada kedua tema.

---

## 3. Tipografi (R-06)

- **UI & Label Operasional:** `IBM Plex Sans` — dipilih karena presisi geometris dan keterbacaan tinggi pada antarmuka teknis serta rambu jalan, bukan font default generik.
- **Data Numerik & Telemetri:** `IBM Plex Mono` dengan `font-variant-numeric: tabular-nums` — digunakan khusus untuk nilai sensor (`T, RH, L, R, D, St`), koordinat GPS, probabilitas ML, stempel waktu ISO/WIB, latensi (`ms`), dan pratinjau papan LED. Tidak digunakan sebagai judul dekoratif besar.

### Skala Tipografi Responsif
- Judul Top Bar (`h1`): `clamp(0.95rem, 1.2vw, 1.125rem)`, `font-weight: 600`
- Angka Parameter Utama: `clamp(1.25rem, 1.8vw, 1.5rem)`, `font-weight: 600`, `tabular-nums`
- Label Kartu & Tabel: `0.8125rem` (13px) – `0.875rem` (14px)
- Metadata / Satuan / Badge: `0.75rem` (12px), kontras minimum 4.5:1

---

## 4. Arsitektur Layout Dual-Role & GIS Upgrade (R-03, R-05, C-3, R-31)

Keputusan utama bergantung pada peran aktif (`accessMode`), dengan **satu kanvas MapLibre GL JS persisten (`zero remount`)**:

1. **Mode Operator / Admin Command Center (`accessMode === "OPERATOR"`):**
   - **Header & Bar Navigasi Terpadu (`>= 44px`):** Identitas `SIGAP-PENS Command Center`, sakelar hak akses (`Mode Operator` vs `Mode Publik`), mode sumber data (`SIMULASI` / `LIVE WS`), status latensi, tombol Jeda/Lanjut, tema (`Dark Command` / `Daylight`), serta tab operasi atas (`Overview & Analitik`, `Simulator Lapangan`, `Log & Export Bab 4`, `Kesehatan Node`).
   - **Baris 1 (Desktop `>= 1280px`):** Peta GIS Taktis kiri (~61%) dipasangkan dengan tumpukan kanan (~39%) berisi Ringkasan Risiko ML (probabilitas valid 100%, faktor pemicu, kalibrasi segmen) dan Cermin Aktuator Lokal (LED dot-matrix, Buzzer sesuai Tabel 3.2, Manual Override 2 langkah).
   - **Baris 2 (Strip Telemetri Horizontal 6 Kolom):** 6 kartu parameter `X = [T, RH, L, R, D, St]` dilengkapi sparkline riwayat 24 sampel, bar kepatuhan batas kecepatan `St`, referensi fisik `ROI Δd` meter, dan badge `IMPUTED`.
   - **Baris 3 (Dek Analitik & Operasi):** Pada tab `Overview & Analitik`, grafik korelasi 60 sampel + bar komposisi kendaraan YOLO berdampingan dengan pratinjau Edge CV Camera Feed + overlay kalibrasi fisik `ROI Δd`. Tab lain mengganti baris 3 tanpa menyembunyikan pemantauan real-time di atas.
   - **Tablet (`768px - 1279px`) & Mobile (`< 768px`):** Tablet reflow 3 kolom telemetri dan peta penuh; Mobile memakai **Bottom Navigation Bar** 4 tab (`Peta`, `Telemetri`, `Aktuator`, `Log & Uji`) dengan `pb-24` aman.

2. **Mode Publik Map-First (`accessMode === "PUBLIC"`):**
   - Dirancang khusus pengendara dan warga: **tanpa grafik, tanpa angka sensor mentah, tanpa tombol kontrol teknis**.
   - Kanvas peta GIS mendominasi layar penuh dengan **1 floating panel ramping** kiri (desktop) atau kartu bawah ringkas (mobile) berisi pencarian koridor, tombol `Lokasi Saya` (Geolocation + jarak Haversine ke blackspot terdekat), status risiko bahasa warga (`Aman`, `Waspada`, `Rawan`, `Bahaya`), imbauan berkendara, dan daftar koridor klik-fokus.

3. **GIS Cartographic Upgrade (Peta Nyata Surabaya):**
   - **Geometri Jalan Asli & Bangunan 3D:** Polilin koridor multi-titik mengikuti jalan asli Surabaya di atas OpenFreeMap vector tiles + layer `fill-extrusion` bangunan 3D (`toggle 2D / 3D` dengan pitch `45°`).
   - **Cartographic HUD & Layer Switcher:** Kontrol Zoom `+/-`, Kompas/Reset North, `2D/3D`, `Expand Map`, `ScaleControl` metrik dinamis, koordinat kursor live (`Lat, Lng • Zoom`) dalam `IBM Plex Mono`, serta popover Layer Switcher (`Koridor Risiko`, `Zona Buffer Risiko 150m-300m`, `Kerucut Pandang Kamera ROI Δd`, `Bangunan 3D`).
   - **Anti-Overlap Label:** Label titik blackspot memakai engine collision `symbol` MapLibre (`text-allow-overlap: false`, `text-variable-anchor`) agar tidak bertumpuk.

---

## 5. Komponen, Radius, Elevasi, Ikonografi & Alasan Keputusan (R-04, R-10, R-11, R-12, R-13, R-31)

- **Alasan Warna (R-01, R-29):** Netral aspal gelap / kertas lapangan terang memaksimalkan kontras 4 warna risiko Tabel 3.2 tanpa rona ungu AI.
- **Alasan Tipografi (R-06):** `IBM Plex Sans` untuk label rambu yang tajam dan `IBM Plex Mono` (`tabular-nums`) untuk kestabilan kolom angka 1 Hz & koordinat GPS.
- **Border Radius (R-11):** `6px` panel, `4px` kontrol/badge/input, `9999px` hanya untuk titik status nyata dan marker peta.
- **Elevasi & Glass (R-10, R-12):** Efek `backdrop-filter` dibatasi maksimal 2 overlay HUD di atas kanvas peta (panel info & bilah kontrol HUD) dengan border solid `--border-strong`, bukan bayangan tebal mengambang di semua kartu.
- **Glow (R-13):** Dibatasi hanya pada teks LED dot-matrix dan halo darurat marker `Critical`.
- **Ikonografi (R-04):** Set SVG taktis kustom `1.85px` (`src/components/icons/TacticalIcons.tsx`) selaras instrumen ATMS tanpa emoji dekoratif.
- **Aksesibilitas & Copywriting (R-02, R-32, R-39):** Zero karakter em dash pada teks UI, seluruh kontrol interaktif menggunakan elemen native (`>= 44px`) dengan `cursor: pointer`, fokus keyboard jelas, dan modal/popover ditutup dengan `Escape`.
