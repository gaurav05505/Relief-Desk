import React, { useMemo } from 'react';
import { Polyline } from 'react-leaflet';
import BaseMap from './BaseMap';
import UserLocationMarker from './UserLocationMarker';
import { IncidentDestinationMarker } from './IncidentMarker';
import { DEFAULT_MAP_CENTER, toLatLng } from './mapIcons';

const VolunteerMap = ({
  volunteerCoordinates = null, // GeoJSON [longitude, latitude]
  incidentCoordinates = null, // GeoJSON [longitude, latitude]
  incidentLabel = 'Assigned incident',
  routeLatLngs = null, // Genuine OSRM road route only [[lat, lon], ...]
  ariaLabel = 'Dark volunteer street map',
}) => {
  const volLatLng = toLatLng(volunteerCoordinates);
  const incLatLng = toLatLng(incidentCoordinates);

  const fitPoints = useMemo(() => {
    const pts = [];
    if (volLatLng) pts.push(volLatLng);
    if (incLatLng) pts.push(incLatLng);
    return pts;
  }, [volLatLng, incLatLng]);

  return (
    <BaseMap
      center={volLatLng || incLatLng || DEFAULT_MAP_CENTER}
      zoom={15}
      fitPoints={fitPoints}
      ariaLabel={ariaLabel}
    >
      {Array.isArray(routeLatLngs) && routeLatLngs.length >= 2 && (
        <>
          <Polyline
            positions={routeLatLngs}
            pathOptions={{ color: '#F1ECE2', weight: 8, opacity: 0.95 }}
          />
          <Polyline
            positions={routeLatLngs}
            pathOptions={{ color: '#121212', weight: 3, opacity: 0.92, dashArray: routeLatLngs.length === 2 ? '7 8' : undefined }}
          />
        </>
      )}

      {volunteerCoordinates && (
        <UserLocationMarker
          coordinates={volunteerCoordinates}
          variant="volunteer"
          label="Your current location"
        />
      )}

      {incidentCoordinates && (
        <IncidentDestinationMarker
          coordinates={incidentCoordinates}
          label={incidentLabel}
        />
      )}
    </BaseMap>
  );
};

export default VolunteerMap;
