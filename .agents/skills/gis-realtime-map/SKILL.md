---
name: gis-realtime-map
description: >-
  Use this skill when building or optimizing the interactive GIS map for
  real-time traffic blackspot monitoring, dynamic risk-level markers, basemap
  daylight/dark switching, and 60 FPS geospatial updates in MapLibre GL JS or
  Leaflet.
---

# GIS High-Frequency Rendering & Tactical Blackspot Mapping

Ensures the GIS Web Dashboard renders smoothly during live 1 Hz telemetry
updates and remains reliable during outdoor field tests and thesis defense.

## 1. Zero-Key / Field-Reliable Basemaps

Never depend exclusively on paid or rate-limited API keys that can fail mid-demo:
- Use open, reliable raster/vector basemaps (e.g., CartoDB Dark Matter / Voyager / Positron or OpenStreetMap standard tiles via MapLibre GL JS style spec) with graceful offline/error fallback styling.
- Provide a 1-click toggle between:
  - **Dark Command Mode** (control room / indoor demo — low eye strain, high contrast for risk markers).
  - **High-Contrast Daylight Mode** (outdoor field test under direct sunlight).

## 2. Canonical Risk Symbology (Tabel 3.2)

Map risk categories consistently across markers, halo pulses, legends, and drawers:
- `Low`: Green (`#16A34A` / `#22C55E`) — steady marker, no alarm pulse.
- `Moderate`: Yellow/Amber (`#EAB308` / `#FACC15`) — subtle ring indicator.
- `High`: Orange (`#EA580C` / `#F97316`) — prominent pulsing halo + priority badge.
- `Critical`: Red (`#DC2626` / `#EF4444`) — high-visibility double pulse + emergency ring.

Always pair color with text label/icon so status stays readable under glare and color-vision deficiency.

## 3. 60 FPS Real-Time Update Rules

1. **No Full-Map Remounts**: Initialize the map instance once. Update marker states via GeoJSON `source.setData(...)` or memoized marker refs—never recreate the map container on telemetry ticks.
2. **Throttled State Fan-Out**: Decouple high-frequency telemetry ingestion from React tree re-renders using selector subscriptions (e.g., Zustand shallow selectors) so updating one blackspot's telemetry does not re-render unrelated panels.
3. **Configurable Corridor Coordinates**: Default to realistic Surabaya / PENS corridor coordinates while allowing runtime coordinate editing or adding new blackspot nodes for actual field-test deployment.

## 4. Verification Checklist

- [ ] Map loads cleanly with zero missing API key errors or broken tiles.
- [ ] Rapid 1-second risk transitions (`Low → Moderate → High → Critical`) animate smoothly without flicker or layout shift.
- [ ] Map remains interactive (pan, zoom, marker click) on mobile/tablet touchscreens (390px–768px) with ≥44px touch targets.
