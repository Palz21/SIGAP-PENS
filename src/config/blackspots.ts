import type { BlackspotNode, FeatureKey, RiskLevel } from "@/types/telemetry";

export const DEFAULT_ROI_DISTANCE_M = 25;
export const MIN_ROI_DISTANCE_M = 5;
export const MAX_ROI_DISTANCE_M = 200;
export const DEFAULT_SPEED_LIMIT_KMH = 50;
export const MIN_SPEED_LIMIT_KMH = 10;
export const MAX_SPEED_LIMIT_KMH = 140;

export const DEFAULT_BLACKSPOTS: BlackspotNode[] = [
  {
    node_id: "BS-PENS-01",
    location_name: "Jl. Raya ITS (Depan Kampus PENS)",
    corridor_name: "Koridor Sukolilo - PENS",
    latitude: -7.2758,
    longitude: 112.7939,
    speed_limit_kmh: 50,
    roi_distance_m: 20,
    camera_stream_url: "",
    esp32_device_id: "esp32-weather-01",
    edge_cv_device_id: "edge-cv-01",
    segment_coordinates: [
      [112.7906, -7.2776],
      [112.7914, -7.2767],
      [112.7924, -7.2761],
      [112.7939, -7.2758],
      [112.7955, -7.2757],
      [112.7971, -7.2757],
      [112.7985, -7.2756],
    ],
  },
  {
    node_id: "BS-MERR-02",
    location_name: "Simpang MERR Ir. Soekarno - Kertajaya",
    corridor_name: "Koridor MERR Timur",
    latitude: -7.2815,
    longitude: 112.7812,
    speed_limit_kmh: 60,
    roi_distance_m: 25,
    camera_stream_url: "",
    esp32_device_id: "esp32-weather-02",
    edge_cv_device_id: "edge-cv-02",
    segment_coordinates: [
      [112.7809, -7.2764],
      [112.7810, -7.2782],
      [112.7811, -7.2799],
      [112.7812, -7.2815],
      [112.7813, -7.2833],
      [112.7814, -7.2852],
      [112.7815, -7.2869],
    ],
  },
  {
    node_id: "BS-KERT-03",
    location_name: "Jl. Kertajaya Indah Timur (Bundaran ITS)",
    corridor_name: "Koridor Kertajaya Indah",
    latitude: -7.2798,
    longitude: 112.7896,
    speed_limit_kmh: 50,
    roi_distance_m: 20,
    camera_stream_url: "",
    esp32_device_id: "esp32-weather-03",
    edge_cv_device_id: "edge-cv-03",
    segment_coordinates: [
      [112.7836, -7.2801],
      [112.7856, -7.2800],
      [112.7877, -7.2799],
      [112.7896, -7.2798],
      [112.7906, -7.2793],
      [112.7915, -7.2786],
    ],
  },
  {
    node_id: "BS-AYAN-04",
    location_name: "Jl. Ahmad Yani (Segmen Flyover Wonokromo)",
    corridor_name: "Koridor Arteri Selatan",
    latitude: -7.3021,
    longitude: 112.7376,
    speed_limit_kmh: 60,
    roi_distance_m: 25,
    camera_stream_url: "",
    esp32_device_id: "esp32-weather-04",
    edge_cv_device_id: "edge-cv-04",
    segment_coordinates: [
      [112.7381, -7.2972],
      [112.7379, -7.2990],
      [112.7377, -7.3006],
      [112.7376, -7.3021],
      [112.7374, -7.3039],
      [112.7373, -7.3058],
      [112.7371, -7.3075],
    ],
  },
];

export const SURABAYA_DEFAULT_CENTER: [number, number] = [112.7825, -7.2825];
export const SURABAYA_DEFAULT_ZOOM = 13.1;

export interface RiskMeta {
  level: RiskLevel;
  labelId: string;
  publicLabel: string;
  publicAdvisory: string;
  shortCode: string;
  color: string;
  colorBright: string;
  rank: number;
  conditionSummary: string;
  actionProtocol: string;
  defaultLedMessage: string;
  activatesLed: boolean;
  activatesBuzzer: boolean;
}

export const RISK_METADATA: Record<RiskLevel, RiskMeta> = {
  Low: {
    level: "Low",
    labelId: "Rendah",
    publicLabel: "Aman",
    publicAdvisory: "Kondisi jalan normal dan jarak pandang baik. Tetap patuhi batas kecepatan koridor.",
    shortCode: "LOW",
    color: "#16A34A",
    colorBright: "#22C55E",
    rank: 0,
    conditionSummary:
      "Cuaca cerah atau kering, jarak pandang baik, kepadatan rendah hingga sedang, dan kecepatan dalam batas aman.",
    actionProtocol: "Pemantauan status normal pada Web Dashboard GIS.",
    defaultLedMessage: "KONDISI LALU LINTAS NORMAL - PATUHI BATAS KECEPATAN",
    activatesLed: false,
    activatesBuzzer: false,
  },
  Moderate: {
    level: "Moderate",
    labelId: "Sedang",
    publicLabel: "Waspada",
    publicAdvisory: "Arus mulai padat atau gerimis. Jaga jarak pengereman dan hindari menyalip mendadak.",
    shortCode: "MOD",
    color: "#CA8A04",
    colorBright: "#EAB308",
    rank: 1,
    conditionSummary:
      "Peningkatan kepadatan kendaraan atau hujan ringan dengan jarak pandang mulai menurun.",
    actionProtocol: "Pembaruan marker GIS dan pencatatan log peringatan dini.",
    defaultLedMessage: "HATI-HATI KEPADATAN MENINGKAT - JAGA JARAK AMAN",
    activatesLed: false,
    activatesBuzzer: false,
  },
  High: {
    level: "High",
    labelId: "Tinggi",
    publicLabel: "Rawan",
    publicAdvisory: "Risiko kecelakaan tinggi akibat aspal licin atau arus padat. Kurangi kecepatan dan nyalakan lampu utama.",
    shortCode: "HIGH",
    color: "#EA580C",
    colorBright: "#F97316",
    rank: 2,
    conditionSummary:
      "Hujan sedang hingga lebat menyebabkan jalan licin, atau kepadatan tinggi dengan fluktuasi kecepatan tajam.",
    actionProtocol:
      "Notifikasi prioritas dashboard GIS dan aktivasi pesan LED Warning Board.",
    defaultLedMessage: "WASPADA JALAN LICIN & PADAT - KURANGI KECEPATAN",
    activatesLed: true,
    activatesBuzzer: false,
  },
  Critical: {
    level: "Critical",
    labelId: "Kritis",
    publicLabel: "Bahaya",
    publicAdvisory: "Kondisi berbahaya di segmen rawan. Pelankan kendaraan di bawah 30 km/jam atau pilih rute alternatif.",
    shortCode: "CRIT",
    color: "#DC2626",
    colorBright: "#EF4444",
    rank: 3,
    conditionSummary:
      "Hujan deras dengan visibilitas sangat terbatas disertai kepadatan kritis atau kecepatan tinggi di segmen blackspot.",
    actionProtocol:
      "Peringatan darurat dashboard GIS serta aktivasi simultan Buzzer dan LED Warning Board.",
    defaultLedMessage: "BAHAYA KRITIS BLACKSPOT - PELANKAN KENDARAAN SEGERA",
    activatesLed: true,
    activatesBuzzer: true,
  },
};

export const PHYSICAL_BOUNDS: Record<
  FeatureKey,
  { min: number; max: number; fallback: number; unit: string; name: string; sensor: string }
> = {
  T: {
    min: -10,
    max: 70,
    fallback: 30.0,
    unit: "°C",
    name: "Suhu Udara",
    sensor: "ESP32 DHT22",
  },
  RH: {
    min: 0,
    max: 100,
    fallback: 72.0,
    unit: "%",
    name: "Kelembapan Relatif",
    sensor: "ESP32 DHT22",
  },
  L: {
    min: 0,
    max: 120000,
    fallback: 12000,
    unit: "Lux",
    name: "Intensitas Cahaya",
    sensor: "ESP32 LDR",
  },
  R: {
    min: 0,
    max: 150,
    fallback: 0,
    unit: "mm/jam",
    name: "Curah Hujan",
    sensor: "ESP32 Raindrops",
  },
  D: {
    min: 0,
    max: 250,
    fallback: 14,
    unit: "kend/seg",
    name: "Kepadatan Lalu Lintas",
    sensor: "Edge CV YOLO",
  },
  St: {
    min: 0,
    max: 160,
    fallback: 42.0,
    unit: "km/jam",
    name: "Kecepatan Rata-Rata",
    sensor: "Edge CV DeepSORT",
  },
};

export const RISK_ORDER: RiskLevel[] = ["Low", "Moderate", "High", "Critical"];
