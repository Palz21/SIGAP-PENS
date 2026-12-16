"use client";

import { useEffect, useRef, useState } from "react";
import { CloudOvercastIcon } from "@/components/icons/TacticalIcons";
import {
  AmbientWeatherPanel,
  renderWeatherKindIcon,
} from "@/components/weather/AmbientWeatherPanel";
import { useAmbientWeather } from "@/hooks/useAmbientWeather";
import { describeWeatherCode, type WeatherConditionKind } from "@/lib/weather/wmoCodes";

export function WeatherStatusPill() {
  const { snapshot, loading } = useAmbientWeather();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const handleOutside = (ev: MouseEvent) => {
      if (wrapRef.current && ev.target instanceof Node && !wrapRef.current.contains(ev.target)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handleOutside);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handleOutside);
    };
  }, [open]);

  const isUnavailable = snapshot !== null && snapshot.availability === "UNAVAILABLE";
  const isStale = snapshot !== null && snapshot.availability === "STALE";

  const wmoDesc =
    snapshot && snapshot.weatherCode !== null
      ? describeWeatherCode(snapshot.weatherCode)
      : { label: "Kondisi tidak dikenal", kind: "UNKNOWN" as WeatherConditionKind };

  const sourceDotColor =
    loading && !snapshot
      ? "var(--accent-signal)"
      : isUnavailable
        ? "var(--text-muted)"
        : isStale
          ? "var(--risk-moderate)"
          : "var(--risk-low)";

  const tempDisplay =
    snapshot && snapshot.availability !== "UNAVAILABLE" && snapshot.temperatureC !== null
      ? `${snapshot.temperatureC.toFixed(0)}°C`
      : null;

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-testid="weather-status-pill"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls="weather-detail-popover"
        aria-label="Lihat detail cuaca sekitar dari Open-Meteo dan sensor lokasi"
        onClick={() => setOpen((v) => !v)}
        className="min-h-[44px] min-w-[44px] px-2.5 rounded-[4px] border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
        style={{
          backgroundColor: open
            ? "var(--accent-signal-bg)"
            : isStale
              ? "var(--risk-moderate-bg)"
              : "var(--bg-elevated)",
          borderColor: open
            ? "var(--accent-signal)"
            : isStale
              ? "var(--risk-moderate-border)"
              : "var(--border-strong)",
          color: open
            ? "var(--accent-signal-ink)"
            : isStale
              ? "var(--risk-moderate-ink)"
              : "var(--text-primary)",
        }}
      >
        <span style={{ color: "var(--accent-signal-ink)" }}>
          {snapshot && snapshot.availability !== "UNAVAILABLE" ? (
            renderWeatherKindIcon(wmoDesc.kind, 16)
          ) : (
            <CloudOvercastIcon size={16} />
          )}
        </span>

        {loading && !snapshot ? (
          <span className="font-mono-num text-[11px]" style={{ color: "var(--text-secondary)" }}>
            Cuaca...
          </span>
        ) : isUnavailable || !snapshot ? (
          <span className="font-mono-num text-[11px]" style={{ color: "var(--text-secondary)" }}>
            <span className="sm:hidden">N/A</span>
            <span className="hidden sm:inline">Cuaca N/A</span>
          </span>
        ) : (
          <>
            <span className="font-mono-num font-bold">{tempDisplay ?? "N/A"}</span>
            <span
              className="hidden xl:inline max-w-[130px] truncate font-normal"
              style={{ color: "var(--text-secondary)" }}
            >
              {snapshot.conditionLabel ?? "Tidak dikenal"}
            </span>
          </>
        )}

        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: sourceDotColor }}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          id="weather-detail-popover"
          data-testid="weather-detail-popover"
          role="dialog"
          aria-label="Detail Cuaca Sekitar"
          className="fixed left-3 right-3 top-[64px] sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+6px)] sm:w-[376px] z-50 rounded-[6px] shadow-none"
        >
          <AmbientWeatherPanel variant="popover" />
        </div>
      ) : null}
    </div>
  );
}
