const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_STORAGE_KEY = 'rd_coordinator_token';
const ORG_STORAGE_KEY = 'rd_coordinator_org_id';

export class ApiError extends Error {
  constructor(message, status = 500, errors = null, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
    this.data = data;
  }
}

export const getStoredToken = () => {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const setStoredToken = (token) => {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted environments
  }
};

export const getStoredOrgId = () => {
  try {
    return window.localStorage.getItem(ORG_STORAGE_KEY);
  } catch {
    return null;
  }
};

export const setStoredOrgId = (orgId) => {
  try {
    if (orgId) {
      window.localStorage.setItem(ORG_STORAGE_KEY, orgId);
    } else {
      window.localStorage.removeItem(ORG_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
};

export const buildQueryString = (params = {}) => {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  });
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
};

export const apiRequest = async (path, options = {}) => {
  const { method = 'GET', body, headers = {}, skipAuth = false } = options;
  const token = skipAuth ? null : getStoredToken();
  const orgId = skipAuth ? null : getStoredOrgId();

  const requestHeaders = {
    'Content-Type': 'application/json',
    ...headers,
  };

  if (token) {
    requestHeaders.Authorization = `Bearer ${token}`;
  }
  if (orgId) {
    requestHeaders['x-org-id'] = orgId;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      'Unable to reach Relief Desk backend server. Check that the API server is running.',
      0,
    );
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json().catch(() => null);
  }

  if (!response.ok) {
    const message =
      payload?.message ||
      (response.status === 502 || response.status === 504
        ? 'Backend API server is offline (502). Start the backend on port 5000 (`npm --prefix backend run dev`).'
        : `Request failed with status ${response.status}`);
    throw new ApiError(message, response.status, payload?.errors || null, payload);
  }

  return payload;
};
