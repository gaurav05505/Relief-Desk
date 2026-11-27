import { useEffect, useRef, useState } from 'react';
import { haversineDistanceMeters } from '../components/coordinator/coordinatorUtils';

const MIN_EMIT_INTERVAL_MS = 6000;
const MIN_MOVE_METERS = 15;

/**
 * Watches browser geolocation and streams updates over an authenticated
 * volunteer Socket.IO connection ONLY when tracking is enabled (not offline).
 */
export const useLiveLocation = ({
  socket,
  enabled = false,
  onLocationSynced,
  onTrackingError,
} = {}) => {
  const [liveCoords, setLiveCoords] = useState(null);
  const [trackingState, setTrackingState] = useState('idle');
  const lastEmitRef = useRef({ time: 0, coords: null });

  useEffect(() => {
    if (!enabled || !socket) {
      return undefined;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      return undefined;
    }

    let cancelled = false;

    const emitPosition = (pos) => {
      if (cancelled || !socket.connected) return;
      const nextCoords = [pos.coords.longitude, pos.coords.latitude];
      setLiveCoords(nextCoords);

      const now = Date.now();
      const prev = lastEmitRef.current;
      const elapsed = now - prev.time;
      const moved = prev.coords
        ? haversineDistanceMeters(prev.coords, nextCoords)
        : Infinity;

      if (elapsed < MIN_EMIT_INTERVAL_MS && (moved === null || moved < MIN_MOVE_METERS)) {
        return;
      }

      lastEmitRef.current = { time: now, coords: nextCoords };
      socket.emit(
        'volunteer:location:update',
        { longitude: nextCoords[0], latitude: nextCoords[1] },
        (ack) => {
          if (cancelled) return;
          if (ack?.ok) {
            setTrackingState('streaming');
            onLocationSynced?.(ack.location, ack.locationUpdatedAt);
          } else if (ack?.code === 'VOLUNTEER_OFFLINE') {
            setTrackingState('stopped');
          } else if (ack?.message) {
            setTrackingState('error');
            onTrackingError?.(ack.message);
          }
        },
      );
    };

    const watchId = navigator.geolocation.watchPosition(
      emitPosition,
      (err) => {
        if (cancelled) return;
        setTrackingState(err?.code === 1 ? 'denied' : 'error');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 10000,
        timeout: 12000,
      },
    );

    const handleConnect = () => {
      lastEmitRef.current.time = 0;
      if (lastEmitRef.current.coords && !cancelled) {
        const [longitude, latitude] = lastEmitRef.current.coords;
        socket.emit('volunteer:location:update', { longitude, latitude });
      }
    };

    socket.on('connect', handleConnect);

    return () => {
      cancelled = true;
      navigator.geolocation.clearWatch(watchId);
      socket.off('connect', handleConnect);
    };
  }, [enabled, socket, onLocationSynced, onTrackingError]);

  return {
    liveCoordinates: enabled ? liveCoords : null,
    trackingState: enabled ? trackingState : 'stopped',
  };
};
