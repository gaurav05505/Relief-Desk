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

export const createTargetIcon = ({ label = 'YOU' } = {}) => {
  const safeLabel = String(label).replace(/[<>&"']/g, '');
  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [112, 42],
    iconAnchor: [20, 20],
    html: `<div class="rd-map-target"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 1v8M20 31v8M1 20h8M31 20h8" stroke="#FF4B1F" stroke-width="1.4"/><circle cx="20" cy="20" r="13" fill="#F1ECE2" fill-opacity=".35" stroke="#FF4B1F" stroke-width="1.2"/><circle cx="20" cy="20" r="5.5" fill="#FF4B1F" stroke="#121212" stroke-width="1.5"/></svg><span>${safeLabel}</span></div>`,
  });
};

export const createVolunteerLocationIcon = ({ label = 'VOLUNTEER', arrived = false } = {}) => {
  const safeLabel = String(label).replace(/[<>&"']/g, '');
  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [142, 42],
    iconAnchor: [20, 20],
    html: `<div class="rd-map-volunteer"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3 25 15 20 12 15 15Z" fill="#F1ECE2"/><circle cx="20" cy="21" r="14" fill="#2740FF" stroke="${arrived ? '#B7E23A' : '#F1ECE2'}" stroke-width="${arrived ? '4' : '2'}"/><circle cx="20" cy="21" r="4" fill="#F1ECE2"/></svg><span>${safeLabel}</span></div>`,
  });
};

export const createDestinationPinIcon = (label = 'INCIDENT') =>
  L.divIcon({
    className: 'rd-div-icon',
    iconSize: [128, 42],
    iconAnchor: [20, 20],
    html: `<div class="rd-map-target"><svg width="40" height="40" viewBox="0 0 40 40"><path d="M20 1v8M20 31v8M1 20h8M31 20h8" stroke="#FF4B1F" stroke-width="1.4"/><circle cx="20" cy="20" r="13" fill="#F1ECE2" fill-opacity=".35" stroke="#FF4B1F" stroke-width="1.2"/><circle cx="20" cy="20" r="5.5" fill="#FF4B1F" stroke="#121212" stroke-width="1.5"/></svg><span>${String(label).replace(/[<>&"']/g, '')}</span></div>`,
  });

export const createIncidentMarkerIcon = ({
  color = '#E0E0E0',
  isCritical = false,
  isSelected = false,
  reportCount = 1,
} = {}) => {
  const outer = isCritical || isSelected;
  const r = isCritical ? 8 : 6.5;
  const haloR = isSelected ? 17 : 14;
  const haloOpacity = isSelected ? 0.34 : 0.22;
  const stroke = isSelected ? '#FFFFFF' : '#151618';
  const strokeWidth = isSelected ? 2.4 : 1.5;

  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [42, 42],
    iconAnchor: [18, 18],
    html: `<svg width="42" height="42" viewBox="0 0 42 42" xmlns="http://www.w3.org/2000/svg">
      ${outer ? `<circle cx="18" cy="18" r="${haloR}" fill="${color}" fill-opacity="${haloOpacity}"/>` : ''}
      <circle cx="18" cy="18" r="${r}" fill="${color}" stroke="${stroke}" stroke-width="${strokeWidth}"/>
      ${reportCount > 1 ? `<circle cx="32" cy="10" r="8" fill="#161513" stroke="#F1ECE2" stroke-width="1"/><text x="32" y="13" text-anchor="middle" font-size="8" font-weight="700" fill="#F1ECE2" font-family="JetBrains Mono, monospace">${Math.min(reportCount,99)}</text>` : ''}
    </svg>`,
  });
};

export const createClusterMarkerIcon = ({ count = 2, hasCritical = false, urgency = null } = {}) => {
  const color = urgency === 'critical' || hasCritical ? '#FF3B2F' : urgency === 'high' ? '#FF8A1F' : urgency === 'medium' ? '#F2C230' : urgency === 'low' ? '#6BA37F' : '#30343A';
  const haloFill = color;
  const fill = color;
  const textFill = '#161513';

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
  const fill = availability === 'offline' ? '#9b968c' : '#6c86ff';
  const dash = availability === 'busy' ? 'stroke-dasharray="2 2"' : '';

  return L.divIcon({
    className: 'rd-div-icon',
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    html: `<svg width="24" height="24" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <circle cx="12" cy="12" r="9" fill="#161513" stroke="${fill}" stroke-width="2" ${dash}/>
      <circle cx="12" cy="12" r="4" fill="${fill}"/>
    </svg>`,
  });
};
