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
            pathOptions={{ color: '#E87A3D', weight: 7, opacity: 0.34 }}
          />
          <Polyline
            positions={routeLatLngs}
            pathOptions={{ color: '#F29452', weight: 2.6, opacity: 0.95 }}
          />
        </>
      )}

      {volunteerCoordinates && (
        <UserLocationMarker
          coordinates={volunteerCoordinates}
          variant="coral"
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
