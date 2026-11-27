import React from 'react';
import { MapPin } from 'lucide-react';
import VictimMap from '../maps/VictimMap';
import { useRouting } from '../../hooks/useRouting';

const EmergencyMap = ({
  locationText = 'Near Bus Stand, Knowledge Park III, Greater Noida',
  userCoordinates = null, // [longitude, latitude]
  responderLocation = null, // [longitude, latitude] or { longitude, latitude }
  etaMinutes = null,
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

  const resolvedEta =
    etaMinutes ||
    (route?.durationSeconds ? Math.max(1, Math.round(route.durationSeconds / 60)) : null);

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
      <div className="relative w-full h-[195px] sm:h-[230px] lg:flex-1 lg:min-h-[340px] bg-[#151618] rounded-b-[20px] lg:rounded-b-[26px] overflow-hidden">
        <VictimMap
          userCoordinates={userCoordinates}
          responderCoordinates={responderCoords}
          routeLatLngs={route?.latLngs || null}
          ariaLabel="Dark emergency map displaying user location and route"
        />

        {/* Subtle ETA chip only when real ETA is provided */}
        {resolvedEta && (
          <div className="absolute top-3 left-3 z-[450] px-2.5 py-1 rounded-md bg-[#1B1D21]/90 border border-white/10 text-[10px] font-medium text-[#E5E5E5] pointer-events-none">
            ETA {resolvedEta} min
          </div>
        )}

        {/* Subtle bottom map scale accent matching reference */}
        <div
          aria-hidden="true"
          className="absolute bottom-2 left-1/2 -translate-x-1/2 z-[450] flex items-center gap-2 pointer-events-none opacity-70"
        >
          <span className="w-8 h-3 rounded bg-[#1B1D21]/85 border border-white/10" />
          <span className="w-20 h-[2px] bg-white/30 rounded-full" />
          <span className="w-8 h-3 rounded bg-[#1B1D21]/85 border border-white/10" />
        </div>
      </div>
    </section>
  );
};

export default EmergencyMap;
