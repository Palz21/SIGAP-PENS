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
        className="w-full min-h-[360px] lg:min-h-[540px] rounded-[6px] border flex items-center justify-center text-xs"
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

const BOTTOM_TABS: Array<{ id: BottomDeckTab; label: string }> = [
  { id: "analytics", label: "Grafik Time-Series & Edge CV" },
  { id: "simulator", label: "Simulator & Fault Injection" },
  { id: "incidents", label: "Log Insiden & Export Bab 4" },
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

  return (
    <div className="min-h-dvh flex flex-col">
      <CommandHeader />

      <main className="flex-1 w-full max-w-[1680px] mx-auto px-3 sm:px-4 pt-3 pb-24 md:pb-6 flex flex-col gap-3">
        {/* Primary Operational Grid:
            - Desktop (>=1280px): 60% GIS Map + 40% Segment Inspector (ML + 6 Parameters + Actuator)
            - Tablet (768px-1279px): Stacked full-width map + 2-column inspector below
            - Mobile (<768px): Controlled by bottom navigation without unmounting MapLibre */}
        <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.42fr)_minmax(0,1fr)] gap-3 items-start">
          {/* Map Container: kept mounted across mobile tabs using responsive visibility */}
          <div className={mobileTab === "map" ? "block" : "hidden md:block"}>
            <TacticalGisMap />
          </div>

          {/* Right Segment Inspector */}
          <div className="flex flex-col gap-3 min-w-0">
            <div className={mobileTab === "telemetry" || mobileTab === "map" ? "block" : "hidden md:block"}>
              <MlExplainabilityPanel />
            </div>

            <div className={mobileTab === "telemetry" ? "block" : "hidden md:block"}>
              <TelemetryGrid />
            </div>

            <div className={mobileTab === "actuator" ? "block" : "hidden md:block"}>
              <ActuatorMirrorPanel />
            </div>
          </div>
        </div>

        {/* Lower Analytical & Field-Test Deck */}
        <section
          aria-label="Dek Analitik, Simulator, Log dan Kesehatan Node"
          className={mobileTab === "logs" ? "flex flex-col gap-3" : "hidden md:flex flex-col gap-3"}
        >
          <div
            role="tablist"
            aria-label="Pilih panel operasional"
            className="flex flex-wrap gap-1.5 border-b pb-2"
            style={{ borderColor: "var(--border-subtle)" }}
          >
            {BOTTOM_TABS.map((tab) => {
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
                    backgroundColor: active ? "var(--accent-signal-bg)" : "var(--bg-surface)",
                    borderColor: active ? "var(--accent-signal)" : "var(--border-subtle)",
                    color: active ? "var(--accent-signal-ink)" : "var(--text-secondary)",
                  }}
                >
                  <span>{tab.label}</span>
                  {tab.id === "incidents" && incidentCount > 0 ? (
                    <span
                      className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-[3px]"
                      style={{
                        backgroundColor: "var(--bg-elevated)",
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

          <div role="tabpanel">
            {bottomTab === "analytics" ? <TelemetryAnalyticsDeck /> : null}
            {bottomTab === "simulator" ? <FieldTestSimulatorPanel /> : null}
            {bottomTab === "incidents" ? <IncidentLogExportPanel /> : null}
            {bottomTab === "nodes" ? <NodeHealthAndEditorPanel /> : null}
          </div>
        </section>
      </main>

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

      {/* Mobile Field-Officer Bottom Navigation (< 768px, >= 44px tap targets, safe-area padding) */}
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
              { id: "logs", label: "Log & Uji", icon: <LogListIcon size={18} /> },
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
                    setBottomTab(accessMode === "PUBLIC" ? "incidents" : "simulator");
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
    </div>
  );
}
