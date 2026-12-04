import { AxiosAdapter, AxiosResponse } from 'axios';
import { createApiClient } from './apiClientFactory';

describe('apiClient single-flight refresh queue', () => {
  it('coalesces concurrent 401 responses into a single /auth/refresh call and retries once', async () => {
    let currentAccess: string | null = 'expired-access-token';
    let currentRefresh: string | null = 'refresh-token-1';
    let refreshCalls = 0;
    let invalidatedCalls = 0;

    const adapter: AxiosAdapter = async (config) => {
      const url = config.url ?? '';
      if (url === '/auth/refresh') {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            data: {
              user: { id: 'u1' },
              tokens: {
                accessToken: 'fresh-access-token',
                refreshToken: 'refresh-token-2',
              },
            },
          },
        } as AxiosResponse;
      }

      if (config.headers?.Authorization === 'Bearer fresh-access-token') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { data: { ok: true, path: url } },
        } as AxiosResponse;
      }

      const error = new Error('Unauthorized') as Error & {
        config: typeof config;
        response: AxiosResponse;
        isAxiosError: boolean;
      };
      error.isAxiosError = true;
      error.config = config;
      error.response = {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config,
        data: { error: { code: 'UNAUTHORIZED', message: 'Expired' }, requestId: 'r1' },
      };
      throw error;
    };

    const client = createApiClient({
      baseURL: 'http://localhost:3000',
      getAccessToken: () => currentAccess,
      setAccessToken: (t) => {
        currentAccess = t;
      },
      getRefreshToken: async () => currentRefresh,
      saveRefreshToken: async (t) => {
        currentRefresh = t;
      },
      onSessionInvalidated: () => {
        invalidatedCalls += 1;
      },
      deviceLabel: 'Jest Test',
    });
    client.defaults.adapter = adapter;

    const [r1, r2, r3] = await Promise.all([
      client.get('/vehicles'),
      client.get('/parking/active'),
      client.get('/auth/me'),
    ]);

    expect(refreshCalls).toBe(1);
    expect(invalidatedCalls).toBe(0);
    expect(currentAccess).toBe('fresh-access-token');
    expect(currentRefresh).toBe('refresh-token-2');
    expect(r1.data.data.ok).toBe(true);
    expect(r2.data.data.ok).toBe(true);
    expect(r3.data.data.ok).toBe(true);
  });

  it('excludes /auth/refresh from 401 interception and invalidates session on refresh failure', async () => {
    let currentAccess: string | null = 'expired-access-token';
    let refreshCalls = 0;
    let invalidatedCalls = 0;

    const adapter: AxiosAdapter = async (config) => {
      if (config.url === '/auth/refresh') {
        refreshCalls += 1;
      }
      const error = new Error('Unauthorized') as Error & {
        config: typeof config;
        response: AxiosResponse;
        isAxiosError: boolean;
      };
      error.isAxiosError = true;
      error.config = config;
      error.response = {
        status: 401,
        statusText: 'Unauthorized',
        headers: {},
        config,
        data: { error: { code: 'REFRESH_TOKEN_REUSED', message: 'Revoked' }, requestId: 'r2' },
      };
      throw error;
    };

    const client = createApiClient({
      baseURL: 'http://localhost:3000',
      getAccessToken: () => currentAccess,
      setAccessToken: (t) => {
        currentAccess = t;
      },
      getRefreshToken: async () => 'revoked-refresh-token',
      saveRefreshToken: async () => {},
      onSessionInvalidated: () => {
        invalidatedCalls += 1;
      },
      deviceLabel: 'Jest Test',
    });
    client.defaults.adapter = adapter;

    await expect(client.get('/auth/me')).rejects.toThrow();
    expect(refreshCalls).toBe(1);
    expect(invalidatedCalls).toBe(1);
    expect(currentAccess).toBeNull();
  });
});
