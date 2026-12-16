"use client";

import { useCallback, useEffect, useState } from "react";
import {
  buildUnavailableSnapshot,
  evaluateSnapshotAvailability,
  fetchAmbientWeatherDeduped,
  getCachedWeather,
  isValidCoordinate,
  roundCoord3,
  WEATHER_CACHE_TTL_MS,
} from "@/lib/weather/ambientWeatherClient";
import { useTrafficStore } from "@/store/useTrafficStore";
import type { AmbientWeatherSnapshot } from "@/types/weather";

export interface UseAmbientWeatherOptions {
  /**
   * Optional transient user coordinates provided ONLY after the user explicitly clicks
   * "Lokasi Saya". Rounded to 3 decimals before API request and never saved to localStorage.
   */
  overrideCoords?: { lat: number; lng: number } | null;
}

export interface UseAmbientWeatherResult {
  snapshot: AmbientWeatherSnapshot | null;
  loading: boolean;
  retry: () => void;
  isUsingUserLocation: boolean;
  targetLabel: string;
}

export function useAmbientWeather(
  options?: UseAmbientWeatherOptions
): UseAmbientWeatherResult {
  const overrideCoords = options?.overrideCoords ?? null;
  const nodes = useTrafficStore((s) => s.nodes);
  const selectedNodeId = useTrafficStore((s) => s.selectedNodeId);

  const selectedNode = nodes.find((n) => n.node_id === selectedNodeId) ?? nodes[0];

  const isUsingUserLocation = Boolean(
    overrideCoords && isValidCoordinate(overrideCoords.lat, overrideCoords.lng)
  );

  const rawLat = isUsingUserLocation ? overrideCoords!.lat : selectedNode?.latitude;
  const rawLng = isUsingUserLocation ? overrideCoords!.lng : selectedNode?.longitude;
  const hasValidCoords = isValidCoordinate(rawLat, rawLng);

  // Round user geolocation to 3 decimals for privacy; keep node coords as rounded 3-decimal query too
  const targetLat = hasValidCoords
    ? isUsingUserLocation
      ? roundCoord3(rawLat as number)
      : (rawLat as number)
    : null;
  const targetLng = hasValidCoords
    ? isUsingUserLocation
      ? roundCoord3(rawLng as number)
      : (rawLng as number)
    : null;

  const targetLabel = isUsingUserLocation
    ? "Lokasi Anda (GPS)"
    : selectedNode
      ? `${selectedNode.node_id} - ${selectedNode.location_name}`
      : "Titik pantau";

  const [snapshot, setSnapshot] = useState<AmbientWeatherSnapshot | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshNonce, setRefreshNonce] = useState<number>(0);

  const retry = useCallback(() => {
    setRefreshNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (targetLat === null || targetLng === null) {
      setLoading(false);
      setSnapshot(
        buildUnavailableSnapshot({
          latitude: 0,
          longitude: 0,
          errorMessage: "Koordinat titik pantau belum valid.",
        })
      );
      return;
    }

    const persistToStorage = !isUsingUserLocation;
    const isManualRetry = refreshNonce > 0;
    let active = true;
    const controller = new AbortController();

    const runFetch = async (forceRefresh: boolean) => {
      if (!forceRefresh) {
        const cached = getCachedWeather(targetLat, targetLng, Date.now(), persistToStorage);
        if (cached && cached.isFreshTtl) {
          if (active) {
            setSnapshot(cached.snapshot);
            setLoading(false);
          }
          return;
        }
      }

      if (active) setLoading(true);
      const result = await fetchAmbientWeatherDeduped({
        latitude: targetLat,
        longitude: targetLng,
        persistToStorage,
        forceRefresh,
        signal: controller.signal,
      });

      if (active && !controller.signal.aborted) {
        setSnapshot(result);
        setLoading(false);
      }
    };

    void runFetch(isManualRetry);

    // Passive refresh no faster than 10 minutes (TTL)
    const refreshInterval = window.setInterval(() => {
      void runFetch(false);
    }, WEATHER_CACHE_TTL_MS);

    // Re-evaluate local staleness every 60s without hitting the network
    const stalenessInterval = window.setInterval(() => {
      setSnapshot((prev) => (prev ? evaluateSnapshotAvailability(prev, Date.now()) : prev));
    }, 60_000);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(refreshInterval);
      window.clearInterval(stalenessInterval);
    };
  }, [targetLat, targetLng, isUsingUserLocation, refreshNonce]);

  return {
    snapshot,
    loading,
    retry,
    isUsingUserLocation,
    targetLabel,
  };
}
