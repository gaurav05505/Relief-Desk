import React, { useMemo, useState } from 'react';
import { MapPin, Minus, Plus, RotateCcw } from 'lucide-react';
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

  return (
    <section
      aria-label="Live emergency map"
      className="bg-[#171717] rounded-[24px] p-4 sm:p-5 shadow-md flex flex-col"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <div className="flex items-center gap-2">
          <MapPin className="w-4 h-4 text-[#FF8589]" strokeWidth={2.2} aria-hidden="true" />
          <h2 className="text-sm sm:text-[15px] font-medium text-white">
            Live Emergency Map
          </h2>
          {unmappedCount > 0 && (
            <span className="rounded-full bg-[#202020] px-2.5 py-0.5 text-[10.5px] text-[#8E8E8E]">
              {unmappedCount} awaiting coordinates
            </span>
          )}
        </div>

        {/* Zoom controls preserving exact existing header layout */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => sendZoomCommand('out')}
            aria-label="Zoom out map"
            className="w-7 h-7 rounded-full bg-[#202020] text-white flex items-center justify-center hover:bg-[#2a2a2a] transition cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => sendZoomCommand('in')}
            aria-label="Zoom in map"
            className="w-7 h-7 rounded-full bg-[#202020] text-white flex items-center justify-center hover:bg-[#2a2a2a] transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {currentZoom !== DEFAULT_MAP_ZOOM && (
            <button
              type="button"
              onClick={() => sendZoomCommand('reset')}
              aria-label="Reset map zoom"
              className="w-7 h-7 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center hover:bg-[#2a2a2a] transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Leaflet OpenStreetMap inside preserved dark frame */}
      <div className="relative w-full h-52 sm:h-60 lg:h-[286px] rounded-[18px] overflow-hidden bg-[#151618] border border-white/[0.05]">
        <CoordinatorMap
          incidents={incidents}
          knownVolunteers={knownVolunteers}
          selectedIncidentId={selectedIncidentId}
          onSelectIncident={onSelectIncident}
          zoomCommand={zoomCommand}
          onZoomChange={setCurrentZoom}
        />

        {mappedCount === 0 && (
          <div className="absolute inset-0 z-[450] flex items-center justify-center pointer-events-none px-4 text-center">
            <div className="rounded-2xl bg-[#171717]/90 border border-white/10 px-4 py-2.5 text-xs text-[#C8C8C8]">
              {incidents.length === 0
                ? 'No geocoded incidents loaded for your organization yet.'
                : 'Loaded incidents do not have coordinates yet (location review pending).'}
            </div>
          </div>
        )}
      </div>

      {/* Compact map legend */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8E8E8E]">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FF8589]" />
            Critical
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#F29452]" />
            High
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E0E0E0]" />
            Medium
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-[#8E8E8E]" />
            Low
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-b-[7px] border-b-white" />
            Volunteer
          </span>
        </div>
        <span>Zoom {Math.round(currentZoom)}</span>
      </div>
    </section>
  );
};

export default LiveEmergencyMap;
