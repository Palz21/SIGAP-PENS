"use client";

import type { ReactNode } from "react";
import {
  CloudOvercastIcon,
  CloudSunIcon,
  FogMistIcon,
  RainGaugeIcon,
  RefreshCwIcon,
  StormBoltIcon,
  SunLuxIcon,
  UnknownStatusIcon,
  WindGustIcon,
} from "@/components/icons/TacticalIcons";
import { useAmbientWeather } from "@/hooks/useAmbientWeather";
import {
  describePrecipitationRate,
  describeWeatherCode,
  type WeatherConditionKind,
} from "@/lib/weather/wmoCodes";
import { useTrafficStore } from "@/store/useTrafficStore";

export interface AmbientWeatherPanelProps {
  variant?: "operator" | "public" | "popover";
  overrideCoords?: { lat: number; lng: number } | null;
}

export function renderWeatherKindIcon(kind: WeatherConditionKind, size = 18): ReactNode {
  switch (kind) {
    case "CLEAR":
      return <SunLuxIcon size={size} />;
    case "CLOUD":
      return <CloudSunIcon size={size} />;
    case "FOG":
      return <FogMistIcon size={size} />;
    case "DRIZZLE":
    case "RAIN":
    case "HEAVY_RAIN":
      return <RainGaugeIcon size={size} />;
    case "STORM":
      return <StormBoltIcon size={size} />;
    default:
      return <UnknownStatusIcon size={size} />;
  }
}

export function formatObservedWib(iso: string | null): string {
  if (!iso) return "N/A";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "N/A";
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatted.replace(".", ":")} WIB`;
}

function formatVisibility(visibilityM: number | null): string {
  if (visibilityM === null) return "N/A";
  if (visibilityM >= 1000) return `${(visibilityM / 1000).toFixed(1)} km`;
  return `${Math.round(visibilityM)} m`;
}

export function AmbientWeatherPanel({
  variant = "operator",
  overrideCoords = null,
}: AmbientWeatherPanelProps) {
  const { snapshot, loading, retry, isUsingUserLocation, targetLabel } = useAmbientWeather({
    overrideCoords,
  });

  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const localFrame = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);
  const selectedNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];

  const isCompact = variant === "public" || variant === "popover";
  const imputedSet = new Set(localFrame?.fusion_meta.imputed_fields ?? []);
  const localTImputed = imputedSet.has("T");
  const localRHImputed = imputedSet.has("RH");
  const localRImputed = imputedSet.has("R");
  const anyLocalWeatherImputed = localTImputed || localRHImputed || localRImputed;

  const wmoDesc =
    snapshot && snapshot.weatherCode !== null
      ? describeWeatherCode(snapshot.weatherCode)
      : { label: "Kondisi tidak dikenal", kind: "UNKNOWN" as WeatherConditionKind };

  const apiRainDesc =
    snapshot && snapshot.precipitationMm !== null
      ? describePrecipitationRate(snapshot.precipitationMm)
      : null;

  const isUnavailable = snapshot !== null && snapshot.availability === "UNAVAILABLE";
  const isStale = snapshot !== null && snapshot.availability === "STALE";

  return (
    <section
      aria-label="Cuaca Sekitar dan Sensor Lokasi"
      data-testid={`ambient-weather-panel-${variant}`}
      className="rounded-[6px] border p-3 flex flex-col gap-2.5 min-w-0"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: isStale
          ? "var(--risk-moderate-border)"
          : "var(--border-subtle)",
      }}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-xs font-bold uppercase tracking-wide m-0">
            Cuaca Sekitar
          </h3>
          <p className="text-[11px] truncate m-0 mt-0.5" style={{ color: "var(--text-secondary)" }}>
            {targetLabel}
            {isUsingUserLocation ? " (Koordinat dibulatkan)" : ""}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isStale ? (
            <span
              data-testid="weather-stale-badge"
              className="px-2 py-0.5 rounded-[3px] border text-[10px] font-bold"
              style={{
                backgroundColor: "var(--risk-moderate-bg)",
                borderColor: "var(--risk-moderate-border)",
                color: "var(--risk-moderate-ink)",
              }}
            >
              Data lama
            </span>
          ) : null}

          {isUnavailable ? (
            <span
              data-testid="weather-unavailable-badge"
              className="px-2 py-0.5 rounded-[3px] border text-[10px] font-bold"
              style={{
                backgroundColor: "var(--risk-critical-bg)",
                borderColor: "var(--risk-critical-border)",
                color: "var(--risk-critical-ink)",
              }}
            >
              Tidak tersedia
            </span>
          ) : null}

          <button
            type="button"
            onClick={retry}
            disabled={loading}
            aria-label="Muat ulang data cuaca sekitar"
            data-testid="weather-retry-btn"
            className="min-h-[44px] min-w-[44px] px-2.5 rounded-[4px] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            <RefreshCwIcon size={14} />
            {isUnavailable ? <span>Coba lagi</span> : null}
          </button>
        </div>
      </div>

      {/* External Ambient Weather Body (Open-Meteo) */}
      {loading && !snapshot ? (
        <div
          data-testid="weather-loading-skeleton"
          className="rounded-[4px] border p-3 flex flex-col gap-2"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            minHeight: "96px",
          }}
        >
          <p className="text-xs m-0" style={{ color: "var(--text-secondary)" }}>
            Memuat kondisi cuaca terkini dari Open-Meteo...
          </p>
          <div className="grid grid-cols-2 gap-2" aria-hidden="true">
            <div className="h-6 rounded-[3px]" style={{ backgroundColor: "var(--border-subtle)" }} />
            <div className="h-6 rounded-[3px]" style={{ backgroundColor: "var(--border-subtle)" }} />
          </div>
        </div>
      ) : !snapshot || isUnavailable ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="weather-unavailable-state"
          className="rounded-[4px] border p-3 flex flex-col gap-2"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="flex items-center gap-2 text-xs font-semibold">
            <CloudOvercastIcon size={16} style={{ color: "var(--text-muted)" }} />
            <span>Cuaca sekitar tidak tersedia</span>
          </div>
          <p className="text-[11px] m-0" style={{ color: "var(--text-secondary)" }}>
            {snapshot?.errorMessage ||
              "Layanan cuaca eksternal belum merespons. Nilai tidak ditampilkan agar tidak menyesatkan."}
          </p>
          <div>
            <button
              type="button"
              onClick={retry}
              className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold inline-flex items-center gap-1.5"
              style={{
                backgroundColor: "var(--accent-signal-bg)",
                borderColor: "var(--accent-signal)",
                color: "var(--accent-signal-ink)",
              }}
            >
              <RefreshCwIcon size={14} />
              <span>Coba lagi</span>
            </button>
          </div>
        </div>
      ) : (
        <div
          className="rounded-[4px] border p-2.5 flex flex-col gap-2"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          {/* Main Condition + Temperature */}
          <div
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-8 h-8 rounded-[4px] border flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--accent-signal-ink)",
                }}
              >
                {renderWeatherKindIcon(wmoDesc.kind, 18)}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold m-0 leading-snug">
                  {snapshot.conditionLabel ?? "Kondisi tidak dikenal"}
                </p>
                <p className="text-[11px] font-mono-num m-0" style={{ color: "var(--text-muted)" }}>
                  Obs: {formatObservedWib(snapshot.observedAtIso)}
                </p>
              </div>
            </div>

            <div className="text-right shrink-0">
              <p className="font-mono-num text-lg font-bold leading-none m-0">
                {snapshot.temperatureC !== null ? `${snapshot.temperatureC.toFixed(1)} °C` : "N/A"}
              </p>
              <p className="font-mono-num text-[11px] m-0 mt-0.5" style={{ color: "var(--text-secondary)" }}>
                Terasa:{" "}
                {snapshot.apparentTemperatureC !== null
                  ? `${snapshot.apparentTemperatureC.toFixed(1)} °C`
                  : "N/A"}
              </p>
            </div>
          </div>

          {/* Secondary Ambient Weather Metrics */}
          <div
            className={
              isCompact
                ? "grid grid-cols-2 gap-1.5 pt-2 border-t text-[11px]"
                : "grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t text-[11px]"
            }
            style={{ borderColor: "var(--border-subtle)" }}
          >
            <div className="flex flex-col gap-0.5">
              <span style={{ color: "var(--text-muted)" }}>Kelembapan</span>
              <span className="font-mono-num font-semibold">
                {snapshot.humidityPct !== null ? `${Math.round(snapshot.humidityPct)}%` : "N/A"}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span style={{ color: "var(--text-muted)" }}>Curah hujan</span>
              <span className="font-mono-num font-semibold">
                {snapshot.precipitationMm !== null
                  ? `${snapshot.precipitationMm.toFixed(1)} mm/jam${apiRainDesc ? ` (${apiRainDesc.label})` : ""}`
                  : "N/A"}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span className="inline-flex items-center gap-1" style={{ color: "var(--text-muted)" }}>
                <WindGustIcon size={12} />
                <span>Angin</span>
              </span>
              <span className="font-mono-num font-semibold">
                {snapshot.windSpeedKmh !== null ? `${snapshot.windSpeedKmh.toFixed(1)} km/jam` : "N/A"}
              </span>
            </div>

            <div className="flex flex-col gap-0.5">
              <span style={{ color: "var(--text-muted)" }}>Jarak pandang</span>
              <span className="font-mono-num font-semibold">
                {formatVisibility(snapshot.visibilityM)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Separated Ground Truth Block: Local IoT Sensor (NEVER mixed with Open-Meteo) */}
      {localFrame && selectedNode ? (
        <div
          data-testid={`local-sensor-weather-strip-${variant}`}
          className="rounded-[4px] border px-2.5 py-2 flex flex-col gap-1.5 text-[11px]"
          style={{
            backgroundColor: anyLocalWeatherImputed ? "var(--imputed-bg)" : "var(--bg-elevated)",
            borderColor: anyLocalWeatherImputed ? "var(--imputed-border)" : "var(--border-subtle)",
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
              Sensor lokasi ({selectedNode.node_id})
            </span>
            {anyLocalWeatherImputed ? (
              <span
                className="px-1.5 py-0.5 rounded-[3px] border font-mono-num text-[10px] font-bold"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--imputed-border)",
                  color: "var(--imputed-ink)",
                }}
              >
                IMPUTED
              </span>
            ) : (
              <span className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                Ground truth titik
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num">
            <span>
              Suhu: <strong>{localFrame.features.T.toFixed(1)} °C</strong>
              {localTImputed ? (
                <span className="ml-1 font-bold" style={{ color: "var(--imputed-ink)" }}>
                  [IMPUTED]
                </span>
              ) : null}
            </span>
            <span>
              RH: <strong>{localFrame.features.RH.toFixed(0)}%</strong>
              {localRHImputed ? (
                <span className="ml-1 font-bold" style={{ color: "var(--imputed-ink)" }}>
                  [IMPUTED]
                </span>
              ) : null}
            </span>
            <span>
              Hujan: <strong>{localFrame.features.R.toFixed(1)} mm/jam</strong> ({localFrame.features.rain_level})
              {localRImputed ? (
                <span className="ml-1 font-bold" style={{ color: "var(--imputed-ink)" }}>
                  [IMPUTED]
                </span>
              ) : null}
            </span>
          </div>

          {anyLocalWeatherImputed ? (
            <p className="m-0 text-[10px]" style={{ color: "var(--imputed-ink)" }}>
              Sebagian nilai sensor sedang memakai imputasi sementara dan bukan bacaan sensor langsung.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* Mandatory Open-Meteo Attribution Footer */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t text-[11px]"
        style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
      >
        <span>
          Sumber:{" "}
          <a
            href="https://open-meteo.com"
            target="_blank"
            rel="noopener noreferrer"
            className="underline font-medium"
            style={{ color: "var(--accent-signal-ink)" }}
          >
            Open-Meteo
          </a>
        </span>
        <span className="font-mono-num text-[10px]">
          Konteks sekitar (terpisah dari vektor ML)
        </span>
      </div>
    </section>
  );
}
