import React from 'react';
import { ArrowLeft } from 'lucide-react';
import IncidentDetails from '../../components/coordinator/IncidentDetails';

const IncidentDetailsPage = ({
  incident,
  loading = false,
  error = '',
  allIncidents = [],
  knownVolunteers = [],
  onIncidentUpdated,
  onBack,
  onOpenResources,
}) => {
  return (
    <div className="space-y-4">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-full bg-[#171717] px-4 py-2 text-xs font-medium text-white hover:bg-[#202020] transition cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Operations
        </button>
      )}

      <IncidentDetails
        incident={incident}
        loading={loading}
        error={error}
        allIncidents={allIncidents}
        knownVolunteers={knownVolunteers}
        onIncidentUpdated={onIncidentUpdated}
        onOpenResources={onOpenResources}
      />
    </div>
  );
};

export default IncidentDetailsPage;
