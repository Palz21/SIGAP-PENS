import { afterEach, describe, expect, it, vi } from "vitest";
import { deriveRainLevel } from "@/lib/fusionEngine";
import {
  buildOpenMeteoUrl,
  clearWeatherCachesForTest,
  evaluateSnapshotAvailability,
  fetchAmbientWeatherDeduped,
  fetchAmbientWeatherFromOpenMeteo,
  getCachedWeather,
  parseOpenMeteoObservedIso,
  roundCoord3,
  setCachedWeather,
  WEATHER_FETCH_TIMEOUT_MS,
  WEATHER_STORAGE_PREFIX,
} from "@/lib/weather/ambientWeatherClient";
import { describePrecipitationRate, describeWeatherCode } from "@/lib/weather/wmoCodes";
import type { AmbientWeatherSnapshot } from "@/types/weather";

function makeJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("WMO Weather Code Mapping & Rain Threshold Consistency", () => {
  it("maps every supported WMO weather_code accurately and returns UNKNOWN for unknown codes", () => {
    const cases: Array<[number, string, string]> = [
      [0, "Cerah", "CLEAR"],
      [1, "Sebagian besar cerah", "CLEAR"],
      [2, "Berawan sebagian", "CLOUD"],
      [3, "Mendung", "CLOUD"],
      [45, "Berkabut", "FOG"],
      [48, "Berkabut", "FOG"],
      [51, "Gerimis", "DRIZZLE"],
      [53, "Gerimis", "DRIZZLE"],
      [55, "Gerimis", "DRIZZLE"],
      [56, "Gerimis", "DRIZZLE"],
      [57, "Gerimis", "DRIZZLE"],
      [61, "Hujan ringan/sedang", "RAIN"],
      [63, "Hujan ringan/sedang", "RAIN"],
      [65, "Hujan lebat", "HEAVY_RAIN"],
      [66, "Hujan beku", "RAIN"],
      [67, "Hujan beku", "RAIN"],
      [80, "Hujan lokal", "RAIN"],
      [81, "Hujan lokal", "RAIN"],
      [82, "Hujan lokal", "HEAVY_RAIN"],
      [95, "Badai petir", "STORM"],
      [96, "Badai petir", "STORM"],
      [99, "Badai petir", "STORM"],
    ];

    for (const [code, label, kind] of cases) {
      expect(describeWeatherCode(code)).toEqual({ label, kind });
    }

    for (const bad of [999, -1, 14, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(describeWeatherCode(bad)).toEqual({
        label: "Kondisi tidak dikenal",
        kind: "UNKNOWN",
      });
    }
  });

  it("matches deriveRainLevel thresholds (0.5 / 5.0 / 20.0 mm/jam) consistently", () => {
    const samples = [0, 0.49, 0.5, 4.99, 5.0, 19.99, 20.0, 45.2];
    for (const rate of samples) {
      const desc = describePrecipitationRate(rate);
      expect(desc).not.toBeNull();
      expect(desc!.level).toBe(deriveRainLevel(rate));
    }

    expect(describePrecipitationRate(null)).toBeNull();
    expect(describePrecipitationRate(-1)).toBeNull();
    expect(describePrecipitationRate(Number.NaN)).toBeNull();
  });
});

describe("Open-Meteo Ambient Weather Client (Anti-Hallucination & Error Handling)", () => {
  afterEach(() => {
    clearWeatherCachesForTest();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("parses valid Open-Meteo response with timezone=Asia/Jakarta into canonical UTC ISO and LIVE availability", async () => {
    // 2026-12-16 18:00 WIB == 2026-12-16T11:00:00.000Z
    const nowMs = Date.parse("2026-12-16T11:10:00.000Z");
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        latitude: -7.2758,
        longitude: 112.7939,
        utc_offset_seconds: 25200,
        timezone: "Asia/Jakarta",
        current: {
          time: "2026-12-16T18:00",
          temperature_2m: 29.4,
          relative_humidity_2m: 78,
          apparent_temperature: 33.1,
          precipitation: 2.4,
          rain: 2.4,
          weather_code: 61,
          wind_speed_10m: 14.2,
          visibility: 8500,
        },
      })
    );

    const snap = await fetchAmbientWeatherFromOpenMeteo({
      latitude: -7.2758,
      longitude: 112.7939,
      nowMs,
      fetchImpl: mockFetch,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const calledUrl = String(mockFetch.mock.calls[0]![0]);
    expect(calledUrl).toBe(buildOpenMeteoUrl(-7.2758, 112.7939));
    expect(calledUrl).toContain("timezone=Asia%2FJakarta");

    expect(snap.source).toBe("OPEN_METEO");
    expect(snap.availability).toBe("LIVE");
    expect(snap.temperatureC).toBe(29.4);
    expect(snap.apparentTemperatureC).toBe(33.1);
    expect(snap.humidityPct).toBe(78);
    expect(snap.precipitationMm).toBe(2.4);
    expect(snap.windSpeedKmh).toBe(14.2);
    expect(snap.visibilityM).toBe(8500);
    expect(snap.weatherCode).toBe(61);
    expect(snap.conditionLabel).toBe("Hujan ringan/sedang");
    expect(snap.observedAtIso).toBe("2026-12-16T11:00:00.000Z");
    expect(snap.errorMessage).toBeNull();
  });

  it("preserves null fields and null conditionLabel for unknown weather_code without inventing defaults", async () => {
    const nowMs = Date.parse("2026-12-16T11:05:00.000Z");
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        utc_offset_seconds: 25200,
        current: {
          time: "2026-12-16T18:00",
          temperature_2m: 30.2,
          relative_humidity_2m: null,
          apparent_temperature: null,
          precipitation: null,
          rain: null,
          weather_code: 777,
          wind_speed_10m: Number.NaN,
          visibility: null,
        },
      })
    );

    const snap = await fetchAmbientWeatherFromOpenMeteo({
      latitude: -7.276,
      longitude: 112.794,
      nowMs,
      fetchImpl: mockFetch,
    });

    expect(snap.availability).toBe("LIVE");
    expect(snap.temperatureC).toBe(30.2);
    expect(snap.apparentTemperatureC).toBeNull();
    expect(snap.humidityPct).toBeNull();
    expect(snap.precipitationMm).toBeNull();
    expect(snap.windSpeedKmh).toBeNull();
    expect(snap.visibilityM).toBeNull();
    expect(snap.weatherCode).toBe(777);
    expect(snap.conditionLabel).toBeNull();
  });

  it("throws descriptive error on HTTP 500 and returns UNAVAILABLE via deduped wrapper", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("Internal Server Error", { status: 500 })
    );

    await expect(
      fetchAmbientWeatherFromOpenMeteo({
        latitude: -7.2758,
        longitude: 112.7939,
        fetchImpl: mockFetch,
      })
    ).rejects.toThrow("HTTP 500");

    const safeSnap = await fetchAmbientWeatherDeduped({
      latitude: -7.2758,
      longitude: 112.7939,
      persistToStorage: false,
      fetchImpl: mockFetch,
    });
    expect(safeSnap.availability).toBe("UNAVAILABLE");
    expect(safeSnap.temperatureC).toBeNull();
    expect(safeSnap.conditionLabel).toBeNull();
    expect(safeSnap.errorMessage).toContain("HTTP 500");
  });

  it("aborts cleanly after 5-second timeout and reports timeout error", async () => {
    vi.useFakeTimers();

    const hangingFetch = vi.fn<typeof fetch>().mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        })
    );

    const promise = fetchAmbientWeatherFromOpenMeteo({
      latitude: -7.2758,
      longitude: 112.7939,
      fetchImpl: hangingFetch,
    });
    const assertion = expect(promise).rejects.toThrow("batas waktu (5 detik)");

    await vi.advanceTimersByTimeAsync(WEATHER_FETCH_TIMEOUT_MS + 50);
    await assertion;
  });

  it("rejects out-of-range or NaN coordinates before making any network call", async () => {
    const mockFetch = vi.fn<typeof fetch>();
    await expect(
      fetchAmbientWeatherFromOpenMeteo({
        latitude: 95,
        longitude: 112.79,
        fetchImpl: mockFetch,
      })
    ).rejects.toThrow("Koordinat lokasi tidak valid");

    await expect(
      fetchAmbientWeatherFromOpenMeteo({
        latitude: -7.27,
        longitude: -181,
        fetchImpl: mockFetch,
      })
    ).rejects.toThrow("Koordinat lokasi tidak valid");

    await expect(
      fetchAmbientWeatherFromOpenMeteo({
        latitude: Number.NaN,
        longitude: 112.79,
        fetchImpl: mockFetch,
      })
    ).rejects.toThrow("Koordinat lokasi tidak valid");

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("parses timestamps with explicit Z/offset or local Jakarta time deterministically", () => {
    expect(parseOpenMeteoObservedIso("2026-12-16T18:15", 25200)).toBe("2026-12-16T11:15:00.000Z");
    expect(parseOpenMeteoObservedIso("2026-12-16T11:15:00Z", 25200)).toBe("2026-12-16T11:15:00.000Z");
    expect(parseOpenMeteoObservedIso("", 25200)).toBeNull();
  });
});

describe("Weather Cache TTL, Deduplication, Privacy & Staleness Lifecycle", () => {
  afterEach(() => {
    clearWeatherCachesForTest();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("evaluates LIVE (<=30m), STALE (>30m..<=2h), and UNAVAILABLE (>2h, clearing readings)", () => {
    const obsIso = "2026-12-16T10:00:00.000Z";
    const base: AmbientWeatherSnapshot = {
      source: "OPEN_METEO",
      availability: "LIVE",
      temperatureC: 31.0,
      apparentTemperatureC: 34.5,
      humidityPct: 70,
      precipitationMm: 0.0,
      windSpeedKmh: 11.2,
      visibilityM: 10000,
      weatherCode: 2,
      conditionLabel: "Berawan sebagian",
      observedAtIso: obsIso,
      fetchedAtIso: "2026-12-16T10:05:00.000Z",
      latitude: -7.276,
      longitude: 112.794,
      errorMessage: null,
    };

    // 20 minutes after observation -> LIVE
    const fresh = evaluateSnapshotAvailability(base, Date.parse("2026-12-16T10:20:00.000Z"));
    expect(fresh.availability).toBe("LIVE");
    expect(fresh.temperatureC).toBe(31.0);

    // 45 minutes after observation -> STALE ("Data lama")
    const stale = evaluateSnapshotAvailability(base, Date.parse("2026-12-16T10:45:00.000Z"));
    expect(stale.availability).toBe("STALE");
    expect(stale.temperatureC).toBe(31.0);

    // 125 minutes (> 2 hours) -> UNAVAILABLE with values cleared
    const expired = evaluateSnapshotAvailability(base, Date.parse("2026-12-16T12:05:00.000Z"));
    expect(expired.availability).toBe("UNAVAILABLE");
    expect(expired.temperatureC).toBeNull();
    expect(expired.conditionLabel).toBeNull();
    expect(expired.errorMessage).toContain("2 jam");
  });

  it("caches fresh node responses for 10 min, deduplicates concurrent calls, and expires >2h cache", async () => {
    const storeMap = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storeMap.set(k, v);
        },
        removeItem: (k: string) => {
          storeMap.delete(k);
        },
      },
    });

    const t0 = Date.parse("2026-12-16T11:05:00.000Z");
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        utc_offset_seconds: 25200,
        current: {
          time: "2026-12-16T18:00",
          temperature_2m: 28.5,
          relative_humidity_2m: 82,
          apparent_temperature: 32.0,
          precipitation: 0.2,
          weather_code: 3,
          wind_speed_10m: 9.4,
          visibility: 9000,
        },
      })
    );

    // Simultaneous calls share 1 in-flight request
    const [a, b] = await Promise.all([
      fetchAmbientWeatherDeduped({
        latitude: -7.2758,
        longitude: 112.7939,
        persistToStorage: true,
        nowMs: t0,
        fetchImpl: mockFetch,
      }),
      fetchAmbientWeatherDeduped({
        latitude: -7.2758,
        longitude: 112.7939,
        persistToStorage: true,
        nowMs: t0,
        fetchImpl: mockFetch,
      }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(a.availability).toBe("LIVE");
    expect(b.temperatureC).toBe(28.5);
    expect(storeMap.has(`${WEATHER_STORAGE_PREFIX}-7.276,112.794`)).toBe(true);

    // 5 minutes later -> still within 10-min TTL cache, zero extra fetch
    const cachedHit = await fetchAmbientWeatherDeduped({
      latitude: -7.2758,
      longitude: 112.7939,
      persistToStorage: true,
      nowMs: t0 + 5 * 60 * 1000,
      fetchImpl: mockFetch,
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(cachedHit.availability).toBe("LIVE");

    // 45 minutes after observation -> getCachedWeather returns STALE, isFreshTtl = false
    const staleCache = getCachedWeather(-7.2758, 112.7939, t0 + 40 * 60 * 1000, true);
    expect(staleCache?.snapshot.availability).toBe("STALE");
    expect(staleCache?.isFreshTtl).toBe(false);

    // >2 hours after observation -> getCachedWeather purges entry and returns null
    const expiredCache = getCachedWeather(-7.2758, 112.7939, t0 + 130 * 60 * 1000, true);
    expect(expiredCache).toBeNull();
    expect(storeMap.has(`${WEATHER_STORAGE_PREFIX}-7.276,112.794`)).toBe(false);
  });

  it("rounds user geolocation coordinates to 3 decimals and never persists them to localStorage", async () => {
    const setItemSpy = vi.fn();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => null,
        setItem: setItemSpy,
        removeItem: vi.fn(),
      },
    });

    const userLat = roundCoord3(-7.2758491);
    const userLng = roundCoord3(112.7939182);
    expect(userLat).toBe(-7.276);
    expect(userLng).toBe(112.794);

    const nowMs = Date.parse("2026-12-16T11:05:00.000Z");
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      makeJsonResponse({
        utc_offset_seconds: 25200,
        current: {
          time: "2026-12-16T18:00",
          temperature_2m: 29.0,
          relative_humidity_2m: 76,
          apparent_temperature: 32.2,
          precipitation: 0,
          weather_code: 1,
          wind_speed_10m: 8.5,
          visibility: 10000,
        },
      })
    );

    const snap = await fetchAmbientWeatherDeduped({
      latitude: userLat,
      longitude: userLng,
      persistToStorage: false,
      nowMs,
      fetchImpl: mockFetch,
    });

    expect(snap.availability).toBe("LIVE");
    expect(String(mockFetch.mock.calls[0]![0])).toContain("latitude=-7.276&longitude=112.794");
    expect(setItemSpy).not.toHaveBeenCalled();

    // Direct setCachedWeather with allowStorage=false also avoids localStorage
    setCachedWeather(snap, false);
    expect(setItemSpy).not.toHaveBeenCalled();
  });
});
