"use client";

import { useMemo, useState } from "react";
import { CameraLensIcon } from "@/components/icons/TacticalIcons";
import { AmbientWeatherPanel } from "@/components/weather/AmbientWeatherPanel";
import { DEFAULT_ROI_DISTANCE_M, DEFAULT_SPEED_LIMIT_KMH } from "@/config/blackspots";
import { DEFAULT_RING_BUFFER_CAPACITY } from "@/lib/ringBuffer";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { FeatureKey, FusedTelemetryFrame } from "@/types/telemetry";

type ChartPairKey = "rain_speed" | "density_speed" | "temp_humidity" | "light_speed";

interface SeriesSpec {
  key: FeatureKey;
  label: string;
  unit: string;
  color: string;
  extract: (f: FusedTelemetryFrame) => number;
}

const CHART_PAIRS: Record<
  ChartPairKey,
  {
    title: string;
    question: string;
    primary: SeriesSpec;
    secondary: SeriesSpec;
  }
> = {
  rain_speed: {
    title: "Hujan (R) vs Kecepatan (St)",
    question: "Apakah curah hujan menurunkan atau berbenturan dengan kecepatan kendaraan?",
    primary: {
      key: "R",
      label: "Curah Hujan (R)",
      unit: "mm/jam",
      color: "#38BDF8",
      extract: (f) => f.features.R,
    },
    secondary: {
      key: "St",
      label: "Kecepatan (St)",
      unit: "km/jam",
      color: "#F97316",
      extract: (f) => f.features.St,
    },
  },
  density_speed: {
    title: "Kepadatan (D) vs Kecepatan (St)",
    question: "Bagaimana hubungan kepadatan YOLO terhadap kecepatan rata-rata DeepSORT?",
    primary: {
      key: "D",
      label: "Kepadatan (D)",
      unit: "kend/seg",
      color: "#A855F7",
      extract: (f) => f.features.D,
    },
    secondary: {
      key: "St",
      label: "Kecepatan (St)",
      unit: "km/jam",
      color: "#F97316",
      extract: (f) => f.features.St,
    },
  },
  temp_humidity: {
    title: "Suhu (T) vs Kelembapan (RH)",
    question: "Bagaimana tren DHT22 terhadap potensi kabut atau penurunan jarak pandang?",
    primary: {
      key: "T",
      label: "Suhu (T)",
      unit: "°C",
      color: "#EF4444",
      extract: (f) => f.features.T,
    },
    secondary: {
      key: "RH",
      label: "Kelembapan (RH)",
      unit: "%",
      color: "#22C55E",
      extract: (f) => f.features.RH,
    },
  },
  light_speed: {
    title: "Cahaya (L) vs Kecepatan (St)",
    question: "Apakah kecepatan tetap tinggi saat intensitas cahaya LDR menurun tajam?",
    primary: {
      key: "L",
      label: "Cahaya (L)",
      unit: "Lux",
      color: "#EAB308",
      extract: (f) => f.features.L,
    },
    secondary: {
      key: "St",
      label: "Kecepatan (St)",
      unit: "km/jam",
      color: "#F97316",
      extract: (f) => f.features.St,
    },
  },
};

function buildPolylinePath(
  values: number[],
  width: number,
  height: number,
  padX: number,
  padY: number,
  minVal: number,
  maxVal: number
): { path: string; points: Array<{ x: number; y: number; value: number }> } {
  if (values.length === 0) return { path: "", points: [] };
  const span = Math.max(0.001, maxVal - minVal);
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const points = values.map((val, idx) => {
    const x =
      values.length === 1
        ? padX + innerW / 2
        : padX + (idx / (values.length - 1)) * innerW;
    const norm = (val - minVal) / span;
    const y = padY + innerH - norm * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), value: val };
  });

  const path = points
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x},${pt.y}`)
    .join(" ");

  return { path, points };
}

function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("id-ID", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function TelemetryAnalyticsDeck() {
  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const history = useTrafficStore((s) => s.historyByNode[s.selectedNodeId]);
  const latest = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);
  const mode = useTrafficStore((s) => s.mode);
  const accessMode = useTrafficStore((s) => s.accessMode);

  const [pairKey, setPairKey] = useState<ChartPairKey>("rain_speed");
  const [inspectIndex, setInspectIndex] = useState<number | null>(null);
  const [failedCameraKey, setFailedCameraKey] = useState<string | null>(null);
  const [cameraRetryNonce, setCameraRetryNonce] = useState<number>(0);

  const node = nodes.find((n) => n.node_id === selectedNodeId);
  const pair = CHART_PAIRS[pairKey];

  const windowFrames = useMemo(() => {
    if (!history || history.length === 0) return [];
    return history.slice(-60);
  }, [history]);

  const chartGeometry = useMemo(() => {
    const W = 640;
    const H = 210;
    const padX = 44;
    const padY = 18;

    const pVals = windowFrames.map((f) => pair.primary.extract(f));
    const sVals = windowFrames.map((f) => pair.secondary.extract(f));

    const rawPMin = pVals.length ? Math.min(...pVals) : 0;
    const rawPMax = pVals.length ? Math.max(...pVals, rawPMin + 1) : 10;
    const rawSMin = sVals.length ? Math.min(...sVals) : 0;
    const rawSMax = sVals.length ? Math.max(...sVals, rawSMin + 1) : 10;

    const pPad = Math.max(0.5, (rawPMax - rawPMin) * 0.12);
    const sPad = Math.max(0.5, (rawSMax - rawSMin) * 0.12);
    const pDomainMin = rawPMin >= 0 ? Math.max(0, rawPMin - pPad) : rawPMin - pPad;
    const pDomainMax = rawPMax + pPad;
    const sDomainMin = rawSMin >= 0 ? Math.max(0, rawSMin - sPad) : rawSMin - sPad;
    const sDomainMax = rawSMax + sPad;

    return {
      W,
      H,
      padX,
      padY,
      pDomainMin,
      pDomainMax,
      sDomainMin,
      sDomainMax,
      primary: buildPolylinePath(pVals, W, H, padX, padY, pDomainMin, pDomainMax),
      secondary: buildPolylinePath(sVals, W, H, padX, padY, sDomainMin, sDomainMax),
    };
  }, [windowFrames, pair]);

  const inspectedFrame =
    inspectIndex !== null && windowFrames[inspectIndex]
      ? windowFrames[inspectIndex]
      : windowFrames[windowFrames.length - 1];

  const breakdown = latest?.features.vehicle_breakdown ?? { motor: 0, mobil: 0, truk_bus: 0 };
  const totalVeh = Math.max(1, breakdown.motor + breakdown.mobil + breakdown.truk_bus);
  const motorPct = Math.round((breakdown.motor / totalVeh) * 100);
  const mobilPct = Math.round((breakdown.mobil / totalVeh) * 100);
  const trukPct = Math.max(0, 100 - motorPct - mobilPct);

  const cameraUrl = node?.camera_stream_url?.trim() || "";
  const roiDistanceM = node?.roi_distance_m ?? DEFAULT_ROI_DISTANCE_M;
  const speedLimitKmh = node?.speed_limit_kmh ?? DEFAULT_SPEED_LIMIT_KMH;
  const activeCameraKey = cameraUrl ? `${selectedNodeId}::${cameraUrl}::${cameraRetryNonce}` : "";
  const imgFailed = Boolean(cameraUrl && failedCameraKey === activeCameraKey);

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 xl:grid-cols-[1.35fr_1fr] gap-3">
      {/* Left: Dual-Axis Rolling Window Time-Series Chart */}
      <section
        aria-label="Grafik Time-Series Fusi Cuaca dan Lalu Lintas"
        className="rounded-[6px] border p-3.5 flex flex-col gap-3 min-w-0"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">{pair.question}</h3>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
              Jendela gulir 60 detik terakhir ({history?.length ?? 0} / {DEFAULT_RING_BUFFER_CAPACITY} sampel ring-buffer)
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pilih pasangan parameter grafik">
            {(Object.keys(CHART_PAIRS) as ChartPairKey[]).map((key) => {
              const active = key === pairKey;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPairKey(key);
                    setInspectIndex(null);
                  }}
                  className="px-2.5 py-1.5 min-h-[44px] rounded-[4px] border text-xs font-medium"
                  style={{
                    backgroundColor: active ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                    borderColor: active ? "var(--accent-signal)" : "var(--border-subtle)",
                    color: active ? "var(--accent-signal-ink)" : "var(--text-secondary)",
                  }}
                >
                  {CHART_PAIRS[key].title}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interactive Readout Bar (works for hover & mobile tap) */}
        {inspectedFrame ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border px-3 py-1.5 text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>
              Sampel: {formatTimeShort(inspectedFrame.timestamp)}
            </span>
            <div className="flex flex-wrap items-center gap-3 font-mono-num">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-[2px]"
                  style={{ backgroundColor: pair.primary.color }}
                  aria-hidden="true"
                />
                <span>
                  {pair.primary.label}:{" "}
                  <strong>
                    {pair.primary.extract(inspectedFrame).toFixed(1)} {pair.primary.unit}
                  </strong>
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-[2px]"
                  style={{ backgroundColor: pair.secondary.color }}
                  aria-hidden="true"
                />
                <span>
                  {pair.secondary.label}:{" "}
                  <strong>
                    {pair.secondary.extract(inspectedFrame).toFixed(1)} {pair.secondary.unit}
                  </strong>
                </span>
              </span>
              {inspectedFrame.fusion_meta.imputed_fields.length > 0 ? (
                <span
                  className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-bold"
                  style={{
                    backgroundColor: "var(--imputed-bg)",
                    color: "var(--imputed-ink)",
                  }}
                >
                  IMPUTED: {inspectedFrame.fusion_meta.imputed_fields.join(",")}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}

        {/* Responsive SVG Plot */}
        <div className="w-full overflow-hidden">
          {windowFrames.length < 2 ? (
            <div
              className="h-[210px] flex items-center justify-center rounded-[4px] border text-xs"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              Mengumpulkan sampel time-series...
            </div>
          ) : (
            <svg
              viewBox={`0 0 ${chartGeometry.W} ${chartGeometry.H}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label={`Grafik ${pair.title}`}
              onMouseLeave={() => setInspectIndex(null)}
            >
              {/* Horizontal reference gridlines */}
              {[0, 0.33, 0.66, 1].map((ratio, idx) => {
                const y =
                  chartGeometry.padY +
                  ratio * (chartGeometry.H - chartGeometry.padY * 2);
                const pSpan = chartGeometry.pDomainMax - chartGeometry.pDomainMin;
                const sSpan = chartGeometry.sDomainMax - chartGeometry.sDomainMin;
                const leftNum = chartGeometry.pDomainMax - ratio * pSpan;
                const rightNum = chartGeometry.sDomainMax - ratio * sSpan;
                const leftVal = leftNum.toFixed(pSpan < 5 ? 1 : 0);
                const rightVal = rightNum.toFixed(sSpan < 5 ? 1 : 0);
                return (
                  <g key={idx}>
                    <line
                      x1={chartGeometry.padX}
                      y1={y}
                      x2={chartGeometry.W - chartGeometry.padX}
                      y2={y}
                      stroke="var(--border-subtle)"
                      strokeDasharray="3 4"
                      strokeWidth="1"
                    />
                    <text
                      x={chartGeometry.padX - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="var(--text-muted)"
                      fontSize="10"
                      className="font-mono-num"
                    >
                      {leftVal}
                    </text>
                    <text
                      x={chartGeometry.W - chartGeometry.padX + 6}
                      y={y + 3}
                      textAnchor="start"
                      fill="var(--text-muted)"
                      fontSize="10"
                      className="font-mono-num"
                    >
                      {rightVal}
                    </text>
                  </g>
                );
              })}

              {/* Primary Series Line */}
              <path
                d={chartGeometry.primary.path}
                fill="none"
                stroke={pair.primary.color}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />

              {/* Secondary Series Line */}
              <path
                d={chartGeometry.secondary.path}
                fill="none"
                stroke={pair.secondary.color}
                strokeWidth="2.2"
                strokeLinejoin="round"
              />

              {/* Imputed sample markers */}
              {windowFrames.map((f, idx) => {
                const primaryImputed = f.fusion_meta.imputed_fields.includes(pair.primary.key);
                const secondaryImputed = f.fusion_meta.imputed_fields.includes(pair.secondary.key);
                if (!primaryImputed && !secondaryImputed) return null;
                const pt = primaryImputed
                  ? chartGeometry.primary.points[idx]
                  : chartGeometry.secondary.points[idx];
                if (!pt) return null;
                return (
                  <circle
                    key={`imp-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r="3.5"
                    fill="#F59E0B"
                    stroke="var(--bg-surface)"
                    strokeWidth="1.2"
                  />
                );
              })}

              {/* Interactive scrub hit bands for hover & tap */}
              {chartGeometry.primary.points.map((pt, idx) => {
                const bandWidth =
                  (chartGeometry.W - chartGeometry.padX * 2) /
                  Math.max(1, windowFrames.length);
                const isInspected = inspectIndex === idx;
                const sPt = chartGeometry.secondary.points[idx];
                return (
                  <g key={`hit-${idx}`}>
                    {isInspected && sPt ? (
                      <>
                        <line
                          x1={pt.x}
                          y1={chartGeometry.padY}
                          x2={pt.x}
                          y2={chartGeometry.H - chartGeometry.padY}
                          stroke="var(--accent-signal)"
                          strokeWidth="1"
                          strokeDasharray="2 2"
                        />
                        <circle cx={pt.x} cy={pt.y} r="4" fill={pair.primary.color} />
                        <circle cx={sPt.x} cy={sPt.y} r="4" fill={pair.secondary.color} />
                      </>
                    ) : null}
                    <rect
                      x={pt.x - bandWidth / 2}
                      y={chartGeometry.padY}
                      width={Math.max(6, bandWidth)}
                      height={chartGeometry.H - chartGeometry.padY * 2}
                      fill="transparent"
                      onMouseEnter={() => setInspectIndex(idx)}
                      onClick={() => setInspectIndex(idx)}
                    />
                  </g>
                );
              })}
            </svg>
          )}
        </div>

        {/* YOLO Vehicle Breakdown integrated below correlation chart */}
        <div
          className="flex flex-col gap-2 pt-2.5 border-t"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold">Komposisi Kelas Kendaraan (YOLO)</span>
            <span className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
              Total: {latest?.features.D ?? 0} kend | Motor {motorPct}% | Mobil {mobilPct}% | Truk/Bus {trukPct}%
            </span>
          </div>

          <div className="h-3 w-full rounded-[3px] overflow-hidden flex" aria-hidden="true">
            <div style={{ width: `${motorPct}%`, backgroundColor: "#38BDF8" }} />
            <div style={{ width: `${mobilPct}%`, backgroundColor: "#22C55E" }} />
            <div style={{ width: `${trukPct}%`, backgroundColor: "#F97316" }} />
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div
              className="rounded-[4px] border p-2"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "#38BDF8" }} aria-hidden="true" />
                <span>Motor</span>
              </div>
              <p className="font-mono-num text-base font-semibold mt-0.5 m-0">
                {breakdown.motor}{" "}
                <span className="text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                  ({motorPct}%)
                </span>
              </p>
            </div>

            <div
              className="rounded-[4px] border p-2"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "#22C55E" }} aria-hidden="true" />
                <span>Mobil</span>
              </div>
              <p className="font-mono-num text-base font-semibold mt-0.5 m-0">
                {breakdown.mobil}{" "}
                <span className="text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                  ({mobilPct}%)
                </span>
              </p>
            </div>

            <div
              className="rounded-[4px] border p-2"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <div className="flex items-center gap-1.5 text-[11px]" style={{ color: "var(--text-secondary)" }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: "#F97316" }} aria-hidden="true" />
                <span>Truk/Bus</span>
              </div>
              <p className="font-mono-num text-base font-semibold mt-0.5 m-0">
                {breakdown.truk_bus}{" "}
                <span className="text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
                  ({trukPct}%)
                </span>
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Right: Edge CV Camera Preview & YOLO Class Breakdown */}
      <section
        aria-label="Edge Computer Vision YOLO dan DeepSORT"
        className="rounded-[6px] border p-3.5 flex flex-col gap-3 min-w-0"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CameraLensIcon size={17} style={{ color: "var(--accent-signal-ink)" }} />
            <h3 className="text-sm font-semibold">Edge CV Camera & YOLO</h3>
          </div>
          <span className="font-mono-num text-xs font-semibold px-2 py-0.5 rounded-[3px] border" style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color:
              (latest?.node_health.edge_cv_fps ?? 0) > 0
                ? "var(--risk-low-ink)"
                : "var(--risk-critical-ink)",
          }}>
            {(latest?.node_health.edge_cv_fps ?? 0).toFixed(1)} FPS
          </span>
        </div>

        {/* Camera Feed Box with intrinsic aspect-video dimensions (R-40) */}
        <div
          className="relative w-full aspect-video rounded-[4px] border overflow-hidden flex flex-col justify-between p-3"
          style={{
            backgroundColor: "#0A0E14",
            borderColor: "var(--border-strong)",
          }}
        >
          {cameraUrl && !imgFailed ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={activeCameraKey}
              src={cameraUrl}
              alt={`Stream kamera Edge CV pada ${node?.location_name ?? selectedNodeId}`}
              width={640}
              height={360}
              data-testid="edge-cv-camera-img"
              onError={() => setFailedCameraKey(activeCameraKey)}
              className="absolute inset-0 w-full h-full object-cover"
            />
          ) : (
            <div className="relative flex flex-col justify-between h-full text-slate-200" data-testid="edge-cv-camera-fallback">
              {/* Proportional Perspective ROI Calibration Reticle (honest calibration geometry, no fake stock photo) */}
              <svg
                viewBox="0 0 640 360"
                className="absolute inset-0 w-full h-full pointer-events-none opacity-45"
                aria-hidden="true"
              >
                <polygon
                  points="210,130 430,130 555,310 85,310"
                  fill="rgba(56, 189, 248, 0.10)"
                  stroke="#38BDF8"
                  strokeWidth="2"
                  strokeDasharray="8 6"
                />
                <line x1="210" y1="130" x2="430" y2="130" stroke="#F97316" strokeWidth="2.5" />
                <line x1="85" y1="310" x2="555" y2="310" stroke="#22C55E" strokeWidth="2.5" />
                <text x="216" y="122" fill="#FDBA74" fontSize="13" fontFamily="monospace">
                  GARIS A (MASUK ROI)
                </text>
                <text x="92" y="302" fill="#86EFAC" fontSize="13" fontFamily="monospace">
                  GARIS B (KELUAR ROI - Δd = {roiDistanceM}m)
                </text>
              </svg>

              <div className="relative z-10 flex items-center justify-between text-[11px] font-mono-num">
                <span className="px-2 py-0.5 rounded-[3px] bg-slate-900/90 border border-slate-700 text-slate-300">
                  {node?.edge_cv_device_id ?? "edge-cv"} | {selectedNodeId}
                </span>
                <span className="text-slate-400">
                  {cameraUrl
                    ? "Stream MJPEG tidak terjangkau"
                    : mode === "SIMULATOR"
                      ? "Pratinjau Mode Simulasi"
                      : "URL Kamera belum diisi"}
                </span>
              </div>

              <div className="relative z-10 my-auto text-center px-2 flex flex-col items-center gap-1.5">
                <p className="text-xs font-semibold text-slate-100 m-0">
                  {(latest?.node_health.edge_cv_fps ?? 0) <= 0
                    ? "Aliran Video Edge CV Terjeda (0 FPS)"
                    : "Pipeline YOLO + DeepSORT Aktif"}
                </p>
                <p className="text-[11px] text-slate-300 font-mono-num m-0">
                  Garis Kalibrasi ROI: Δd = {roiDistanceM} meter | Batas: {speedLimitKmh} km/jam
                </p>
                <p className="text-[11px] text-slate-400 m-0">
                  {accessMode === "OPERATOR"
                    ? "Atur URL MJPEG, batas kecepatan, atau jarak ROI Δd pada tab Kesehatan Node & Koordinat."
                    : "Mode Publik Read-Only: konfigurasi kamera dan ROI Δd dikelola oleh Operator."}
                </p>
                {cameraUrl && imgFailed ? (
                  <button
                    type="button"
                    onClick={() => {
                      setFailedCameraKey(null);
                      setCameraRetryNonce((n) => n + 1);
                    }}
                    className="mt-1 px-3 py-1.5 min-h-[44px] rounded-[4px] border border-slate-600 bg-slate-900 text-[11px] font-semibold text-slate-100"
                  >
                    Muat Ulang Stream
                  </button>
                ) : null}
              </div>

              <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num border-t border-slate-800 pt-2 text-slate-300">
                <span>
                  Deteksi D: {latest?.features.D ?? 0} kend / {roiDistanceM}m
                </span>
                <span>
                  DeepSORT St: {(latest?.features.St ?? 0).toFixed(1)} / {speedLimitKmh} km/jam
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Camera ROI Physical Calibration Reference Strip */}
        <div
          data-testid="edge-cv-roi-calibration"
          className="rounded-[4px] border px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          <span>
            ROI Segmen (Δd): <strong style={{ color: "var(--text-primary)" }}>{roiDistanceM} m</strong>
          </span>
          <span>
            St = (Δd {roiDistanceM}m / Δt) × 3.6
          </span>
          <span>
            Batas: <strong style={{ color: "var(--text-primary)" }}>{speedLimitKmh} km/jam</strong>
          </span>
        </div>
      </section>
      </div>

      {/* Contextual Ambient Weather (Open-Meteo + Separated Local Sensor Ground Truth) */}
      <AmbientWeatherPanel variant="operator" />
    </div>
  );
}
