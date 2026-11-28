import React, { Suspense, lazy, useEffect, useState } from 'react';
const VictumHomePage = lazy(() => import('./pages/genralPages/VictumHomePage'));
const CoordinatorDashboard = lazy(() => import('./pages/coordinatorPages/CoordinatorDashboard'));
const VolunteerHomePage = lazy(() => import('./pages/volunteerPages/VolunteerHomePage'));
const LandingPage = lazy(() => import('./pages/LandingPage'));

const RouteLoading = () => (
  <main aria-busy="true" className="landing-loading">
    Loading Relief Desk…
  </main>
);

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
    const target = new URL(nextPath, window.location.origin);
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    const next = `${target.pathname}${target.search}${target.hash}`;
    if (current !== next) {
      window.history.pushState({}, '', next);
      setPathname(target.pathname);
      window.scrollTo(0, 0);
    }
  };

  if (isCoordinatorPath(pathname)) {
    return (
      <Suspense fallback={<RouteLoading />}>
        <CoordinatorDashboard
          onSwitchToVictim={(isDemo = false) =>
            navigate(isDemo ? '/?demo=true' : '/')
          }
        />
      </Suspense>
    );
  }

  if (isVolunteerPath(pathname)) {
    return (
      <Suspense fallback={<RouteLoading />}>
        <VolunteerHomePage
          pathname={pathname}
          onNavigate={navigate}
          onSwitchToVictim={() => navigate('/')}
        />
      </Suspense>
    );
  }

  if (pathname === '/welcome') {
    return (
      <Suspense fallback={<RouteLoading />}>
        <LandingPage onNavigate={navigate} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteLoading />}>
      <VictumHomePage
        onOpenCoordinator={() => navigate('/coordinator')}
        onOpenVolunteer={() => navigate('/volunteer/dashboard')}
      />
    </Suspense>
  );
};

export default App;
