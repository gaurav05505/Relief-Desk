import React, { useMemo } from 'react';
import { Marker, Tooltip } from 'react-leaflet';
import { createVolunteerLocationIcon, toLatLng } from './mapIcons';

const VolunteerMarker = ({ volunteer, arrived = false }) => {
  const position = toLatLng(volunteer?.location?.coordinates);
  const availability = volunteer?.availability || 'available';

  const icon = useMemo(
    () => createVolunteerLocationIcon({ label: `${volunteer?.name || 'RESPONDER'} · ${volunteer?.equipment || 'ON FOOT'}`, arrived }),
    [volunteer?.name, volunteer?.equipment, arrived],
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
