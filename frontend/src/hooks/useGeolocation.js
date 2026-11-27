import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Single-shot & on-demand browser geolocation hook.
 * Gracefully handles permission denials without blocking app workflows.
 */
export const useGeolocation = ({
  autoLocate = true,
  initialCoords = null, // [longitude, latitude]
  highAccuracy = true,
  timeout = 8000,
  maximumAge = 30000,
} = {}) => {
  const [coords, setCoords] = useState(() =>
    Array.isArray(initialCoords) && initialCoords.length === 2
      ? initialCoords
      : null,
  );
  const [accuracy, setAccuracy] = useState(null);
  const [status, setStatus] = useState(() =>
    Array.isArray(initialCoords) && initialCoords.length === 2 ? 'ready' : 'idle',
  );
  const [error, setError] = useState('');
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refreshLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      setError('Geolocation is not supported by this browser.');
      return Promise.resolve(null);
    }

    setStatus('locating');
    setError('');

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!mountedRef.current) return resolve(null);
          const nextCoords = [pos.coords.longitude, pos.coords.latitude];
          setCoords(nextCoords);
          setAccuracy(Math.round(pos.coords.accuracy || 0));
          setStatus('ready');
          resolve(nextCoords);
        },
        (geoErr) => {
          if (!mountedRef.current) return resolve(null);
          const denied = geoErr?.code === 1;
          setStatus(denied ? 'denied' : 'error');
          setError(
            denied
              ? 'Location permission denied. You can still submit reports manually.'
              : geoErr?.message || 'Unable to read GPS coordinates.',
          );
          resolve(null);
        },
        {
          enableHighAccuracy: highAccuracy,
          timeout,
          maximumAge,
        },
      );
    });
  }, [highAccuracy, maximumAge, timeout]);

  useEffect(() => {
    if (!autoLocate) return undefined;
    let cancelled = false;
    const trigger = async () => {
      await Promise.resolve();
      if (!cancelled) {
        await refreshLocation();
      }
    };
    trigger();
    return () => {
      cancelled = true;
    };
  }, [autoLocate, refreshLocation]);

  return {
    coordinates: coords,
    longitude: coords ? coords[0] : null,
    latitude: coords ? coords[1] : null,
    accuracy,
    status,
    error,
    refreshLocation,
  };
};
