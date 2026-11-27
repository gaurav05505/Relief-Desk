import React from 'react';
import { MapPin } from 'lucide-react';
import { formatDistance } from './coordinatorUtils';
import VolunteerMap from '../maps/VolunteerMap';
import { useRouting } from '../../hooks/useRouting';

const VolunteerLocationMap = ({
  volunteerCoords = null,
  incidentCoords = null,
  incidentLabel = '',
  distanceMeters = null,
}) => {
  const hasVol =
    Array.isArray(volunteerCoords) && volunteerCoords.length === 2;
  const hasInc = Array.isArray(incidentCoords) && incidentCoords.length === 2;

  const { route } = useRouting({
    origin: volunteerCoords,
    destination: incidentCoords,
    enabled: Boolean(hasVol && hasInc),
  });

  const distanceLabel = formatDistance(
    route?.distanceMeters ?? distanceMeters,
  );

  return (
    <div className="bg-[#202020] rounded-[20px] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 text-[#E0E0E0] font-medium">
          <MapPin className="w-3.5 h-3.5 text-[#FF8589]" aria-hidden="true" />
          Location Map
        </span>
        {distanceLabel && (
          <span className="rounded-full bg-[#171717] px-2.5 py-0.5 text-[10.5px] text-[#FF8589]">
            {distanceLabel} away
          </span>
        )}
      </div>

      <div className="relative w-full h-36 rounded-[14px] overflow-hidden bg-[#151618] border border-white/[0.05]">
        <VolunteerMap
          volunteerCoordinates={volunteerCoords}
          incidentCoordinates={incidentCoords}
          incidentLabel={incidentLabel || 'Selected incident'}
          routeLatLngs={route?.latLngs || null}
          ariaLabel="Volunteer location dark map"
        />

        {!hasVol && (
          <div className="absolute inset-0 z-[450] flex items-center justify-center p-3 text-center bg-[#151618]/75 pointer-events-none">
            <p className="text-[11px] text-[#8E8E8E]">
              Live volunteer coordinates are not returned in assignment summaries
              {hasInc ? ` (showing ${incidentLabel || 'selected incident'} pin)` : ''}.
            </p>
          </div>
        )}
      </div>

      {hasVol && (
        <p className="text-[11px] text-[#8E8E8E]">
          Coordinates: {volunteerCoords[1].toFixed(5)}, {volunteerCoords[0].toFixed(5)}
        </p>
      )}
    </div>
  );
};

export default VolunteerLocationMap;
