import axios from 'axios';

export const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(
  /\/$/,
  '',
);

export const SOCKET_URL =
  (import.meta.env.VITE_SOCKET_URL || API_BASE_URL || '').replace(/\/$/, '') ||
  undefined;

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

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

const hasHeader = (headers, name) => {
  if (!headers) return false;
  if (typeof headers.has === 'function') return headers.has(name);
  const lower = name.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === lower);
};

const setHeader = (headers, name, value) => {
  if (typeof headers.set === 'function') {
    headers.set(name, value);
  } else {
    headers[name] = value;
  }
};

apiClient.interceptors.request.use((config) => {
  if (!config.skipAuth) {
    config.headers = config.headers || {};
    const token = getStoredToken();
    const orgId = getStoredOrgId();

    if (token && !hasHeader(config.headers, 'Authorization')) {
      setHeader(config.headers, 'Authorization', `Bearer ${token}`);
    }
    if (orgId && !hasHeader(config.headers, 'x-org-id')) {
      setHeader(config.headers, 'x-org-id', orgId);
    }
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    if (!error?.response) {
      return Promise.reject(
        new ApiError(
          'Unable to reach Relief Desk backend server. Check that the API server is running.',
          0,
        ),
      );
    }

    const { status, data: payload } = error.response;
    const message =
      payload?.message ||
      (status === 502 || status === 504
        ? 'Backend API server is unavailable. Please verify the backend service is running.'
        : `Request failed with status ${status}`);

    return Promise.reject(
      new ApiError(message, status, payload?.errors || null, payload ?? null),
    );
  },
);

export const apiRequest = async (path, options = {}) => {
  const { method = 'GET', body, headers = {}, skipAuth = false } = options;

  const response = await apiClient.request({
    url: path,
    method,
    headers,
    skipAuth,
    ...(body !== undefined ? { data: body } : {}),
  });

  return response?.data ?? null;
};
