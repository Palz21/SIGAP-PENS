import { deriveRainLevel } from "@/lib/fusionEngine";
import type { RainLevel } from "@/types/telemetry";

export type WeatherConditionKind =
  | "CLEAR"
  | "CLOUD"
  | "FOG"
  | "DRIZZLE"
  | "RAIN"
  | "HEAVY_RAIN"
  | "STORM"
  | "UNKNOWN";

export interface WeatherCodeDescription {
  label: string;
  kind: WeatherConditionKind;
}

const WMO_MAP: Readonly<Record<number, WeatherCodeDescription>> = {
  0: { label: "Cerah", kind: "CLEAR" },
  1: { label: "Sebagian besar cerah", kind: "CLEAR" },
  2: { label: "Berawan sebagian", kind: "CLOUD" },
  3: { label: "Mendung", kind: "CLOUD" },
  45: { label: "Berkabut", kind: "FOG" },
  48: { label: "Berkabut", kind: "FOG" },
  51: { label: "Gerimis", kind: "DRIZZLE" },
  53: { label: "Gerimis", kind: "DRIZZLE" },
  55: { label: "Gerimis", kind: "DRIZZLE" },
  56: { label: "Gerimis", kind: "DRIZZLE" },
  57: { label: "Gerimis", kind: "DRIZZLE" },
  61: { label: "Hujan ringan/sedang", kind: "RAIN" },
  63: { label: "Hujan ringan/sedang", kind: "RAIN" },
  65: { label: "Hujan lebat", kind: "HEAVY_RAIN" },
  66: { label: "Hujan beku", kind: "RAIN" },
  67: { label: "Hujan beku", kind: "RAIN" },
  80: { label: "Hujan lokal", kind: "RAIN" },
  81: { label: "Hujan lokal", kind: "RAIN" },
  82: { label: "Hujan lokal", kind: "HEAVY_RAIN" },
  95: { label: "Badai petir", kind: "STORM" },
  96: { label: "Badai petir", kind: "STORM" },
  99: { label: "Badai petir", kind: "STORM" },
};

/**
 * Pure WMO weather_code mapper. Unknown or non-integer codes always resolve to UNKNOWN
 * rather than guessing a sunny or rainy fallback.
 */
export function describeWeatherCode(code: number): WeatherCodeDescription {
  if (typeof code !== "number" || !Number.isFinite(code) || !Number.isInteger(code)) {
    return { label: "Kondisi tidak dikenal", kind: "UNKNOWN" };
  }
  return WMO_MAP[code] ?? { label: "Kondisi tidak dikenal", kind: "UNKNOWN" };
}

const RAIN_LEVEL_LABEL: Readonly<Record<RainLevel, string>> = {
  KERING: "Kering",
  GERIMIS: "Gerimis",
  SEDANG: "Hujan sedang",
  LEBAT: "Hujan lebat",
};

/**
 * Maps precipitation rate (mm/jam) using the exact canonical thresholds in fusionEngine.deriveRainLevel
 * (0.5 / 5.0 / 20.0 mm/jam). Returns null when input is missing or invalid.
 */
export function describePrecipitationRate(
  mmPerHour: number | null
): { level: RainLevel; label: string } | null {
  if (typeof mmPerHour !== "number" || !Number.isFinite(mmPerHour) || mmPerHour < 0) {
    return null;
  }
  const level = deriveRainLevel(mmPerHour);
  return { level, label: RAIN_LEVEL_LABEL[level] };
}
