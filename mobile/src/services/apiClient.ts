import { API_BASE_URL } from '../config/env';
import { createApiClient } from './apiClientFactory';
import { loadRefreshToken, saveRefreshToken } from './secureStorage';
import { clearAccessToken, getAccessToken, setAccessToken } from './tokenMemory';

let sessionInvalidatedHandler: () => void = () => {};

export function registerSessionInvalidatedHandler(handler: () => void): void {
  sessionInvalidatedHandler = handler;
}

export const apiClient = createApiClient({
  baseURL: API_BASE_URL,
  getAccessToken,
  setAccessToken: (token) => {
    if (token === null) {
      clearAccessToken();
    } else {
      setAccessToken(token);
    }
  },
  getRefreshToken: loadRefreshToken,
  saveRefreshToken,
  onSessionInvalidated: () => {
    sessionInvalidatedHandler();
  },
});
