import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, MapPin } from 'lucide-react';
import VictimMap from '../maps/VictimMap';
import { toLatLng } from '../maps/mapIcons';
import { useRouting } from '../../hooks/useRouting';
import {
  formatDistance,
  haversineDistanceMeters,
} from '../coordinator/coordinatorUtils';

const EmergencyMap = ({
  locationText = 'Near Bus Stand, Knowledge Park III, Greater Noida',
  userCoordinates = null, // [longitude, latitude]
  responderLocation = null, // [longitude, latitude] or { longitude, latitude }
  etaMinutes = null,
  isSimulated = false,
  lastResponderUpdate = null,
  responderArrived = false,
}) => {
  const responderCoords = Array.isArray(responderLocation)
    ? responderLocation
    : typeof responderLocation?.longitude === 'number' &&
        typeof responderLocation?.latitude === 'number'
      ? [responderLocation.longitude, responderLocation.latitude]
      : null;

  const { route } = useRouting({
    origin: responderCoords,
    destination: userCoordinates,
    enabled: Boolean(responderCoords && userCoordinates),
  });

  const [displayResponder, setDisplayResponder] = useState(responderCoords);
  const [zoomCommand, setZoomCommand] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const animationRef = useRef(0);
  useEffect(() => {
    if (!responderCoords) {
      const frame = requestAnimationFrame(() => setDisplayResponder(null));
      return () => cancelAnimationFrame(frame);
    }
    const from = displayResponder || responderCoords;
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion || !displayResponder) {
      const frame = requestAnimationFrame(() => setDisplayResponder(responderCoords));
      return () => cancelAnimationFrame(frame);
    }
    const started = performance.now();
    const duration = 1300;
    cancelAnimationFrame(animationRef.current);
    const animate = (now) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = t * (2 - t);
      setDisplayResponder([from[0] + (responderCoords[0] - from[0]) * eased, from[1] + (responderCoords[1] - from[1]) * eased]);
      if (t < 1) animationRef.current = requestAnimationFrame(animate);
    };
    animationRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animationRef.current);
    // display position is intentionally the animation start, while the socket coordinates are the target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [responderCoords?.[0], responderCoords?.[1]]);
  useEffect(() => {
    if (!lastResponderUpdate) return undefined;
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [lastResponderUpdate]);

  const resolvedEta =
    etaMinutes ||
    (route?.durationSeconds ? Math.max(1, Math.round(route.durationSeconds / 60)) : null);

  const gapMeters =
    route?.distanceMeters ?? haversineDistanceMeters(responderCoords, userCoordinates);
  const gapLabel = formatDistance(gapMeters);
  const fallbackResponder = toLatLng(displayResponder);
  const fallbackVictim = toLatLng(userCoordinates);
  const fallbackRoute = !route?.latLngs && fallbackResponder && fallbackVictim
    ? [fallbackResponder, fallbackVictim]
    : null;

  const staleSeconds = lastResponderUpdate ? Math.floor((now - lastResponderUpdate) / 1000) : null;

  return (
    <section
      aria-label="Emergency location and live map"
      className="w-full bg-[#111111] shrink-0 lg:flex lg:flex-col lg:flex-1"
    >
      {/* Rounded dark location bar */}
      <div className="bg-[#181818] rounded-t-[26px] px-4 py-3 flex items-start gap-2.5 border-b border-white/[0.04]">
        <MapPin
          className="w-[18px] h-[18px] text-[#FF8589] shrink-0 mt-0.5"
          strokeWidth={2.2}
          aria-hidden="true"
        />
        <p className="text-[12.5px] sm:text-[13px] leading-[1.35] font-normal text-[#C8C8C8]">
          {locationText}
        </p>
      </div>

      {/* Large dark map with rounded lower corners */}
      <div className="relative w-full h-[250px] sm:h-[290px] lg:flex-1 lg:min-h-[400px] bg-[#151618] rounded-b-[20px] lg:rounded-b-[26px] overflow-hidden">
        <VictimMap
          userCoordinates={userCoordinates}
          responderCoordinates={displayResponder}
          responderArrived={responderArrived}
          routeLatLngs={route?.latLngs || fallbackRoute}
          zoomCommand={zoomCommand}
          ariaLabel="Dark emergency map displaying user location and route"
        />

        <button type="button" onClick={() => setZoomCommand({ type: 'reset', id: Date.now() })} aria-label="Recenter map on you and the volunteer" className="absolute bottom-3 right-3 z-[450] min-h-12 min-w-12 border border-[#121212]/30 bg-[#F1ECE2] text-[#121212] flex items-center justify-center" title="Recenter map">
          <LocateFixed size={19} aria-hidden="true" />
        </button>

        {(gapLabel || (typeof resolvedEta === 'number' && resolvedEta > 0)) && (
          <div className="absolute top-3 left-3 z-[450] px-2.5 py-1 rounded-md bg-[#1B1D21]/90 border border-white/10 text-[10px] font-medium text-[#E5E5E5] pointer-events-none">
            {[
              gapLabel ? `${gapLabel} away` : null,
              typeof resolvedEta === 'number' && resolvedEta > 0
                ? isSimulated
                  ? `SIMULATED ETA ${resolvedEta} MIN`
                  : `ETA ${resolvedEta} min`
                : null,
            ]
              .filter(Boolean)
              .join(' • ')}
          </div>
        )}
        {fallbackRoute && (
          <div className="absolute top-3 right-3 z-[450] px-2 py-1 rounded-sm bg-[#F1ECE2]/95 border border-[#121212]/20 font-mono text-[9px] tracking-wide text-[#121212] pointer-events-none">
            APPROXIMATE ROUTE
          </div>
        )}
        {staleSeconds !== null && staleSeconds > 30 && (
          <div className="absolute bottom-3 left-3 z-[450] px-2 py-1 bg-[#121212]/90 text-[#F1ECE2] font-mono text-[9px] tracking-wide pointer-events-none">
            LAST UPDATE {staleSeconds} S AGO
          </div>
        )}

      </div>
    </section>
  );
};

export default EmergencyMap;
