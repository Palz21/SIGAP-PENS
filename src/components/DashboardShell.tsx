"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { ActuatorMirrorPanel } from "@/components/actuator/ActuatorMirrorPanel";
import { TelemetryAnalyticsDeck } from "@/components/charts/TelemetryAnalyticsDeck";
import {
  BuzzerHornIcon,
  LogListIcon,
  MapCorridorIcon,
  NodeHealthIcon,
} from "@/components/icons/TacticalIcons";
import { CommandHeader } from "@/components/layout/CommandHeader";
import { IncidentLogExportPanel } from "@/components/logs/IncidentLogExportPanel";
import {
  MlExplainabilityPanel,
  PipelineStatusMiniStrip,
} from "@/components/ml/MlExplainabilityPanel";
import { NodeHealthAndEditorPanel } from "@/components/nodes/NodeHealthAndEditorPanel";
import { FieldTestSimulatorPanel } from "@/components/simulator/FieldTestSimulatorPanel";
import { TelemetryGrid } from "@/components/telemetry/TelemetryGrid";
import { RISK_METADATA } from "@/config/blackspots";
import { useTelemetryRuntime } from "@/hooks/useTelemetryRuntime";
import {
  useTrafficStore,
  type BottomDeckTab,
  type MobileNavTab,
} from "@/store/useTrafficStore";
import type { RiskLevel } from "@/types/telemetry";

const TacticalGisMap = dynamic(
  () => import("@/components/map/TacticalGisMap").then((m) => m.TacticalGisMap),
  {
    ssr: false,
    loading: () => (
      <div
        className="w-full min-h-[380px] lg:min-h-[540px] rounded-[6px] border flex items-center justify-center text-xs"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
          color: "var(--text-secondary)",
        }}
      >
        Memuat kanvas peta GIS MapLibre GL JS...
      </div>
    ),
  }
);

const COMMAND_TABS: Array<{ id: BottomDeckTab; label: string }> = [
  { id: "analytics", label: "Overview" },
  { id: "simulator", label: "Simulator" },
  { id: "incidents", label: "Log & Bab 4" },
  { id: "nodes", label: "Kesehatan Node" },
];

function formatShortNodeCode(nodeId: string): string {
  const match = /^BS-.*-(\d+)$/i.exec(nodeId.trim());
  if (match?.[1]) return `BS-${match[1]}`;
  return nodeId.slice(0, 6);
}

function formatNowWib(): string {
  const str = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date());
  return `${str.replace(/\./g, ":")} WIB`;
}

export function DashboardShell() {
  useTelemetryRuntime();

  const bottomTab = useTrafficStore((s) => s.bottomTab);
  const mobileTab = useTrafficStore((s) => s.mobileTab);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const latestByNode = useTrafficStore((s) => s.latestByNode);
  const incidentCount = useTrafficStore((s) => s.incidentLogs.length);
  const activeFaultCount = useTrafficStore(
    (s) => Object.values(s.faults).filter(Boolean).length
  );
  const setBottomTab = useTrafficStore((s) => s.setBottomTab);
  const setMobileTab = useTrafficStore((s) => s.setMobileTab);
  const setSelectedNodeId = useTrafficStore((s) => s.setSelectedNodeId);

  const [clockWib, setClockWib] = useState<string>("--:--:-- WIB");

  useEffect(() => {
    setClockWib(formatNowWib());
    const id = window.setInterval(() => {
      setClockWib(formatNowWib());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const isOperator = accessMode === "OPERATOR";

  const globalHazard = useMemo(() => {
    let urgentCount = 0;
    let hasCritical = false;
    let topNode = nodes[0] ?? null;
    let topRank = -1;
    let topConf = -1;

    for (const node of nodes) {
      const frame = latestByNode[node.node_id];
      const risk: RiskLevel = frame?.ml_prediction.risk_level ?? "Low";
      const rank = RISK_METADATA[risk].rank;
      const conf = frame?.ml_prediction.confidence ?? 0;

      if (risk === "High" || risk === "Critical") {
        urgentCount += 1;
        if (risk === "Critical") hasCritical = true;
      }
      if (rank > topRank || (rank === topRank && conf > topConf)) {
        topRank = rank;
        topConf = conf;
        topNode = node;
      }
    }

    return { urgentCount, hasCritical, topNode };
  }, [nodes, latestByNode]);

  const handleQuickFlyTo = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent("sigap:focus-node", { detail: { nodeId } })
      );
    }
  };

  return (
    <div className="min-h-dvh flex flex-col">
      <CommandHeader />

      {/* Row 2 Operational Sub-Bar (Operator Mode Only: Left 4 Tabs + Right Mono Quick Switcher / Hazard / WIB Clock) */}
      {isOperator ? (
        <div
          className={
            mobileTab === "logs"
              ? "border-b px-3 sm:px-4 py-1"
              : "hidden md:block border-b px-3 sm:px-4 py-1"
          }
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="max-w-[1680px] mx-auto flex flex-wrap lg:flex-nowrap items-center justify-between gap-2">
            {/* Left: 4 Navigation Tabs */}
            <div
              role="tablist"
              aria-label="Pilih panel operasional"
              className="flex flex-wrap items-center gap-1.5"
            >
              {COMMAND_TABS.map((tab) => {
                const active = bottomTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`deck-tab-${tab.id}`}
                    onClick={() => setBottomTab(tab.id)}
                    className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: active ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                      borderColor: active ? "var(--accent-signal)" : "var(--border-subtle)",
                      color: active ? "var(--accent-signal-ink)" : "var(--text-secondary)",
                    }}
                  >
                    <span>{tab.label}</span>
                    {tab.id === "incidents" && incidentCount > 0 ? (
                      <span
                        className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-[3px]"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--text-primary)",
                        }}
                      >
                        {incidentCount}
                      </span>
                    ) : null}
                    {tab.id === "simulator" && activeFaultCount > 0 ? (
                      <span
                        className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-[3px]"
                        style={{
                          backgroundColor: "var(--imputed-bg)",
                          color: "var(--imputed-ink)",
                        }}
                      >
                        {activeFaultCount} FAULT
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>

            {/* Right: Mono Operational Strip (BS-01..BS-04 Quick Switcher + Global Hazard Badge + Live WIB Clock) */}
            <div className="hidden md:flex flex-wrap lg:flex-nowrap items-center gap-1.5 font-mono-num text-xs lg:shrink-0 min-w-0">
              <div
                className="inline-flex items-center gap-1"
                role="group"
                aria-label="Akses cepat titik blackspot"
              >
                {nodes.slice(0, 6).map((node) => {
                  const risk: RiskLevel =
                    latestByNode[node.node_id]?.ml_prediction.risk_level ?? "Low";
                  const active = node.node_id === selectedNodeId;
                  return (
                    <button
                      key={node.node_id}
                      type="button"
                      data-testid={`quick-switch-${node.node_id}`}
                      aria-pressed={active}
                      aria-label={`Fokus peta ke ${node.location_name} (${risk})`}
                      onClick={() => handleQuickFlyTo(node.node_id)}
                      className="min-h-[44px] px-2 rounded-[4px] border inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors whitespace-nowrap"
                      style={{
                        backgroundColor: active ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                        borderColor: active ? "var(--accent-signal)" : "var(--border-subtle)",
                        color: active ? "var(--accent-signal-ink)" : "var(--text-secondary)",
                      }}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: RISK_METADATA[risk].colorBright }}
                        aria-hidden="true"
                      />
                      <span>{formatShortNodeCode(node.node_id)}</span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                data-testid="global-hazard-badge"
                onClick={() => {
                  if (globalHazard.topNode) {
                    handleQuickFlyTo(globalHazard.topNode.node_id);
                  }
                }}
                aria-label="Lompat ke titik blackspot dengan risiko tertinggi"
                className="min-h-[44px] px-2.5 rounded-[4px] border inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap transition-colors"
                style={{
                  backgroundColor:
                    globalHazard.urgentCount > 0
                      ? globalHazard.hasCritical
                        ? "var(--risk-critical-bg)"
                        : "var(--risk-high-bg)"
                      : "var(--risk-low-bg)",
                  borderColor:
                    globalHazard.urgentCount > 0
                      ? globalHazard.hasCritical
                        ? "var(--risk-critical-border)"
                        : "var(--risk-high-border)"
                      : "var(--risk-low-border)",
                  color:
                    globalHazard.urgentCount > 0
                      ? globalHazard.hasCritical
                        ? "var(--risk-critical-ink)"
                        : "var(--risk-high-ink)"
                      : "var(--risk-low-ink)",
                }}
              >
                <span>
                  {globalHazard.urgentCount > 0
                    ? `${globalHazard.urgentCount} High/Critical`
                    : `${nodes.length}/${nodes.length} Normal`}
                </span>
              </button>

              <span
                data-testid="header-wib-clock"
                className="hidden xl:inline-flex items-center min-h-[44px] px-2.5 rounded-[4px] border text-[11px] whitespace-nowrap"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                {clockWib}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <main
        className={
          isOperator
            ? "flex-1 w-full max-w-[1680px] mx-auto px-3 sm:px-4 pt-3 pb-24 md:pb-6 flex flex-col gap-3"
            : "flex-1 w-full max-w-[1680px] mx-auto p-2 sm:p-3 flex flex-col"
        }
      >
        {/* Row 1 (Persistent MapLibre Slot: NEVER remounts across OPERATOR <-> PUBLIC or mobile tab switches) */}
        <div
          className={
            isOperator
              ? "grid grid-cols-1 xl:grid-cols-[minmax(0,1.52fr)_minmax(0,1fr)] gap-3 items-stretch"
              : "flex-1 flex flex-col w-full"
          }
        >
          {/* Persistent GIS Map Container */}
          <div
            className={
              isOperator
                ? mobileTab === "map"
                  ? "block h-full"
                  : "hidden md:block h-full"
                : "flex-1 flex flex-col w-full"
            }
          >
            <TacticalGisMap />
          </div>

          {/* Right Tactical Stack (Operator Mode Only: ML Explainability + Actuator Mirror + Pipeline Mini-Strip) */}
          {isOperator ? (
            <div className="flex flex-col gap-3 min-w-0">
              <div
                className={
                  mobileTab === "telemetry" || mobileTab === "map"
                    ? "block"
                    : "hidden md:block"
                }
              >
                <MlExplainabilityPanel />
              </div>

              <div className={mobileTab === "actuator" ? "block" : "hidden md:block"}>
                <ActuatorMirrorPanel />
              </div>

              <div
                className={
                  mobileTab === "map" || mobileTab === "telemetry" || mobileTab === "actuator"
                    ? "block"
                    : "hidden md:block"
                }
              >
                <PipelineStatusMiniStrip />
              </div>
            </div>
          ) : null}
        </div>

        {/* Row 2: 6-Parameter Horizontal Telemetry Strip (Operator Mode Only) */}
        {isOperator ? (
          <div className={mobileTab === "telemetry" ? "block" : "hidden md:block"}>
            <TelemetryGrid />
          </div>
        ) : null}

        {/* Row 3: Operational & Analytical Deck (Operator Mode Only) */}
        {isOperator ? (
          <section
            aria-label="Dek Analitik, Simulator, Log dan Kesehatan Node"
            role="tabpanel"
            className={mobileTab === "logs" ? "flex flex-col gap-3" : "hidden md:flex flex-col gap-3"}
          >
            {bottomTab === "analytics" ? <TelemetryAnalyticsDeck /> : null}
            {bottomTab === "simulator" ? <FieldTestSimulatorPanel /> : null}
            {bottomTab === "incidents" ? <IncidentLogExportPanel /> : null}
            {bottomTab === "nodes" ? <NodeHealthAndEditorPanel /> : null}
          </section>
        ) : null}
      </main>

      {isOperator ? (
        <footer
          className="hidden md:block border-t px-4 py-2.5 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-muted)",
          }}
        >
          <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <span>
              SIGAP-PENS: Proyek Akhir PENS - Sistem Prediksi Risiko Kecelakaan Lalu Lintas Real-Time (IoT, Computer Vision & ML)
            </span>
            <span className="font-mono-num">
              MQTT Topics: traffic/blackspot/weather | vision | alert
            </span>
          </div>
        </footer>
      ) : null}

      {/* Mobile Field-Officer Bottom Navigation (Operator Mode Only, < 768px, >= 44px tap targets) */}
      {isOperator ? (
        <nav
          aria-label="Navigasi lapangan mobile"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 border-t px-2 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                { id: "map", label: "Peta", icon: <MapCorridorIcon size={18} /> },
                { id: "telemetry", label: "Telemetri", icon: <NodeHealthIcon size={18} /> },
                { id: "actuator", label: "Aktuator", icon: <BuzzerHornIcon size={18} /> },
                { id: "logs", label: "Kontrol", icon: <LogListIcon size={18} /> },
              ] as Array<{ id: MobileNavTab; label: string; icon: React.ReactNode }>
            ).map((item) => {
              const active = mobileTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  data-testid={`mobile-nav-${item.id}`}
                  onClick={() => {
                    setMobileTab(item.id);
                    if (item.id === "logs" && bottomTab === "analytics") {
                      setBottomTab("simulator");
                    }
                  }}
                  className="min-h-[48px] rounded-[4px] border flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold"
                  style={{
                    backgroundColor: active ? "var(--accent-signal-bg)" : "transparent",
                    borderColor: active ? "var(--accent-signal)" : "transparent",
                    color: active ? "var(--accent-signal-ink)" : "var(--text-secondary)",
                  }}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
