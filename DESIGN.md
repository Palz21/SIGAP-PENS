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
| `--bg-canvas` | `#0B0F14` | `#EEF2F6` | Dasar netral aspal gelap / kertas lapangan tanpa rona ungu AI |
| `--bg-surface` | `#121923` | `#FFFFFF` | Panel fungsional kontras tinggi |
| `--bg-elevated` | `#192330` | `#F8FAFC` | Baris aktif, kartu parameter, dan input |
| `--border-subtle` | `#253244` | `#CBD5E1` | Garis pemisah instrumen tegas (bukan bayangan mengambang) |
| `--border-strong` | `#3A4C63` | `#94A3B8` | Batas kontrol interaktif & fokus |
| `--text-primary` | `#F1F5F9` | `#090D12` | Rasio kontras > 13:1 (WCAG AAA) |
| `--text-secondary` | `#9FB0C4` | `#334155` | Label parameter & metadata, rasio > 6.5:1 (WCAG AA+) |
| `--text-muted` | `#7E91A8` | `#475569` | Satuan dan stempel waktu, tetap >= 4.5:1 |
| `--accent-signal` | `#0EA5E9` | `#0369A1` | Aksen tunggal untuk fokus, tab aktif, dan seleksi segmen |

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

## 4. Arsitektur Layout & Responsivitas (R-03, R-05, C-3)

Keputusan utama operator pada layar ini: **melihat lokasi rawan di peta, memverifikasi 6 parameter fusi dan alasan prediksi ML, serta memastikan atau menguji peringatan aktuator lapangan.**

1. **Desktop Control Room (`>= 1280px`, diverifikasi di `1440x900`):**
   - Header operasional ringkas (`56px`): Identitas sistem (`SIGAP-PENS Command Center`), pemilih hak akses (`Mode Operator` vs `Mode Publik (Read-Only)` dengan verifikasi PIN `2026`), pemilih mode sumber data (`SIMULASI` / `LIVE`), status transport & latensi, tombol Jeda/Lanjut aliran, dan tombol tema (`Dark Command` / `Daylight`).
   - Zona Utama: Peta GIS MapLibre GL JS dengan vektor tile bebas kunci OpenFreeMap (kiri, ~60% lebar) + Panel Inspeksi Segmen Aktif (kanan, ~40% lebar) berisi Ringkasan Risiko ML + Explainability + metadata `speed_limit_kmh` & `ROI Δd`, 6 Kartu Parameter Fusi (`T, RH, L, R, D, St` lengkap dengan badge kepatuhan batas kecepatan dan acuan meter `Δd`), serta Cermin Aktuator Lokal.
   - Dek Bawah Beralih Tab: `Grafik Time-Series & Edge CV` (dengan strip kalibrasi fisik `ROI Δd`), `Simulator & Fault Injection`, `Log Insiden & Export Bab 4` (`sigap-pens-bab4-*`), serta `Kesehatan Node & Koordinat` (mendukung edit `speed_limit_kmh` dan `roi_distance_m`).

2. **Tablet Uji Lapangan (`768px - 1279px`, diverifikasi di `768x1024`):**
   - Peta GIS penuh di atas (`44dvh`, min `340px`), diikuti grid 2 kolom untuk Risiko ML & Aktuator, grid 3 kolom untuk 6 Parameter, lalu Dek Analitik di bawah.

3. **Mobile Petugas Lapangan (`< 768px`, diverifikasi di `390x844`):**
   - Reflow ke 4 tampilan terfokus melalui **Bottom Navigation Bar** tetap (`Peta`, `Telemetri`, `Aktuator`, `Log & Uji`) dengan padding bawah aman (`pb-24`) sehingga tidak ada tombol yang tertutup.
   - Seluruh tombol, tab, chip filter, dan kontrol simulator memiliki target sentuh minimum `44x44px` dengan jarak antar kontrol `>= 8px`.

---

## 5. Komponen, Radius, Elevasi & Ikonografi (R-04, R-10, R-11, R-12, R-13)

- **Border Radius:** Tegas dan fungsional — `6px` untuk kartu/panel, `4px` untuk tombol/input/badge, `9999px` hanya untuk titik indikator status nyata dan marker peta.
- **Elevasi & Glass:** Tidak menggunakan glassmorphism massal. Hanya overlay kontrol mengambang di atas kanvas peta (maksimal 2 elemen: legenda & pemilih cepat segmen) yang memakai latar semi-transparan dengan batas solid agar peta tetap terbaca.
- **Glow:** Dibatasi maksimal 1 elemen aktif (teks LED Warning Board dan halo darurat marker `Critical`).
- **Ikonografi:** Menggunakan set SVG taktis khusus (`src/components/icons/TacticalIcons.tsx`) dengan ketebalan garis konsisten `1.85px` dan sudut tegas agar selaras dengan instrumen transportasi jalan raya (ATMS), tanpa emoji dekoratif di seluruh UI.
- **Aksesibilitas & Copywriting:** Zero karakter em dash pada teks UI, seluruh kontrol interaktif menggunakan `<button>` / `<a href>` dengan `cursor: pointer`, fokus keyboard jelas (`outline: 2px solid var(--accent-signal)`), dan modal/dialog dapat ditutup dengan tombol `Escape`.
