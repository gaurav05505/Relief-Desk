import React from 'react';
import ResourceManagement from '../../components/coordinator/ResourceManagement';

const ResourcesPage = ({
  incidents = [],
  selectedIncidentId,
  onIncidentUpdated,
}) => {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base sm:text-lg font-semibold text-[#202020] tracking-tight">
          Resource Management
        </h2>
        <p className="text-xs text-[#666666]">
          Track incident resource requirements, dispatch fulfillments, and verify deliveries.
        </p>
      </div>

      <ResourceManagement
        incidents={incidents}
        selectedIncidentId={selectedIncidentId}
        onIncidentUpdated={onIncidentUpdated}
      />
    </div>
  );
};

export default ResourcesPage;
