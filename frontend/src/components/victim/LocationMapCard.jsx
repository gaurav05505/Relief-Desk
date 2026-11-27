import React from 'react';
import { Loader2, MapPin, RefreshCw } from 'lucide-react';
import VictimMap from '../maps/VictimMap';

const LocationMapCard = ({
  locationText = 'Near Bus Stand, Knowledge Park III, Greater Noida',
  gpsAttached = false,
  coordinates = null, // [longitude, latitude]
  accuracy = null,
  geoStatus = 'idle',
  onRefreshLocation,
}) => {
  const hasCoords = Array.isArray(coordinates) && coordinates.length === 2;
  const displayLocation =
    locationText ||
    (hasCoords
      ? `${coordinates[1].toFixed(5)}, ${coordinates[0].toFixed(5)}`
      : 'Detecting location...');

  return (
    <section
      aria-label="Current location and map"
      className="bg-[#181818] rounded-[24px] p-3.5 shadow-[0_6px_16px_rgba(0,0,0,0.22)]"
    >
      <div className="flex items-start justify-between gap-2 pb-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <MapPin
            className="w-[18px] h-[18px] text-[#FF8589] shrink-0 mt-0.5"
            strokeWidth={2.2}
            aria-hidden="true"
          />
          <p className="text-[13px] leading-[1.35] font-normal text-[#C8C8C8] truncate">
            {displayLocation}
          </p>
        </div>

        {onRefreshLocation && (
          <button
            type="button"
            onClick={onRefreshLocation}
            disabled={geoStatus === 'locating'}
            aria-label="Refresh GPS location"
            className="w-5 h-5 rounded-full bg-[#242424] text-[#C8C8C8] hover:text-white flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF8589]"
          >
            {geoStatus === 'locating' ? (
              <Loader2 className="w-2.5 h-2.5 animate-spin text-[#FF8589]" />
            ) : (
              <RefreshCw className="w-2.5 h-2.5" />
            )}
          </button>
        )}
      </div>

      <div className="relative w-full h-[134px] sm:h-[164px] lg:h-[220px] rounded-[16px] overflow-hidden bg-[#151618] border border-white/[0.04]">
        <VictimMap
          userCoordinates={coordinates}
          accuracy={accuracy}
          ariaLabel="Interactive OpenStreetMap showing your current location"
        />

        {/* Subtle top-left dark map overlay chips matching reference */}
        <div
          aria-hidden="true"
          className="absolute top-2.5 left-2.5 z-[450] flex flex-col gap-1 pointer-events-none"
        >
          <span className="w-10 h-3 rounded bg-[#1F2125]/90 border border-white/10" />
          <span className="w-8 h-3 rounded bg-[#1F2125]/90 border border-white/10" />
          <span className="w-9 h-3 rounded bg-[#1F2125]/90 border border-white/10" />
        </div>

        {(gpsAttached || hasCoords) && (
          <div className="absolute bottom-2 left-2.5 z-[450] px-2.5 py-0.5 rounded-full bg-[#171717]/90 border border-[#FF8589]/40 text-[10px] font-medium text-[#FF8589] pointer-events-none">
            {gpsAttached ? 'Location attached' : 'GPS ready'}
          </div>
        )}
      </div>
    </section>
  );
};

export default LocationMapCard;
