"use client";

import { useEffect, useRef, useState } from "react";
import { BuzzerHornIcon, LockKeyholeIcon } from "@/components/icons/TacticalIcons";
import { RiskBadge } from "@/components/ui/RiskBadge";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { RiskLevel } from "@/types/telemetry";

const PRESET_LED_MESSAGES = [
  "WASPADA JALAN LICIN & PADAT - KURANGI KECEPATAN",
  "BAHAYA KRITIS BLACKSPOT - PELANKAN KENDARAAN SEGERA",
  "UJI KALIBRASI LAPANGAN - AKTIVASI BUZZER & LED",
  "PENGALIHAN ARUS SEMENTARA - IKUTI ARAHAN PETUGAS",
];

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString("id-ID", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ActuatorMirrorPanel() {
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const frame = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);
  const manualOverrides = useTrafficStore((s) => s.manualOverrides);
  const manualOverride = manualOverrides[selectedNodeId];
  const actuatorCommands = useTrafficStore((s) => s.actuatorCommands);
  const overrideFeedback = useTrafficStore((s) => s.overrideFeedback);
  const setSelectedNodeId = useTrafficStore((s) => s.setSelectedNodeId);
  const activateManualOverride = useTrafficStore((s) => s.activateManualOverride);
  const resetManualOverride = useTrafficStore((s) => s.resetManualOverride);
  const openOperatorPinModal = useTrafficStore((s) => s.openOperatorPinModal);

  const isOperator = accessMode === "OPERATOR";
  const secondaryOverrideIds = Object.entries(manualOverrides)
    .filter(([id, ov]) => ov.active && id !== selectedNodeId)
    .map(([id]) => id);

  const [overrideRisk, setOverrideRisk] = useState<RiskLevel>("Critical");
  const [overrideBuzzer, setOverrideBuzzer] = useState<boolean>(true);
  const [overrideMessage, setOverrideMessage] = useState<string>(PRESET_LED_MESSAGES[2]!);
  const [operatorNote, setOperatorNote] = useState<string>("");
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOperator && confirmOpen) {
      setConfirmOpen(false);
    }
  }, [isOperator, confirmOpen]);

  useEffect(() => {
    if (!confirmOpen || !isOperator) return;
    confirmBtnRef.current?.focus();
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setConfirmOpen(false);
        triggerBtnRef.current?.focus();
        return;
      }
      if (ev.key === "Tab" && confirmDialogRef.current) {
        const focusables = Array.from(
          confirmDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not(:disabled), [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmOpen, isOperator]);

  if (!frame) {
    return (
      <section
        aria-label="Cermin Aktuator Lokal"
        className="rounded-[6px] border p-4"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <p className="text-sm font-semibold">Menunggu status aktuator...</p>
      </section>
    );
  }

  const actuator = frame.actuator;
  const ledGlowClass =
    actuator.risk_level === "Critical"
      ? "led-glow-critical"
      : actuator.risk_level === "High"
        ? "led-glow-high"
        : actuator.risk_level === "Moderate"
          ? "led-glow-moderate"
          : "led-glow-low";

  const ledActiveStatus =
    actuator.triggered_by === "MANUAL_OVERRIDE" ||
    actuator.risk_level === "High" ||
    actuator.risk_level === "Critical";

  const nodeCommands = actuatorCommands
    .filter((c) => c.node_id === selectedNodeId)
    .slice(0, 4);

  const handleConfirmOverride = async () => {
    setSubmitting(true);
    try {
      await activateManualOverride({
        nodeId: selectedNodeId,
        riskLevel: overrideRisk,
        buzzerActive: overrideBuzzer,
        ledMessage: overrideMessage,
        operatorNote,
      });
      setConfirmOpen(false);
      setOperatorNote("");
      triggerBtnRef.current?.focus();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Cermin Aktuator Lokal dan Manual Override"
      className="rounded-[6px] border p-3.5 flex flex-col gap-3"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
            Aktuator Lokal (traffic/blackspot/alert)
          </h2>
        </div>
        <span
          className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded-[3px] border"
          data-testid="actuator-trigger-source"
          style={{
            backgroundColor:
              actuator.triggered_by === "MANUAL_OVERRIDE"
                ? "var(--risk-critical-bg)"
                : "var(--bg-elevated)",
            borderColor:
              actuator.triggered_by === "MANUAL_OVERRIDE"
                ? "var(--risk-critical-border)"
                : "var(--border-subtle)",
            color:
              actuator.triggered_by === "MANUAL_OVERRIDE"
                ? "var(--risk-critical-ink)"
                : "var(--text-secondary)",
          }}
        >
          {actuator.triggered_by}
        </span>
      </div>

      {/* Physical LED Warning Board Mirror */}
      <div className="led-matrix-panel rounded-[6px] p-3 flex flex-col gap-2">
        <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
          <span>LED Warning Board ({selectedNodeId})</span>
          <span>{ledActiveStatus ? "DISPLAY PERINGATAN AKTIF" : "MODE STANDBY"}</span>
        </div>
        <div
          className={`font-mono-num text-sm sm:text-base font-bold tracking-wider uppercase leading-snug min-h-[44px] flex items-center ${ledGlowClass}`}
          data-testid="led-board-message"
          aria-live="polite"
        >
          {actuator.led_message}
        </div>
      </div>

      {/* Buzzer Hardware Status Row */}
      <div
        className="rounded-[4px] border px-3 py-2.5 flex items-center justify-between gap-3"
        style={{
          backgroundColor: actuator.buzzer_active
            ? "var(--risk-critical-bg)"
            : "var(--bg-elevated)",
          borderColor: actuator.buzzer_active
            ? "var(--risk-critical-border)"
            : "var(--border-subtle)",
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={actuator.buzzer_active ? "buzzer-active-pulse" : ""}
            style={{
              color: actuator.buzzer_active
                ? "var(--risk-critical-ink)"
                : "var(--text-muted)",
            }}
          >
            <BuzzerHornIcon size={20} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold">Buzzer Peringatan Lapangan</p>
            <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              {actuator.buzzer_active
                ? "Aktif simultan bersama LED Warning Board"
                : "Mati (hanya aktif otomatis pada level Critical)"}
            </p>
          </div>
        </div>
        <span
          className="font-mono-num text-xs font-bold px-2.5 py-1 rounded-[4px] border shrink-0"
          data-testid="buzzer-status-badge"
          style={{
            backgroundColor: actuator.buzzer_active
              ? "var(--risk-critical)"
              : "var(--bg-surface)",
            borderColor: actuator.buzzer_active
              ? "var(--risk-critical)"
              : "var(--border-strong)",
            color: actuator.buzzer_active ? "#FFFFFF" : "var(--text-secondary)",
          }}
        >
          {actuator.buzzer_active ? "BUZZER ON" : "BUZZER OFF"}
        </span>
      </div>

      {/* Active Manual Override Reset Banner */}
      {manualOverride?.active ? (
        <div
          className="rounded-[4px] border p-2.5 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--risk-high-bg)",
            borderColor: "var(--risk-high-border)",
          }}
        >
          <div className="text-xs">
            <p className="font-semibold" style={{ color: "var(--risk-high-ink)" }}>
              Manual Override sedang menahan kendali aktuator
            </p>
            <p className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              Diaktifkan pukul {formatClock(manualOverride.activated_at)}
            </p>
          </div>
          {isOperator ? (
            <button
              type="button"
              onClick={() => void resetManualOverride(selectedNodeId)}
              data-testid="reset-override-btn"
              className="px-3 py-2 min-h-[44px] rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Reset ke Otomatis (AUTO_ML)
            </button>
          ) : (
            <span className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
              Reset dikunci (khusus Operator)
            </span>
          )}
        </div>
      ) : null}

      {secondaryOverrideIds.length > 0 ? (
        <div
          data-testid="secondary-node-override-banner"
          className="rounded-[4px] border px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: "var(--imputed-bg)",
            borderColor: "var(--imputed-border)",
            color: "var(--imputed-ink)",
          }}
        >
          <span>
            Manual Override aktif pada titik lain:{" "}
            <strong className="font-mono-num">{secondaryOverrideIds.join(", ")}</strong>
          </span>
          <button
            type="button"
            onClick={() => setSelectedNodeId(secondaryOverrideIds[0]!)}
            className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            Buka {secondaryOverrideIds[0]}
          </button>
        </div>
      ) : null}

      {/* Manual Override / Field Calibration Form (Operator Mode) vs Locked Card (Public Read-Only Mode) */}
      {isOperator ? (
        <div
          className="rounded-[4px] border p-3 flex flex-col gap-2.5"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold">Manual Override / Uji Kalibrasi Lapangan</h3>
            <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Konfirmasi 2 langkah
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="override-risk-select" className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
                Level Peringatan Uji
              </label>
              <select
                id="override-risk-select"
                value={overrideRisk}
                onChange={(e) => {
                  const next = e.target.value as RiskLevel;
                  setOverrideRisk(next);
                  setOverrideBuzzer(next === "Critical");
                }}
                className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              >
                <option value="High">High (LED Warning Board saja)</option>
                <option value="Critical">Critical (Buzzer + LED Simultan)</option>
                <option value="Moderate">Moderate (Peringatan Dini)</option>
                <option value="Low">Low (Status Normal)</option>
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
                Aktivasi Buzzer Fisik
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={overrideBuzzer}
                onClick={() => setOverrideBuzzer((v) => !v)}
                className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold flex items-center justify-between"
                style={{
                  backgroundColor: overrideBuzzer ? "var(--risk-critical-bg)" : "var(--bg-surface)",
                  borderColor: overrideBuzzer ? "var(--risk-critical-border)" : "var(--border-strong)",
                  color: overrideBuzzer ? "var(--risk-critical-ink)" : "var(--text-primary)",
                }}
              >
                <span>{overrideBuzzer ? "Buzzer Aktif (ON)" : "Buzzer Mati (OFF)"}</span>
                <span className="font-mono-num text-[11px]">{overrideBuzzer ? "TRUE" : "FALSE"}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="override-led-input" className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
              Pesan LED Warning Board
            </label>
            <input
              id="override-led-input"
              type="text"
              value={overrideMessage}
              onChange={(e) => setOverrideMessage(e.target.value)}
              maxLength={96}
              placeholder="Ketik pesan papan LED lapangan..."
              className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
            <div className="flex flex-wrap gap-1.5 mt-1">
              {PRESET_LED_MESSAGES.slice(0, 2).map((msg, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setOverrideMessage(msg)}
                  className="text-[11px] px-2.5 py-1.5 min-h-[44px] rounded-[3px] border text-left truncate max-w-full"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  Preset {i + 1}: {msg.slice(0, 32)}...
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="override-note-input" className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
              Catatan Uji Lapangan (opsional)
            </label>
            <input
              id="override-note-input"
              type="text"
              value={operatorNote}
              onChange={(e) => setOperatorNote(e.target.value)}
              placeholder="Contoh: Uji jangkauan suara buzzer 30 meter"
              className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <button
            ref={triggerBtnRef}
            type="button"
            onClick={() => setConfirmOpen(true)}
            data-testid="open-override-confirm-btn"
            className="min-h-[44px] px-4 rounded-[4px] border text-xs font-semibold"
            style={{
              backgroundColor: "var(--risk-high)",
              borderColor: "var(--risk-high)",
              color: "#FFFFFF",
            }}
          >
            Siapkan Perintah Manual Override
          </button>

          {overrideFeedback ? (
            <p className="text-[11px]" style={{ color: "var(--text-secondary)" }} role="status">
              {overrideFeedback}
            </p>
          ) : null}
        </div>
      ) : (
        <div
          data-testid="actuator-public-lock"
          className="rounded-[4px] border p-3 flex flex-col gap-2"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
          }}
        >
          <div className="flex items-center gap-2">
            <LockKeyholeIcon size={16} style={{ color: "var(--risk-moderate-ink)" }} />
            <h3 className="text-xs font-semibold m-0">
              Manual Override Dikunci (Mode Publik Read-Only)
            </h3>
          </div>
          <p className="text-xs m-0 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
            Pengguna publik tetap dapat memantau pesan aktual LED Warning Board dan status Buzzer secara real-time, namun pengiriman sinyal paksa ke topik MQTT <code className="font-mono-num">traffic/blackspot/alert</code> dibatasi khusus Operator berwenang.
          </p>
          <div>
            <button
              type="button"
              onClick={openOperatorPinModal}
              data-testid="actuator-unlock-operator-btn"
              className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Otorisasi Mode Operator (PIN)
            </button>
          </div>
        </div>
      )}

      {/* Recent Downlink Command Log */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--text-secondary)" }}>
          Riwayat Perintah Downlink ({nodeCommands.length})
        </span>
        {nodeCommands.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Belum ada perintah downlink tercatat pada node ini.
          </p>
        ) : (
          <ul className="flex flex-col gap-1.5 m-0 p-0 list-none">
            {nodeCommands.map((cmd) => (
              <li
                key={cmd.command_id}
                className="rounded-[4px] border px-2.5 py-1.5 text-[11px] flex flex-col gap-1"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>
                    {formatClock(cmd.timestamp)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <RiskBadge level={cmd.risk_level} size="sm" showIndonesian={false} />
                    <span className="font-mono-num font-semibold" style={{ color: "var(--text-secondary)" }}>
                      {cmd.triggered_by}
                    </span>
                    <span className="font-mono-num">
                      {cmd.buzzer_active ? "BUZZER:ON" : "BUZZER:OFF"}
                    </span>
                  </div>
                </div>
                <p className="font-mono-num truncate m-0" style={{ color: "var(--text-primary)" }}>
                  {cmd.led_message}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Step 2 Confirmation Modal (Escape to close, explicit hardware warning) */}
      {confirmOpen && isOperator ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: "rgba(5, 8, 12, 0.78)" }}
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setConfirmOpen(false);
              triggerBtnRef.current?.focus();
            }
          }}
        >
          <div
            ref={confirmDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="override-confirm-title"
            className="w-full max-w-lg rounded-[6px] border p-4 flex flex-col gap-3"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--risk-critical-border)",
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 id="override-confirm-title" className="text-sm font-bold">
                  Konfirmasi Langkah 2: Kirim Manual Override ke Aktuator
                </h3>
                <p className="text-xs mt-1" style={{ color: "var(--text-secondary)" }}>
                  Perintah ini akan dikirim ke topik MQTT <code className="font-mono-num">traffic/blackspot/alert</code> untuk node{" "}
                  <strong className="font-mono-num">{selectedNodeId}</strong> dan langsung menggerakkan LED/Buzzer lapangan.
                </p>
              </div>
            </div>

            <pre
              className="rounded-[4px] border p-2.5 text-[11px] font-mono-num overflow-x-auto m-0"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {JSON.stringify(
                {
                  node_id: selectedNodeId,
                  risk_level: overrideRisk,
                  buzzer_active: overrideBuzzer,
                  led_message: overrideMessage,
                  triggered_by: "MANUAL_OVERRIDE",
                },
                null,
                2
              )}
            </pre>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setConfirmOpen(false);
                  triggerBtnRef.current?.focus();
                }}
                className="min-h-[44px] px-4 rounded-[4px] border text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              >
                Batal (Esc)
              </button>
              <button
                ref={confirmBtnRef}
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmOverride()}
                data-testid="confirm-override-submit-btn"
                className="min-h-[44px] px-4 rounded-[4px] border text-xs font-bold"
                style={{
                  backgroundColor: "var(--risk-critical)",
                  borderColor: "var(--risk-critical)",
                  color: "#FFFFFF",
                }}
              >
                {submitting ? "Mengirim..." : "Konfirmasi Kirim ke Aktuator"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
