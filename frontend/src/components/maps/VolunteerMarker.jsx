import React, { useMemo } from 'react';
import { Marker, Tooltip } from 'react-leaflet';
import { createVolunteerTriangleIcon, toLatLng } from './mapIcons';

const VolunteerMarker = ({ volunteer }) => {
  const position = toLatLng(volunteer?.location?.coordinates);
  const availability = volunteer?.availability || 'available';

  const icon = useMemo(
    () => createVolunteerTriangleIcon({ availability }),
    [availability],
  );

  if (!position) return null;

  return (
    <Marker position={position} icon={icon} zIndexOffset={300}>
      <Tooltip direction="top" offset={[0, -10]}>
        Volunteer: {volunteer?.name || 'Responder'} ({availability})
      </Tooltip>
    </Marker>
  );
};

export default VolunteerMarker;
