import axios, { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { ApiSuccessEnvelope, AuthResponse } from '../types/api';

interface RetryableConfig extends InternalAxiosRequestConfig {
  _retried?: boolean;
}

export interface ApiClientDeps {
  baseURL: string;
  getAccessToken: () => string | null;
  setAccessToken: (token: string | null) => void;
  getRefreshToken: () => Promise<string | null>;
  saveRefreshToken: (token: string) => Promise<void>;
  onSessionInvalidated: () => void;
  deviceLabel?: string;
}

const EXCLUDED_REFRESH_PATHS = [
  '/auth/refresh',
  '/auth/login',
  '/auth/register',
  '/auth/mfa/verify-login',
];

export function createApiClient(deps: ApiClientDeps): AxiosInstance {
  const client = axios.create({
    baseURL: deps.baseURL,
    timeout: 15_000,
    headers: {
      'Content-Type': 'application/json',
      'X-Device-Label': deps.deviceLabel ?? 'SecurePark Mobile',
    },
  });

  let refreshPromise: Promise<string | null> | null = null;

  async function performSingleFlightRefresh(): Promise<string | null> {
    if (refreshPromise) {
      return refreshPromise;
    }

    refreshPromise = (async () => {
      try {
        const refreshToken = await deps.getRefreshToken();
        if (!refreshToken) {
          deps.setAccessToken(null);
          deps.onSessionInvalidated();
          return null;
        }

        const res = await client.post<ApiSuccessEnvelope<AuthResponse>>('/auth/refresh', {
          refreshToken,
        });

        const nextAccess = res.data.data.tokens.accessToken;
        const nextRefresh = res.data.data.tokens.refreshToken;
        deps.setAccessToken(nextAccess);
        await deps.saveRefreshToken(nextRefresh);
        return nextAccess;
      } catch {
        deps.setAccessToken(null);
        deps.onSessionInvalidated();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();

    return refreshPromise;
  }

  client.interceptors.request.use((config) => {
    const token = deps.getAccessToken();
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalConfig = error.config as RetryableConfig | undefined;
      if (!originalConfig || error.response?.status !== 401) {
        return Promise.reject(error);
      }

      const requestUrl = originalConfig.url ?? '';
      const isExcluded = EXCLUDED_REFRESH_PATHS.some((path) => requestUrl.includes(path));
      if (isExcluded || originalConfig._retried) {
        return Promise.reject(error);
      }

      originalConfig._retried = true;
      const newAccessToken = await performSingleFlightRefresh();
      if (!newAccessToken) {
        return Promise.reject(error);
      }

      originalConfig.headers.Authorization = `Bearer ${newAccessToken}`;
      return client(originalConfig);
    },
  );

  return client;
}
