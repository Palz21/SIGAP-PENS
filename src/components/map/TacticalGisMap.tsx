"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import maplibregl, {
  type GeoJSONSource,
  type Map as MapLibreMap,
  type StyleSpecification,
} from "maplibre-gl";
import {
  CompassNorthIcon,
  Cube3dIcon,
  ExpandFrameIcon,
  LayersStackIcon,
  MinusZoomIcon,
  PlusZoomIcon,
  ShrinkFrameIcon,
} from "@/components/icons/TacticalIcons";
import { PublicMapPanel } from "@/components/public/PublicMapPanel";
import { RiskIcon } from "@/components/ui/RiskBadge";
import {
  RISK_METADATA,
  SURABAYA_DEFAULT_CENTER,
  SURABAYA_DEFAULT_ZOOM,
} from "@/config/blackspots";
import { evaluateSpeedCompliance } from "@/lib/fusionEngine";
import {
  buildCameraFovConePolygon,
  buildCirclePolygon,
  computeSegmentBearingDeg,
} from "@/lib/geoSpatial";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { BlackspotNode, FusedTelemetryFrame, RiskLevel, ThemeMode } from "@/types/telemetry";

const SOURCE_RISK_BUFFERS = "risk-buffer-zones";
const SOURCE_CAMERA_FOV = "camera-fov-cones";
const SOURCE_SEGMENTS = "corridor-segments";
const SOURCE_BLACKSPOTS = "blackspot-points";
const SOURCE_USER_LOCATION = "user-geolocation";

interface GisLayerVisibility {
  corridors: boolean;
  buffers: boolean;
  fov: boolean;
  buildings3d: boolean;
}

const DEFAULT_LAYERS: GisLayerVisibility = {
  corridors: true,
  buffers: true,
  fov: true,
  buildings3d: true,
};

// 100% free, API-keyless OpenStreetMap vector basemaps via OpenFreeMap
const OPENFREEMAP_STYLES: Record<ThemeMode, string> = {
  dark: "https://tiles.openfreemap.org/styles/dark",
  daylight: "https://tiles.openfreemap.org/styles/liberty",
};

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

function buildGeoJsonCollections(
  nodes: readonly BlackspotNode[],
  latestByNode: Readonly<Record<string, FusedTelemetryFrame>>,
  selectedNodeId: string,
  userLoc: { lat: number; lng: number } | null
): {
  buffers: GeoJSON.FeatureCollection<GeoJSON.Polygon>;
  fovs: GeoJSON.FeatureCollection<GeoJSON.Polygon>;
  segments: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  points: GeoJSON.FeatureCollection<GeoJSON.Point>;
  userLocation: GeoJSON.FeatureCollection<GeoJSON.Point>;
} {
  const bufferFeatures: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
  const fovFeatures: GeoJSON.Feature<GeoJSON.Polygon>[] = [];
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

    // Risk Buffer Zone (180m for High, 280m for Critical)
    if (riskLevel === "High" || riskLevel === "Critical") {
      const radiusM = riskLevel === "Critical" ? 280 : 180;
      bufferFeatures.push({
        type: "Feature",
        geometry: buildCirclePolygon(node.latitude, node.longitude, radiusM, 36),
        properties: {
          node_id: node.node_id,
          risk_level: riskLevel,
          color: meta.colorBright,
          radius_m: radiusM,
        },
      });
    }

    // Spatial Edge CV Camera FOV Cone scaled to calibrated ROI Δd meters
    const bearingDeg = computeSegmentBearingDeg(safeCoords, node.longitude, node.latitude);
    fovFeatures.push({
      type: "Feature",
      geometry: buildCameraFovConePolygon(
        node.latitude,
        node.longitude,
        node.roi_distance_m,
        bearingDeg,
        52,
        14
      ),
      properties: {
        node_id: node.node_id,
        roi_distance_m: node.roi_distance_m,
        selected,
      },
    });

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

    const shortLabel = node.location_name
      .replace(/^Jl\.\s+/i, "")
      .replace(/\s*\([^)]*\)\s*/g, "")
      .replace(/\s*-\s*Kertajaya$/i, "")
      .trim();

    pointFeatures.push({
      type: "Feature",
      geometry: {
        type: "Point",
        coordinates: [node.longitude, node.latitude],
      },
      properties: {
        node_id: node.node_id,
        location_name: node.location_name,
        short_label: shortLabel,
        risk_level: riskLevel,
        color: meta.colorBright,
        selected,
        confidence: frame?.ml_prediction.confidence ?? 0,
      },
    });
  }

  const userFeatures: GeoJSON.Feature<GeoJSON.Point>[] = userLoc
    ? [
        {
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [userLoc.lng, userLoc.lat],
          },
          properties: { label: "Lokasi Saya" },
        },
      ]
    : [];

  return {
    buffers: { type: "FeatureCollection", features: bufferFeatures },
    fovs: { type: "FeatureCollection", features: fovFeatures },
    segments: { type: "FeatureCollection", features: segmentFeatures },
    points: { type: "FeatureCollection", features: pointFeatures },
    userLocation: { type: "FeatureCollection", features: userFeatures },
  };
}

function computeAllNodesBounds(
  nodes: readonly BlackspotNode[]
): [[number, number], [number, number]] | null {
  let minLng = Number.POSITIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;
  let count = 0;

  const extend = (lng: number, lat: number) => {
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
    if (lng < minLng) minLng = lng;
    if (lat < minLat) minLat = lat;
    if (lng > maxLng) maxLng = lng;
    if (lat > maxLat) maxLat = lat;
    count += 1;
  };

  for (const node of nodes) {
    extend(node.longitude, node.latitude);
    if (Array.isArray(node.segment_coordinates)) {
      for (const pt of node.segment_coordinates) {
        if (Array.isArray(pt) && pt.length === 2) {
          extend(pt[0], pt[1]);
        }
      }
    }
  }

  if (count < 2 || minLng === maxLng || minLat === maxLat) return null;
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function applyLayerVisibility(map: MapLibreMap, layers: GisLayerVisibility): void {
  const setVis = (id: string, visible: boolean) => {
    if (map.getLayer(id)) {
      map.setLayoutProperty(id, "visibility", visible ? "visible" : "none");
    }
  };
  setVis("corridor-segment-outer-rim", layers.corridors);
  setVis("corridor-segment-casing", layers.corridors);
  setVis("corridor-segment-line", layers.corridors);
  setVis("risk-buffer-fill", layers.buffers);
  setVis("risk-buffer-outline", layers.buffers);
  setVis("camera-fov-fill", layers.fov);
  setVis("camera-fov-outline", layers.fov);
  setVis("building-3d", layers.buildings3d);
}

function attachTacticalOverlays(
  map: MapLibreMap,
  theme: ThemeMode,
  layers: GisLayerVisibility,
  userLoc: { lat: number; lng: number } | null
): void {
  const isDark = theme === "dark";
  const st = useTrafficStore.getState();
  const collections = buildGeoJsonCollections(
    st.nodes,
    st.latestByNode,
    st.selectedNodeId,
    userLoc
  );

  // 1. 3D Buildings (fill-extrusion) on OpenFreeMap openmaptiles vector source
  if (map.getSource("openmaptiles") && !map.getLayer("building-3d")) {
    const styleLayers = map.getStyle()?.layers ?? [];
    const firstSymbolLayerId = styleLayers.find((l) => l.type === "symbol")?.id;
    map.addLayer(
      {
        id: "building-3d",
        type: "fill-extrusion",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 13.5,
        filter: ["!", ["has", "hide_3d"]],
        paint: {
          "fill-extrusion-color": isDark ? "#1e293b" : "hsl(35, 8%, 85%)",
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 10],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": isDark ? 0.78 : 0.82,
        },
      },
      firstSymbolLayerId
    );
  }

  // 2. GeoJSON Sources
  const upsertSource = (id: string, data: GeoJSON.FeatureCollection) => {
    const existing = map.getSource(id) as GeoJSONSource | undefined;
    if (!existing) {
      map.addSource(id, { type: "geojson", data });
    } else {
      existing.setData(data);
    }
  };

  upsertSource(SOURCE_RISK_BUFFERS, collections.buffers);
  upsertSource(SOURCE_CAMERA_FOV, collections.fovs);
  upsertSource(SOURCE_SEGMENTS, collections.segments);
  upsertSource(SOURCE_BLACKSPOTS, collections.points);
  upsertSource(SOURCE_USER_LOCATION, collections.userLocation);

  // 3. Risk Buffer Zone (180m High / 280m Critical)
  if (!map.getLayer("risk-buffer-fill")) {
    map.addLayer({
      id: "risk-buffer-fill",
      type: "fill",
      source: SOURCE_RISK_BUFFERS,
      paint: {
        "fill-color": ["get", "color"],
        "fill-opacity": isDark ? 0.14 : 0.16,
      },
    });
  }

  if (!map.getLayer("risk-buffer-outline")) {
    map.addLayer({
      id: "risk-buffer-outline",
      type: "line",
      source: SOURCE_RISK_BUFFERS,
      paint: {
        "line-color": ["get", "color"],
        "line-width": 1.5,
        "line-dasharray": [3, 2],
        "line-opacity": 0.75,
      },
    });
  }

  // 4. Edge CV Camera FOV Cone (ROI Δd)
  if (!map.getLayer("camera-fov-fill")) {
    map.addLayer({
      id: "camera-fov-fill",
      type: "fill",
      source: SOURCE_CAMERA_FOV,
      paint: {
        "fill-color": isDark ? "#38BDF8" : "#0284C7",
        "fill-opacity": ["case", ["boolean", ["get", "selected"], false], 0.34, 0.2],
      },
    });
  }

  if (!map.getLayer("camera-fov-outline")) {
    map.addLayer({
      id: "camera-fov-outline",
      type: "line",
      source: SOURCE_CAMERA_FOV,
      paint: {
        "line-color": isDark ? "#7DD3FC" : "#0369A1",
        "line-width": 1.6,
        "line-opacity": 0.85,
      },
    });
  }

  // 5. Real Road Corridor Segments with high-contrast dual-theme casing
  if (!map.getLayer("corridor-segment-outer-rim")) {
    map.addLayer({
      id: "corridor-segment-outer-rim",
      type: "line",
      source: SOURCE_SEGMENTS,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": isDark ? "#CBD5E1" : "#0F172A",
        "line-width": ["case", ["boolean", ["get", "selected"], false], 12, 9],
        "line-opacity": isDark ? 0.65 : 0.82,
      },
    });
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
        "line-color": isDark ? "#070A0E" : "#FFFFFF",
        "line-width": ["case", ["boolean", ["get", "selected"], false], 9.5, 6.8],
        "line-opacity": isDark ? 0.94 : 0.92,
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
        "line-width": ["case", ["boolean", ["get", "selected"], false], 6, 4.2],
        "line-opacity": 0.98,
      },
    });
  }

  // 6. Blackspot Markers & Urgency Halos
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

  // 7. Anti-Overlap MapLibre Symbol Labels (only when style provides glyphs)
  if (Boolean(map.getStyle()?.glyphs) && !map.getLayer("blackspot-label")) {
    map.addLayer({
      id: "blackspot-label",
      type: "symbol",
      source: SOURCE_BLACKSPOTS,
      layout: {
        "text-field": ["concat", ["get", "node_id"], "\n", ["get", "short_label"]],
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-variable-anchor": ["top", "bottom", "left", "right"],
        "text-radial-offset": 1.25,
        "text-justify": "auto",
        "text-allow-overlap": false,
        "text-ignore-placement": false,
        "text-padding": 6,
      },
      paint: {
        "text-color": isDark ? "#F1F5F9" : "#090D12",
        "text-halo-color": isDark ? "#0B0F14" : "#FFFFFF",
        "text-halo-width": 1.8,
      },
    });
  }

  // 8. User Geolocation Marker (Public Lokasi Saya)
  if (!map.getLayer("user-location-halo")) {
    map.addLayer({
      id: "user-location-halo",
      type: "circle",
      source: SOURCE_USER_LOCATION,
      paint: {
        "circle-radius": 16,
        "circle-color": "#0EA5E9",
        "circle-opacity": 0.25,
      },
    });
  }

  if (!map.getLayer("user-location-dot")) {
    map.addLayer({
      id: "user-location-dot",
      type: "circle",
      source: SOURCE_USER_LOCATION,
      paint: {
        "circle-radius": 7,
        "circle-color": "#0284C7",
        "circle-stroke-width": 2.5,
        "circle-stroke-color": "#FFFFFF",
      },
    });
  }

  applyLayerVisibility(map, layers);
}

export function TacticalGisMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const mapReadyRef = useRef(false);
  const appliedThemeRef = useRef<ThemeMode>(useTrafficStore.getState().theme);
  const fallbackActiveRef = useRef(false);
  const hasInitialBoundsFitRef = useRef(false);
  const layerVisRef = useRef<GisLayerVisibility>(DEFAULT_LAYERS);
  const userLocRef = useRef<{ lat: number; lng: number } | null>(null);
  const layerMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const cursorRafRef = useRef<number | null>(null);
  const pendingCoordsRef = useRef<{ lat: number; lng: number; zoom: number } | null>(null);

  const [mapFailed, setMapFailed] = useState(false);
  const [is3d, setIs3d] = useState(false);
  const [bearingDeg, setBearingDeg] = useState(0);
  const [isExpanded, setIsExpanded] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);
  const [layers, setLayers] = useState<GisLayerVisibility>(DEFAULT_LAYERS);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [cursorMeta, setCursorMeta] = useState<{ lat: number; lng: number; zoom: number }>({
    lat: SURABAYA_DEFAULT_CENTER[1],
    lng: SURABAYA_DEFAULT_CENTER[0],
    zoom: SURABAYA_DEFAULT_ZOOM,
  });

  const nodes = useTrafficStore((s) => s.nodes);
  const latestByNode = useTrafficStore((s) => s.latestByNode);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);
  const theme = useTrafficStore((s) => s.theme);
  const accessMode = useTrafficStore((s) => s.accessMode);
  const setSelectedNodeId = useTrafficStore((s) => s.setSelectedNodeId);

  const isPublic = accessMode === "PUBLIC";

  const hasUrgentNode = useMemo(() => {
    return nodes.some((n) => {
      const r = latestByNode[n.node_id]?.ml_prediction.risk_level;
      return r === "High" || r === "Critical";
    });
  }, [nodes, latestByNode]);

  useEffect(() => {
    layerVisRef.current = layers;
  }, [layers]);

  useEffect(() => {
    userLocRef.current = userLocation;
  }, [userLocation]);

  // 1. Initialize MapLibre GL JS ONCE (zero remount across OPERATOR <-> PUBLIC, theme, or telemetry ticks)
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

      map.addControl(new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }), "bottom-right");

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
        attachTacticalOverlays(map, currentTheme, layerVisRef.current, userLocRef.current);

        // Frame all blackspot corridors proportionally on first load
        if (!hasInitialBoundsFitRef.current) {
          hasInitialBoundsFitRef.current = true;
          const initialBounds = computeAllNodesBounds(useTrafficStore.getState().nodes);
          if (initialBounds) {
            map.fitBounds(initialBounds, {
              padding: { top: 72, right: 72, bottom: 56, left: 72 },
              maxZoom: 14.4,
              duration: 0,
            });
          }
        }
      });

      map.on("error", () => {
        if (!mapReadyRef.current && !fallbackActiveRef.current) {
          fallbackActiveRef.current = true;
          map.setStyle(buildOfflineFallbackStyle(useTrafficStore.getState().theme));
        }
      });

      const scheduleCursorUpdate = (lat: number, lng: number, zoom: number) => {
        pendingCoordsRef.current = { lat, lng, zoom };
        if (cursorRafRef.current !== null) return;
        cursorRafRef.current = window.requestAnimationFrame(() => {
          cursorRafRef.current = null;
          if (pendingCoordsRef.current) {
            setCursorMeta(pendingCoordsRef.current);
          }
        });
      };

      map.on("mousemove", (ev) => {
        scheduleCursorUpdate(ev.lngLat.lat, ev.lngLat.lng, map.getZoom());
      });

      map.on("moveend", () => {
        const center = map.getCenter();
        scheduleCursorUpdate(center.lat, center.lng, map.getZoom());
        setBearingDeg(Math.round(map.getBearing()));
      });

      map.on("rotate", () => {
        setBearingDeg(Math.round(map.getBearing()));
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

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            mapRef.current?.resize();
          })
        : null;
    resizeObserver?.observe(container);

    return () => {
      resizeObserver?.disconnect();
      if (cursorRafRef.current !== null) {
        window.cancelAnimationFrame(cursorRafRef.current);
        cursorRafRef.current = null;
      }
      mapReadyRef.current = false;
      mapRef.current?.remove();
      mapRef.current = null;
    };
  }, []);

  // 2. Push GeoJSON telemetry updates via source.setData (60 FPS, zero map remount)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    const collections = buildGeoJsonCollections(nodes, latestByNode, selectedNodeId, userLocation);
    (map.getSource(SOURCE_RISK_BUFFERS) as GeoJSONSource | undefined)?.setData(collections.buffers);
    (map.getSource(SOURCE_CAMERA_FOV) as GeoJSONSource | undefined)?.setData(collections.fovs);
    (map.getSource(SOURCE_SEGMENTS) as GeoJSONSource | undefined)?.setData(collections.segments);
    (map.getSource(SOURCE_BLACKSPOTS) as GeoJSONSource | undefined)?.setData(collections.points);
    (map.getSource(SOURCE_USER_LOCATION) as GeoJSONSource | undefined)?.setData(
      collections.userLocation
    );
  }, [nodes, latestByNode, selectedNodeId, userLocation]);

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

  // 4. Sync Layer Switcher visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReadyRef.current) return;
    applyLayerVisibility(map, layers);
  }, [layers]);

  // 5. Resize MapLibre cleanly when switching OPERATOR <-> PUBLIC or Expanded state
  useEffect(() => {
    const timer = window.setTimeout(() => {
      mapRef.current?.resize();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [accessMode, isExpanded]);

  // 6. Close Layer Switcher popover or Expanded map on Escape / outside click
  useEffect(() => {
    if (!layerMenuOpen && !isExpanded) return;
    const handleKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        if (layerMenuOpen) {
          setLayerMenuOpen(false);
        } else if (isExpanded) {
          setIsExpanded(false);
        }
      }
    };
    const handleOutside = (ev: MouseEvent) => {
      if (
        layerMenuOpen &&
        layerMenuWrapRef.current &&
        ev.target instanceof Node &&
        !layerMenuWrapRef.current.contains(ev.target)
      ) {
        setLayerMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("mousedown", handleOutside);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("mousedown", handleOutside);
    };
  }, [layerMenuOpen, isExpanded]);

  // 7. Pulse animation ONLY when at least one node is High or Critical & reduced motion is off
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
          mapRef.current.setPaintProperty(
            "blackspot-pulse-outer",
            "circle-opacity",
            outerOpacity * 0.45
          );
          mapRef.current.setPaintProperty(
            "blackspot-pulse-outer",
            "circle-stroke-opacity",
            outerOpacity
          );
          mapRef.current.setPaintProperty("blackspot-pulse-critical", "circle-radius", critRadius);
          mapRef.current.setPaintProperty(
            "blackspot-pulse-critical",
            "circle-stroke-opacity",
            critOpacity
          );
        } catch {
          // Layer settling
        }
      }
      rafId = window.requestAnimationFrame(animate);
    };

    rafId = window.requestAnimationFrame(animate);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [hasUrgentNode]);

  const handleSelectAndFocus = useCallback(
    (node: BlackspotNode) => {
      setSelectedNodeId(node.node_id);
      if (mapRef.current && mapReadyRef.current) {
        mapRef.current.easeTo({
          center: [node.longitude, node.latitude],
          zoom: Math.max(mapRef.current.getZoom(), 15.5),
          duration: 450,
        });
      }
    },
    [setSelectedNodeId]
  );

  const handleUserLocationFound = useCallback((coords: { lat: number; lng: number }) => {
    setUserLocation(coords);
  }, []);

  const handleRecenterAll = () => {
    if (!mapRef.current || !mapReadyRef.current) return;
    const bounds = computeAllNodesBounds(nodes);
    if (bounds) {
      mapRef.current.fitBounds(bounds, {
        padding: { top: 72, right: 72, bottom: 56, left: 72 },
        maxZoom: 14.4,
        bearing: 0,
        pitch: is3d ? 45 : 0,
        duration: 500,
      });
      return;
    }
    mapRef.current.easeTo({
      center: SURABAYA_DEFAULT_CENTER,
      zoom: SURABAYA_DEFAULT_ZOOM,
      bearing: 0,
      pitch: is3d ? 45 : 0,
      duration: 450,
    });
  };

  // Listen for direct flyTo requests from Row 2 Quick Switcher & Global Hazard Badge
  useEffect(() => {
    const onFocusNode = (ev: Event) => {
      const customEv = ev as CustomEvent<{ nodeId?: string }>;
      const targetId = customEv.detail?.nodeId;
      if (!targetId || !mapRef.current || !mapReadyRef.current) return;
      const target = useTrafficStore
        .getState()
        .nodes.find((n) => n.node_id === targetId);
      if (!target) return;
      mapRef.current.flyTo({
        center: [target.longitude, target.latitude],
        zoom: Math.max(mapRef.current.getZoom(), 15.5),
        duration: 550,
        essential: true,
      });
    };
    window.addEventListener("sigap:focus-node", onFocusNode);
    return () => window.removeEventListener("sigap:focus-node", onFocusNode);
  }, []);

  const handleToggle3d = () => {
    const next3d = !is3d;
    setIs3d(next3d);
    if (next3d) {
      setLayers((prev) => ({ ...prev, buildings3d: true }));
    }
    if (mapRef.current && mapReadyRef.current) {
      mapRef.current.easeTo({
        pitch: next3d ? 45 : 0,
        bearing: next3d ? -14 : 0,
        zoom: next3d ? Math.max(mapRef.current.getZoom(), 15.2) : mapRef.current.getZoom(),
        duration: 480,
      });
    }
  };

  const handleResetNorth = () => {
    if (!mapRef.current || !mapReadyRef.current) return;
    setIs3d(false);
    mapRef.current.easeTo({ bearing: 0, pitch: 0, duration: 350 });
  };

  const toggleLayer = (key: keyof GisLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const selectedNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];
  const selectedFrame = selectedNode ? latestByNode[selectedNode.node_id] : undefined;
  const selectedRisk: RiskLevel = selectedFrame?.ml_prediction.risk_level ?? "Low";
  const selectedSpeedEval =
    selectedNode && selectedFrame
      ? evaluateSpeedCompliance(selectedFrame.features.St, selectedNode.speed_limit_kmh)
      : null;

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
        zoom: Math.max(mapRef.current.getZoom(), 15.2),
        duration: 450,
      });
    }
  }, [selectedNodeId, selectedLat, selectedLng]);

  const sectionHeightClass = isExpanded
    ? "fixed inset-2 z-50 h-[calc(100dvh-16px)]"
    : isPublic
      ? "relative flex-1 min-h-[420px] md:min-h-[calc(100dvh-96px)]"
      : "relative h-full min-h-[380px] lg:min-h-[540px]";

  return (
    <section
      aria-label="Peta GIS Taktis Koridor Blackspot"
      className={`${sectionHeightClass} flex flex-col w-full rounded-[6px] overflow-hidden border`}
      style={{
        backgroundColor: "var(--bg-surface)",
        borderColor: isExpanded ? "var(--accent-signal)" : "var(--border-subtle)",
      }}
    >
      {/* Map Canvas Container */}
      <div className="relative flex-1 w-full min-h-[340px] md:min-h-[400px] flex flex-col">
        <div
          ref={containerRef}
          className="w-full flex-1 min-h-[340px]"
          data-testid="gis-map-canvas"
        />

        {mapFailed ? (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center z-10"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            <p className="text-sm font-semibold">WebGL peta tidak tersedia pada perangkat ini.</p>
            <p className="mt-1 text-xs" style={{ color: "var(--text-secondary)" }}>
              Pilih titik blackspot melalui daftar segmen untuk memantau kondisi lalu lintas.
            </p>
          </div>
        ) : null}

        {/* Operator Top-Left Compact Risk Legend & Segment Readout */}
        {!isPublic ? (
          <div
            className="gis-hud-glass absolute top-3 left-3 z-10 flex flex-col gap-2 max-w-[calc(100%-74px)] rounded-[6px] border px-3 py-2"
            style={{
              borderColor: "var(--border-strong)",
            }}
          >
            <div className="flex items-center justify-between gap-3">
              <span
                className="text-xs font-semibold tracking-wide uppercase"
                style={{ color: "var(--text-secondary)" }}
              >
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
                <span>
                  D:{selectedFrame.features.D}/{selectedNode.roi_distance_m}m
                </span>
                <span
                  style={{
                    color: selectedSpeedEval?.isOverLimit
                      ? "var(--risk-critical-ink)"
                      : "var(--text-secondary)",
                    fontWeight: selectedSpeedEval?.isOverLimit ? 700 : 400,
                  }}
                >
                  St:{selectedFrame.features.St.toFixed(1)}/{selectedNode.speed_limit_kmh}km/j
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* GIS Cartographic HUD Controls (Top-Right Rail, all >= 44x44px) */}
        <div
          className="absolute top-3 right-3 z-20 flex flex-col gap-1.5"
          aria-label="Kontrol kartografi peta GIS"
        >
          <div
            className="gis-hud-glass rounded-[6px] border overflow-hidden flex flex-col"
            style={{ borderColor: "var(--border-strong)" }}
          >
            <button
              type="button"
              data-testid="gis-zoom-in-btn"
              aria-label="Perbesar peta"
              onClick={() => mapRef.current?.zoomIn({ duration: 220 })}
              className="w-[44px] h-[44px] flex items-center justify-center border-b transition-colors"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              <PlusZoomIcon size={17} />
            </button>
            <button
              type="button"
              data-testid="gis-zoom-out-btn"
              aria-label="Perkecil peta"
              onClick={() => mapRef.current?.zoomOut({ duration: 220 })}
              className="w-[44px] h-[44px] flex items-center justify-center border-b transition-colors"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              <MinusZoomIcon size={17} />
            </button>
            <button
              type="button"
              data-testid="gis-reset-north-btn"
              aria-label="Arahkan ulang kompas ke utara"
              onClick={handleResetNorth}
              className="w-[44px] h-[44px] flex items-center justify-center border-b transition-colors"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
            >
              <span
                className="inline-flex transition-transform duration-150"
                style={{ transform: `rotate(${-bearingDeg}deg)` }}
              >
                <CompassNorthIcon size={17} />
              </span>
            </button>
            <button
              type="button"
              data-testid="gis-toggle-3d-btn"
              aria-pressed={is3d}
              aria-label={is3d ? "Kembali ke tampilan peta 2D" : "Aktifkan tampilan bangunan 3D (pitch 45 derajat)"}
              onClick={handleToggle3d}
              className="w-[44px] h-[44px] flex flex-col items-center justify-center border-b text-[10px] font-mono-num font-bold leading-none gap-0.5 transition-colors"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: is3d ? "var(--accent-signal-bg)" : "transparent",
                color: is3d ? "var(--accent-signal-ink)" : "var(--text-primary)",
              }}
            >
              <Cube3dIcon size={14} />
              <span>{is3d ? "3D" : "2D"}</span>
            </button>
            <button
              type="button"
              data-testid="gis-expand-map-btn"
              aria-pressed={isExpanded}
              aria-label={isExpanded ? "Perkecil peta ke ukuran normal" : "Perluas peta layar penuh"}
              onClick={() => setIsExpanded((v) => !v)}
              className="w-[44px] h-[44px] flex items-center justify-center transition-colors"
              style={{
                backgroundColor: isExpanded ? "var(--accent-signal-bg)" : "transparent",
                color: isExpanded ? "var(--accent-signal-ink)" : "var(--text-primary)",
              }}
            >
              {isExpanded ? <ShrinkFrameIcon size={16} /> : <ExpandFrameIcon size={16} />}
            </button>
          </div>

          {/* Interactive Layer Switcher Button & Popover */}
          <div ref={layerMenuWrapRef} className="relative">
            <button
              type="button"
              data-testid="gis-layer-switcher-btn"
              aria-expanded={layerMenuOpen}
              aria-controls="gis-layer-popover"
              aria-label="Atur layer spasial peta GIS"
              onClick={() => setLayerMenuOpen((v) => !v)}
              className="gis-hud-glass w-[44px] h-[44px] rounded-[6px] border flex items-center justify-center transition-colors"
              style={{
                borderColor: layerMenuOpen ? "var(--accent-signal)" : "var(--border-strong)",
                color: layerMenuOpen ? "var(--accent-signal-ink)" : "var(--text-primary)",
              }}
            >
              <LayersStackIcon size={17} />
            </button>

            {layerMenuOpen ? (
              <div
                id="gis-layer-popover"
                data-testid="gis-layer-popover"
                role="dialog"
                aria-label="Pengaturan Layer Peta GIS"
                className="absolute right-[52px] top-0 w-[240px] rounded-[6px] border p-2.5 flex flex-col gap-1.5 z-30"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-strong)",
                }}
              >
                <div
                  className="flex items-center justify-between pb-1.5 border-b text-[11px] font-semibold uppercase tracking-wide"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
                >
                  <span>Layer Spasial GIS</span>
                  <span className="font-mono-num text-[10px]" style={{ color: "var(--text-muted)" }}>
                    Esc
                  </span>
                </div>

                {(
                  [
                    { key: "corridors", label: "Koridor Risiko Jalan" },
                    { key: "buffers", label: "Zona Buffer (180m-280m)" },
                    { key: "fov", label: "Kerucut FOV Kamera (ROI Δd)" },
                    { key: "buildings3d", label: "Bangunan 3D" },
                  ] as Array<{ key: keyof GisLayerVisibility; label: string }>
                ).map((item) => {
                  const active = layers[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="switch"
                      aria-checked={active}
                      data-testid={`layer-toggle-${item.key}`}
                      onClick={() => toggleLayer(item.key)}
                      className="w-full min-h-[44px] px-2.5 rounded-[4px] border flex items-center justify-between gap-2 text-left text-xs font-medium"
                      style={{
                        backgroundColor: active ? "var(--accent-signal-bg)" : "var(--bg-elevated)",
                        borderColor: active ? "var(--accent-signal)" : "var(--border-subtle)",
                        color: active ? "var(--accent-signal-ink)" : "var(--text-secondary)",
                      }}
                    >
                      <span>{item.label}</span>
                      <span className="font-mono-num text-[10px] font-bold">
                        {active ? "ON" : "OFF"}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

        {/* Live Cursor Coordinates & Zoom HUD (IBM Plex Mono tabular-nums) */}
        <div
          data-testid="gis-cursor-coords"
          className="absolute bottom-2 left-2 z-10 px-2.5 py-1 rounded-[4px] border font-mono-num text-[11px] pointer-events-none"
          style={{
            backgroundColor: "var(--bg-overlay)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-secondary)",
          }}
        >
          {cursorMeta.lat.toFixed(4)}, {cursorMeta.lng.toFixed(4)} | Z{cursorMeta.zoom.toFixed(1)}
        </div>
      </div>

      {/* Mode Publik: Single Unified Floating Panel (Desktop Left Overlay / Mobile Docked Card) */}
      {isPublic ? (
        <PublicMapPanel
          onFocusNode={handleSelectAndFocus}
          onUserLocationFound={handleUserLocationFound}
        />
      ) : null}

      {/* Mode Operator: Accessible Corridor Segment Selector Strip (Bottom) */}
      {!isPublic ? (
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
                    <p
                      className="text-[11px] truncate mt-0.5 m-0"
                      style={{ color: "var(--text-secondary)" }}
                    >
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
      ) : null}
    </section>
  );
}
