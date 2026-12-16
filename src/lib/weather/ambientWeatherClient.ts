import { describeWeatherCode } from "@/lib/weather/wmoCodes";
import type { AmbientWeatherSnapshot } from "@/types/weather";

export const OPEN_METEO_BASE_URL = "https://api.open-meteo.com/v1/forecast";
export const WEATHER_FETCH_TIMEOUT_MS = 5000;
export const WEATHER_CACHE_TTL_MS = 10 * 60 * 1000;
export const WEATHER_STALE_THRESHOLD_MS = 30 * 60 * 1000;
export const WEATHER_MAX_AGE_MS = 2 * 60 * 60 * 1000;
export const WEATHER_STORAGE_PREFIX = "sigap_pens_weather_v1:";

const CURRENT_FIELDS =
  "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,visibility";

const memoryCache = new Map<string, AmbientWeatherSnapshot>();
const inFlightByKey = new Map<string, Promise<AmbientWeatherSnapshot>>();

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    Number.isFinite(lat) &&
    lat >= -90 &&
    lat <= 90 &&
    typeof lng === "number" &&
    Number.isFinite(lng) &&
    lng >= -180 &&
    lng <= 180
  );
}

export function roundCoord3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function buildWeatherCoordKey(lat: number, lng: number): string {
  return `${roundCoord3(lat).toFixed(3)},${roundCoord3(lng).toFixed(3)}`;
}

function finiteNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Parses Open-Meteo `current.time` into a canonical UTC ISO timestamp regardless of
 * local OS timezone. Open-Meteo with `timezone=Asia/Jakarta` omits the offset suffix
 * (e.g. "2026-12-16T18:00") and supplies `utc_offset_seconds` (25200).
 */
export function parseOpenMeteoObservedIso(
  rawTime: unknown,
  utcOffsetSeconds: unknown
): string | null {
  if (typeof rawTime !== "string" || !rawTime.trim()) return null;
  const trimmed = rawTime.trim();
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);

  let ms: number;
  if (hasTimezone) {
    ms = Date.parse(trimmed);
  } else if (typeof utcOffsetSeconds === "number" && Number.isFinite(utcOffsetSeconds)) {
    const asUtcMs = Date.parse(`${trimmed}Z`);
    ms = Number.isFinite(asUtcMs) ? asUtcMs - utcOffsetSeconds * 1000 : Number.NaN;
  } else {
    ms = Date.parse(`${trimmed}+07:00`);
  }

  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * Enforces anti-hallucination freshness gates:
 * - <= 30 min -> LIVE
 * - > 30 min and <= 2 h -> STALE ("Data lama")
 * - > 2 h or missing observation timestamp -> UNAVAILABLE (clears numeric readings)
 */
export function evaluateSnapshotAvailability(
  snapshot: AmbientWeatherSnapshot,
  nowMs: number
): AmbientWeatherSnapshot {
  if (snapshot.errorMessage || !snapshot.observedAtIso) {
    return {
      ...snapshot,
      availability: "UNAVAILABLE",
      temperatureC: null,
      apparentTemperatureC: null,
      humidityPct: null,
      precipitationMm: null,
      windSpeedKmh: null,
      visibilityM: null,
      weatherCode: null,
      conditionLabel: null,
      errorMessage: snapshot.errorMessage ?? "Waktu observasi cuaca tidak tersedia.",
    };
  }

  const obsMs = Date.parse(snapshot.observedAtIso);
  if (!Number.isFinite(obsMs)) {
    return {
      ...snapshot,
      availability: "UNAVAILABLE",
      temperatureC: null,
      apparentTemperatureC: null,
      humidityPct: null,
      precipitationMm: null,
      windSpeedKmh: null,
      visibilityM: null,
      weatherCode: null,
      conditionLabel: null,
      errorMessage: "Format waktu observasi cuaca tidak valid.",
    };
  }

  const ageMs = nowMs - obsMs;
  if (ageMs > WEATHER_MAX_AGE_MS) {
    return {
      ...snapshot,
      availability: "UNAVAILABLE",
      temperatureC: null,
      apparentTemperatureC: null,
      humidityPct: null,
      precipitationMm: null,
      windSpeedKmh: null,
      visibilityM: null,
      weatherCode: null,
      conditionLabel: null,
      errorMessage: "Data cuaca kedaluwarsa (> 2 jam).",
    };
  }

  if (ageMs > WEATHER_STALE_THRESHOLD_MS) {
    return {
      ...snapshot,
      availability: "STALE",
      errorMessage: null,
    };
  }

  return {
    ...snapshot,
    availability: "LIVE",
    errorMessage: null,
  };
}

export function buildUnavailableSnapshot(params: {
  latitude: number;
  longitude: number;
  errorMessage: string;
  nowMs?: number;
}): AmbientWeatherSnapshot {
  return {
    source: "OPEN_METEO",
    availability: "UNAVAILABLE",
    temperatureC: null,
    apparentTemperatureC: null,
    humidityPct: null,
    precipitationMm: null,
    windSpeedKmh: null,
    visibilityM: null,
    weatherCode: null,
    conditionLabel: null,
    observedAtIso: null,
    fetchedAtIso: new Date(params.nowMs ?? Date.now()).toISOString(),
    latitude: params.latitude,
    longitude: params.longitude,
    errorMessage: params.errorMessage,
  };
}

function isValidStoredSnapshot(raw: unknown): raw is AmbientWeatherSnapshot {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Partial<AmbientWeatherSnapshot>;
  return (
    obj.source === "OPEN_METEO" &&
    typeof obj.fetchedAtIso === "string" &&
    Number.isFinite(Date.parse(obj.fetchedAtIso)) &&
    typeof obj.latitude === "number" &&
    typeof obj.longitude === "number"
  );
}

export function getCachedWeather(
  lat: number,
  lng: number,
  nowMs: number,
  allowStorage: boolean
): { snapshot: AmbientWeatherSnapshot; isFreshTtl: boolean } | null {
  if (!isValidCoordinate(lat, lng)) return null;
  const key = buildWeatherCoordKey(lat, lng);

  let candidate: AmbientWeatherSnapshot | null = memoryCache.get(key) ?? null;

  if (!candidate && allowStorage && typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(`${WEATHER_STORAGE_PREFIX}${key}`);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidStoredSnapshot(parsed)) {
          candidate = parsed;
          memoryCache.set(key, parsed);
        }
      }
    } catch {
      // Ignore corrupt or blocked storage
    }
  }

  if (!candidate) return null;

  const evaluated = evaluateSnapshotAvailability(candidate, nowMs);
  if (evaluated.availability === "UNAVAILABLE") {
    memoryCache.delete(key);
    if (allowStorage && typeof window !== "undefined") {
      try {
        window.localStorage.removeItem(`${WEATHER_STORAGE_PREFIX}${key}`);
      } catch {
        // Ignore storage errors
      }
    }
    return null;
  }

  const fetchedMs = Date.parse(evaluated.fetchedAtIso);
  const isFreshTtl = Number.isFinite(fetchedMs) && nowMs - fetchedMs < WEATHER_CACHE_TTL_MS;
  return { snapshot: evaluated, isFreshTtl };
}

export function setCachedWeather(
  snapshot: AmbientWeatherSnapshot,
  allowStorage: boolean
): void {
  if (snapshot.availability === "UNAVAILABLE") return;
  if (!isValidCoordinate(snapshot.latitude, snapshot.longitude)) return;
  const key = buildWeatherCoordKey(snapshot.latitude, snapshot.longitude);
  memoryCache.set(key, snapshot);

  if (allowStorage && typeof window !== "undefined") {
    try {
      window.localStorage.setItem(`${WEATHER_STORAGE_PREFIX}${key}`, JSON.stringify(snapshot));
    } catch {
      // Ignore quota or privacy errors
    }
  }
}

export function clearWeatherCachesForTest(): void {
  memoryCache.clear();
  inFlightByKey.clear();
}

export function buildOpenMeteoUrl(latitude: number, longitude: number): string {
  return (
    `${OPEN_METEO_BASE_URL}` +
    `?latitude=${encodeURIComponent(String(latitude))}` +
    `&longitude=${encodeURIComponent(String(longitude))}` +
    `&current=${encodeURIComponent(CURRENT_FIELDS)}` +
    `&timezone=${encodeURIComponent("Asia/Jakarta")}`
  );
}

/**
 * Fetches current ambient weather from Open-Meteo with strict 5s AbortController timeout,
 * coordinate validation, and defensive field parsing.
 */
export async function fetchAmbientWeatherFromOpenMeteo(params: {
  latitude: number;
  longitude: number;
  signal?: AbortSignal;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<AmbientWeatherSnapshot> {
  const { latitude, longitude, signal, nowMs, fetchImpl = fetch } = params;

  if (!isValidCoordinate(latitude, longitude)) {
    throw new Error("Koordinat lokasi tidak valid untuk permintaan cuaca.");
  }

  const url = buildOpenMeteoUrl(latitude, longitude);
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      controller.abort();
    } else {
      signal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, WEATHER_FETCH_TIMEOUT_MS);

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`Layanan Open-Meteo merespons HTTP ${response.status}.`);
    }

    let json: unknown;
    try {
      json = await response.json();
    } catch {
      throw new Error("Respons JSON dari layanan cuaca rusak.");
    }

    if (!json || typeof json !== "object") {
      throw new Error("Struktur respons layanan cuaca tidak valid.");
    }

    const root = json as Record<string, unknown>;
    const current = root.current;
    if (!current || typeof current !== "object") {
      throw new Error("Data cuaca terkini tidak ditemukan pada respons API.");
    }

    const cur = current as Record<string, unknown>;
    const temperatureC = finiteNumberOrNull(cur.temperature_2m);
    const apparentTemperatureC = finiteNumberOrNull(cur.apparent_temperature);
    const humidityPct = finiteNumberOrNull(cur.relative_humidity_2m);
    const precipitationMm =
      finiteNumberOrNull(cur.precipitation) ?? finiteNumberOrNull(cur.rain);
    const windSpeedKmh = finiteNumberOrNull(cur.wind_speed_10m);
    const visibilityM = finiteNumberOrNull(cur.visibility);
    const weatherCode = finiteNumberOrNull(cur.weather_code);

    let conditionLabel: string | null = null;
    if (weatherCode !== null) {
      const mapped = describeWeatherCode(weatherCode);
      conditionLabel = mapped.kind === "UNKNOWN" ? null : mapped.label;
    }

    const observedAtIso = parseOpenMeteoObservedIso(cur.time, root.utc_offset_seconds);
    if (
      observedAtIso === null ||
      (temperatureC === null && humidityPct === null && weatherCode === null)
    ) {
      throw new Error("Respons cuaca tidak memuat data observasi yang valid.");
    }

    const effectiveNowMs = nowMs ?? Date.now();
    const rawSnapshot: AmbientWeatherSnapshot = {
      source: "OPEN_METEO",
      availability: "LIVE",
      temperatureC,
      apparentTemperatureC,
      humidityPct,
      precipitationMm,
      windSpeedKmh,
      visibilityM,
      weatherCode,
      conditionLabel,
      observedAtIso,
      fetchedAtIso: new Date(effectiveNowMs).toISOString(),
      latitude,
      longitude,
      errorMessage: null,
    };

    return evaluateSnapshotAvailability(rawSnapshot, effectiveNowMs);
  } catch (err) {
    if (timedOut) {
      throw new Error("Permintaan cuaca melampaui batas waktu (5 detik).");
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error("Permintaan cuaca dibatalkan.");
    }
    if (err instanceof Error) {
      throw err;
    }
    throw new Error("Gagal mengambil data cuaca sekitar.");
  } finally {
    clearTimeout(timer);
    if (signal) {
      signal.removeEventListener("abort", onExternalAbort);
    }
  }
}

/**
 * Deduplicated + cached fetcher used by hooks/components so simultaneous mounts
 * (e.g. header pill + detail panel) share one Open-Meteo request per coordinate key.
 */
export async function fetchAmbientWeatherDeduped(params: {
  latitude: number;
  longitude: number;
  persistToStorage: boolean;
  forceRefresh?: boolean;
  signal?: AbortSignal;
  nowMs?: number;
  fetchImpl?: typeof fetch;
}): Promise<AmbientWeatherSnapshot> {
  const {
    latitude,
    longitude,
    persistToStorage,
    forceRefresh = false,
    signal,
    nowMs,
    fetchImpl,
  } = params;

  const effectiveNowMs = nowMs ?? Date.now();
  if (!isValidCoordinate(latitude, longitude)) {
    return buildUnavailableSnapshot({
      latitude: Number.isFinite(latitude) ? latitude : 0,
      longitude: Number.isFinite(longitude) ? longitude : 0,
      errorMessage: "Koordinat titik pantau tidak valid.",
      nowMs: effectiveNowMs,
    });
  }

  const key = buildWeatherCoordKey(latitude, longitude);
  if (!forceRefresh) {
    const cached = getCachedWeather(latitude, longitude, effectiveNowMs, persistToStorage);
    if (cached && cached.isFreshTtl) {
      return cached.snapshot;
    }
    const existing = inFlightByKey.get(key);
    if (existing) {
      return existing;
    }
  }

  let requestPromise: Promise<AmbientWeatherSnapshot> | null = null;
  requestPromise = (async (): Promise<AmbientWeatherSnapshot> => {
    try {
      const snap = await fetchAmbientWeatherFromOpenMeteo({
        latitude,
        longitude,
        signal,
        nowMs,
        fetchImpl,
      });
      if (snap.availability !== "UNAVAILABLE") {
        setCachedWeather(snap, persistToStorage);
      }
      return snap;
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Tidak dapat terhubung ke layanan cuaca.";
      return buildUnavailableSnapshot({
        latitude,
        longitude,
        errorMessage: message,
        nowMs,
      });
    } finally {
      if (requestPromise && inFlightByKey.get(key) === requestPromise) {
        inFlightByKey.delete(key);
      }
    }
  })();

  inFlightByKey.set(key, requestPromise);
  return requestPromise;
}
