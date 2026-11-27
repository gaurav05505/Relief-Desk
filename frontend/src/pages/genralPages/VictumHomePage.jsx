import React, { useState } from 'react';
import VictimDashboard from '../../components/victim/VictimDashboard';
import EmergencyTrackingPage from './EmergencyTrackingPage';

const VictumHomePage = ({ onOpenCoordinator, onOpenVolunteer }) => {
  const [activeEmergency, setActiveEmergency] = useState(null);

  if (activeEmergency) {
    return (
      <EmergencyTrackingPage
        key={activeEmergency.requestId}
        emergencyData={activeEmergency}
        onBack={() => setActiveEmergency(null)}
      />
    );
  }

  return (
    <VictimDashboard
      onNavigateToTracking={setActiveEmergency}
      onOpenCoordinator={onOpenCoordinator}
      onOpenVolunteer={onOpenVolunteer}
    />
  );
};

export default VictumHomePage;
