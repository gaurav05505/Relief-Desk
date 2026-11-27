import React, { useMemo } from 'react';
import { Circle, Marker, Tooltip } from 'react-leaflet';
import {
  createCoralLocationIcon,
  createDestinationPinIcon,
  toLatLng,
} from './mapIcons';

const UserLocationMarker = ({
  coordinates = null, // GeoJSON [longitude, latitude]
  accuracy = null,
  variant = 'coral', // 'coral' | 'pin'
  label = 'Your location',
}) => {
  const position = toLatLng(coordinates);
  const icon = useMemo(
    () => (variant === 'pin' ? createDestinationPinIcon() : createCoralLocationIcon()),
    [variant],
  );

  if (!position) return null;

  return (
    <>
      {typeof accuracy === 'number' && accuracy > 15 && accuracy <= 1500 && (
        <Circle
          center={position}
          radius={accuracy}
          pathOptions={{
            color: '#FF8589',
            weight: 1,
            opacity: 0.35,
            fillColor: '#FF8589',
            fillOpacity: 0.08,
          }}
        />
      )}
      <Marker position={position} icon={icon} zIndexOffset={400}>
        {label && <Tooltip direction="top" offset={[0, -10]}>{label}</Tooltip>}
      </Marker>
    </>
  );
};

export default UserLocationMarker;
