"use client";

import { useState } from "react";
import { LockKeyholeIcon } from "@/components/icons/TacticalIcons";
import {
  DEFAULT_ROI_DISTANCE_M,
  MAX_ROI_DISTANCE_M,
  MAX_SPEED_LIMIT_KMH,
  MIN_ROI_DISTANCE_M,
  MIN_SPEED_LIMIT_KMH,
} from "@/config/blackspots";
import { DEFAULT_RING_BUFFER_CAPACITY } from "@/lib/ringBuffer";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { BlackspotNode, NodeConnectionStatus } from "@/types/telemetry";

function statusColorVars(status: NodeConnectionStatus): { bg: string; ink: string; border: string } {
  if (status === "ONLINE") {
    return {
      bg: "var(--risk-low-bg)",
      ink: "var(--risk-low-ink)",
      border: "var(--risk-low-border)",
    };
  }
  if (status === "DEGRADED") {
    return {
      bg: "var(--risk-moderate-bg)",
      ink: "var(--risk-moderate-ink)",
      border: "var(--risk-moderate-border)",
    };
  }
  return {
    bg: "var(--risk-critical-bg)",
    ink: "var(--risk-critical-ink)",
    border: "var(--risk-critical-border)",
  };
}

function formatAgeSec(iso: string | undefined): string {
  if (!iso) return "N/A";
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return `${diffSec} dtk lalu`;
}

function NodeEditForm({
  node,
  onSave,
  onValidationError,
}: {
  node: BlackspotNode;
  onSave: (nodeId: string, patch: Partial<BlackspotNode>) => void;
  onValidationError: (msg: string) => void;
}) {
  const [editName, setEditName] = useState(node.location_name);
  const [editLat, setEditLat] = useState(String(node.latitude));
  const [editLng, setEditLng] = useState(String(node.longitude));
  const [editLimit, setEditLimit] = useState(String(node.speed_limit_kmh));
  const [editRoi, setEditRoi] = useState(String(node.roi_distance_m));
  const [editCamera, setEditCamera] = useState(node.camera_stream_url);

  const handleSaveEdit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!editLat.trim() || !editLng.trim()) {
      onValidationError("Koordinat latitude dan longitude wajib diisi.");
      return;
    }
    const lat = Number(editLat.trim());
    const lng = Number(editLng.trim());
    const limit = editLimit.trim() ? Number(editLimit.trim()) : Number.NaN;
    const roi = editRoi.trim() ? Number(editRoi.trim()) : Number.NaN;

    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      onValidationError("Koordinat latitude (-90..90) atau longitude (-180..180) tidak valid.");
      return;
    }
    if (!Number.isFinite(limit) || limit < MIN_SPEED_LIMIT_KMH || limit > MAX_SPEED_LIMIT_KMH) {
      onValidationError(
        `Batas kecepatan segmen harus berada pada rentang ${MIN_SPEED_LIMIT_KMH} sampai ${MAX_SPEED_LIMIT_KMH} km/jam.`
      );
      return;
    }
    if (!Number.isFinite(roi) || roi < MIN_ROI_DISTANCE_M || roi > MAX_ROI_DISTANCE_M) {
      onValidationError(
        `Garis kalibrasi ROI kamera (Δd) harus berada pada rentang ${MIN_ROI_DISTANCE_M} sampai ${MAX_ROI_DISTANCE_M} meter.`
      );
      return;
    }
    const cleanCamera = editCamera.trim();
    if (cleanCamera && !/^https?:\/\/\S+$/i.test(cleanCamera)) {
      onValidationError(
        "URL stream/snapshot kamera harus diawali http:// atau https:// (atau kosongkan)."
      );
      return;
    }

    onSave(node.node_id, {
      location_name: editName.trim() || node.node_id,
      latitude: lat,
      longitude: lng,
      speed_limit_kmh: Math.round(limit),
      roi_distance_m: Number(roi.toFixed(1)),
      camera_stream_url: cleanCamera,
    });
  };

  return (
    <form onSubmit={handleSaveEdit} noValidate className="flex flex-col gap-2.5">
      <div>
        <h3 className="text-sm font-semibold">
          Ubah Koordinat, Batas Kecepatan & ROI ({node.node_id})
        </h3>
        <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
          Perubahan tersimpan di penyimpanan lokal browser dan langsung memperbarui peta GIS, evaluasi St, serta acuan Δd.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="edit-node-name" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
          Nama Lokasi Segmen
        </label>
        <input
          id="edit-node-name"
          type="text"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-node-lat" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            Latitude
          </label>
          <input
            id="edit-node-lat"
            type="text"
            value={editLat}
            onChange={(e) => setEditLat(e.target.value)}
            className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-node-lng" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            Longitude
          </label>
          <input
            id="edit-node-lng"
            type="text"
            value={editLng}
            onChange={(e) => setEditLng(e.target.value)}
            className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-node-limit" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            Batas Kecepatan Segmen (km/jam)
          </label>
          <input
            id="edit-node-limit"
            data-testid="edit-node-limit-input"
            type="number"
            min={MIN_SPEED_LIMIT_KMH}
            max={MAX_SPEED_LIMIT_KMH}
            value={editLimit}
            onChange={(e) => setEditLimit(e.target.value)}
            className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="edit-node-roi" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            Garis Kalibrasi ROI Δd (meter)
          </label>
          <input
            id="edit-node-roi"
            data-testid="edit-node-roi-input"
            type="number"
            min={MIN_ROI_DISTANCE_M}
            max={MAX_ROI_DISTANCE_M}
            step="0.1"
            value={editRoi}
            onChange={(e) => setEditRoi(e.target.value)}
            className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-strong)",
              color: "var(--text-primary)",
            }}
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="edit-node-camera" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
          URL Stream MJPEG / Snapshot Edge CV (opsional)
        </label>
        <input
          id="edit-node-camera"
          type="url"
          value={editCamera}
          onChange={(e) => setEditCamera(e.target.value)}
          placeholder="http://192.168.1.50:8080/video_feed"
          className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        />
      </div>

      <button
        type="submit"
        data-testid="save-node-edit-btn"
        className="min-h-[44px] px-4 rounded-[4px] border text-xs font-semibold"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-strong)",
          color: "var(--text-primary)",
        }}
      >
        Terapkan Perubahan Koordinat
      </button>
    </form>
  );
}

export function NodeHealthAndEditorPanel() {
  const nodes = useTrafficStore((s) => s.nodes);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const latestByNode = useTrafficStore((s) => s.latestByNode);
  const historyByNode = useTrafficStore((s) => s.historyByNode);
  const setSelectedNodeId = useTrafficStore((s) => s.setSelectedNodeId);
  const updateBlackspotNode = useTrafficStore((s) => s.updateBlackspotNode);
  const addBlackspotNode = useTrafficStore((s) => s.addBlackspotNode);
  const resetDefaultNodes = useTrafficStore((s) => s.resetDefaultNodes);
  const openOperatorPinModal = useTrafficStore((s) => s.openOperatorPinModal);

  const isOperator = accessMode === "OPERATOR";
  const activeNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];

  const [formNotice, setFormNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const [addingNew, setAddingNew] = useState(false);
  const [newId, setNewId] = useState(
    `BS-FIELD-${String(nodes.length + 1).padStart(2, "0")}`
  );
  const [newName, setNewName] = useState("");
  const [newCorridor, setNewCorridor] = useState("Koridor Uji Lapangan");
  const [newLat, setNewLat] = useState("-7.2765");
  const [newLng, setNewLng] = useState("112.7925");
  const [newLimit, setNewLimit] = useState("50");
  const [newRoi, setNewRoi] = useState(String(DEFAULT_ROI_DISTANCE_M));

  const focusAndSelectNode = (node: BlackspotNode) => {
    setSelectedNodeId(node.node_id);
    setAddingNew(false);
    setFormNotice(null);
  };

  const handleSaveNodePatch = (targetId: string, patch: Partial<BlackspotNode>) => {
    if (!isOperator) return;
    updateBlackspotNode(targetId, patch);
    setFormNotice({
      text: `Konfigurasi ${targetId} (batas ${patch.speed_limit_kmh} km/jam, ROI Δd ${patch.roi_distance_m} m) berhasil diperbarui.`,
      isError: false,
    });
  };

  const handleCreateNode = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!isOperator) return;
    const id = newId.trim().toUpperCase();
    if (!newLat.trim() || !newLng.trim()) {
      setFormNotice({
        text: "Koordinat latitude dan longitude wajib diisi.",
        isError: true,
      });
      return;
    }
    const lat = Number(newLat.trim());
    const lng = Number(newLng.trim());
    const limit = newLimit.trim() ? Number(newLimit.trim()) : Number.NaN;
    const roi = newRoi.trim() ? Number(newRoi.trim()) : Number.NaN;

    if (!id || id.length < 3) {
      setFormNotice({ text: "Kode node minimal 3 karakter.", isError: true });
      return;
    }
    if (!newName.trim()) {
      setFormNotice({ text: "Nama lokasi atau jalan wajib diisi.", isError: true });
      return;
    }
    if (nodes.some((n) => n.node_id.toUpperCase() === id)) {
      setFormNotice({ text: `Kode node ${id} sudah terdaftar.`, isError: true });
      return;
    }
    if (
      !Number.isFinite(lat) ||
      lat < -90 ||
      lat > 90 ||
      !Number.isFinite(lng) ||
      lng < -180 ||
      lng > 180
    ) {
      setFormNotice({
        text: "Koordinat latitude (-90..90) atau longitude (-180..180) tidak valid.",
        isError: true,
      });
      return;
    }
    if (!Number.isFinite(limit) || limit < MIN_SPEED_LIMIT_KMH || limit > MAX_SPEED_LIMIT_KMH) {
      setFormNotice({
        text: `Batas kecepatan harus antara ${MIN_SPEED_LIMIT_KMH} dan ${MAX_SPEED_LIMIT_KMH} km/jam.`,
        isError: true,
      });
      return;
    }
    if (!Number.isFinite(roi) || roi < MIN_ROI_DISTANCE_M || roi > MAX_ROI_DISTANCE_M) {
      setFormNotice({
        text: `Garis kalibrasi ROI (Δd) harus antara ${MIN_ROI_DISTANCE_M} dan ${MAX_ROI_DISTANCE_M} meter.`,
        isError: true,
      });
      return;
    }

    const created: BlackspotNode = {
      node_id: id,
      location_name: newName.trim() || `Titik Uji Lapangan ${id}`,
      corridor_name: newCorridor.trim() || "Koridor Uji Lapangan",
      latitude: lat,
      longitude: lng,
      speed_limit_kmh: Math.round(limit),
      roi_distance_m: Number(roi.toFixed(1)),
      camera_stream_url: "",
      esp32_device_id: `esp32-${id.toLowerCase()}`,
      edge_cv_device_id: `edge-cv-${id.toLowerCase()}`,
      segment_coordinates: [
        [lng - 0.0022, lat],
        [lng, lat],
        [lng + 0.0022, lat],
      ],
    };

    addBlackspotNode(created);
    setAddingNew(false);
    setFormNotice({
      text: `Titik blackspot baru ${id} (ROI Δd ${created.roi_distance_m} m) ditambahkan ke peta GIS.`,
      isError: false,
    });
    setNewId(`BS-FIELD-${String(nodes.length + 2).padStart(2, "0")}`);
    setNewName("");
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-[1.3fr_1fr] gap-3">
      {/* Left: System & Node Health Monitor */}
      <section
        aria-label="Monitor Kesehatan Node ESP32 dan Edge CV"
        className="rounded-[6px] border p-3.5 flex flex-col gap-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Kesehatan Node IoT (ESP32), Edge CV & Buffer</h3>
            <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
              Ambang LWT: ONLINE (&lt;10d), DEGRADED (10-30d atau imputasi), OFFLINE (&gt;30d).
            </p>
          </div>
          {isOperator ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="reset-default-nodes-btn"
                onClick={() => {
                  resetDefaultNodes();
                  setAddingNew(false);
                  setNewId("BS-FIELD-05");
                  setFormNotice({
                    text: "Daftar koridor dikembalikan ke 4 titik blackspot default Surabaya/PENS.",
                    isError: false,
                  });
                }}
                className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              >
                Reset Koridor Default
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddingNew((v) => !v);
                  setFormNotice(null);
                }}
                className="min-h-[44px] px-3 rounded-[4px] border text-xs font-semibold"
                style={{
                  backgroundColor: "var(--accent-signal-bg)",
                  borderColor: "var(--accent-signal)",
                  color: "var(--accent-signal-ink)",
                }}
              >
                {addingNew ? "Kembali ke Edit Node" : "Tambah Titik Uji Lapangan"}
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {nodes.map((node) => {
            const frame = latestByNode[node.node_id];
            const health = frame?.node_health;
            const espStatus = health?.esp32_status ?? "OFFLINE";
            const cvStatus = health?.edge_cv_status ?? "OFFLINE";
            const espVars = statusColorVars(espStatus);
            const cvVars = statusColorVars(cvStatus);
            const bufLen = historyByNode[node.node_id]?.length ?? 0;
            const isSelected = node.node_id === selectedNodeId;

            return (
              <div
                key={node.node_id}
                data-testid={`health-card-${node.node_id}`}
                className="rounded-[4px] border p-3 flex flex-col gap-2"
                style={{
                  backgroundColor: isSelected ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                  borderColor: isSelected ? "var(--accent-signal)" : "var(--border-subtle)",
                }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="font-mono-num text-xs font-bold">{node.node_id}</span>
                    <p className="text-xs truncate m-0 mt-0.5" style={{ color: "var(--text-secondary)" }}>
                      {node.location_name}
                    </p>
                    <p className="font-mono-num text-[11px] m-0 mt-0.5" style={{ color: "var(--text-muted)" }}>
                      Batas: {node.speed_limit_kmh} km/jam | ROI Δd: {node.roi_distance_m} m
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => focusAndSelectNode(node)}
                    className="min-h-[44px] px-3 rounded-[4px] border text-[11px] font-semibold shrink-0"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-strong)",
                      color: "var(--text-primary)",
                    }}
                  >
                    {isOperator ? "Edit / Fokus" : "Fokus Peta"}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <div
                    className="rounded-[3px] border px-2 py-1.5"
                    style={{
                      backgroundColor: espVars.bg,
                      borderColor: espVars.border,
                      color: espVars.ink,
                    }}
                  >
                    <div className="font-semibold">ESP32: {espStatus}</div>
                    <div className="font-mono-num text-[10px]">
                      {formatAgeSec(health?.esp32_last_seen)}
                    </div>
                  </div>
                  <div
                    className="rounded-[3px] border px-2 py-1.5"
                    style={{
                      backgroundColor: cvVars.bg,
                      borderColor: cvVars.border,
                      color: cvVars.ink,
                    }}
                  >
                    <div className="font-semibold">Edge CV: {cvStatus}</div>
                    <div className="font-mono-num text-[10px]">
                      {(health?.edge_cv_fps ?? 0).toFixed(1)} FPS
                    </div>
                  </div>
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t font-mono-num text-[11px]"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
                >
                  <span>Latensi: {frame?.fusion_meta.e2e_latency_ms ?? 0} ms</span>
                  <span>
                    RSSI: {health?.rssi_dbm ?? -70} dBm | {health?.battery_v ?? 12.1}V
                  </span>
                  <span>
                    Buffer: {bufLen}/{DEFAULT_RING_BUFFER_CAPACITY}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Right: Runtime Coordinate, Speed Limit & ROI Editor (Operator) vs Read-Only Specs (Public) */}
      <section
        aria-label="Editor Koordinat Blackspot Uji Lapangan"
        className="rounded-[6px] border p-3.5 flex flex-col gap-3"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        {!isOperator ? (
          <div data-testid="nodes-public-lock" className="flex flex-col gap-3">
            <div className="flex items-start gap-2.5">
              <LockKeyholeIcon size={17} style={{ color: "var(--risk-moderate-ink)" }} className="mt-0.5 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold m-0">
                  Konfigurasi Koordinat & ROI Dikunci (Mode Publik Read-Only)
                </h3>
                <p className="text-xs mt-1 m-0 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  Penambahan atau perubahan koordinat GPS, batas kecepatan segmen, serta garis kalibrasi kamera ROI (Δd) dibatasi khusus Operator.
                </p>
              </div>
            </div>

            {activeNode ? (
              <dl
                className="rounded-[4px] border p-3 m-0 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div>
                  <dt className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Kode & Koridor
                  </dt>
                  <dd className="font-mono-num font-semibold m-0 mt-0.5">
                    {activeNode.node_id} ({activeNode.corridor_name})
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Koordinat GPS
                  </dt>
                  <dd className="font-mono-num font-semibold m-0 mt-0.5">
                    {activeNode.latitude.toFixed(4)}, {activeNode.longitude.toFixed(4)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Batas Kecepatan Segmen
                  </dt>
                  <dd className="font-mono-num font-semibold m-0 mt-0.5">
                    {activeNode.speed_limit_kmh} km/jam
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                    Garis Kalibrasi ROI Kamera (Δd)
                  </dt>
                  <dd className="font-mono-num font-semibold m-0 mt-0.5">
                    {activeNode.roi_distance_m} meter
                  </dd>
                </div>
              </dl>
            ) : null}

            <div>
              <button
                type="button"
                onClick={openOperatorPinModal}
                data-testid="nodes-unlock-operator-btn"
                className="min-h-[44px] px-3.5 rounded-[4px] border text-xs font-semibold"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              >
                Otorisasi Mode Operator (PIN)
              </button>
            </div>
          </div>
        ) : addingNew ? (
          <form onSubmit={handleCreateNode} noValidate className="flex flex-col gap-2.5">
            <div>
              <h3 className="text-sm font-semibold">Tambah Titik Blackspot Uji Lapangan</h3>
              <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
                Masukkan koordinat GPS, batas kecepatan, dan panjang ROI kamera (Δd) untuk lokasi pengujian lapangan nyata.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="new-node-id" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Kode Node
                </label>
                <input
                  id="new-node-id"
                  type="text"
                  required
                  value={newId}
                  onChange={(e) => setNewId(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="new-node-corridor" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Nama Koridor
                </label>
                <input
                  id="new-node-corridor"
                  type="text"
                  value={newCorridor}
                  onChange={(e) => setNewCorridor(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="new-node-name" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                Nama Lokasi / Jalan
              </label>
              <input
                id="new-node-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Contoh: Simpang Gebang Putih - Keputih"
                className="min-h-[44px] px-2.5 rounded-[4px] border text-xs"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  color: "var(--text-primary)",
                }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="new-node-lat" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Latitude
                </label>
                <input
                  id="new-node-lat"
                  type="text"
                  required
                  value={newLat}
                  onChange={(e) => setNewLat(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="new-node-lng" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Longitude
                </label>
                <input
                  id="new-node-lng"
                  type="text"
                  required
                  value={newLng}
                  onChange={(e) => setNewLng(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="new-node-limit" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Batas Kecepatan (km/jam)
                </label>
                <input
                  id="new-node-limit"
                  type="number"
                  min={MIN_SPEED_LIMIT_KMH}
                  max={MAX_SPEED_LIMIT_KMH}
                  required
                  value={newLimit}
                  onChange={(e) => setNewLimit(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="new-node-roi" className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                  Garis ROI Δd (meter)
                </label>
                <input
                  id="new-node-roi"
                  data-testid="new-node-roi-input"
                  type="number"
                  min={MIN_ROI_DISTANCE_M}
                  max={MAX_ROI_DISTANCE_M}
                  step="0.1"
                  required
                  value={newRoi}
                  onChange={(e) => setNewRoi(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-[4px] border font-mono-num text-xs"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-strong)",
                    color: "var(--text-primary)",
                  }}
                />
              </div>
            </div>

            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-[4px] border text-xs font-semibold"
              style={{
                backgroundColor: "var(--accent-signal-bg)",
                borderColor: "var(--accent-signal)",
                color: "var(--accent-signal-ink)",
              }}
            >
              Simpan Titik Blackspot Baru
            </button>
          </form>
        ) : activeNode ? (
          <NodeEditForm
            key={`${activeNode.node_id}:${activeNode.location_name}:${activeNode.latitude}:${activeNode.longitude}:${activeNode.speed_limit_kmh}:${activeNode.roi_distance_m}:${activeNode.camera_stream_url}`}
            node={activeNode}
            onSave={handleSaveNodePatch}
            onValidationError={(text) => setFormNotice({ text, isError: true })}
          />
        ) : null}

        {formNotice ? (
          <p
            className="text-xs m-0"
            style={{
              color: formNotice.isError ? "var(--risk-critical-ink)" : "var(--risk-low-ink)",
            }}
            role={formNotice.isError ? "alert" : "status"}
          >
            {formNotice.text}
          </p>
        ) : null}
      </section>
    </div>
  );
}
