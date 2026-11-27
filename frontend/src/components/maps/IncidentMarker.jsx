import React, { useMemo } from 'react';
import { Marker, Tooltip } from 'react-leaflet';
import {
  formatShortId,
  INCIDENT_TYPE_LABELS,
  URGENCY_STYLES,
} from '../coordinator/coordinatorUtils';
import {
  createClusterMarkerIcon,
  createDestinationPinIcon,
  createIncidentMarkerIcon,
  toLatLng,
} from './mapIcons';

export const IncidentDestinationMarker = ({
  coordinates = null,
  label = 'Assigned incident',
}) => {
  const position = toLatLng(coordinates);
  const icon = useMemo(() => createDestinationPinIcon(), []);
  if (!position) return null;

  return (
    <Marker position={position} icon={icon} zIndexOffset={450}>
      {label && <Tooltip direction="top" offset={[0, -18]}>{label}</Tooltip>}
    </Marker>
  );
};

export const ClusterMarker = ({ cluster, onClick }) => {
  const icon = useMemo(
    () =>
      createClusterMarkerIcon({
        count: cluster.items.length,
        hasCritical: cluster.hasCritical,
      }),
    [cluster.items.length, cluster.hasCritical],
  );

  return (
    <Marker
      position={[cluster.lat, cluster.lon]}
      icon={icon}
      zIndexOffset={320}
      eventHandlers={{
        click: () => onClick?.(cluster),
      }}
    >
      <Tooltip direction="top" offset={[0, -14]}>
        {cluster.items.length} nearby incidents — click to zoom/inspect
      </Tooltip>
    </Marker>
  );
};

const IncidentMarker = ({
  incident,
  coordinates,
  isSelected = false,
  onSelect,
}) => {
  const position = toLatLng(coordinates);
  const urgencyKey = incident?.urgency || 'medium';
  const style = URGENCY_STYLES[urgencyKey] || URGENCY_STYLES.medium;

  const icon = useMemo(
    () =>
      createIncidentMarkerIcon({
        color: style.markerColor,
        isCritical: urgencyKey === 'critical',
        isSelected,
      }),
    [style.markerColor, urgencyKey, isSelected],
  );

  if (!position || !incident) return null;

  const title = `${formatShortId(incident._id)} • ${INCIDENT_TYPE_LABELS[incident.type] || incident.type} (${style.label}): ${incident.locationText || incident.summary || 'Incident'}`;

  return (
    <Marker
      position={position}
      icon={icon}
      zIndexOffset={isSelected ? 500 : urgencyKey === 'critical' ? 350 : 250}
      eventHandlers={{
        click: () => onSelect?.(incident),
      }}
    >
      <Tooltip direction="top" offset={[0, -10]}>{title}</Tooltip>
    </Marker>
  );
};

export default IncidentMarker;
