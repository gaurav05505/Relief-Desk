import React from 'react';
import { ExternalLink, MapPin } from 'lucide-react';
import {
  formatDistance,
  haversineDistanceMeters,
} from '../coordinator/coordinatorUtils';
import VolunteerMap from '../maps/VolunteerMap';
import { useRouting } from '../../hooks/useRouting';

const VolunteerMapCard = ({
  volunteer,
  activeAssignment,
  liveCoordinates = null,
}) => {
  const incident = activeAssignment?.incidentId || null;
  const volCoords =
    Array.isArray(liveCoordinates) && liveCoordinates.length === 2
      ? liveCoordinates
      : volunteer?.location?.coordinates || null;
  const incCoords = incident?.location?.coordinates || null;

  const hasVol = Array.isArray(volCoords) && volCoords.length === 2;
  const hasInc = Array.isArray(incCoords) && incCoords.length === 2;

  const { route } = useRouting({
    origin: volCoords,
    destination: incCoords,
    enabled: Boolean(hasVol && hasInc),
  });
  const routeLatLngs = volunteer?.simulatedRouteLatLngs || route?.latLngs || null;

  const haversineMeters = haversineDistanceMeters(volCoords, incCoords);
  const routeDistanceLabel = route?.distanceMeters
    ? `${formatDistance(route.distanceMeters)} • ${Math.max(1, Math.round((route.durationSeconds || 0) / 60))} min`
    : formatDistance(haversineMeters);

  const displayLocation =
    incident?.locationText ||
    volunteer?.locationText ||
    (hasVol
      ? `${volCoords[1].toFixed(5)}, ${volCoords[0].toFixed(5)}`
      : volunteer?.organization?.region || 'Location unavailable');

  const navUrl = hasInc
    ? `https://www.google.com/maps/dir/?api=1&destination=${incCoords[1]},${incCoords[0]}`
    : null;

  return (
    <section
      aria-label="Volunteer location and assignment map"
      className="bg-[#181818] rounded-[24px] p-3.5 sm:p-4 shadow-[0_6px_16px_rgba(0,0,0,0.22)]"
    >
      <div className="flex items-start justify-between gap-2 pb-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <MapPin
            className="w-[18px] h-[18px] text-[#FF8589] shrink-0 mt-0.5"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <div className="min-w-0">
            <p className="text-[13px] leading-[1.35] font-normal text-[#E0E0E0] line-clamp-2">
              {displayLocation}
            </p>
            {hasVol && (
              <p className="text-[10.5px] text-[#8E8E8E] mt-0.5">
                Your GPS: {volCoords[1].toFixed(4)}, {volCoords[0].toFixed(4)}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {routeDistanceLabel && (
            <span className="rounded-full bg-[#242424] px-2.5 py-0.5 text-[10.5px] font-medium text-[#FF8589]">
              {routeDistanceLabel}
            </span>
          )}
          {navUrl && (
            <a
              href={navUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open route navigation in Maps"
              className="min-w-12 min-h-12 rounded-sm border border-[#F1ECE2]/30 bg-[#121212] text-white flex items-center justify-center hover:bg-[#2f2f2f]"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </div>

      {/* Prominent dark street map using Leaflet + OpenStreetMap */}
      <div className="relative w-full h-[184px] sm:h-[215px] rounded-[16px] overflow-hidden bg-[#151618] border border-white/[0.04]">
        <VolunteerMap
          volunteerCoordinates={volCoords}
          incidentCoordinates={incCoords}
          incidentLabel={
            incident?.locationText || incident?.summary || 'Assigned incident'
          }
          routeLatLngs={routeLatLngs}
          ariaLabel="Dark volunteer street map"
        />

        {!hasVol && (
          <div className="absolute inset-0 z-[450] flex items-center justify-center p-4 text-center bg-[#151618]/80 pointer-events-none">
            <p className="text-xs text-[#C8C8C8]">
              Location coordinates unavailable. Update your GPS location in Profile.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

export default VolunteerMapCard;
