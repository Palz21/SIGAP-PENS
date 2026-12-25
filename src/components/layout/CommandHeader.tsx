"use client";

import { useEffect, useRef, useState } from "react";
import {
  CheckShieldIcon,
  DaySunIcon,
  LockKeyholeIcon,
  NightMoonIcon,
  OperatorKeyIcon,
  PauseStreamIcon,
  PlayStreamIcon,
  RadarSignalIcon,
} from "@/components/icons/TacticalIcons";
import { WeatherStatusPill } from "@/components/weather/WeatherStatusPill";
import { DEFAULT_OPERATOR_PIN, useTrafficStore } from "@/store/useTrafficStore";

function OperatorPinDialog({
  onClose,
  onUnlock,
  fallbackFocusRef,
}: {
  onClose: () => void;
  onUnlock: (pin: string) => boolean;
  fallbackFocusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const [pin, setPin] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const restoreFocusOnCancel = () => {
    const opener = openerRef.current;
    onClose();
    window.setTimeout(() => {
      if (opener && opener.isConnected) {
        opener.focus();
      } else {
        fallbackFocusRef.current?.focus();
      }
    }, 0);
  };

  useEffect(() => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      openerRef.current = document.activeElement;
    }
    inputRef.current?.focus();
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        const opener = openerRef.current;
        onClose();
        window.setTimeout(() => {
          if (opener && opener.isConnected) {
            opener.focus();
          } else {
            fallbackFocusRef.current?.focus();
          }
        }, 0);
        return;
      }
      if (ev.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'input:not(:disabled), button:not(:disabled), [tabindex]:not([tabindex="-1"])'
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
  }, [onClose, fallbackFocusRef]);

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    const ok = onUnlock(pin);
    if (!ok) {
      setErrorMsg(
        `PIN Operator tidak sesuai. Gunakan PIN ${DEFAULT_OPERATOR_PIN} untuk sesi demo atau sidang.`
      );
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(5, 8, 12, 0.8)" }}
      role="presentation"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) {
          restoreFocusOnCancel();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="operator-pin-dialog-title"
        data-testid="operator-pin-modal"
        className="w-full max-w-md rounded-[6px] border p-4 flex flex-col gap-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--accent-signal)",
        }}
      >
        <div className="flex items-start gap-2.5">
          <div
            className="w-9 h-9 rounded-[4px] border flex items-center justify-center shrink-0"
            style={{
              backgroundColor: "var(--accent-signal-bg)",
              borderColor: "var(--accent-signal)",
              color: "var(--accent-signal-ink)",
            }}
          >
            <OperatorKeyIcon size={18} />
          </div>
          <div className="min-w-0">
            <h2 id="operator-pin-dialog-title" className="text-sm font-bold m-0">
              Otorisasi Mode Operator SIGAP-PENS
            </h2>
            <p className="text-xs mt-1 m-0" style={{ color: "var(--text-secondary)" }}>
              Masukkan PIN untuk mengaktifkan kembali Manual Override (Buzzer dan LED), Simulator & Fault Injection, serta Editor Koordinat Node.
            </p>
          </div>
        </div>

        <div
          data-testid="operator-pin-hint"
          className="rounded-[4px] border px-3 py-2 text-xs font-mono-num"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          Petunjuk Demo / Sidang PENS: PIN default ={" "}
          <strong style={{ color: "var(--accent-signal-ink)" }}>{DEFAULT_OPERATOR_PIN}</strong>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="operator-pin-input"
              className="text-xs font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              PIN Operator
            </label>
            <input
              ref={inputRef}
              id="operator-pin-input"
              data-testid="operator-pin-input"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              maxLength={12}
              value={pin}
              onChange={(ev) => {
                setPin(ev.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              placeholder="Ketik PIN Operator (contoh: 2026)"
              className="min-h-[44px] px-3 rounded-[4px] border font-mono-num text-sm tracking-widest"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: errorMsg ? "var(--risk-critical-border)" : "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          {errorMsg ? (
            <p
              role="alert"
              data-testid="operator-pin-error"
              className="text-xs m-0 px-2.5 py-2 rounded-[4px] border"
              style={{
                backgroundColor: "var(--risk-critical-bg)",
                borderColor: "var(--risk-critical-border)",
                color: "var(--risk-critical-ink)",
              }}
            >
              {errorMsg}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={restoreFocusOnCancel}
              data-testid="cancel-pin-btn"
              className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              Batal (Esc)
            </button>
            <button
              type="submit"
              data-testid="submit-pin-btn"
              className="min-h-[44px] px-4 rounded-[4px] border text-xs font-bold"
              style={{
                backgroundColor: "var(--accent-signal-bg)",
                borderColor: "var(--accent-signal)",
                color: "var(--accent-signal-ink)",
              }}
            >
              Verifikasi & Buka Kunci
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function CommandHeader() {
  const mode = useTrafficStore((s) => s.mode);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const pinModalOpen = useTrafficStore((s) => s.pinModalOpen);
  const transportState = useTrafficStore((s) => s.transportState);
  const reconnectAttempt = useTrafficStore((s) => s.reconnectAttempt);
  const nextRetryMs = useTrafficStore((s) => s.nextRetryMs);
  const transportError = useTrafficStore((s) => s.transportError);
  const streamPaused = useTrafficStore((s) => s.streamPaused);
  const theme = useTrafficStore((s) => s.theme);
  const selectedFrame = useTrafficStore((s) => s.latestByNode[s.selectedNodeId]);
  const wsDisconnectedFault = useTrafficStore((s) => s.faults.wsDisconnected);

  const setMode = useTrafficStore((s) => s.setMode);
  const switchToPublicMode = useTrafficStore((s) => s.switchToPublicMode);
  const openOperatorPinModal = useTrafficStore((s) => s.openOperatorPinModal);
  const closeOperatorPinModal = useTrafficStore((s) => s.closeOperatorPinModal);
  const unlockOperatorMode = useTrafficStore((s) => s.unlockOperatorMode);
  const setStreamPaused = useTrafficStore((s) => s.setStreamPaused);
  const toggleTheme = useTrafficStore((s) => s.toggleTheme);
  const toggleFault = useTrafficStore((s) => s.toggleFault);

  const operatorSwitchBtnRef = useRef<HTMLButtonElement | null>(null);

  const isOperator = accessMode === "OPERATOR";
  const isDisconnected = transportState === "RECONNECTING" || transportState === "OFFLINE";

  const statusColor =
    transportState === "CONNECTED"
      ? "var(--risk-low)"
      : transportState === "SIMULATOR"
        ? "var(--accent-signal)"
        : transportState === "CONNECTING"
          ? "var(--risk-moderate)"
          : "var(--risk-critical)";

  const handleRequestOperatorUnlock = () => {
    if (isOperator) return;
    openOperatorPinModal();
  };

  const handleUnlockPin = (pin: string): boolean => {
    const ok = unlockOperatorMode(pin);
    if (ok) {
      window.setTimeout(() => operatorSwitchBtnRef.current?.focus(), 0);
    }
    return ok;
  };

  return (
    <>
      <header
        className="sticky top-0 z-30 border-b px-3 sm:px-4 py-1.5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="max-w-[1680px] mx-auto flex flex-wrap lg:flex-nowrap items-center justify-between gap-2">
          {/* Identity & Title (Editorial, no invented icon box) */}
          <div className="flex items-center gap-2.5 min-w-0">
            <RadarSignalIcon
              size={20}
              className="shrink-0"
              style={{ color: "var(--accent-signal)" }}
            />
            <div className="min-w-0 flex items-baseline gap-2.5">
              <h1 className="text-[15px] font-semibold tracking-[-0.015em] leading-tight truncate m-0">
                {isOperator ? "SIGAP-PENS Command Center" : "SIGAP-PENS: Info Risiko Jalan"}
              </h1>
              <span
                className="hidden 2xl:inline text-xs truncate"
                style={{ color: "var(--text-muted)" }}
              >
                {isOperator
                  ? "Surabaya Corridor Risk Telemetry"
                  : "Koridor Rawan Surabaya"}
              </span>
            </div>
          </div>

          {/* Operational Controls (Single-row on lg:+, wraps cleanly on < lg:) */}
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 w-full lg:w-auto lg:shrink-0 min-w-0">
            {/* Access Role Switch: Mode Operator <-> Mode Publik */}
            <div
              className="inline-flex rounded-[4px] border p-0.5 gap-0.5"
              role="group"
              aria-label="Mode hak akses tampilan"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
              }}
            >
              <button
                ref={operatorSwitchBtnRef}
                type="button"
                aria-pressed={isOperator}
                data-testid="access-mode-operator-btn"
                onClick={handleRequestOperatorUnlock}
                className="min-h-[44px] px-2.5 rounded-[3px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: isOperator ? "var(--bg-surface)" : "transparent",
                  borderColor: isOperator ? "var(--border-strong)" : "transparent",
                  color: isOperator ? "var(--text-primary)" : "var(--text-muted)",
                  fontWeight: isOperator ? 600 : 500,
                }}
              >
                <CheckShieldIcon size={14} />
                <span className="xl:hidden">{isOperator ? "Operator" : "Login"}</span>
                <span className="hidden xl:inline">{isOperator ? "Mode Operator" : "Login Operator"}</span>
              </button>
              <button
                type="button"
                aria-pressed={!isOperator}
                data-testid="access-mode-public-btn"
                onClick={switchToPublicMode}
                className="min-h-[44px] px-2.5 rounded-[3px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                style={{
                  backgroundColor: !isOperator ? "var(--bg-surface)" : "transparent",
                  borderColor: !isOperator ? "var(--border-strong)" : "transparent",
                  color: !isOperator ? "var(--text-primary)" : "var(--text-muted)",
                  fontWeight: !isOperator ? 600 : 500,
                }}
              >
                <LockKeyholeIcon size={14} />
                <span className="xl:hidden">Publik</span>
                <span className="hidden xl:inline">Mode Publik</span>
              </button>
            </div>

            {isOperator ? (
              <>
                {/* Unified Transport Mode + Live Status Dot & Latency Toggle */}
                <div
                  className="inline-flex rounded-[4px] border p-0.5 gap-0.5"
                  role="group"
                  aria-label="Mode sumber data dan status koneksi"
                  data-testid="transport-status-pill"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <button
                    type="button"
                    aria-pressed={mode === "SIMULATOR"}
                    data-testid="mode-btn-simulator"
                    onClick={() => setMode("SIMULATOR")}
                    className="min-h-[44px] px-2.5 rounded-[3px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: mode === "SIMULATOR" ? "var(--bg-surface)" : "transparent",
                      borderColor: mode === "SIMULATOR" ? "var(--border-strong)" : "transparent",
                      color: mode === "SIMULATOR" ? "var(--text-primary)" : "var(--text-muted)",
                      fontWeight: mode === "SIMULATOR" ? 600 : 500,
                    }}
                  >
                    {mode === "SIMULATOR" ? (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: statusColor }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>SIMULASI</span>
                    {mode === "SIMULATOR" ? (
                      <>
                        <span className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {selectedFrame ? `${selectedFrame.fusion_meta.e2e_latency_ms}ms` : "0ms"}
                        </span>
                        <span className="sr-only">{transportState}</span>
                      </>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    aria-pressed={mode === "LIVE"}
                    data-testid="mode-btn-live"
                    onClick={() => setMode("LIVE")}
                    className="min-h-[44px] px-2.5 rounded-[3px] border text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: mode === "LIVE" ? "var(--bg-surface)" : "transparent",
                      borderColor:
                        mode === "LIVE"
                          ? isDisconnected
                            ? "var(--risk-critical-border)"
                            : "var(--border-strong)"
                          : "transparent",
                      color:
                        mode === "LIVE"
                          ? isDisconnected
                            ? "var(--risk-critical-ink)"
                            : "var(--text-primary)"
                          : "var(--text-muted)",
                      fontWeight: mode === "LIVE" ? 600 : 500,
                    }}
                  >
                    {mode === "LIVE" ? (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: statusColor }}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span>LIVE WS</span>
                    {mode === "LIVE" ? (
                      <>
                        <span className="font-mono-num text-[11px]" style={{ color: isDisconnected ? "var(--risk-critical-ink)" : "var(--text-muted)" }}>
                          {transportState === "CONNECTED"
                            ? `${selectedFrame ? selectedFrame.fusion_meta.e2e_latency_ms : 0}ms`
                            : transportState}
                        </span>
                        <span className="sr-only">{transportState}</span>
                      </>
                    ) : null}
                  </button>
                </div>

                {/* Stream Pause / Resume Control (R-39 motion/live pause control) */}
                <button
                  type="button"
                  onClick={() => setStreamPaused(!streamPaused)}
                  aria-label={streamPaused ? "Lanjutkan aliran telemetri 1 Hz" : "Jeda aliran telemetri 1 Hz"}
                  data-testid="stream-pause-btn"
                  className="min-h-[44px] min-w-[44px] px-2.5 rounded-[4px] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  style={{
                    backgroundColor: streamPaused ? "var(--risk-moderate-bg)" : "var(--bg-elevated)",
                    borderColor: streamPaused ? "var(--risk-moderate-border)" : "var(--border-strong)",
                    color: streamPaused ? "var(--risk-moderate-ink)" : "var(--text-primary)",
                  }}
                >
                  {streamPaused ? <PlayStreamIcon size={15} /> : <PauseStreamIcon size={15} />}
                  <span className="hidden sm:inline">{streamPaused ? "Lanjut" : "Jeda"}</span>
                </button>
              </>
            ) : (
              <div
                className="hidden sm:flex items-center gap-2 px-2.5 min-h-[44px] rounded-[4px] border text-xs whitespace-nowrap"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: "var(--risk-low)" }}
                  aria-hidden="true"
                />
                <span className="font-medium">Pemantauan Aktif</span>
              </div>
            )}

            {/* Ambient City Weather Pill (SBY XX°C, Open-Meteo + Local Sensor Popover) */}
            <WeatherStatusPill />

            {/* 1-Click Dark Command / High-Contrast Daylight Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={
                theme === "dark"
                  ? "Ubah ke High-Contrast Daylight Mode untuk luar ruangan"
                  : "Ubah ke Dark Command Mode untuk ruang kendali"
              }
              data-testid="theme-toggle-btn"
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-[4px] border text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            >
              {theme === "dark" ? <DaySunIcon size={16} /> : <NightMoonIcon size={16} />}
              <span className="hidden sm:inline">
                {theme === "dark" ? "Daylight" : "Dark"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Visible Offline / Reconnecting Banner (Operator View Only) */}
      {isOperator && isDisconnected ? (
        <div
          role="alert"
          data-testid="ws-disconnect-banner"
          className="border-b px-4 py-2 text-xs"
          style={{
            backgroundColor: "var(--risk-critical-bg)",
            borderColor: "var(--risk-critical-border)",
            color: "var(--risk-critical-ink)",
          }}
        >
          <div className="max-w-[1680px] mx-auto flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <strong className="font-mono-num">[{transportState}]</strong>
              <span>
                {transportError || "Koneksi WebSocket terputus. Mencoba sambung ulang otomatis..."}
              </span>
              {reconnectAttempt > 0 ? (
                <span className="font-mono-num">
                  (Percobaan #{reconnectAttempt}
                  {nextRetryMs ? `, jeda ${(nextRetryMs / 1000).toFixed(1)}d` : ""})
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-2">
              {!isOperator ? (
                <button
                  type="button"
                  onClick={handleRequestOperatorUnlock}
                  className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                >
                  Otorisasi Operator
                </button>
              ) : wsDisconnectedFault ? (
                <button
                  type="button"
                  onClick={() => toggleFault("wsDisconnected")}
                  data-testid="recover-ws-fault-btn"
                  className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                >
                  Pulihkan Koneksi Sekarang
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setMode("SIMULATOR")}
                  className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                >
                  Beralih ke Simulator
                </button>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {pinModalOpen ? (
        <OperatorPinDialog
          onClose={closeOperatorPinModal}
          onUnlock={handleUnlockPin}
          fallbackFocusRef={operatorSwitchBtnRef}
        />
      ) : null}
    </>
  );
}
