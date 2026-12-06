"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DownloadDataIcon } from "@/components/icons/TacticalIcons";
import { RiskBadge } from "@/components/ui/RiskBadge";
import {
  buildBab4Csv,
  buildBab4JsonBundle,
  triggerBrowserDownload,
} from "@/lib/exportBab4";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { BlackspotNode, RiskLevel } from "@/types/telemetry";

function formatTimestampWib(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("id-ID", {
    hour12: false,
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function IncidentLogExportPanel() {
  const nodes = useTrafficStore((s) => s.nodes);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const incidentLogs = useTrafficStore((s) => s.incidentLogs);
  const exportBuffer = useTrafficStore((s) => s.exportBuffer);
  const actuatorCommands = useTrafficStore((s) => s.actuatorCommands);
  const clearIncidentLogs = useTrafficStore((s) => s.clearIncidentLogs);

  const isOperator = accessMode === "OPERATOR";

  const [riskFilter, setRiskFilter] = useState<RiskLevel | "ALL">("ALL");
  const [nodeFilter, setNodeFilter] = useState<string>("ALL");
  const [query, setQuery] = useState<string>("");
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return incidentLogs.filter((entry) => {
      if (riskFilter !== "ALL" && entry.risk_level !== riskFilter) return false;
      if (nodeFilter !== "ALL" && entry.node_id !== nodeFilter) return false;
      if (q) {
        const hay = `${entry.node_id} ${entry.location_name} ${entry.summary} ${entry.led_message} ${entry.event_type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [incidentLogs, riskFilter, nodeFilter, query]);

  const handleExportCsv = () => {
    const nodesById: Record<string, BlackspotNode> = {};
    for (const n of nodes) nodesById[n.node_id] = n;
    const csv = buildBab4Csv(exportBuffer, nodesById);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    triggerBrowserDownload(csv, `sigap-pens-bab4-telemetry-${stamp}.csv`, "text/csv;charset=utf-8");
    setExportNotice(`CSV Bab 4 (${exportBuffer.length} baris, 18 kolom) berhasil diekspor.`);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setExportNotice(null), 4000);
  };

  const handleExportJson = () => {
    const bundle = buildBab4JsonBundle({
      frames: exportBuffer,
      nodes,
      incidents: incidentLogs,
      actuatorCommands,
    });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    triggerBrowserDownload(
      JSON.stringify(bundle, null, 2),
      `sigap-pens-bab4-bundle-${stamp}.json`,
      "application/json;charset=utf-8"
    );
    setExportNotice(
      `JSON lengkap (${bundle.total_telemetry_samples} telemetri, ${bundle.total_incidents} insiden) berhasil diekspor.`
    );
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setExportNotice(null), 4000);
  };

  return (
    <section
      aria-label="Log Riwayat Peringatan dan Ekspor Data Bab 4"
      className="rounded-[6px] border p-3.5 flex flex-col gap-3"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Header + Export Actions */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Log Riwayat Peringatan, Insiden & Ekspor Data Bab 4</h3>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
            Buffer rekaman aktif: <strong className="font-mono-num">{exportBuffer.length}</strong> sampel telemetri (18 kolom standar pandas/Excel) dan{" "}
            <strong className="font-mono-num">{incidentLogs.length}</strong> kejadian.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={exportBuffer.length === 0}
            data-testid="export-csv-btn"
            className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold inline-flex items-center gap-2"
            style={{
              backgroundColor: "var(--accent-signal-bg)",
              borderColor: "var(--accent-signal)",
              color: "var(--accent-signal-ink)",
            }}
          >
            <DownloadDataIcon size={15} />
            <span>Export CSV Bab 4</span>
          </button>

          <button
            type="button"
            onClick={handleExportJson}
            disabled={exportBuffer.length === 0}
            data-testid="export-json-btn"
            className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold inline-flex items-center gap-2"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            <DownloadDataIcon size={15} />
            <span>Export JSON</span>
          </button>
        </div>
      </div>

      {exportNotice ? (
        <p
          role="status"
          data-testid="export-status-notice"
          className="text-xs m-0 px-3 py-2 rounded-[4px] border"
          style={{
            backgroundColor: "var(--risk-low-bg)",
            borderColor: "var(--risk-low-border)",
            color: "var(--risk-low-ink)",
          }}
        >
          {exportNotice}
        </p>
      ) : null}

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[180px_220px_1fr_auto] gap-2 items-end">
        <div className="flex flex-col gap-1">
          <label htmlFor="log-risk-filter" className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
            Filter Tingkat Risiko
          </label>
          <select
            id="log-risk-filter"
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as RiskLevel | "ALL")}
            className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            <option value="ALL">Semua Level</option>
            <option value="Critical">Critical (Kritis)</option>
            <option value="High">High (Tinggi)</option>
            <option value="Moderate">Moderate (Sedang)</option>
            <option value="Low">Low (Rendah)</option>
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="log-node-filter" className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
            Filter Titik Blackspot
          </label>
          <select
            id="log-node-filter"
            value={nodeFilter}
            onChange={(e) => setNodeFilter(e.target.value)}
            className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          >
            <option value="ALL">Semua Titik ({nodes.length})</option>
            {nodes.map((n) => (
              <option key={n.node_id} value={n.node_id}>
                {n.node_id} - {n.location_name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor="log-search-input" className="text-[11px] font-medium" style={{ color: "var(--text-secondary)" }}>
            Cari Kejadian / Pesan LED
          </label>
          <input
            id="log-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari kode node, jenis insiden, atau pesan..."
            className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        <button
          type="button"
          onClick={clearIncidentLogs}
          disabled={!isOperator || incidentLogs.length === 0}
          data-testid="clear-logs-btn"
          title={!isOperator ? "Hanya Operator yang dapat menghapus riwayat log" : undefined}
          className="min-h-[44px] px-3 rounded-[4px] border text-xs font-medium"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          Bersihkan Log
        </button>
      </div>

      {/* Empty State (R-27: explains cause + next action) */}
      {filteredLogs.length === 0 ? (
        <div
          className="rounded-[4px] border p-5 text-center"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <p className="text-xs font-semibold m-0">
            {incidentLogs.length === 0
              ? "Belum ada transisi risiko atau peringatan tercatat pada sesi ini."
              : "Tidak ada log yang cocok dengan filter aktif."}
          </p>
          <p className="text-[11px] mt-1 m-0" style={{ color: "var(--text-secondary)" }}>
            {incidentLogs.length === 0
              ? isOperator
                ? "Ubah preset skenario pada tab Simulator atau aktifkan uji Manual Override untuk merekam kejadian pertama."
                : "Sistem memantau aliran telemetri secara real-time dan akan mencatat otomatis setiap perubahan tingkat risiko."
              : "Ubah filter risiko atau hapus kata kunci pencarian untuk menampilkan seluruh catatan."}
          </p>
        </div>
      ) : (
        <>
          {/* Desktop / Tablet Table */}
          <div className="hidden md:block overflow-x-auto rounded-[4px] border" style={{ borderColor: "var(--border-subtle)" }}>
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr
                  className="text-left border-b"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                    color: "var(--text-secondary)",
                  }}
                >
                  <th className="py-2 px-2.5 font-semibold">Waktu</th>
                  <th className="py-2 px-2.5 font-semibold">Titik</th>
                  <th className="py-2 px-2.5 font-semibold">Risiko</th>
                  <th className="py-2 px-2.5 font-semibold">Ringkasan Kejadian</th>
                  <th className="py-2 px-2.5 font-semibold">Aktuator</th>
                  <th className="py-2 px-2.5 font-semibold text-right">Latensi</th>
                </tr>
              </thead>
              <tbody>
                {filteredLogs.slice(0, 50).map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b last:border-b-0"
                    style={{ borderColor: "var(--border-subtle)" }}
                  >
                    <td className="py-2 px-2.5 font-mono-num whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                      {formatTimestampWib(entry.timestamp)}
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <span className="font-mono-num font-semibold">{entry.node_id}</span>
                      <div className="text-[11px] max-w-[190px] truncate" style={{ color: "var(--text-muted)" }}>
                        {entry.location_name}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <RiskBadge level={entry.risk_level} size="sm" showIndonesian={false} />
                    </td>
                    <td className="py-2 px-2.5">
                      <p className="m-0 leading-snug">{entry.summary}</p>
                      <span className="font-mono-num text-[10px]" style={{ color: "var(--text-muted)" }}>
                        {entry.event_type} | {entry.triggered_by}
                        {entry.imputed_fields.length > 0 ? ` | IMPUTED:${entry.imputed_fields.join(",")}` : ""}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 font-mono-num whitespace-nowrap">
                      <span
                        className="px-1.5 py-0.5 rounded-[3px] text-[10px] font-semibold"
                        style={{
                          backgroundColor: entry.buzzer_active
                            ? "var(--risk-critical-bg)"
                            : "var(--bg-elevated)",
                          color: entry.buzzer_active
                            ? "var(--risk-critical-ink)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {entry.buzzer_active ? "BUZZER+LED" : "LED/LOG"}
                      </span>
                    </td>
                    <td className="py-2 px-2.5 font-mono-num text-right whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                      {entry.e2e_latency_ms} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Cards (zero horizontal overflow) */}
          <ul className="md:hidden flex flex-col gap-2 m-0 p-0 list-none">
            {filteredLogs.slice(0, 30).map((entry) => (
              <li
                key={entry.id}
                className="rounded-[4px] border p-2.5 flex flex-col gap-1.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num font-semibold">{entry.node_id}</span>
                  <RiskBadge level={entry.risk_level} size="sm" showIndonesian={false} />
                </div>
                <p className="m-0 leading-snug">{entry.summary}</p>
                <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono-num" style={{ color: "var(--text-muted)" }}>
                  <span>{formatTimestampWib(entry.timestamp)}</span>
                  <span>
                    {entry.triggered_by} | {entry.e2e_latency_ms} ms
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
