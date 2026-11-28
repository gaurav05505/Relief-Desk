import {
  Activity,
  LayoutDashboard,
  Package,
  Users,
} from 'lucide-react';

export const COORDINATOR_NAV_ITEMS = [
  { id: 'overview', label: 'Operations', icon: LayoutDashboard },
  { id: 'volunteers', label: 'Volunteers', icon: Users },
  { id: 'resources', label: 'Resources', icon: Package },
  { id: 'activity', label: 'Notifications & Audit', icon: Activity },
];

export const INCIDENT_TYPE_LABELS = {
  flood: 'Flood',
  fire: 'Fire',
  rescue: 'Mass Rescue',
  medical: 'Medical Help',
  food_water: 'Food & Water',
  earthquake: 'Earthquake',
  cyclone: 'Cyclone',
  landslide: 'Landslide',
  accident: 'Accident',
  other: 'Other',
};

export const INCIDENT_STATUS_LABELS = {
  open: 'Open',
  active: 'Active',
  pending_review: 'Pending',
  awaiting_volunteer: 'Approved',
  dispatched: 'Assigned',
  resolved: 'Resolved',
  closed: 'Closed',
  rejected: 'Rejected',
};

export const REVIEW_STATUS_LABELS = {
  pending_review: 'Pending Review',
  approved: 'Approved',
  possible_duplicate: 'Possible Duplicate',
  needs_location_review: 'Location Review',
  needs_more_info: 'Needs Info',
  rejected: 'Rejected',
};

export const URGENCY_STYLES = {
  critical: {
    label: 'Critical',
    badge: 'bg-[#FF3B2F] text-[#121212]',
    dot: 'bg-[#FF3B2F]',
    markerColor: '#FF3B2F',
  },
  high: {
    label: 'High',
    badge: 'bg-[#2A2020] text-[#FF8A1F] border border-[#FF8A1F]/45',
    dot: 'bg-[#FF8A1F]',
    markerColor: '#FF8A1F',
  },
  medium: {
    label: 'Medium',
    badge: 'bg-[#242424] text-[#F2C230]',
    dot: 'bg-[#F2C230]',
    markerColor: '#F2C230',
  },
  low: {
    label: 'Low',
    badge: 'bg-[#202020] text-[#6BA37F]',
    dot: 'bg-[#6BA37F]',
    markerColor: '#6BA37F',
  },
};

export const formatRelativeTime = (isoDate) => {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '—';

  const diffMs = Date.now() - parsed.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  return parsed.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export const formatDateTime = (isoDate) => {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

export const formatShortId = (id) => {
  if (!id) return '—';
  const str = String(id);
  return str.length > 8 ? `#${str.slice(-6).toUpperCase()}` : `#${str}`;
};

export const getEffectiveMetricCount = (metric) => {
  if (!metric || typeof metric !== 'object') return null;
  if (typeof metric.verified === 'number') return metric.verified;
  if (typeof metric.reported === 'number') return metric.reported;
  return null;
};

export const getIncidentCoordinates = (incident) => {
  const coords = incident?.location?.coordinates;
  if (
    Array.isArray(coords) &&
    coords.length === 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number'
  ) {
    return coords; // [longitude, latitude]
  }
  return null;
};

export const getInitials = (name) => {
  if (!name || typeof name !== 'string') return 'V';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

export const haversineDistanceMeters = (coordsA, coordsB) => {
  if (
    !Array.isArray(coordsA) ||
    coordsA.length !== 2 ||
    !Array.isArray(coordsB) ||
    coordsB.length !== 2
  ) {
    return null;
  }
  const [lon1, lat1] = coordsA;
  const [lon2, lat2] = coordsB;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
};

export const formatDistance = (meters) => {
  if (typeof meters !== 'number' || !Number.isFinite(meters)) return null;
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
};

export const collectKnownVolunteersFromIncidents = (
  incidents = [],
  assignmentsByIncident = {},
) => {
  const volunteerMap = new Map();

  for (const incident of incidents) {
    const inlineAssignments = Array.isArray(incident?.assignments)
      ? incident.assignments
      : [];
    const fetchedAssignments = Array.isArray(assignmentsByIncident?.[incident._id])
      ? assignmentsByIncident[incident._id]
      : [];

    const combinedAssignments =
      fetchedAssignments.length > 0 ? fetchedAssignments : inlineAssignments;

    for (const assignment of combinedAssignments) {
      const vol =
        assignment?.volunteer ||
        (assignment?.volunteerId &&
        typeof assignment.volunteerId === 'object' &&
        assignment.volunteerId._id
          ? assignment.volunteerId
          : null);
      const volId = vol?._id || assignment?.volunteerId;
      if (!volId) continue;

      const key = String(volId);
      const existing = volunteerMap.get(key);
      const historyEntry = {
        assignmentId: assignment._id,
        incidentId: incident._id,
        incidentSummary: incident.summary,
        incidentType: incident.type,
        incidentLocationText: incident.locationText || '',
        status: assignment.status,
        assignedAt: assignment.assignedAt,
        respondedAt: assignment.respondedAt || null,
        startedAt: assignment.startedAt || null,
        completedAt: assignment.completedAt || null,
        cancelledAt: assignment.cancelledAt || null,
        requiredSkills: assignment.requiredSkills || [],
        requiredEquipment: assignment.requiredEquipment || [],
      };

      const existingHistory = existing?.assignmentHistory || [];
      const alreadyHas = existingHistory.some(
        (h) => String(h.assignmentId) === String(assignment._id),
      );
      const nextHistory = alreadyHas
        ? existingHistory
        : [...existingHistory, historyEntry].sort(
            (a, b) => new Date(b.assignedAt || 0) - new Date(a.assignedAt || 0),
          );

      const isActive = ['pending', 'accepted', 'in_progress'].includes(
        assignment?.status,
      );

      const nextEntry = {
        id: key,
        name: vol?.name || existing?.name || `Volunteer ${formatShortId(key)}`,
        phone: vol?.phone || existing?.phone || null,
        skills: vol?.skills?.length ? vol.skills : existing?.skills || [],
        equipment: vol?.equipment?.length
          ? vol.equipment
          : existing?.equipment || [],
        availability: vol?.availability || existing?.availability || 'offline',
        location: vol?.location || existing?.location || null,
        activeAssignment: isActive ? historyEntry : existing?.activeAssignment || null,
        assignmentHistory: nextHistory,
      };

      volunteerMap.set(key, nextEntry);
    }
  }

  return Array.from(volunteerMap.values());
};
