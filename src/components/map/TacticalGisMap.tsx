"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap, type StyleSpecification } from "maplibre-gl";
import {
  RISK_METADATA,
  SURABAYA_DEFAULT_CENTER,
  SURABAYA_DEFAULT_ZOOM,
} from "@/config/blackspots";
import { RiskIcon } from "@/components/ui/RiskBadge";
import { evaluateSpeedCompliance } from "@/lib/fusionEngine";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { BlackspotNode, FusedTelemetryFrame, RiskLevel, ThemeMode } from "@/types/telemetry";

const SOURCE_SEGMENTS = "corridor-segments";
const SOURCE_BLACKSPOTS = "blackspot-points";

// 100% free, API-keyless OpenStreetMap vector basemaps via OpenFreeMap
const OPENFREEMAP_STYLES: Record<ThemeMode, string> = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  daylight: "https://tiles.openfreemap.org/styles/liberty",
};

/**
 * Fallback style used automatically if the device is offline during field testing
 * or if the remote vector style cannot be fetched.
 */
function buildOfflineFallbackStyle(theme: ThemeMode): StyleSpecification {
  const isDark = theme === "dark";
  return {
    version: 8,
    sources: isDark
      ? {}
      : {
          "osm-raster": {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution: "© OpenStreetMap contributors",
          },
        },
    layers: [
      {
        id: "map-canvas-bg",
        type: "background",
        paint: {
          "background-color": isDark ? "#0B0F14" : "#E6ECF2",
        },
      },
      ...(isDark
        ? []
        : [
            {
              id: "osm-raster-layer",
              type: "raster" as const,
              source: "osm-raster",
              paint: { "raster-opacity": 0.95 },
            },
          ]),
    ],
  };
}

function attachTacticalOverlays(map: MapLibreMap, theme: ThemeMode): void {
  const isDark = theme === "dark";
  const st = useTrafficStore.getState();
  const collections = buildGeoJsonCollections(st.nodes, st.latestByNode, st.selectedNodeId);

  if (!map.getSource(SOURCE_SEGMENTS)) {
    map.addSource(SOURCE_SEGMENTS, {
      type: "geojson",
      data: collections.segments,
    });
  } else {
    (map.getSource(SOURCE_SEGMENTS) as GeoJSONSource).setData(collections.segments);
  }

  if (!map.getSource(SOURCE_BLACKSPOTS)) {
    map.addSource(SOURCE_BLACKSPOTS, {
      type: "geojson",
      data: collections.points,
    });
  } else {
    (map.getSource(SOURCE_BLACKSPOTS) as GeoJSONSource).setData(collections.points);
  }

  if (!map.getLayer("corridor-segment-casing")) {
    map.addLayer({
      id: "corridor-segment-casing",
      type: "line",
      source: SOURCE_SEGMENTS,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": isDark ? "#080B0F" : "#FFFFFF",
        "line-width": ["case", ["boolean", ["get", "selected"], false], 11, 8],
        "line-opacity": 0.9,
      },
    });
  }

  if (!map.getLayer("corridor-segment-line")) {
    map.addLayer({
      id: "corridor-segment-line",
      type: "line",
      source: SOURCE_SEGMENTS,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": ["get", "color"],
        "line-width": ["case", ["boolean", ["get", "selected"], false], 6, 4],
        "line-opacity": 0.96,
      },
    });
  }

  if (!map.getLayer("blackspot-pulse-outer")) {
    map.addLayer({
      id: "blackspot-pulse-outer",
      type: "circle",
      source: SOURCE_BLACKSPOTS,
      filter: ["in", ["get", "risk_level"], ["literal", ["High", "Critical"]]],
      paint: {
        "circle-radius": 18,
        "circle-color": ["get", "color"],
        "circle-opacity": 0.25,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": ["get", "color"],
        "circle-stroke-opacity": 0.65,
      },
    });
  }

  if (!map.getLayer("blackspot-pulse-critical")) {
    map.addLayer({
      id: "blackspot-pulse-critical",
      type: "circle",
      source: SOURCE_BLACKSPOTS,
      filter: ["==", ["get", "risk_level"], "Critical"],
      paint: {
        "circle-radius": 24,
        "circle-color": "transparent",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#EF4444",
        "circle-stroke-opacity": 0.55,
      },
    });
  }

  if (!map.getLayer("blackspot-moderate-ring")) {
    map.addLayer({
      id: "blackspot-moderate-ring",
      type: "circle",
      source: SOURCE_BLACKSPOTS,
      filter: ["==", ["get", "risk_level"], "Moderate"],
      paint: {
        "circle-radius": 15,
        "circle-color": "transparent",
        "circle-stroke-width": 2,
        "circle-stroke-color": "#EAB308",
        "circle-stroke-opacity": 0.8,
      },
    });
  }

  if (!map.getLayer("blackspot-selected-ring")) {
    map.addLayer({
      id: "blackspot-selected-ring",
      type: "circle",
      source: SOURCE_BLACKSPOTS,
      filter: ["==", ["get", "selected"], true],
      paint: {
        "circle-radius": 16,
        "circle-color": "transparent",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": isDark ? "#38BDF8" : "#0369A1",
      },
    });
  }

  if (!map.getLayer("blackspot-core")) {
    map.addLayer({
      id: "blackspot-core",
      type: "circle",
      source: SOURCE_BLACKSPOTS,
      paint: {
        "circle-radius": ["case", ["boolean", ["get", "selected"], false], 10, 8],
        "circle-color": ["get", "color"],
        "circle-stroke-width": 2.5,
        "circle-stroke-color": isDark ? "#0B0F14" : "#FFFFFF",
      },
    });
  }
}

function buildGeoJsonCollections(
  nodes: readonly BlackspotNode[],
  latestByNode: Readonly<Record<string, FusedTelemetryFrame>>,
  selectedNodeId: string
): {
  segments: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  points: GeoJSON.FeatureCollection<GeoJSON.Point>;
} {
  const segmentFeatures: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  const pointFeatures: GeoJSON.Feature<GeoJSON.Point>[] = [];

  for (const node of nodes) {
    const frame = latestByNode[node.node_id];
    const riskLevel: RiskLevel = frame?.ml_prediction.risk_level ?? "Low";
    const meta = RISK_METADATA[riskLevel];
    const selected = node.node_id === selectedNodeId;

    const safeCoords: [number, number][] =
      Array.isArray(node.segment_coordinates) && node.segment_coordinates.length >= 2
        ? node.segment_coordinates
        : [
            [node.longitude - 0.0022, node.latitude],
            [node.longitude, node.latitude],
            [node.longitude + 0.0022, node.latitude],
          ];

    segmentFeatures.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: safeCoords,
      },
      properties: {
        node_id: node.node_id,
        location_name: node.location_name,
        risk_level: riskLevel,
        color: meta.colorBright,
        selected,
      },
    });

    pointFeatures.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [node.longitude, node.latitude],
      },
      properties: {
        node_id: node.node_id,
        location_name: node.location_name,
        risk_level: riskLevel,
        color: meta.colorBright,
        selected,
        confidence: frame?.ml_prediction.confidence ?? 0,
      },
    });
  }

  return {
    segments: { type: "FeatureCollection", features: segmentFeatures },
    points: { type: "FeatureCollection", features: pointFeatures },
  };
}

export function TacticalGisMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const mapReadyRef = useRef(false);
  const appliedThemeRef = useRef<ThemeMode>(useTrafficStore.getState().theme);
  const fallbackActiveRef = useRef(false);
  const [mapFailed, setMapFailed] = useState(false);

  const nodes = useTrafficStore((s) => s.nodes);
  const latestByNode = useTrafficStore((s) => s.latestByNode);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const theme = useTrafficStore((s) => s.theme);
  const setSelectedNodeId = useTrafficStore((s) => s.setSelectedNodeId);

  const hasUrgentNode = useMemo(() => {
    return nodes.some((n) => {
      const r = latestByNode[n.node_id]?.ml_prediction.risk_level;
      return r === "High" || r === "Critical";
    });
  }, [nodes, latestByNode]);

  // 1. Initialize MapLibre GL JS ONCE (zero remount on telemetry ticks or theme changes)
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const initialTheme = useTrafficStore.getState().theme;
    appliedThemeRef.current = initialTheme;
    fallbackActiveRef.current = false;

    try {
      const map = new maplibregl.Map({
        container,
        style: OPENFREEMAP_STYLES[initialTheme],
        center: SURABAYA_DEFAULT_CENTER,
        zoom: SURABAYA_DEFAULT_ZOOM,
        attributionControl: { compact: true },
      });

      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), "top-right");

      map.on("style.load", () => {
        const currentTheme = useTrafficStore.getState().theme;
        if (appliedThemeRef.current !== currentTheme) {
          appliedThemeRef.current = currentTheme;
          mapReadyRef.current = false;
          fallbackActiveRef.current = false;
          map.setStyle(OPENFREEMAP_STYLES[currentTheme]);
          return;
        }
        mapReadyRef.current = true;
        attachTacticalOverlays(map, currentTheme);
      });

      // Fallback cleanly to inline style if OpenFreeMap is unreachable during offline field tests
      map.on("error", () => {
        if (!mapReadyRef.current && !fallbackActiveRef.current) {
          fallbackActiveRef.current = true;
          map.setStyle(buildOfflineFallbackStyle(useTrafficStore.getState().theme));
        }
      });

      map.on("click", "blackspot-core", (ev) => {
        const feature = ev.features?.[0];
        const clickedId = feature?.properties?.node_id;
        if (typeof clickedId === "string") {
          useTrafficStore.getState().setSelectedNodeId(clickedId);
        }
      });

      map.on("click", "corridor-segment-line", (ev) => {
        const feature = ev.features?.[0];
        const clickedId = feature?.properties?.node_id;
        if (typeof clickedId === "string") {
          useTrafficStore.getState().setSelectedNodeId(clickedId);
        }
      });

      map.on("mouseenter", "blackspot-core", () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", "blackspot-core", () => {
        map.getCanvas().style.cursor = "";
      });

      mapRef.current = map;
    } catch {
      setMapFailed(true);
    }

    return () => {
      mapReadyRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // 2. Push GeoJSON telemetry updates via source.setData (60 FPS, zero map remount)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const collections = buildGeoJsonCollections(nodes, latestByNode, selectedNodeId);
    const segSrc = map.getSource(SOURCE_SEGMENTS) as GeoJSONSource | undefined;
    const ptSrc = map.getSource(SOURCE_BLACKSPOTS) as GeoJSONSource | undefined;
    segSrc?.setData(collections.segments);
    ptSrc?.setData(collections.points);
  }, [nodes, latestByNode, selectedNodeId]);

  // 3. Switch OpenFreeMap Dark Command / Daylight Liberty basemap while preserving camera & map instance
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedThemeRef.current === theme) return;
    appliedThemeRef.current = theme;
    mapReadyRef.current = false;
    fallbackActiveRef.current = false;
    try {
      map.setStyle(OPENFREEMAP_STYLES[theme]);
    } catch {
      // Ignore if map is tearing down
    }
  }, [theme]);

  // 4. Pulse animation ONLY when at least one node is High or Critical & reduced motion is off
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !hasUrgentNode) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const animate = (now: number) => {
      if (mapRef.current && mapReadyRef.current) {
        const elapsed = ((now - start) % 1600) / 1600;
        const outerRadius = 14 + elapsed * 18;
        const outerOpacity = Math.max(0.05, (1 - elapsed) * 0.55);

        const secondPhase = ((now - start + 800) % 1600) / 1600;
        const critRadius = 16 + secondPhase * 24;
        const critOpacity = Math.max(0.05, (1 - secondPhase) * 0.65);

        try {
          mapRef.current.setPaintProperty("blackspot-pulse-outer", "circle-radius", outerRadius);
          mapRef.current.setPaintProperty("blackspot-pulse-outer", "circle-opacity", outerOpacity * 0.45);
          mapRef.current.setPaintProperty("blackspot-pulse-outer", "circle-stroke-opacity", outerOpacity);
          mapRef.current.setPaintProperty("blackspot-pulse-critical", "circle-radius", critRadius);
          mapRef.current.setPaintProperty("blackspot-pulse-critical", "circle-stroke-opacity", critOpacity);
        } catch {
          // Layer not ready yet
        }
      }
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [hasUrgentNode]);

  const handleSelectAndFocus = (node: BlackspotNode) => {
    setSelectedNodeId(node.node_id);
    if (mapRef.current && mapReadyRef.current) {
      mapRef.current.easeTo({
        center: [node.longitude, node.latitude],
        zoom: Math.max(mapRef.current.getZoom(), 14.2),
        duration: 450,
      });
    }
  };

  const handleRecenterAll = () => {
    if (!mapRef.current || !mapReadyRef.current) return;
    mapRef.current.easeTo({
      center: SURABAYA_DEFAULT_CENTER,
      zoom: SURABAYA_DEFAULT_ZOOM,
      duration: 450,
    });
  };

  const selectedNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];
  const selectedFrame = selectedNode ? latestByNode[selectedNode.node_id] : undefined;
  const selectedRisk: RiskLevel = selectedFrame?.ml_prediction.risk_level ?? "Low";
  const selectedSpeedCheck =
    selectedNode && selectedFrame
      ? evaluateSpeedCompliance(selectedFrame.features.St, selectedNode.speed_limit_kmh)
      : null;

  // Smoothly pan map when selected node or its coordinates change externally (e.g. adding/editing a field blackspot)
  const selectedLat = selectedNode?.latitude;
  const selectedLng = selectedNode?.longitude;
  const hasMountedFocusRef = useRef(false);
  useEffect(() => {
    if (!hasMountedFocusRef.current) {
      hasMountedFocusRef.current = true;
      return;
    }
    if (
      mapRef.current &&
      mapReadyRef.current &&
      typeof selectedLat === "number" &&
      typeof selectedLng === "number"
    ) {
      mapRef.current.easeTo({
        center: [selectedLng, selectedLat],
        zoom: Math.max(mapRef.current.getZoom(), 14.0),
        duration: 450,
      });
    }
  }, [selectedNodeId, selectedLat, selectedLng]);

  return (
    <section
      aria-label="Peta GIS Taktis Koridor Blackspot"
      className="relative flex flex-col w-full h-full min-h-[360px] lg:min-h-[540px] rounded-[6px] overflow-hidden border"
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Map Canvas */}
      <div
        ref={containerRef}
        className="w-full flex-1 min-h-[300px]"
        data-testid="gis-map-canvas"
      />

      {mapFailed ? (
        <div
          className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center"
          style={{ backgroundColor: "var(--bg-surface)" }}
        >
          <p className="text-sm font-semibold">WebGL peta tidak tersedia pada perangkat ini.</p>
          <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
            Pilih titik blackspot melalui daftar segmen di bawah untuk memantau telemetri.
          </p>
        </div>
      ) : null}

      {/* Overlay 1: Compact Risk Legend & Recenter Control (Top Left) */}
      <div
        className="absolute top-3 left-3 z-10 flex flex-col gap-2 max-w-[calc(100%-64px)] rounded-[6px] border px-3 py-2"
        style={{
          backgroundColor: "var(--bg-overlay)",
          borderColor: "var(--border-strong)",
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold tracking-wide uppercase" style={{ color: "var(--text-secondary)" }}>
            Koridor Surabaya / PENS
          </span>
          <button
            type="button"
            onClick={handleRecenterAll}
            className="text-xs font-medium px-2.5 py-1 min-h-[44px] rounded-[4px] border transition-colors"
            style={{
              backgroundColor: "var(--bg-elevated)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          >
            Reset Fokus
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
          {(["Low", "Moderate", "High", "Critical"] as RiskLevel[]).map((level) => (
            <span key={level} className="inline-flex items-center gap-1.5 font-medium">
              <span
                className="inline-block w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: RISK_METADATA[level].colorBright }}
                aria-hidden="true"
              />
              <span>{level}</span>
            </span>
          ))}
        </div>
        {selectedNode && selectedFrame ? (
          <div
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1 pt-1.5 border-t text-[11px] font-mono-num"
            style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
            data-testid="map-selected-segment-summary"
          >
            <strong style={{ color: "var(--text-primary)" }}>{selectedNode.node_id}</strong>
            <span style={{ color: RISK_METADATA[selectedRisk].colorBright }}>
              {selectedRisk} ({selectedFrame.ml_prediction.confidence.toFixed(0)}%)
            </span>
            <span>R:{selectedFrame.features.R.toFixed(1)}mm/j</span>
            <span>D:{selectedFrame.features.D}/{selectedNode.roi_distance_m}m</span>
            <span
              style={{
                color: selectedSpeedCheck?.isOverLimit
                  ? "var(--risk-high-ink)"
                  : undefined,
              }}
            >
              St:{selectedFrame.features.St.toFixed(1)}/{selectedNode.speed_limit_kmh}km/j
            </span>
          </div>
        ) : null}
      </div>

      {/* Overlay 2: Accessible Corridor Segment Selector Strip (Bottom) */}
      <div
        className="border-t px-2.5 py-2"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5 px-0.5">
          <span className="text-xs font-semibold" style={{ color: "var(--text-secondary)" }}>
            Titik Blackspot Aktif ({nodes.length})
          </span>
          {selectedNode ? (
            <span className="font-mono-num text-[11px]" style={{ color: "var(--text-muted)" }}>
              {selectedNode.latitude.toFixed(4)}, {selectedNode.longitude.toFixed(4)}
            </span>
          ) : null}
        </div>
        <div
          className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2"
          role="listbox"
          aria-label="Pilih titik blackspot"
        >
          {nodes.map((node) => {
            const frame = latestByNode[node.node_id];
            const risk: RiskLevel = frame?.ml_prediction.risk_level ?? "Low";
            const isSelected = node.node_id === selectedNodeId;
            const riskColor = RISK_METADATA[risk].colorBright;

            return (
              <button
                key={node.node_id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelectAndFocus(node)}
                className="flex items-center justify-between gap-2 text-left px-2.5 py-2 min-h-[44px] rounded-[4px] border transition-colors"
                style={{
                  backgroundColor: isSelected ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                  borderColor: isSelected ? "var(--accent-signal)" : "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="inline-block w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: riskColor }}
                      aria-hidden="true"
                    />
                    <span className="font-mono-num text-xs font-semibold truncate">
                      {node.node_id}
                    </span>
                  </div>
                  <p className="text-[11px] truncate mt-0.5" style={{ color: "var(--text-secondary)" }}>
                    {node.location_name}
                  </p>
                </div>
                <span
                  className="inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 px-1.5 py-0.5 rounded-[3px]"
                  style={{
                    color:
                      risk === "Low"
                        ? "var(--risk-low-ink)"
                        : risk === "Moderate"
                          ? "var(--risk-moderate-ink)"
                          : risk === "High"
                            ? "var(--risk-high-ink)"
                            : "var(--risk-critical-ink)",
                    backgroundColor:
                      risk === "Low"
                        ? "var(--risk-low-bg)"
                        : risk === "Moderate"
                          ? "var(--risk-moderate-bg)"
                          : risk === "High"
                            ? "var(--risk-high-bg)"
                            : "var(--risk-critical-bg)",
                  }}
                >
                  <RiskIcon level={risk} size={12} />
                  <span>{RISK_METADATA[risk].shortCode}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
