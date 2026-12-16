const EARTH_RADIUS_M = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/**
 * Great-circle Haversine distance between two WGS84 points in meters.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

export function formatDistanceId(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return "0 m";
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

/**
 * Computes destination [lng, lat] from origin (lat, lng), geodesic distance in meters,
 * and clockwise bearing from true north in degrees.
 */
export function destinationPoint(
  lat: number,
  lng: number,
  distanceMeters: number,
  bearingDeg: number
): [number, number] {
  const angularDist = distanceMeters / EARTH_RADIUS_M;
  const brng = toRad(bearingDeg);
  const lat1 = toRad(lat);
  const lng1 = toRad(lng);

  const sinLat2 =
    Math.sin(lat1) * Math.cos(angularDist) +
    Math.cos(lat1) * Math.sin(angularDist) * Math.cos(brng);
  const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));

  const y = Math.sin(brng) * Math.sin(angularDist) * Math.cos(lat1);
  const x = Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2);
  const lng2 = lng1 + Math.atan2(y, x);

  return [Number(toDeg(lng2).toFixed(6)), Number(toDeg(lat2).toFixed(6))];
}

function bearingBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lng2 - lng1);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Estimates forward road tangent bearing (0..360 deg from North) at the blackspot
 * location along its segment_coordinates polyline.
 */
export function computeSegmentBearingDeg(
  coords: readonly [number, number][],
  nodeLng: number,
  nodeLat: number
): number {
  if (!Array.isArray(coords) || coords.length < 2) return 90;

  let closestIdx = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < coords.length; i++) {
    const pt = coords[i];
    if (!pt) continue;
    const d = (pt[0] - nodeLng) * (pt[0] - nodeLng) + (pt[1] - nodeLat) * (pt[1] - nodeLat);
    if (d < bestDist) {
      bestDist = d;
      closestIdx = i;
    }
  }

  const fromIdx = Math.max(0, closestIdx - 1);
  const toIdx = Math.min(coords.length - 1, closestIdx + 1);
  const start = coords[fromIdx]!;
  const end = coords[toIdx]!;
  if (start[0] === end[0] && start[1] === end[1]) return 90;

  return bearingBetween(start[1], start[0], end[1], end[0]);
}

/**
 * Builds a geodesic circle polygon around (lat, lng) for Risk Buffer Zones (180m High / 280m Critical).
 */
export function buildCirclePolygon(
  lat: number,
  lng: number,
  radiusMeters: number,
  steps = 36
): GeoJSON.Polygon {
  const safeRadius = Math.max(10, radiusMeters);
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * 360;
    ring.push(destinationPoint(lat, lng, safeRadius, angle));
  }
  if (ring.length > 0) {
    ring.push([...ring[0]!] as [number, number]);
  }
  return {
    type: "Polygon",
    coordinates: [ring],
  };
}

/**
 * Builds a spatial Edge CV Camera Field-of-View cone polygon anchored at [lng, lat]
 * extending to roiDistanceM meters along bearingDeg.
 */
export function buildCameraFovConePolygon(
  lat: number,
  lng: number,
  roiDistanceM: number,
  bearingDeg: number,
  fovDeg = 50,
  arcSteps = 14
): GeoJSON.Polygon {
  const safeRange = Math.max(5, roiDistanceM);
  const halfFov = fovDeg / 2;
  const origin: [number, number] = [Number(lng.toFixed(6)), Number(lat.toFixed(6))];
  const ring: [number, number][] = [origin];

  for (let i = 0; i <= arcSteps; i++) {
    const angle = (bearingDeg - halfFov + (i / arcSteps) * fovDeg + 360) % 360;
    ring.push(destinationPoint(lat, lng, safeRange, angle));
  }
  ring.push(origin);

  return {
    type: "Polygon",
    coordinates: [ring],
  };
}
