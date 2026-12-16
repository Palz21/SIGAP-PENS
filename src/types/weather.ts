export type WeatherSource = "OPEN_METEO" | "LOCAL_SENSOR";
export type WeatherAvailability = "LIVE" | "STALE" | "UNAVAILABLE";

export interface AmbientWeatherSnapshot {
  source: WeatherSource;
  availability: WeatherAvailability;
  temperatureC: number | null;
  apparentTemperatureC: number | null;
  humidityPct: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  visibilityM: number | null;
  weatherCode: number | null;
  conditionLabel: string | null;
  observedAtIso: string | null;
  fetchedAtIso: string;
  latitude: number;
  longitude: number;
  errorMessage: string | null;
}
