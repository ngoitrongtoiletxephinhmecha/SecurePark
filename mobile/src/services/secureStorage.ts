import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { PinLockRecord } from '../security/pinCrypto';

const REFRESH_TOKEN_KEY = 'sp_refresh_token';
const PIN_RECORD_PREFIX = 'sp_pin_state_';
const GUIDE_SEEN_PREFIX = 'sp_guide_seen_v1_';

const memoryFallbackStore = new Map<string, string>();

async function setItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallbackStore.set(key, value);
    return;
  }
  await SecureStore.setItemAsync(key, value, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    return memoryFallbackStore.get(key) ?? null;
  }
  return SecureStore.getItemAsync(key);
}

async function deleteItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    memoryFallbackStore.delete(key);
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export async function saveRefreshToken(token: string): Promise<void> {
  await setItem(REFRESH_TOKEN_KEY, token);
}

export async function loadRefreshToken(): Promise<string | null> {
  return getItem(REFRESH_TOKEN_KEY);
}

export async function clearRefreshToken(): Promise<void> {
  await deleteItem(REFRESH_TOKEN_KEY);
}

function guideStorageKey(userId: string): string {
  return GUIDE_SEEN_PREFIX + userId.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export async function loadGuideSeen(userId: string): Promise<boolean> {
  return (await getItem(guideStorageKey(userId))) === 'seen';
}

export async function saveGuideSeen(userId: string): Promise<void> {
  await setItem(guideStorageKey(userId), 'seen');
}

function pinStorageKey(userId: string): string {
  const sanitized = userId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${PIN_RECORD_PREFIX}${sanitized}`;
}

function isValidPinRecord(candidate: unknown): candidate is PinLockRecord {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const obj = candidate as Record<string, unknown>;
  return (
    obj.version === 1 &&
    obj.algorithm === 'PBKDF2-HMAC-SHA256' &&
    typeof obj.iterations === 'number' &&
    typeof obj.saltHex === 'string' &&
    typeof obj.verifierHex === 'string' &&
    typeof obj.failedAttempts === 'number' &&
    (obj.lockoutUntilMs === null || typeof obj.lockoutUntilMs === 'number') &&
    typeof obj.biometricEnabled === 'boolean'
  );
}

export async function savePinRecord(userId: string, record: PinLockRecord): Promise<void> {
  await setItem(pinStorageKey(userId), JSON.stringify(record));
}

export async function loadPinRecord(
  userId: string,
): Promise<{ record: PinLockRecord | null; corrupted: boolean }> {
  try {
    const raw = await getItem(pinStorageKey(userId));
    if (!raw) {
      return { record: null, corrupted: false };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isValidPinRecord(parsed)) {
      return { record: null, corrupted: true };
    }
    return { record: parsed, corrupted: false };
  } catch {
    return { record: null, corrupted: true };
  }
}

export async function clearPinRecord(userId: string): Promise<void> {
  await deleteItem(pinStorageKey(userId));
}
