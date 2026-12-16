"use client";

import { useMemo, useState } from "react";
import {
  LocateCrosshairIcon,
  SearchLensIcon,
} from "@/components/icons/TacticalIcons";
import { RiskIcon } from "@/components/ui/RiskBadge";
import { AmbientWeatherPanel } from "@/components/weather/AmbientWeatherPanel";
import { RISK_METADATA, RISK_ORDER } from "@/config/blackspots";
import { formatDistanceId, haversineDistanceMeters } from "@/lib/geoSpatial";
import { roundCoord3 } from "@/lib/weather/ambientWeatherClient";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { BlackspotNode, FusedTelemetryFrame, RiskLevel } from "@/types/telemetry";

interface PublicMapPanelProps {
  onFocusNode: (node: BlackspotNode) => void;
  onUserLocationFound: (coords: { lat: number; lng: number }) => void;
}

function getRiskColorVars(level: RiskLevel): { bg: string; ink: string; border: string } {
  if (level === "Low") {
    return {
      bg: "var(--risk-low-bg)",
      ink: "var(--risk-low-ink)",
      border: "var(--risk-low-border)",
    };
  }
  if (level === "Moderate") {
    return {
      bg: "var(--risk-moderate-bg)",
      ink: "var(--risk-moderate-ink)",
      border: "var(--risk-moderate-border)",
    };
  }
  if (level === "High") {
    return {
      bg: "var(--risk-high-bg)",
      ink: "var(--risk-high-ink)",
      border: "var(--risk-high-border)",
    };
  }
  return {
    bg: "var(--risk-critical-bg)",
    ink: "var(--risk-critical-ink)",
    border: "var(--risk-critical-border)",
  };
}

function formatClockWib(iso: string | undefined): string {
  if (!iso) return "--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return `${d.toLocaleTimeString("id-ID", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  })} WIB`;
}

/**
 * Derives qualitative citizen-friendly road condition labels from real telemetry
 * without exposing raw sensor units, ADC values, or ML probabilities.
 */
function deriveQualitativeTags(
  frame: FusedTelemetryFrame | undefined,
  node: BlackspotNode | undefined
): string[] {
  if (!frame) return ["Menunggu pembaruan"];
  const f = frame.features;
  const tags: string[] = [];

  if (f.R >= 15) {
    tags.push("Hujan Deras");
    tags.push("Jalan Licin");
  } else if (f.R >= 5) {
    tags.push("Hujan Sedang");
    tags.push("Aspal Basah");
  } else if (f.R >= 1) {
    tags.push("Gerimis");
  } else {
    tags.push("Jalan Kering");
  }

  if (f.D >= 40) {
    tags.push("Arus Padat");
  } else if (f.D >= 22) {
    tags.push("Arus Ramai");
  } else {
    tags.push("Arus Lancar");
  }

  if (f.L < 500) {
    tags.push("Jarak Pandang Terbatas");
  }

  if (node && f.St > node.speed_limit_kmh) {
    tags.push("Laju Kendaraan Tinggi");
  }

  return tags.slice(0, 4);
}

export function PublicMapPanel({
  onFocusNode,
  onUserLocationFound,
}: PublicMapPanelProps) {
  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const latestByNode = useTrafficStore((s) => s.latestByNode);

  const [searchQuery, setSearchQuery] = useState("");
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);
  const [nearestInfo, setNearestInfo] = useState<{
    node: BlackspotNode;
    distanceMeters: number;
  } | null>(null);
  const [userWeatherCoords, setUserWeatherCoords] = useState<{
    lat: number;
    lng: number;
  } | null>(null);

  const selectedNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];
  const selectedFrame = selectedNode ? latestByNode[selectedNode.node_id] : undefined;
  const selectedRisk: RiskLevel = selectedFrame?.ml_prediction.risk_level ?? "Low";
  const selectedRiskMeta = RISK_METADATA[selectedRisk];
  const selectedVars = getRiskColorVars(selectedRisk);
  const conditionTags = deriveQualitativeTags(selectedFrame, selectedNode);

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return nodes;
    return nodes.filter((n) =>
      `${n.location_name} ${n.corridor_name} ${n.node_id}`.toLowerCase().includes(q)
    );
  }, [nodes, searchQuery]);

  const handleLocateMe = () => {
    setLocateError(null);
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setLocateError("Perangkat atau browser ini tidak mendukung layanan lokasi GPS.");
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;
        setUserWeatherCoords({
          lat: roundCoord3(userLat),
          lng: roundCoord3(userLng),
        });
        onUserLocationFound({ lat: userLat, lng: userLng });

        if (nodes.length > 0) {
          let bestNode = nodes[0]!;
          let bestDist = haversineDistanceMeters(
            userLat,
            userLng,
            bestNode.latitude,
            bestNode.longitude
          );
          for (let i = 1; i < nodes.length; i++) {
            const candidate = nodes[i]!;
            const dist = haversineDistanceMeters(
              userLat,
              userLng,
              candidate.latitude,
              candidate.longitude
            );
            if (dist < bestDist) {
              bestDist = dist;
              bestNode = candidate;
            }
          }
          setNearestInfo({ node: bestNode, distanceMeters: bestDist });
          onFocusNode(bestNode);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setLocateError("Izin akses lokasi ditolak. Aktifkan GPS browser untuk menghitung jarak ke titik rawan.");
        } else {
          setLocateError("Lokasi GPS belum dapat ditentukan. Coba ulangi atau pilih koridor langsung dari daftar.");
        }
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  };

  return (
    <aside
      aria-label="Panel Informasi Risiko Jalan Publik"
      className="gis-hud-glass md:absolute md:top-3 md:left-3 md:z-20 md:w-[348px] md:max-h-[calc(100%-24px)] md:overflow-y-auto md:rounded-[6px] border-t md:border p-3 flex flex-col gap-3"
      style={{
        borderColor: "var(--border-strong)",
      }}
    >
      {/* Compact Public Mode Status Strip */}
      <div
        role="status"
        data-testid="public-readonly-banner"
        className="flex items-center justify-between gap-2 pb-2 border-b text-xs"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
          Info Risiko Lalu Lintas Publik
        </span>
        <span className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
          {formatClockWib(selectedFrame?.timestamp)}
        </span>
      </div>

      {/* Corridor Search + Lokasi Saya Action */}
      <div className="flex flex-col gap-2">
        <div className="relative flex items-center">
          <label htmlFor="public-corridor-search" className="sr-only">
            Cari koridor atau nama jalan Surabaya
          </label>
          <span
            className="absolute left-3 pointer-events-none"
            style={{ color: "var(--text-muted)" }}
          >
            <SearchLensIcon size={15} />
          </span>
          <input
            id="public-corridor-search"
            data-testid="public-corridor-search"
            type="search"
            value={searchQuery}
            onChange={(ev) => setSearchQuery(ev.target.value)}
            placeholder="Cari koridor atau nama jalan..."
            className="w-full min-h-[44px] pl-9 pr-3 rounded-[4px] border text-xs"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        <button
          type="button"
          onClick={handleLocateMe}
          disabled={locating}
          data-testid="public-locate-me-btn"
          className="w-full min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
          style={{
            backgroundColor: "var(--accent-signal-bg)",
            borderColor: "var(--accent-signal)",
            color: "var(--accent-signal-ink)",
          }}
        >
          <LocateCrosshairIcon size={16} />
          <span>{locating ? "Mencari sinyal GPS..." : "Lokasi Saya (Cek Titik Terdekat)"}</span>
        </button>

        {nearestInfo ? (
          <div
            data-testid="public-nearest-blackspot"
            className="rounded-[4px] border px-2.5 py-2 text-xs flex flex-col gap-0.5"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--accent-signal)",
              color: "var(--text-primary)",
            }}
          >
            <span className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
              Titik pantau terdekat dari lokasi Anda:
            </span>
            <strong className="leading-snug">
              {nearestInfo.node.location_name} ({formatDistanceId(nearestInfo.distanceMeters)})
            </strong>
          </div>
        ) : null}

        {locateError ? (
          <p
            role="status"
            data-testid="public-locate-status"
            className="m-0 rounded-[4px] border px-2.5 py-2 text-[11px]"
            style={{
              backgroundColor: "var(--risk-moderate-bg)",
              borderColor: "var(--risk-moderate-border)",
              color: "var(--risk-moderate-ink)",
            }}
          >
            {locateError}
          </p>
        ) : null}
      </div>

      {/* Selected Corridor Risk Advisory Card (Citizen Language Only) */}
      {selectedNode ? (
        <div
          className="rounded-[6px] border p-3 flex flex-col gap-2"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: selectedVars.border,
          }}
          data-testid="public-selected-corridor-card"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] m-0" style={{ color: "var(--text-muted)" }}>
                {selectedNode.corridor_name}
              </p>
              <h2 className="text-sm font-bold leading-snug m-0 mt-0.5">
                {selectedNode.location_name}
              </h2>
            </div>
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border text-xs font-bold shrink-0"
              style={{
                backgroundColor: selectedVars.bg,
                borderColor: selectedVars.border,
                color: selectedVars.ink,
              }}
            >
              <RiskIcon level={selectedRisk} size={14} />
              <span>{selectedRiskMeta.publicLabel}</span>
            </span>
          </div>

          <p className="text-xs leading-relaxed m-0" style={{ color: "var(--text-secondary)" }}>
            {selectedRiskMeta.publicAdvisory}
          </p>

          <div className="flex flex-wrap gap-1.5 pt-1">
            {conditionTags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-[3px] border text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Ambient Weather Context (Open-Meteo + Separated Local Sensor Ground Truth) */}
      <AmbientWeatherPanel variant="public" overrideCoords={userWeatherCoords} />

      {/* Integrated Corridor List */}
      <div className="flex flex-col gap-1.5">
        <span
          className="text-[11px] font-semibold uppercase tracking-wide"
          style={{ color: "var(--text-secondary)" }}
        >
          Daftar Titik Pantau ({filteredNodes.length})
        </span>

        {filteredNodes.length === 0 ? (
          <div
            className="rounded-[4px] border p-3 text-xs text-center"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
          >
            Koridor tidak ditemukan. Hapus kata kunci pencarian untuk menampilkan seluruh titik pantau Surabaya.
          </div>
        ) : (
          <div
            role="listbox"
            aria-label="Pilih koridor pantau publik"
            className="flex flex-col gap-1.5"
          >
            {filteredNodes.map((node) => {
              const frame = latestByNode[node.node_id];
              const risk: RiskLevel = frame?.ml_prediction.risk_level ?? "Low";
              const vars = getRiskColorVars(risk);
              const isSelected = node.node_id === selectedNodeId;
              return (
                <button
                  key={node.node_id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setUserWeatherCoords(null);
                    onFocusNode(node);
                  }}
                  className="w-full min-h-[44px] px-2.5 py-2 rounded-[4px] border text-left flex items-center justify-between gap-2 transition-colors"
                  style={{
                    backgroundColor: isSelected ? "var(--accent-signal-bg)" : "var(--bg-surface)",
                    borderColor: isSelected ? "var(--accent-signal)" : "var(--border-subtle)",
                    color: "var(--text-primary)",
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate m-0">{node.location_name}</p>
                    <p className="text-[11px] truncate m-0" style={{ color: "var(--text-muted)" }}>
                      {node.corridor_name}
                    </p>
                  </div>
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] border text-[11px] font-semibold shrink-0"
                    style={{
                      backgroundColor: vars.bg,
                      borderColor: vars.border,
                      color: vars.ink,
                    }}
                  >
                    <RiskIcon level={risk} size={12} />
                    <span>{RISK_METADATA[risk].publicLabel}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Compact 4-Level Citizen Legend */}
      <div
        className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t text-[11px]"
        style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
      >
        {RISK_ORDER.map((level) => (
          <span key={level} className="inline-flex items-center gap-1.5 font-medium">
            <span
              className="inline-block w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: RISK_METADATA[level].colorBright }}
              aria-hidden="true"
            />
            <span>{RISK_METADATA[level].publicLabel}</span>
          </span>
        ))}
      </div>
    </aside>
  );
}
