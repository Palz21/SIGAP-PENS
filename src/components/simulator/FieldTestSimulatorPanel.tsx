"use client";

import { useEffect, useRef, useState } from "react";
import { LockKeyholeIcon } from "@/components/icons/TacticalIcons";
import { getSupabaseStatus } from "@/lib/supabase/adapter";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { FaultInjectionState, SimulatorPreset } from "@/types/telemetry";

const PRESET_OPTIONS: Array<{
  key: SimulatorPreset;
  title: string;
  desc: string;
  color: string;
}> = [
  {
    key: "LOW",
    title: "Normal Cerah (Low)",
    desc: "Aspal kering, cahaya terang, arus lancar",
    color: "var(--risk-low)",
  },
  {
    key: "MODERATE",
    title: "Gerimis / Padat (Moderate)",
    desc: "Hujan ringan 2-4 mm/jam, antrean meningkat",
    color: "var(--risk-moderate)",
  },
  {
    key: "HIGH",
    title: "Hujan Lebat & Licin (High)",
    desc: "Hujan 15-22 mm/jam, LED Warning Board aktif",
    color: "var(--risk-high)",
  },
  {
    key: "CRITICAL",
    title: "Badai & Kecepatan Kritis (Critical)",
    desc: "Hujan deras, visibilitas minim, Buzzer + LED aktif",
    color: "var(--risk-critical)",
  },
];

const FAULT_CONTROLS: Array<{
  key: keyof FaultInjectionState;
  label: string;
  detail: string;
}> = [
  {
    key: "dht22Drop",
    label: "Drop Sensor DHT22 (T & RH NaN)",
    detail: "Menyuntikkan nilai null pada DHT22 untuk menguji Missing Value Imputation (badge IMPUTED).",
  },
  {
    key: "esp32Offline",
    label: "ESP32 Weather Node Offline",
    detail: "Menghentikan heartbeat ESP32 > 30 detik hingga status node berubah menjadi OFFLINE.",
  },
  {
    key: "edgeCvPaused",
    label: "Pause Stream Edge CV (0 FPS)",
    detail: "Menghentikan bacaan YOLO/DeepSORT dan menandai kepadatan/kecepatan sebagai IMPUTED.",
  },
  {
    key: "latencySpike",
    label: "Simulasi Latency Spike (+860 ms)",
    detail: "Menambah latensi end-to-end untuk menguji ambang respons komunikasi di Bab 4.",
  },
  {
    key: "wsDisconnected",
    label: "Simulasi Putus WebSocket",
    detail: "Memutus aliran sementara, menampilkan banner reconnect backoff, tanpa menghapus log.",
  },
];

export function FieldTestSimulatorPanel() {
  const mode = useTrafficStore((s) => s.mode);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const simPreset = useTrafficStore((s) => s.simPreset);
  const simAutoLadder = useTrafficStore((s) => s.simAutoLadder);
  const faults = useTrafficStore((s) => s.faults);
  const wsUrl = useTrafficStore((s) => s.wsUrl);
  const apiUrl = useTrafficStore((s) => s.apiUrl);
  const setMode = useTrafficStore((s) => s.setMode);
  const setSimPreset = useTrafficStore((s) => s.setSimPreset);
  const setSimAutoLadder = useTrafficStore((s) => s.setSimAutoLadder);
  const toggleFault = useTrafficStore((s) => s.toggleFault);
  const resetAllFaults = useTrafficStore((s) => s.resetAllFaults);
  const setBackendEndpoints = useTrafficStore((s) => s.setBackendEndpoints);
  const openOperatorPinModal = useTrafficStore((s) => s.openOperatorPinModal);

  const isOperator = accessMode === "OPERATOR";

  const [wsDraft, setWsDraft] = useState(wsUrl);
  const [apiDraft, setApiDraft] = useState(apiUrl);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [endpointError, setEndpointError] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const supabaseStatus = getSupabaseStatus();
  const activeFaultCount = Object.values(faults).filter(Boolean).length;

  const handleSaveEndpoints = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!isOperator) return;
    const cleanWs = wsDraft.trim();
    const cleanApi = apiDraft.trim();
    if (!/^wss?:\/\/\S+$/i.test(cleanWs)) {
      setEndpointError("URL WebSocket harus diawali ws:// atau wss://");
      setSavedNotice(null);
      return;
    }
    if (cleanApi && !/^https?:\/\/\S+$/i.test(cleanApi)) {
      setEndpointError("URL REST API harus diawali http:// atau https://");
      setSavedNotice(null);
      return;
    }
    setEndpointError(null);
    setBackendEndpoints(cleanWs, cleanApi);
    setSavedNotice("Endpoint Fusion Server diperbarui.");
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setSavedNotice(null), 3000);
  };

  return (
    <div className="flex flex-col gap-3">
      {!isOperator ? (
        <div
          data-testid="simulator-public-lock"
          className="rounded-[6px] border p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--risk-moderate-border)",
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <LockKeyholeIcon size={16} style={{ color: "var(--risk-moderate-ink)" }} />
            <span style={{ color: "var(--text-secondary)" }}>
              <strong style={{ color: "var(--text-primary)" }}>
                Kontrol Simulator & Endpoint Terkunci:
              </strong>{" "}
              Mode Publik (Read-Only) aktif. Anda dapat melihat status skenario berjalan ({simPreset}), namun injeksi gangguan dan perubahan server dikunci khusus Operator.
            </span>
          </div>
          <button
            type="button"
            onClick={openOperatorPinModal}
            data-testid="simulator-unlock-operator-btn"
            className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold shrink-0"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            Buka Mode Operator (PIN)
          </button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-3">
      {/* Left: Scenario Presets & Fault Injection */}
      <section
        aria-label="Simulator Skenario dan Fault Injection"
        className="rounded-[6px] border p-3.5 flex flex-col gap-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">
              Panel Uji Lapangan & Fault Injection ({selectedNodeId})
            </h3>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
              {mode === "SIMULATOR"
                ? "Skenario diterapkan langsung pada node terpilih setiap 1 Hz."
                : "Beralih ke mode SIMULASI untuk menguji skenario tanpa perangkat keras."}
            </p>
          </div>
          {mode !== "SIMULATOR" ? (
            <button
              type="button"
              disabled={!isOperator}
              onClick={() => setMode("SIMULATOR")}
              className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-signal-bg)",
                borderColor: "var(--accent-signal)",
                color: "var(--accent-signal-ink)",
              }}
            >
              Aktifkan Mode Simulasi
            </button>
          ) : null}
        </div>

        {/* 4 Risk Escalation Presets */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {PRESET_OPTIONS.map((opt) => {
            const active = mode === "SIMULATOR" && simPreset === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                disabled={!isOperator}
                aria-pressed={active}
                data-testid={`preset-btn-${opt.key}`}
                onClick={() => {
                  if (mode !== "SIMULATOR") setMode("SIMULATOR");
                  setSimPreset(opt.key);
                }}
                className="text-left p-2.5 min-h-[56px] rounded-[4px] border flex flex-col gap-1 transition-colors"
                style={{
                  backgroundColor: active ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                  borderColor: active ? opt.color : "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold">{opt.title}</span>
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: opt.color }}
                    aria-hidden="true"
                  />
                </div>
                <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                  {opt.desc}
                </span>
              </button>
            );
          })}
        </div>

        {/* Auto-Escalation Ladder + Reset Faults */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!isOperator}
            role="switch"
            aria-checked={simAutoLadder}
            onClick={() => {
              if (mode !== "SIMULATOR") setMode("SIMULATOR");
              setSimAutoLadder(!simAutoLadder);
            }}
            className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
            style={{
              backgroundColor: simAutoLadder ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
              borderColor: simAutoLadder ? "var(--accent-signal)" : "var(--border-strong)",
              color: simAutoLadder ? "var(--accent-signal-ink)" : "var(--text-primary)",
            }}
          >
            {simAutoLadder
              ? "Hentikan Eskalasi Otomatis (5d/level)"
              : "Jalankan Tangga Eskalasi Low -> Critical"}
          </button>

          {activeFaultCount > 0 ? (
            <button
              type="button"
              disabled={!isOperator}
              onClick={resetAllFaults}
              data-testid="reset-all-faults-btn"
              className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--risk-low-bg)",
                borderColor: "var(--risk-low-border)",
                color: "var(--risk-low-ink)",
              }}
            >
              Pulihkan Semua Gangguan ({activeFaultCount})
            </button>
          ) : null}
        </div>

        {/* 5 Fault Injection Switches */}
        <div className="flex flex-col gap-1.5 pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
            Fault Injection Uji Ketahanan Sistem
          </span>
          <div className="grid grid-cols-1 gap-2">
            {FAULT_CONTROLS.map((fault) => {
              const checked = faults[fault.key];
              return (
                <button
                  key={fault.key}
                  type="button"
                  disabled={!isOperator}
                  role="switch"
                  aria-checked={checked}
                  data-testid={`fault-switch-${fault.key}`}
                  onClick={() => toggleFault(fault.key)}
                  className="text-left px-3 py-2 min-h-[48px] rounded-[4px] border flex items-center justify-between gap-3"
                  style={{
                    backgroundColor: checked ? "var(--imputed-bg)" : "var(--bg-elevated)",
                    borderColor: checked ? "var(--imputed-border)" : "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold m-0">{fault.label}</p>
                    <p className="text-[11px] mt-0.5 m-0" style={{ color: "var(--text-secondary)" }}>
                      {fault.detail}
                    </p>
                  </div>
                  <span
                    className="font-mono-num text-[11px] font-bold px-2 py-1 rounded-[3px] border shrink-0"
                    style={{
                      backgroundColor: checked ? "var(--risk-high)" : "var(--bg-surface)",
                      borderColor: checked ? "var(--risk-high)" : "var(--border-strong)",
                      color: checked ? "#FFFFFF" : "var(--text-secondary)",
                    }}
                  >
                    {checked ? "AKTIF" : "NONAKTIF"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Right: LIVE Backend Connection & Supabase Plug-and-Play Config */}
      <section
        aria-label="Konfigurasi Backend LIVE dan Supabase"
        className="rounded-[6px] border p-3.5 flex flex-col gap-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div>
          <h3 className="text-sm font-semibold">Integrasi LIVE Fusion Server & Supabase</h3>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
            Siap langsung disambungkan ke Backend FastAPI + Mosquitto MQTT + XGBoost tanpa mengubah struktur dashboard.
          </p>
        </div>

        <form onSubmit={handleSaveEndpoints} className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1">
            <label htmlFor="live-ws-url" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              WebSocket Telemetry Stream URL
            </label>
            <input
              id="live-ws-url"
              type="text"
              disabled={!isOperator}
              value={wsDraft}
              onChange={(e) => setWsDraft(e.target.value)}
              placeholder="ws://localhost:8000/ws/telemetry"
              className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="live-api-url" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
              REST API Base URL (Override & Nodes)
            </label>
            <input
              id="live-api-url"
              type="text"
              disabled={!isOperator}
              value={apiDraft}
              onChange={(e) => setApiDraft(e.target.value)}
              placeholder="http://localhost:8000"
              className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="submit"
              disabled={!isOperator}
              className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Simpan Endpoint
            </button>
            <button
              type="button"
              disabled={!isOperator}
              onClick={() => setMode(mode === "LIVE" ? "SIMULATOR" : "LIVE")}
              className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-signal-bg)",
                borderColor: "var(--accent-signal)",
                color: "var(--accent-signal-ink)",
              }}
            >
              {mode === "LIVE" ? "Kembali ke Mode Simulasi" : "Hubungkan ke Backend LIVE"}
            </button>
          </div>
          {endpointError ? (
            <p className="text-xs m-0" style={{ color: "var(--risk-critical-ink)" }} role="alert">
              {endpointError}
            </p>
          ) : null}
          {savedNotice ? (
            <p className="text-xs m-0" style={{ color: "var(--risk-low-ink)" }} role="status">
              {savedNotice}
            </p>
          ) : null}
        </form>

        {/* Optional Supabase Plug-and-Play Card */}
        <div
          className="rounded-[4px] border p-3 flex flex-col gap-1.5 mt-auto"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold">Adapter Supabase (Plug-and-Play)</span>
            <span
              className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded-[3px] border"
              style={{
                backgroundColor: supabaseStatus.enabled ? "var(--risk-low-bg)" : "var(--bg-surface)",
                borderColor: supabaseStatus.enabled ? "var(--risk-low-border)" : "var(--border-subtle)",
                color: supabaseStatus.enabled ? "var(--risk-low-ink)" : "var(--text-secondary)",
              }}
            >
              {supabaseStatus.enabled ? "AKTIF" : "LOKAL ONLY"}
            </span>
          </div>
          <p className="text-[11px] m-0 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            {supabaseStatus.reason}. Skema tabel PostgreSQL + RLS tersedia di{" "}
            <code className="font-mono-num">docs/supabase_schema.sql</code>.
          </p>
        </div>
      </section>
      </div>
    </div>
  );
}
