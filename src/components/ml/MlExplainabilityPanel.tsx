"use client";

import { RISK_METADATA, RISK_ORDER } from "@/config/blackspots";
import { RiskBadge } from "@/components/ui/RiskBadge";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { RiskLevel } from "@/types/telemetry";

export function MlExplainabilityPanel() {
  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const frame = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);

  const node = nodes.find((n) => n.node_id === selectedNodeId);

  if (!frame || !node) {
    return (
      <section
        aria-label="Inferensi Risiko Machine Learning"
        className="rounded-[6px] border p-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <p className="text-sm font-semibold">Menunggu hasil inferensi model ML...</p>
      </section>
    );
  }

  const ml = frame.ml_prediction;
  const riskMeta = RISK_METADATA[ml.risk_level];

  return (
    <section
      aria-label="Inferensi Risiko Machine Learning"
      className="rounded-[6px] border p-4 flex flex-col gap-3.5"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Segment Title & Primary Risk Verdict */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono-num font-semibold" style={{ color: "var(--accent-signal-ink)" }}>
              {node.node_id}
            </span>
            <span aria-hidden="true" style={{ color: "var(--border-strong)" }}>
              /
            </span>
            <span style={{ color: "var(--text-muted)" }}>{ml.model_name}</span>
          </div>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] mt-1 leading-snug m-0">
            {node.location_name}
          </h2>
          <div
            data-testid="ml-segment-calibration-meta"
            className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 font-mono-num text-[11px]"
            style={{ color: "var(--text-muted)" }}
          >
            <span>Batas {node.speed_limit_kmh} km/jam</span>
            <span aria-hidden="true">·</span>
            <span>ROI Δd {node.roi_distance_m} m</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          <div data-testid="active-risk-badge">
            <RiskBadge level={ml.risk_level} size="lg" />
          </div>
          <span className="font-mono-num text-xs" style={{ color: "var(--text-secondary)" }}>
            Keyakinan <strong style={{ color: "var(--text-primary)" }}>{ml.confidence.toFixed(1)}%</strong>
          </span>
        </div>
      </div>

      {/* 4-Class Probability Distribution (clean hairline rows, zero box-in-box) */}
      <div className="flex flex-col gap-2 pt-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
        <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
          Probabilitas 4 kelas
        </span>
        <div className="grid grid-cols-1 gap-1.5">
          {RISK_ORDER.map((level: RiskLevel) => {
            const prob = ml.probabilities[level];
            const isActive = level === ml.risk_level;
            return (
              <div key={level} className="grid grid-cols-[76px_1fr_48px] items-center gap-2.5 text-xs">
                <span
                  className={isActive ? "font-semibold" : ""}
                  style={{ color: isActive ? "var(--text-primary)" : "var(--text-muted)" }}
                >
                  {level}
                </span>
                <div
                  className="h-2 rounded-[2px] overflow-hidden"
                  style={{ backgroundColor: "var(--bg-elevated)" }}
                  aria-hidden="true"
                >
                  <div
                    className="h-full transition-[width] duration-200"
                    style={{
                      width: `${Math.max(1, Math.min(100, prob))}%`,
                      backgroundColor: RISK_METADATA[level].colorBright,
                      opacity: isActive ? 1 : 0.35,
                    }}
                  />
                </div>
                <span
                  className="font-mono-num text-right text-[11px]"
                  style={{ color: isActive ? "var(--text-primary)" : "var(--text-muted)" }}
                >
                  {prob.toFixed(1)}%
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Explainability: Contributing Factors (clean typographic list, no bordered boxes) */}
      <div className="flex flex-col gap-2 pt-3 border-t" style={{ borderColor: "var(--border-subtle)" }}>
        <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
          Faktor pemicu utama
        </span>
        <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
          {ml.contributing_factors.map((factor, idx) => (
            <li
              key={`${factor.feature}-${idx}`}
              className="flex items-baseline justify-between gap-2 text-xs py-1"
            >
              <div className="flex items-baseline gap-2 min-w-0">
                <span
                  className="font-mono-num text-[11px] font-semibold shrink-0"
                  style={{ color: "var(--accent-signal-ink)" }}
                >
                  {factor.feature}
                </span>
                <span className="leading-snug" style={{ color: "var(--text-primary)" }}>
                  {factor.label}
                </span>
              </div>
              <span className="font-mono-num text-[11px] shrink-0" style={{ color: "var(--text-muted)" }}>
                +{Math.round(factor.impact_score * 100)}%
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Tabel 3.2 Action Protocol (quiet hairline footer) */}
      <div
        className="pt-2.5 border-t text-xs leading-relaxed"
        style={{
          borderColor: "var(--border-subtle)",
          color: "var(--text-secondary)",
        }}
      >
        <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
          Protokol Tabel 3.2:{" "}
        </span>
        <span>{riskMeta.actionProtocol}</span>
      </div>
    </section>
  );
}

/**
 * Slim read-only telemetry pipeline status strip (placed at bottom of right rail).
 * Uses isolated Zustand selectors with zero mutations.
 */
export function PipelineStatusMiniStrip() {
  const frame = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);
  const streamPaused = useTrafficStore((s) => s.streamPaused);

  if (!frame) return null;

  const espStatus = frame.node_health.esp32_status;
  const espLabel =
    espStatus === "OFFLINE"
      ? "OFFLINE"
      : streamPaused
        ? "PAUSED"
        : `1Hz ${espStatus}`;

  const cvFps = frame.node_health.edge_cv_fps;
  const cvOffline = frame.node_health.edge_cv_status === "OFFLINE" || cvFps <= 0;
  const cvLabel = cvOffline ? "0.0 FPS" : `${cvFps.toFixed(1)} FPS`;

  const hasImputed = frame.fusion_meta.imputed_fields.length > 0;
  const mlLabel = hasImputed ? "IMPUTED" : "OK";

  const isManual = frame.actuator.triggered_by === "MANUAL_OVERRIDE";
  const actLabel = isManual ? "MANUAL" : "AUTO";

  return (
    <div
      role="status"
      aria-label="Status pipeline fusi telemetri"
      data-testid="pipeline-status-strip"
      className="rounded-[6px] border px-3 py-2 font-mono-num text-[11px] flex flex-wrap items-center gap-x-1.5 gap-y-1"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-secondary)",
      }}
    >
      <span>
        ESP32{" "}
        <strong
          style={{
            color:
              espStatus === "OFFLINE"
                ? "var(--risk-critical-ink)"
                : espStatus === "DEGRADED" || streamPaused
                  ? "var(--risk-moderate-ink)"
                  : "var(--risk-low-ink)",
          }}
        >
          [{espLabel}]
        </strong>
      </span>
      <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>
        →
      </span>
      <span>
        Edge CV{" "}
        <strong
          style={{
            color: cvOffline ? "var(--risk-critical-ink)" : "var(--text-primary)",
          }}
        >
          [{cvLabel}]
        </strong>
      </span>
      <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>
        →
      </span>
      <span>
        XGBoost{" "}
        <strong
          style={{
            color: hasImputed ? "var(--imputed-ink)" : "var(--risk-low-ink)",
          }}
        >
          [{mlLabel}]
        </strong>
      </span>
      <span aria-hidden="true" style={{ color: "var(--text-muted)" }}>
        →
      </span>
      <span>
        Aktuator{" "}
        <strong
          style={{
            color: isManual ? "var(--risk-high-ink)" : "var(--accent-signal-ink)",
          }}
        >
          [{actLabel}]
        </strong>
      </span>
    </div>
  );
}
