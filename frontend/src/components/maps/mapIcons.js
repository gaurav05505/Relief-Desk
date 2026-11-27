import L from 'leaflet';

export const DEFAULT_MAP_CENTER = [28.4744, 77.5015]; // Knowledge Park III fallback viewport center
export const DEFAULT_MAP_ZOOM = 14;

export const toLatLng = (coords) => {
  if (
    !Array.isArray(coords) ||
    coords.length !== 2 ||
    typeof coords[0] !== 'number' ||
    typeof coords[1] !== 'number' ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return null;
  }
  const [lon, lat] = coords;
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [lat, lon];
};

export const createCoralLocationIcon = () =>
  L.divIcon({
    className: 'rd-div-icon',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<svg width="28" height="28" viewBox="0 0 28 28" xmlns="http://www.w3.org/2000/svg">
      <circle cx="14" cy="14" r="13" fill="#FF8589" fill-opacity="0.22"/>
      <circle cx="14" cy="14" r="6.5" fill="#FF8589" stroke="#151618" stroke-width="1.8"/>
    </svg>`,
  });

export const createDestinationPinIcon = () =>
  L.divIcon({
    className: 'rd-div-icon',
    iconSize: [26, 28],
    iconAnchor: [13, 24],
    html: `<svg width="26" height="28" viewBox="0 0 26 28" xmlns="http://www.w3.org/2000/svg">
      <circle cx="13" cy="14" r="10" fill="#FFFFFF" fill-opacity="0.16"/>
      <path d="M13 4 C8.8 4 6 7 6 11 C6 15.8 13 22.5 13 22.5 C13 22.5 20 15.8 20 11 C20 7 17.2 4 13 4 Z" fill="#181818" stroke="#FFFFFF" stroke-width="1.6"/>
      <circle cx="13" cy="10.8" r="2.2" fill="#FFFFFF"/>
    </svg>`,
  });

export const createIncidentMarkerIcon = ({
  color = '#E0E0E0',
  isCritical = false,
  isSelected = false,
} = {}) => {
  const outer = isCritical || isSelected;
  const r = isCritical ? 8 : 6.5;
  const haloR = isSelected ? 17 : 14;
  const haloOpacity = isSelected ? 0.34 : 0.22;
  const stroke = isSelected ? '#FFFFFF' : '#151618';
  const strokeWidth = isSelected ? 2.4 : 1.5;

  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<svg width="36" height="36" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg">
      ${outer ? `<circle cx="18" cy="18" r="${haloR}" fill="${color}" fill-opacity="${haloOpacity}"/>` : ''}
      <circle cx="18" cy="18" r="${r}" fill="${color}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
    </svg>`,
  });
};

export const createClusterMarkerIcon = ({ count = 2, hasCritical = false } = {}) => {
  const haloFill = hasCritical ? '#FF8589' : '#30343A';
  const fill = hasCritical ? '#FF8589' : '#202020';
  const textFill = hasCritical ? '#171717' : '#FFFFFF';

  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: `<svg width="36" height="36" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg">
      <circle cx="18" cy="18" r="16" fill="${haloFill}" fill-opacity="0.25"/>
      <circle cx="18" cy="18" r="11" fill="${fill}" stroke="#FFFFFF" stroke-width="1.5"/>
      <text x="18" y="21.5" text-anchor="middle" font-size="10" font-weight="600" fill="${textFill}" font-family="Rubik, sans-serif">${count}</text>
    </svg>`,
  });
};

export const createVolunteerTriangleIcon = ({ availability = 'available' } = {}) => {
  const fill =
    availability === 'busy'
      ? '#FF8589'
      : availability === 'offline'
        ? '#8E8E8E'
        : '#FFFFFF';

  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [20, 20],
    iconAnchor: [10, 11],
    html: `<svg width="20" height="20" viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg">
      <polygon points="10,2 17,15 3,15" fill="${fill}" stroke="#151618" stroke-width="1.4" stroke-linejoin="round"/>
    </svg>`,
  });
};
