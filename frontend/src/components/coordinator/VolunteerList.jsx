import React from 'react';
import { getIncidentCoordinates, haversineDistanceMeters } from './coordinatorUtils';
import VolunteerCard from './VolunteerCard';

const VolunteerList = ({
  volunteers = [],
  selectedVolunteerId = null,
  selectedIncident = null,
  assigningVolunteerId = null,
  loading = false,
  onInspect,
  onQuickAssign,
}) => {
  const incidentCoords = getIncidentCoordinates(selectedIncident);
  const canQuickAssign =
    Boolean(selectedIncident?._id) &&
    !['resolved', 'closed', 'rejected'].includes(selectedIncident?.status);

  if (loading && volunteers.length === 0) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3.5">
        {[1, 2, 3, 4].map((item) => (
          <div
            key={item}
            className="h-44 rounded-[22px] bg-[#171717]/80 animate-pulse"
          />
        ))}
      </div>
    );
  }

  if (volunteers.length === 0) {
    return (
      <div className="rounded-[24px] bg-[#171717] p-6 text-center text-xs sm:text-sm text-[#8E8E8E]">
        No volunteers match your current filters or observed organization assignments.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3.5">
      {volunteers.map((volunteer) => {
        const distanceMeters = haversineDistanceMeters(
          volunteer.location?.coordinates || null,
          incidentCoords,
        );
        return (
          <VolunteerCard
            key={volunteer.id}
            volunteer={volunteer}
            selected={volunteer.id === selectedVolunteerId}
            distanceMeters={distanceMeters}
            canQuickAssign={canQuickAssign}
            assigning={assigningVolunteerId === volunteer.id}
            onInspect={onInspect}
            onQuickAssign={onQuickAssign}
          />
        );
      })}
    </div>
  );
};

export default VolunteerList;
