import React, { useMemo } from 'react';
import { Polyline } from 'react-leaflet';
import BaseMap from './BaseMap';
import UserLocationMarker from './UserLocationMarker';
import VolunteerMarker from './VolunteerMarker';
import { DEFAULT_MAP_CENTER, toLatLng } from './mapIcons';

const VictimMap = ({
  userCoordinates = null, // [longitude, latitude]
  accuracy = null,
  responderCoordinates = null, // [longitude, latitude] optional live responder
  routeLatLngs = null, // Optional genuine road geometry [[lat, lon], ...]
  ariaLabel = 'Victim current location and map',
}) => {
  const userLatLng = toLatLng(userCoordinates);
  const responderLatLng = toLatLng(responderCoordinates);

  const fitPoints = useMemo(() => {
    const pts = [];
    if (userLatLng) pts.push(userLatLng);
    if (responderLatLng) pts.push(responderLatLng);
    return pts;
  }, [userLatLng, responderLatLng]);

  const responderVol = useMemo(
    () =>
      responderLatLng
        ? {
            name: 'Assigned Responder',
            availability: 'busy',
            location: { coordinates: responderCoordinates },
          }
        : null,
    [responderLatLng, responderCoordinates],
  );

  return (
    <BaseMap
      center={userLatLng || DEFAULT_MAP_CENTER}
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

      {userCoordinates && (
        <UserLocationMarker
          coordinates={userCoordinates}
          accuracy={accuracy}
          variant="coral"
          label="Your current GPS location"
        />
      )}

      {responderVol && <VolunteerMarker volunteer={responderVol} />}
    </BaseMap>
  );
};

export default VictimMap;
