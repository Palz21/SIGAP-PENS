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
            'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'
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
    .slice(0, 3);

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
      className="rounded-[6px] border p-3.5 flex flex-col gap-2.5"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-[13px] font-semibold m-0" style={{ color: "var(--text-primary)" }}>
            Aktuator lokal
          </h2>
          <span
            className="font-mono-num text-[11px] truncate"
            style={{ color: "var(--text-muted)" }}
            title="Topik downlink MQTT aktuator lapangan"
          >
            traffic/blackspot/alert
          </span>
        </div>
        <span
          className="font-mono-num text-[11px] font-semibold"
          data-testid="actuator-trigger-source"
          style={{
            color:
              actuator.triggered_by === "MANUAL_OVERRIDE"
                ? "var(--risk-critical-ink)"
                : "var(--text-muted)",
          }}
        >
          {actuator.triggered_by}
        </span>
      </div>

      {/* Physical LED Warning Board Mirror */}
      <div className="led-matrix-panel rounded-[6px] px-3 py-2.5 flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider text-slate-400">
          <span>LED VMS ({selectedNodeId})</span>
          <span>{ledActiveStatus ? "PERINGATAN AKTIF" : "STANDBY"}</span>
        </div>
        <div
          className={`font-mono-num text-[13px] sm:text-sm font-bold tracking-wider uppercase leading-snug min-h-[38px] flex items-center ${ledGlowClass}`}
          data-testid="led-board-message"
          aria-live="polite"
        >
          {actuator.led_message}
        </div>
      </div>

      {/* Buzzer Status + Calm Manual Override Action Row (Progressive Disclosure) */}
      <div
        className="rounded-[4px] border px-3 py-2 flex items-center justify-between gap-2"
        title={
          actuator.buzzer_active
            ? "Buzzer aktif simultan bersama LED Warning Board"
            : "Buzzer mati; aktif otomatis hanya pada level Critical"
        }
        style={{
          backgroundColor: actuator.buzzer_active
            ? "var(--risk-critical-bg)"
            : "var(--bg-elevated)",
          borderColor: actuator.buzzer_active
            ? "var(--risk-critical-border)"
            : "var(--border-subtle)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={actuator.buzzer_active ? "buzzer-active-pulse" : ""}
            style={{
              color: actuator.buzzer_active
                ? "var(--risk-critical-ink)"
                : "var(--text-muted)",
            }}
          >
            <BuzzerHornIcon size={17} />
          </span>
          <span className="text-xs font-medium truncate" style={{ color: "var(--text-primary)" }}>
            Buzzer
          </span>
          <span
            className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-[3px] border shrink-0"
            data-testid="buzzer-status-badge"
            style={{
              backgroundColor: actuator.buzzer_active
                ? "var(--risk-critical)"
                : "var(--bg-surface)",
              borderColor: actuator.buzzer_active
                ? "var(--risk-critical)"
                : "var(--border-subtle)",
              color: actuator.buzzer_active ? "#FFFFFF" : "var(--text-muted)",
            }}
          >
            {actuator.buzzer_active ? "BUZZER ON" : "BUZZER OFF"}
          </span>
        </div>

        {isOperator ? (
          <button
            ref={triggerBtnRef}
            type="button"
            onClick={() => setConfirmOpen(true)}
            data-testid="open-override-confirm-btn"
            className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold shrink-0 transition-colors"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            Manual Override
          </button>
        ) : (
          <button
            type="button"
            onClick={openOperatorPinModal}
            data-testid="actuator-unlock-operator-btn"
            title="Mode Publik Read-Only: otorisasi PIN untuk mengendalikan aktuator"
            className="min-h-[44px] px-2.5 rounded-[4px] border text-xs font-medium inline-flex items-center gap-1.5 shrink-0"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            <LockKeyholeIcon size={13} />
            <span>Kunci Operator</span>
          </button>
        )}
      </div>

      {!isOperator ? (
        <span data-testid="actuator-public-lock" className="sr-only">
          Manual Override Dikunci (Mode Publik Read-Only)
        </span>
      ) : null}

      {overrideFeedback && isOperator ? (
        <p className="text-[11px] m-0" style={{ color: "var(--text-secondary)" }} role="status">
          {overrideFeedback}
        </p>
      ) : null}

      {/* Active Manual Override Reset Banner */}
      {manualOverride?.active ? (
        <div
          className="rounded-[4px] border px-3 py-2 flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: "var(--risk-high-bg)",
            borderColor: "var(--risk-high-border)",
          }}
        >
          <div className="text-xs">
            <p className="font-semibold m-0" style={{ color: "var(--risk-high-ink)" }}>
              Override aktif ({formatClock(manualOverride.activated_at)})
            </p>
          </div>
          {isOperator ? (
            <button
              type="button"
              onClick={() => void resetManualOverride(selectedNodeId)}
              data-testid="reset-override-btn"
              className="px-2.5 min-h-[44px] rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Reset AUTO_ML
            </button>
          ) : (
            <span className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
              Khusus Operator
            </span>
          )}
        </div>
      ) : null}

      {secondaryOverrideIds.length > 0 ? (
        <div
          data-testid="secondary-node-override-banner"
          className="rounded-[4px] border px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: "var(--imputed-bg)",
            borderColor: "var(--imputed-border)",
            color: "var(--imputed-ink)",
          }}
        >
          <span>
            Override aktif di{" "}
            <strong className="font-mono-num">{secondaryOverrideIds.join(", ")}</strong>
          </span>
          <button
            type="button"
            onClick={() => setSelectedNodeId(secondaryOverrideIds[0]!)}
            className="min-h-[44px] px-2.5 rounded-[4px] border text-xs font-semibold"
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

      {/* Recent Downlink Command Log */}
      <div className="flex flex-col gap-1 pt-2 border-t" style={{ borderColor: "var(--border-subtle)" }}>
        <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
          Riwayat downlink ({nodeCommands.length})
        </span>
        {nodeCommands.length === 0 ? (
          <p className="text-xs m-0" style={{ color: "var(--text-muted)" }}>
            Belum ada perintah downlink.
          </p>
        ) : (
          <ul className="flex flex-col divide-y m-0 p-0 list-none" style={{ borderColor: "var(--border-subtle)" }}>
            {nodeCommands.map((cmd) => (
              <li
                key={cmd.command_id}
                className="py-1.5 text-[11px] flex flex-col gap-0.5"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>
                    {formatClock(cmd.timestamp)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <RiskBadge level={cmd.risk_level} size="sm" showIndonesian={false} />
                    <span className="font-mono-num" style={{ color: "var(--text-muted)" }}>
                      {cmd.buzzer_active ? "BUZZ:ON" : "BUZZ:OFF"}
                    </span>
                  </div>
                </div>
                <p className="font-mono-num truncate m-0" style={{ color: "var(--text-secondary)" }}>
                  {cmd.led_message}
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Progressive Disclosure Modal: Manual Override Configuration + Step 2 Confirmation */}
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
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-[6px] border p-4 flex flex-col gap-3"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--risk-critical-border)",
            }}
          >
            <div>
              <h3 id="override-confirm-title" className="text-sm font-bold m-0">
                Manual Override Aktuator ({selectedNodeId})
              </h3>
              <p className="text-xs mt-1 m-0" style={{ color: "var(--text-secondary)" }}>
                Mengirim perintah langsung ke <code className="font-mono-num">traffic/blackspot/alert</code> untuk kalibrasi atau darurat lapangan.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="override-risk-select"
                  className="text-[11px] font-medium"
                  style={{ color: "var(--text-secondary)" }}
                >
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
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                >
                  <option value="Critical">Critical (Buzzer + LED)</option>
                  <option value="High">High (LED Warning Board)</option>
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
                    backgroundColor: overrideBuzzer ? "var(--risk-critical-bg)" : "var(--bg-elevated)",
                    borderColor: overrideBuzzer ? "var(--risk-critical-border)" : "var(--border-strong)",
                    color: overrideBuzzer ? "var(--risk-critical-ink)" : "var(--text-primary)",
                  }}
                >
                  <span>{overrideBuzzer ? "Buzzer ON" : "Buzzer OFF"}</span>
                  <span className="font-mono-num text-[11px]">{overrideBuzzer ? "TRUE" : "FALSE"}</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="override-led-input"
                className="text-[11px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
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
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              />
              <div className="flex flex-wrap gap-1.5 mt-0.5">
                {PRESET_LED_MESSAGES.slice(0, 2).map((msg, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setOverrideMessage(msg)}
                    className="text-[11px] px-2.5 py-1.5 min-h-[44px] rounded-[3px] border text-left truncate max-w-full"
                    style={{
                      backgroundColor: "var(--bg-elevated)",
                      borderColor: "var(--border-subtle)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    Preset {i + 1}: {msg.slice(0, 30)}...
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="override-note-input"
                className="text-[11px] font-medium"
                style={{ color: "var(--text-secondary)" }}
              >
                Catatan Uji Lapangan (opsional)
              </label>
              <input
                id="override-note-input"
                type="text"
                value={operatorNote}
                onChange={(e) => setOperatorNote(e.target.value)}
                placeholder="Contoh: Uji jangkauan suara buzzer 30m"
                className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            <pre
              className="rounded-[4px] border p-2.5 text-[11px] font-mono-num overflow-x-auto m-0"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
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
