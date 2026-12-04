/**
 * Keeps the short-lived JWT access token strictly in volatile process memory.
 * Never persisted to AsyncStorage or SecureStore.
 */
let inMemoryAccessToken: string | null = null;

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function clearAccessToken(): void {
  inMemoryAccessToken = null;
}
