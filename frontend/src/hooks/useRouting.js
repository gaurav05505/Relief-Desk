import { useEffect, useState } from 'react';

const OSRM_BASE_URL = 'https://router.project-osrm.org/route/v1/driving';

/**
 * Modular road-routing hook backed by OSRM.
 * Only populates route geometry, distance, and duration when the routing provider
 * returns a genuine road path; never synthesizes straight lines as road routes.
 */
export const useRouting = ({
  origin = null, // [longitude, latitude]
  destination = null, // [longitude, latitude]
  enabled = true,
} = {}) => {
  const [route, setRoute] = useState(null);
  const [loading, setLoading] = useState(false);

  const originLon = Array.isArray(origin) && origin.length === 2 ? origin[0] : null;
  const originLat = Array.isArray(origin) && origin.length === 2 ? origin[1] : null;
  const destLon = Array.isArray(destination) && destination.length === 2 ? destination[0] : null;
  const destLat = Array.isArray(destination) && destination.length === 2 ? destination[1] : null;

  useEffect(() => {
    if (
      !enabled ||
      typeof originLon !== 'number' ||
      typeof originLat !== 'number' ||
      typeof destLon !== 'number' ||
      typeof destLat !== 'number'
    ) {
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;

    const fetchRoute = async () => {
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      try {
        const url = `${OSRM_BASE_URL}/${originLon},${originLat};${destLon},${destLat}?overview=full&geometries=geojson`;
        const res = await fetch(url, { signal: controller.signal });
        if (!res.ok) throw new Error(`Routing status ${res.status}`);
        const json = await res.json();
        const first = json?.routes?.[0];
        const coords = first?.geometry?.coordinates;
        if (json?.code === 'Ok' && Array.isArray(coords) && coords.length >= 2) {
          if (!cancelled) {
            setRoute({
              // Convert GeoJSON [lon, lat] -> Leaflet [lat, lon]
              latLngs: coords.map(([lon, lat]) => [lat, lon]),
              distanceMeters: Math.round(first.distance || 0),
              durationSeconds: Math.round(first.duration || 0),
              provider: 'osrm',
            });
          }
        } else if (!cancelled) {
          setRoute(null);
        }
      } catch {
        if (!cancelled) {
          setRoute(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchRoute();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [enabled, originLon, originLat, destLon, destLat]);

  const hasInputs =
    enabled &&
    typeof originLon === 'number' &&
    typeof originLat === 'number' &&
    typeof destLon === 'number' &&
    typeof destLat === 'number';

  return {
    route: hasInputs ? route : null,
    loading: hasInputs ? loading : false,
  };
};
