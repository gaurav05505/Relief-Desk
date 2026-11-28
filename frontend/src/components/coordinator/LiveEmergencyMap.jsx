import React, { useMemo, useState } from 'react';
import { Minus, Plus, RotateCcw, Users } from 'lucide-react';
import { getIncidentCoordinates } from './coordinatorUtils';
import CoordinatorMap from '../maps/CoordinatorMap';
import { DEFAULT_MAP_ZOOM } from '../maps/mapIcons';

const LiveEmergencyMap = ({
  incidents = [],
  knownVolunteers = [],
  selectedIncidentId = null,
  onSelectIncident,
}) => {
  const [currentZoom, setCurrentZoom] = useState(DEFAULT_MAP_ZOOM);
  const [zoomCommand, setZoomCommand] = useState(null);
  const [showVolunteers, setShowVolunteers] = useState(true);
  const [visibleUrgencies, setVisibleUrgencies] = useState(['critical', 'high', 'medium', 'low']);
  const [mapCenter, setMapCenter] = useState([28.4744, 77.5015]);

  const { mappedCount, unmappedCount } = useMemo(() => {
    let mapped = 0;
    let unmapped = 0;

    for (const inc of incidents) {
      if (getIncidentCoordinates(inc)) mapped += 1;
      else unmapped += 1;
    }

    return { mappedCount: mapped, unmappedCount: unmapped };
  }, [incidents]);

  const sendZoomCommand = (type) => {
    setZoomCommand({ id: Date.now() + Math.random(), type });
  };
  const visibleIncidents = incidents.filter((inc) => visibleUrgencies.includes(inc.urgency || 'medium'));

  return (
    <section
      aria-label="Live emergency map"
      className="rd-map-panel"
    >
      <div className="rd-map-heading">
        <div className="flex items-center gap-2">
          <div><span className="rd-micro-label">FIG. OPS-01</span><h2>Live map</h2></div>
          {unmappedCount > 0 && (
            <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[10.5px] text-[#8E8E8E]">
              {unmappedCount} awaiting coordinates
            </span>
          )}
        </div>

        {/* Zoom controls preserving exact existing header layout */}
        <div className="rd-map-zoom">
          <button
            type="button"
            onClick={() => sendZoomCommand('out')}
            aria-label="Zoom out map"
            className="rd-icon-button"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => sendZoomCommand('in')}
            aria-label="Zoom in map"
            className="rd-icon-button"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {currentZoom !== DEFAULT_MAP_ZOOM && (
            <button
              type="button"
              onClick={() => sendZoomCommand('reset')}
              aria-label="Reset map zoom"
              className="rd-icon-button"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Leaflet OpenStreetMap inside preserved dark frame */}
      <div className="rd-map-frame">
        <CoordinatorMap
          incidents={visibleIncidents}
          knownVolunteers={showVolunteers ? knownVolunteers : []}
          selectedIncidentId={selectedIncidentId}
          onSelectIncident={onSelectIncident}
          zoomCommand={zoomCommand}
          onZoomChange={setCurrentZoom}
          onViewportChange={(center, zoom) => {
            setMapCenter((prev) => prev[0] === center.lat && prev[1] === center.lng ? prev : [center.lat, center.lng]);
            setCurrentZoom((prev) => prev === zoom ? prev : zoom);
          }}
        />

        <div className="rd-map-controls" role="group" aria-label="Map filters">
          {['critical', 'high', 'medium', 'low'].map((urgency) => {
            const active = visibleUrgencies.includes(urgency);
            const count = incidents.filter((inc) => inc.urgency === urgency).length;
            return <button key={urgency} type="button" aria-pressed={active} onClick={() => setVisibleUrgencies((prev) => active ? prev.filter((x) => x !== urgency) : [...prev, urgency])} className={`rd-map-filter urgency-${urgency} ${active ? 'is-on' : ''}`}>{urgency} <b>{count}</b></button>;
          })}
          <button type="button" aria-pressed={showVolunteers} onClick={() => setShowVolunteers((v) => !v)} className={`rd-map-filter rd-volunteer-filter ${showVolunteers ? 'is-on' : ''}`}><Users size={13} /> Volunteers</button>
        </div>

        {mappedCount === 0 && (
          <div className="rd-map-empty-note">
            <span>
              {incidents.length === 0
                ? 'No geocoded incidents loaded for your organization yet.'
                : 'Loaded incidents do not have coordinates yet (location review pending).'}
            </span>
          </div>
        )}
        <div className="rd-map-coordinate-note">{mappedCount} PLOTTED · Z{Math.round(currentZoom)} · {Math.abs(mapCenter[0]).toFixed(4)}°{mapCenter[0] >= 0 ? 'N' : 'S'} {Math.abs(mapCenter[1]).toFixed(4)}°{mapCenter[1] >= 0 ? 'E' : 'W'}</div>
      </div>

      {/* Compact map legend */}
      <div className="rd-map-legend">
        <div>
          <span className="inline-flex items-center gap-1.5">
            <span className="urgency-shape critical" />
            Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="urgency-shape high" />
            High
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="urgency-shape medium" />
            Medium
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="urgency-shape low" />
            Low
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="rd-volunteer-dot" />
            Volunteer
          </span>
        </div>
        <span>Zoom {Math.round(currentZoom)}</span>
      </div>
    </section>
  );
};

export default LiveEmergencyMap;
