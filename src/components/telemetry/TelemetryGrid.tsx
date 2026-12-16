"use client";

import type { ReactNode } from "react";
import {
  AlertTriangleIcon,
  CheckShieldIcon,
  HumidityDropIcon,
  RainGaugeIcon,
  SpeedGaugeIcon,
  SunLuxIcon,
  ThermometerIcon,
  TrafficDensityIcon,
} from "@/components/icons/TacticalIcons";
import { DEFAULT_ROI_DISTANCE_M, DEFAULT_SPEED_LIMIT_KMH } from "@/config/blackspots";
import { evaluateSpeedCompliance } from "@/lib/fusionEngine";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { FeatureKey, FusedTelemetryFrame } from "@/types/telemetry";

interface ParameterCardContext {
  speedLimitKmh: number;
  roiDistanceM: number;
}

interface ParameterCardSpec {
  key: FeatureKey;
  symbol: string;
  label: string;
  unit: string;
  sensor: string;
  icon: ReactNode;
  formatValue: (frame: FusedTelemetryFrame) => string;
  subText: (frame: FusedTelemetryFrame, ctx: ParameterCardContext) => string;
  numericValue: (frame: FusedTelemetryFrame) => number;
}

const PARAMETER_SPECS: ParameterCardSpec[] = [
  {
    key: "T",
    symbol: "T",
    label: "Suhu Udara",
    unit: "°C",
    sensor: "ESP32 DHT22",
    icon: <ThermometerIcon size={16} />,
    formatValue: (f) => f.features.T.toFixed(1),
    subText: (f) => (f.features.T > 35 ? "Permukaan panas" : "Rentang normal"),
    numericValue: (f) => f.features.T,
  },
  {
    key: "RH",
    symbol: "RH",
    label: "Kelembapan",
    unit: "%",
    sensor: "ESP32 DHT22",
    icon: <HumidityDropIcon size={16} />,
    formatValue: (f) => f.features.RH.toFixed(1),
    subText: (f) => (f.features.RH >= 88 ? "Potensi kabut tipis" : "Visibilitas udara baik"),
    numericValue: (f) => f.features.RH,
  },
  {
    key: "L",
    symbol: "L",
    label: "Intensitas Cahaya",
    unit: "Lux",
    sensor: "ESP32 LDR",
    icon: <SunLuxIcon size={16} />,
    formatValue: (f) => f.features.L.toLocaleString("id-ID"),
    subText: (f) => `ADC ${f.features.L_adc} / 4095`,
    numericValue: (f) => f.features.L,
  },
  {
    key: "R",
    symbol: "R",
    label: "Curah Hujan",
    unit: "mm/jam",
    sensor: "ESP32 Raindrops",
    icon: <RainGaugeIcon size={16} />,
    formatValue: (f) => f.features.R.toFixed(1),
    subText: (f) => `Level: ${f.features.rain_level}`,
    numericValue: (f) => f.features.R,
  },
  {
    key: "D",
    symbol: "D",
    label: "Kepadatan",
    unit: "kend/seg",
    sensor: "Edge CV YOLO",
    icon: <TrafficDensityIcon size={16} />,
    formatValue: (f) => String(f.features.D),
    subText: (f) =>
      `M:${f.features.vehicle_breakdown.motor} C:${f.features.vehicle_breakdown.mobil} T:${f.features.vehicle_breakdown.truk_bus}`,
    numericValue: (f) => f.features.D,
  },
  {
    key: "St",
    symbol: "St",
    label: "Kecepatan Rata-Rata",
    unit: "km/jam",
    sensor: "DeepSORT",
    icon: <SpeedGaugeIcon size={16} />,
    formatValue: (f) => f.features.St.toFixed(1),
    subText: (_f, ctx) => `St = (Δd ${ctx.roiDistanceM}m / Δt) × 3.6`,
    numericValue: (f) => f.features.St,
  },
];

function computeTrendLabel(current: number, baseline: number | undefined, key: FeatureKey): string {
  if (baseline === undefined) return "Stabil";
  const diff = current - baseline;
  const threshold = key === "L" ? 80 : key === "D" ? 1 : 0.3;
  if (Math.abs(diff) < threshold) return "Stabil";
  const formatted = key === "L" || key === "D" ? Math.round(diff) : Number(diff.toFixed(1));
  return diff > 0 ? `+${formatted}` : `${formatted}`;
}

const SPARKLINE_COLOR: Record<FeatureKey, string> = {
  T: "#EF4444",
  RH: "#22C55E",
  L: "#EAB308",
  R: "#38BDF8",
  D: "#A855F7",
  St: "#F97316",
};

function buildMiniSparkline(values: number[], width = 120, height = 22): string {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.01, max - min);
  const pad = 2;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  return values
    .map((v, i) => {
      const x = pad + (i / (values.length - 1)) * innerW;
      const y = pad + innerH - ((v - min) / span) * innerH;
      return `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function TelemetryGrid() {
  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const frame = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);
  const history = useTrafficStore((s) => s.historyByNode[s.selectedNodeId]);

  const activeNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];
  const speedLimitKmh = activeNode?.speed_limit_kmh ?? DEFAULT_SPEED_LIMIT_KMH;
  const roiDistanceM = activeNode?.roi_distance_m ?? DEFAULT_ROI_DISTANCE_M;
  const cardCtx: ParameterCardContext = { speedLimitKmh, roiDistanceM };

  if (!frame) {
    return (
      <section
        aria-label="6 Parameter Fusi Telemetri"
        className="rounded-[6px] border p-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <p className="text-sm font-semibold">Menunggu paket fusi telemetri...</p>
        <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
          Aktifkan Simulator Lapangan atau sambungkan WebSocket Fusion Server untuk menampilkan vektor X = [T, RH, L, R, D, St].
        </p>
      </section>
    );
  }

  const baselineFrame =
    history && history.length >= 10
      ? history[history.length - 10]
      : history?.[0];

  const imputedSet = new Set(frame.fusion_meta.imputed_fields);

  return (
    <section
      aria-label="6 Parameter Fusi Telemetri"
      className="rounded-[6px] border p-3"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
            Vektor Fusi X = [T, RH, L, R, D, St]
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
          <span>ROI Δd: {roiDistanceM}m</span>
          <span aria-hidden="true">|</span>
          <span>Δt: {frame.fusion_meta.delta_t_sec.toFixed(2)}s</span>
          <span aria-hidden="true">|</span>
          <span>Latensi: {frame.fusion_meta.e2e_latency_ms} ms</span>
        </div>
      </div>

      {frame.fusion_meta.imputed_fields.length > 0 ? (
        <div
          role="status"
          className="mb-2.5 rounded-[4px] border px-2.5 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--imputed-bg)",
            borderColor: "var(--imputed-border)",
            color: "var(--imputed-ink)",
          }}
          data-testid="imputation-alert-banner"
        >
          <span className="font-semibold">
            IMPUTED ({frame.fusion_meta.imputation_method}): {frame.fusion_meta.imputed_fields.join(", ")}
          </span>
          <span className="text-[11px]">
            Sensor gagal kirim data; sistem menahan bacaan valid terakhir (TTL 30d).
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5">
        {PARAMETER_SPECS.map((spec) => {
          const isImputed = imputedSet.has(spec.key);
          const trend = computeTrendLabel(
            spec.numericValue(frame),
            baselineFrame ? spec.numericValue(baselineFrame) : undefined,
            spec.key
          );
          const recentSeries = (history ?? []).slice(-24).map((h) => spec.numericValue(h));
          const sparkPath = buildMiniSparkline(recentSeries);
          const speedCompliance =
            spec.key === "St"
              ? evaluateSpeedCompliance(frame.features.St, speedLimitKmh)
              : null;
          const isOverSpeed = Boolean(speedCompliance?.isOverLimit);
          const overSpeedSevere = speedCompliance?.severity === "SEVERE";
          const speedRatioPct =
            spec.key === "St"
              ? Math.max(4, Math.min(100, (frame.features.St / Math.max(1, speedLimitKmh * 1.4)) * 100))
              : 0;
          const limitMarkerPct = Math.round((1 / 1.4) * 100);

          const cardBorderColor = isImputed
            ? "var(--imputed-border)"
            : isOverSpeed
              ? overSpeedSevere
                ? "var(--risk-critical-border)"
                : "var(--risk-high-border)"
              : "var(--border-subtle)";

          return (
            <div
              key={spec.key}
              data-testid={`telemetry-card-${spec.key}`}
              className="rounded-[4px] border p-2.5 flex flex-col justify-between gap-1.5 min-w-0"
              style={{
                backgroundColor: isImputed ? "var(--imputed-bg)" : "var(--bg-elevated)",
                borderColor: cardBorderColor,
              }}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className="inline-flex items-center gap-1.5 text-xs font-medium truncate"
                  style={{ color: "var(--text-secondary)" }}
                >
                  <span style={{ color: "var(--accent-signal-ink)" }}>{spec.icon}</span>
                  <span className="truncate">{spec.label}</span>
                </span>
                {isImputed ? (
                  <span
                    className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-bold tracking-wide border shrink-0"
                    style={{
                      color: "var(--imputed-ink)",
                      borderColor: "var(--imputed-border)",
                      backgroundColor: "var(--bg-surface)",
                    }}
                    data-testid={`imputed-badge-${spec.key}`}
                  >
                    IMPUTED
                  </span>
                ) : (
                  <span
                    className="font-mono-num text-[10px] font-semibold px-1.5 py-0.5 rounded-[3px]"
                    style={{
                      color: "var(--text-muted)",
                      backgroundColor: "var(--bg-surface)",
                    }}
                  >
                    {spec.symbol}
                  </span>
                )}
              </div>

              <div className="flex items-baseline justify-between gap-1">
                <div className="flex items-baseline gap-1 min-w-0">
                  <span className="font-mono-num text-xl font-semibold leading-none tracking-tight">
                    {spec.formatValue(frame)}
                  </span>
                  <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {spec.unit}
                  </span>
                </div>
                <span
                  className="font-mono-num text-[11px] shrink-0"
                  style={{ color: "var(--text-secondary)" }}
                  title="Perubahan terhadap 10 sampel sebelumnya"
                >
                  {trend}
                </span>
              </div>

              {/* Real 24-sample mini sparkline (or speed-limit ratio bar on St) */}
              {spec.key === "St" ? (
                <div className="flex flex-col gap-1" aria-hidden="true">
                  <div
                    className="relative h-2 w-full rounded-[2px] overflow-hidden"
                    style={{ backgroundColor: "var(--bg-surface)" }}
                  >
                    <div
                      className="h-full transition-[width] duration-200"
                      style={{
                        width: `${speedRatioPct}%`,
                        backgroundColor: isOverSpeed
                          ? overSpeedSevere
                            ? "var(--risk-critical)"
                            : "var(--risk-high)"
                          : "var(--risk-low)",
                      }}
                    />
                    <div
                      className="absolute top-0 bottom-0 w-[1.5px]"
                      style={{
                        left: `${limitMarkerPct}%`,
                        backgroundColor: "var(--text-primary)",
                        opacity: 0.7,
                      }}
                    />
                  </div>
                </div>
              ) : sparkPath ? (
                <svg
                  viewBox="0 0 120 22"
                  className="w-full h-[22px] block overflow-visible"
                  aria-hidden="true"
                >
                  <path
                    d={sparkPath}
                    fill="none"
                    stroke={isImputed ? "var(--imputed-ink)" : SPARKLINE_COLOR[spec.key]}
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                </svg>
              ) : null}

              {spec.key === "D" ? (
                <div
                  data-testid="density-roi-badge"
                  className="rounded-[3px] border px-1.5 py-1 text-[10px] font-mono-num flex flex-wrap items-center justify-between gap-1"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <span>ROI Δd: {roiDistanceM} m</span>
                  <span className="shrink-0" style={{ color: "var(--accent-signal-ink)" }}>
                    /{roiDistanceM}m
                  </span>
                </div>
              ) : null}

              {speedCompliance ? (
                <div
                  data-testid="speed-limit-status"
                  className="rounded-[3px] border px-1.5 py-1 text-[10px] font-semibold flex items-center gap-1 min-w-0"
                  style={{
                    backgroundColor: speedCompliance.isOverLimit
                      ? overSpeedSevere
                        ? "var(--risk-critical-bg)"
                        : "var(--risk-high-bg)"
                      : "var(--risk-low-bg)",
                    borderColor: speedCompliance.isOverLimit
                      ? overSpeedSevere
                        ? "var(--risk-critical-border)"
                        : "var(--risk-high-border)"
                      : "var(--risk-low-border)",
                    color: speedCompliance.isOverLimit
                      ? overSpeedSevere
                        ? "var(--risk-critical-ink)"
                        : "var(--risk-high-ink)"
                      : "var(--risk-low-ink)",
                  }}
                >
                  {speedCompliance.isOverLimit ? (
                    <AlertTriangleIcon size={12} className="shrink-0" />
                  ) : (
                    <CheckShieldIcon size={12} className="shrink-0" />
                  )}
                  <span
                    className="font-mono-num leading-tight break-words min-w-0"
                    data-testid={
                      speedCompliance.isOverLimit ? "overspeed-warning-badge" : "safe-speed-badge"
                    }
                  >
                    {speedCompliance.detailText}
                  </span>
                </div>
              ) : null}

              <div
                className="flex flex-wrap items-center justify-between gap-x-1.5 gap-y-0.5 pt-1 border-t text-[11px]"
                style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
              >
                <span
                  className="font-mono-num text-[10px] leading-tight break-words min-w-0"
                  data-testid={spec.key === "St" ? "speed-roi-formula" : undefined}
                >
                  {spec.subText(frame, cardCtx)}
                </span>
                <span className="shrink-0 text-[10px]">{spec.sensor}</span>
              </div>
            </div>
          );
        })}
      </div>

      <p className="sr-only">Node aktif: {selectedNodeId}</p>
    </section>
  );
}
