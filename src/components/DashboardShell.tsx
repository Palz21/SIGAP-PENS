"use client";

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
import { MlExplainabilityPanel } from "@/components/ml/MlExplainabilityPanel";
import { NodeHealthAndEditorPanel } from "@/components/nodes/NodeHealthAndEditorPanel";
import { FieldTestSimulatorPanel } from "@/components/simulator/FieldTestSimulatorPanel";
import { TelemetryGrid } from "@/components/telemetry/TelemetryGrid";
import { useTelemetryRuntime } from "@/hooks/useTelemetryRuntime";
import {
  useTrafficStore,
  type BottomDeckTab,
  type MobileNavTab,
} from "@/store/useTrafficStore";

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
  { id: "analytics", label: "Overview & Analitik" },
  { id: "simulator", label: "Simulator Lapangan" },
  { id: "incidents", label: "Log & Export Bab 4" },
  { id: "nodes", label: "Kesehatan Node & Koordinat" },
];

export function DashboardShell() {
  useTelemetryRuntime();

  const bottomTab = useTrafficStore((s) => s.bottomTab);
  const mobileTab = useTrafficStore((s) => s.mobileTab);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const incidentCount = useTrafficStore((s) => s.incidentLogs.length);
  const activeFaultCount = useTrafficStore(
    (s) => Object.values(s.faults).filter(Boolean).length
  );
  const setBottomTab = useTrafficStore((s) => s.setBottomTab);
  const setMobileTab = useTrafficStore((s) => s.setMobileTab);

  const isOperator = accessMode === "OPERATOR";

  return (
    <div className="min-h-dvh flex flex-col">
      <CommandHeader />

      {/* Top Operational View Switcher (Operator Mode Only; single unique DOM instance per deck-tab-*) */}
      {isOperator ? (
        <div
          className={
            mobileTab === "logs"
              ? "border-b px-3 sm:px-4 py-2"
              : "hidden md:block border-b px-3 sm:px-4 py-2"
          }
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div
            role="tablist"
            aria-label="Pilih panel operasional"
            className="max-w-[1680px] mx-auto flex flex-wrap items-center gap-1.5"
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
                  className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold inline-flex items-center gap-2 transition-colors"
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

          {/* Right Tactical Stack (Operator Mode Only: ML Explainability + Actuator Mirror) */}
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
