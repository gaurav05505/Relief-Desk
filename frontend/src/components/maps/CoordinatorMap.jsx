import React, { useMemo, useState } from 'react';
import { useMapEvents } from 'react-leaflet';
import BaseMap from './BaseMap';
import IncidentMarker, { ClusterMarker } from './IncidentMarker';
import VolunteerMarker from './VolunteerMarker';
import { getIncidentCoordinates } from '../coordinator/coordinatorUtils';
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, toLatLng } from './mapIcons';

const clusterIncidentsGeo = (items, zoom) => {
  const urgencyRank = { critical: 0, high: 1, medium: 2, low: 3 };
  const degreeThreshold = zoom >= 15 ? 0.0005 : zoom >= 13 ? 0.002 : zoom >= 11 ? 0.008 : 0.025;
  const clusters = [];

  for (const item of items) {
    const existing = clusters.find(
      (c) =>
        Math.hypot(c.lat - item.lat, c.lon - item.lon) < degreeThreshold,
    );
    if (existing) {
      existing.items.push(item);
      existing.lat =
        existing.items.reduce((s, x) => s + x.lat, 0) / existing.items.length;
      existing.lon =
        existing.items.reduce((s, x) => s + x.lon, 0) / existing.items.length;
      if (item.incident.urgency === 'critical') existing.hasCritical = true;
      if ((urgencyRank[item.incident.urgency] ?? 4) < (urgencyRank[existing.worstUrgency] ?? 4)) {
        existing.worstUrgency = item.incident.urgency;
      }
    } else {
      clusters.push({
        id: item.incident._id,
        lat: item.lat,
        lon: item.lon,
        items: [item],
        hasCritical: item.incident.urgency === 'critical',
        worstUrgency: item.incident.urgency || 'medium',
      });
    }
  }

  return clusters;
};

const MapViewportReporter = ({ onChange }) => {
  const map = useMapEvents({
    moveend: () => onChange?.(map.getCenter(), map.getZoom()),
    zoomend: () => onChange?.(map.getCenter(), map.getZoom()),
  });
  return null;
};

const CoordinatorMap = ({
  incidents = [],
  knownVolunteers = [],
  selectedIncidentId = null,
  onSelectIncident,
  zoomCommand = null,
  onZoomChange,
  onViewportChange,
}) => {
  const [currentZoom, setCurrentZoom] = useState(DEFAULT_MAP_ZOOM);
  const [clusterZoomCmd, setClusterZoomCmd] = useState(null);

  const { clusters, validVolunteers, fitPoints } = useMemo(() => {
    const mappedIncidents = [];
    const points = [];

    for (const inc of incidents) {
      const coords = getIncidentCoordinates(inc);
      const latLng = toLatLng(coords);
      if (latLng) {
        mappedIncidents.push({
          incident: inc,
          coords,
          lat: latLng[0],
          lon: latLng[1],
        });
        points.push(latLng);
      }
    }

    const mappedVolunteers = [];
    for (const vol of knownVolunteers) {
      if (vol?.availability === 'offline') continue;
      const latLng = toLatLng(vol?.location?.coordinates);
      if (latLng) {
        mappedVolunteers.push(vol);
        points.push(latLng);
      }
    }

    return {
      clusters: clusterIncidentsGeo(mappedIncidents, currentZoom),
      validVolunteers: mappedVolunteers,
      fitPoints: points,
    };
  }, [incidents, knownVolunteers, currentZoom]);

  const activeZoomCmd = zoomCommand || clusterZoomCmd;
  const selected = incidents.find((incident) => incident._id === selectedIncidentId);
  const selectedLatLng = selected ? toLatLng(getIncidentCoordinates(selected)) : null;

  return (
    <BaseMap
      center={DEFAULT_MAP_CENTER}
      zoom={DEFAULT_MAP_ZOOM}
      fitPoints={fitPoints}
      focusPoint={selectedLatLng}
      focusKey={selectedIncidentId}
      zoomCommand={activeZoomCmd}
      onZoomChange={(z) => {
        setCurrentZoom(z);
        onZoomChange?.(z);
      }}
      ariaLabel="Dark operational map plotting geocoded incidents and volunteers"
    >
      <MapViewportReporter onChange={onViewportChange} />
      {validVolunteers.map((vol) => (
        <VolunteerMarker key={`vol-${vol.id || vol._id}`} volunteer={vol} />
      ))}

      {clusters.map((cluster) => {
        if (cluster.items.length > 1) {
          return (
            <ClusterMarker
              key={`cluster-${cluster.id}`}
              cluster={cluster}
              onClick={() => {
                if (currentZoom < 15) {
                  setClusterZoomCmd({ id: Date.now(), type: 'in' });
                } else {
                  onSelectIncident?.(cluster.items[0].incident);
                }
              }}
            />
          );
        }

        const single = cluster.items[0];
        return (
          <IncidentMarker
            key={single.incident._id}
            incident={single.incident}
            coordinates={single.coords}
            isSelected={single.incident._id === selectedIncidentId}
            onSelect={onSelectIncident}
          />
        );
      })}
    </BaseMap>
  );
};

export default CoordinatorMap;
