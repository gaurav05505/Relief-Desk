import React, { useEffect, useState } from 'react';
import VictumHomePage from './pages/genralPages/VictumHomePage';
import CoordinatorDashboard from './pages/coordinatorPages/CoordinatorDashboard';
import VolunteerHomePage from './pages/volunteerPages/VolunteerHomePage';

const isCoordinatorPath = (pathname) => pathname.startsWith('/coordinator');
const isVolunteerPath = (pathname) => pathname.startsWith('/volunteer');

const App = () => {
  const [pathname, setPathname] = useState(() => window.location.pathname);

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (nextPath) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
      setPathname(nextPath);
    }
  };

  if (isCoordinatorPath(pathname)) {
    return <CoordinatorDashboard onSwitchToVictim={() => navigate('/')} />;
  }

  if (isVolunteerPath(pathname)) {
    return (
      <VolunteerHomePage
        pathname={pathname}
        onNavigate={navigate}
        onSwitchToVictim={() => navigate('/')}
      />
    );
  }

  return (
    <VictumHomePage
      onOpenCoordinator={() => navigate('/coordinator')}
      onOpenVolunteer={() => navigate('/volunteer/dashboard')}
    />
  );
};

export default App;
