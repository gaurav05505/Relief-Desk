import { apiRequest, setStoredOrgId, setStoredToken } from './apiClient';

export const loginCoordinator = async ({ email, password }) => {
  const res = await apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password },
    skipAuth: true,
  });

  if (res?.token) {
    setStoredToken(res.token);
  }
  if (res?.user?.orgIds?.[0]) {
    setStoredOrgId(res.user.orgIds[0]);
  }
  return res;
};

export const registerOrganizationAdmin = async ({
  name,
  email,
  password,
  organizationName,
  organizationSlug,
  region,
}) => {
  const res = await apiRequest('/api/auth/register', {
    method: 'POST',
    body: {
      name,
      email,
      password,
      organizationName,
      organizationSlug,
      region,
    },
    skipAuth: true,
  });

  if (res?.token) {
    setStoredToken(res.token);
  }
  if (res?.organization?.id || res?.user?.orgIds?.[0]) {
    setStoredOrgId(res?.organization?.id || res?.user?.orgIds?.[0]);
  }
  return res;
};

export const fetchCurrentUser = async () => {
  return apiRequest('/api/auth/me');
};

export const logoutCoordinator = () => {
  setStoredToken(null);
  setStoredOrgId(null);
};
