import React, { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from './mapIcons';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const MapController = ({
  fitPoints = [],
  focusPoint = null,
  focusKey = null,
  center = null,
  zoom = DEFAULT_MAP_ZOOM,
  zoomCommand = null,
  onZoomChange,
}) => {
  const map = useMap();
  const lastFitKeyRef = useRef('');
  const lastFocusKeyRef = useRef(null);
  const lastCmdIdRef = useRef(0);
  const userMovedRef = useRef(false);

  useMapEvents({
    dragstart: () => { userMovedRef.current = true; },
    zoomstart: () => { userMovedRef.current = true; },
    zoomend: () => {
      onZoomChange?.(map.getZoom());
    },
  });

  // Ensure Leaflet recalculates size when card/sheet dimensions change
  useEffect(() => {
    const container = map.getContainer();
    map.invalidateSize({ animate: false });

    if (typeof ResizeObserver !== 'undefined' && container) {
      const ro = new ResizeObserver(() => {
        map.invalidateSize({ animate: false });
      });
      ro.observe(container);
      return () => ro.disconnect();
    }
    return undefined;
  }, [map]);

  // Fit bounds or center smoothly when plotted points change meaningfully
  useEffect(() => {
    const valid = (fitPoints || []).filter(
      (pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]),
    );
    const fitKey = valid.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|');
    if (fitKey === lastFitKeyRef.current) return;
    lastFitKeyRef.current = fitKey;
    if (userMovedRef.current) return;

    if (valid.length >= 2) {
      const bounds = L.latLngBounds(valid);
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [32, 32], maxZoom: 15, animate: true });
      }
    } else if (valid.length === 1) {
      map.setView(valid[0], zoom, { animate: true });
    } else if (Array.isArray(center) && center.length === 2) {
      map.setView(center, zoom, { animate: false });
    }
  }, [fitPoints, center, zoom, map]);

  useEffect(() => {
    if (!focusPoint || focusKey === null || focusKey === lastFocusKeyRef.current) return;
    lastFocusKeyRef.current = focusKey;
    map.setView(focusPoint, Math.max(map.getZoom(), 15), { animate: true, duration: 0.45 });
  }, [focusPoint, focusKey, map]);

  // Respond to custom external +/-/reset header buttons
  useEffect(() => {
    if (!zoomCommand || zoomCommand.id === lastCmdIdRef.current) return;
    lastCmdIdRef.current = zoomCommand.id;

    if (zoomCommand.type === 'in') {
      map.zoomIn();
    } else if (zoomCommand.type === 'out') {
      map.zoomOut();
    } else if (zoomCommand.type === 'reset') {
      userMovedRef.current = false;
      const valid = (fitPoints || []).filter(
        (pt) => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]),
      );
      if (valid.length >= 2) {
        map.fitBounds(L.latLngBounds(valid), { padding: [32, 32], maxZoom: 15 });
      } else if (valid.length === 1) {
        map.setView(valid[0], zoom);
      } else {
        map.setView(center || DEFAULT_MAP_CENTER, zoom);
      }
    }
  }, [zoomCommand, fitPoints, center, zoom, map]);

  return null;
};

const BaseMap = ({
  center = DEFAULT_MAP_CENTER,
  zoom = DEFAULT_MAP_ZOOM,
  fitPoints = [],
  focusPoint = null,
  focusKey = null,
  zoomCommand = null,
  onZoomChange,
  interactive = true,
  ariaLabel = 'Interactive OpenStreetMap',
  children,
}) => {
  const [tileError, setTileError] = useState(false);

  return (
    <div
      className={`relative w-full h-full bg-[var(--dark)] ${tileError ? 'rd-map-tiles-failed' : ''}`}
      aria-label={ariaLabel}
    >
      <MapContainer
        center={center || DEFAULT_MAP_CENTER}
        zoom={zoom}
        zoomControl={false}
        scrollWheelZoom={interactive}
        dragging={interactive}
        doubleClickZoom={interactive}
        attributionControl={true}
        minZoom={3}
        maxZoom={18}
        className="w-full h-full rd-leaflet-container z-0"
      >
        <TileLayer
          url={TILE_URL}
          attribution={TILE_ATTRIBUTION}
          maxZoom={18}
          eventHandlers={{
            tileerror: () => setTileError(true),
          }}
        />
        <MapController
          fitPoints={fitPoints}
          focusPoint={focusPoint}
          focusKey={focusKey}
          center={center}
          zoom={zoom}
          zoomCommand={zoomCommand}
          onZoomChange={onZoomChange}
        />
        {children}
      </MapContainer>

      {tileError && (
          <div className="pointer-events-none absolute top-2 right-2 z-[450] rounded-sm bg-[#121212]/90 border border-[#F1ECE2]/30 px-2 py-1 font-mono text-[9px] tracking-wide text-[#F1ECE2]">
          MAP TILES UNAVAILABLE · LOCATION STILL SHARED
        </div>
      )}
    </div>
  );
};

export default BaseMap;
