const REFRESH_STORAGE_KEY = 'securepark_web_refresh_token';

// Access token is kept strictly in memory (never written to localStorage).
// Refresh token is persisted in localStorage so F5 / page reload seamlessly restores the session
// via single-use rotating POST /auth/refresh until the user explicitly logs out.
let memoryAccessToken = null;
let refreshInFlight = null;
let onUnauthorizedCallback = () => {};

export function setOnUnauthorized(fn) {
  onUnauthorizedCallback = fn;
}

export function extractAuthTokens(payload) {
  const accessToken = payload?.tokens?.accessToken ?? payload?.accessToken ?? null;
  const refreshToken = payload?.tokens?.refreshToken ?? payload?.refreshToken ?? null;
  return { accessToken, refreshToken };
}

export function setTokens(accessToken, refreshToken) {
  memoryAccessToken = accessToken || null;
  if (refreshToken) {
    localStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
  }
}

export function clearTokens() {
  memoryAccessToken = null;
  localStorage.removeItem(REFRESH_STORAGE_KEY);
}

export function hasStoredRefreshToken() {
  return Boolean(localStorage.getItem(REFRESH_STORAGE_KEY));
}

export class ApiError extends Error {
  constructor(message, code, status, details) {
    super(message);
    this.code = code || 'REQUEST_FAILED';
    this.status = status || 500;
    this.details = details;
  }
}

async function rawFetch(path, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'X-Device-Label': 'SecurePark Web Console',
    ...(options.headers || {}),
  };

  if (memoryAccessToken && !options.skipAuth) {
    headers.Authorization = `Bearer ${memoryAccessToken}`;
  }

  const res = await fetch(`/api${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errObj = json?.error || {};
    const msg =
      errObj.message ||
      (Array.isArray(json?.message) ? json.message.join(', ') : json?.message) ||
      `Lỗi máy chủ (${res.status})`;
    throw new ApiError(msg, errObj.code, res.status, errObj.details);
  }

  // Preserve `{ data, meta }` envelope for paginated endpoints; unwrap `{ data }` for single objects.
  if (json && typeof json === 'object' && 'data' in json && 'meta' in json) {
    return { data: json.data, meta: json.meta };
  }
  return json?.data !== undefined ? json.data : json;
}

export async function refreshSession() {
  if (refreshInFlight) return refreshInFlight;

  const refreshToken = localStorage.getItem(REFRESH_STORAGE_KEY);
  if (!refreshToken) {
    throw new ApiError('Chưa đăng nhập', 'NO_REFRESH_TOKEN', 401);
  }

  refreshInFlight = (async () => {
    try {
      const data = await rawFetch('/auth/refresh', {
        method: 'POST',
        body: { refreshToken },
        skipAuth: true,
      });
      const tokens = extractAuthTokens(data);
      if (!tokens.accessToken || !tokens.refreshToken) {
        throw new ApiError('Phản hồi làm mới phiên không hợp lệ', 'INVALID_REFRESH_RESPONSE', 401);
      }
      setTokens(tokens.accessToken, tokens.refreshToken);
      return data;
    } catch (err) {
      clearTokens();
      throw err;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function apiRequest(path, options = {}) {
  try {
    return await rawFetch(path, options);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && !options.skipAuth && !options._retried) {
      if (hasStoredRefreshToken()) {
        try {
          await refreshSession();
          return await rawFetch(path, { ...options, _retried: true });
        } catch {
          onUnauthorizedCallback();
          throw err;
        }
      }
      onUnauthorizedCallback();
    }
    throw err;
  }
}

export const api = {
  get: (path) => apiRequest(path, { method: 'GET' }),
  post: (path, body, opts = {}) => apiRequest(path, { method: 'POST', body, ...opts }),
  patch: (path, body) => apiRequest(path, { method: 'PATCH', body }),
  delete: (path) => apiRequest(path, { method: 'DELETE' }),
};
