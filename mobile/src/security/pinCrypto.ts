import { PIN_COOLDOWN_SECONDS, PIN_KDF_ITERATIONS, PIN_MAX_ATTEMPTS } from '../config/constants';

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

export function sha256(message: Uint8Array): Uint8Array {
  const bitLen = message.length * 8;
  const paddedLen = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[message.length] = 0x80;

  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

export function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const normalizedKey = key.length > blockSize ? sha256(key) : key;
  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  oKeyPad.fill(0x5c);
  iKeyPad.fill(0x36);

  for (let i = 0; i < normalizedKey.length; i++) {
    oKeyPad[i] ^= normalizedKey[i];
    iKeyPad[i] ^= normalizedKey[i];
  }

  const innerInput = new Uint8Array(blockSize + message.length);
  innerInput.set(iKeyPad);
  innerInput.set(message, blockSize);
  const innerHash = sha256(innerInput);

  const outerInput = new Uint8Array(blockSize + 32);
  outerInput.set(oKeyPad);
  outerInput.set(innerHash, blockSize);
  return sha256(outerInput);
}

/**
 * RFC 2898 PBKDF2-HMAC-SHA256 implementation for device-local PIN verifier derivation.
 */
export function pbkdf2HmacSha256(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  dkLen: number,
): Uint8Array {
  const hLen = 32;
  const blocks = Math.ceil(dkLen / hLen);
  const derived = new Uint8Array(blocks * hLen);

  const saltWithIndex = new Uint8Array(salt.length + 4);
  saltWithIndex.set(salt);
  const view = new DataView(saltWithIndex.buffer);

  for (let blockIndex = 1; blockIndex <= blocks; blockIndex++) {
    view.setUint32(salt.length, blockIndex, false);
    let u = hmacSha256(password, saltWithIndex);
    const t = new Uint8Array(u);

    for (let iter = 1; iter < iterations; iter++) {
      u = hmacSha256(password, u);
      for (let j = 0; j < hLen; j++) {
        t[j] ^= u[j];
      }
    }

    derived.set(t, (blockIndex - 1) * hLen);
  }

  return derived.slice(0, dkLen);
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    throw new Error('Invalid hex string');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function encodeUtf8(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

export interface PinLockRecord {
  version: 1;
  algorithm: 'PBKDF2-HMAC-SHA256';
  iterations: number;
  saltHex: string;
  verifierHex: string;
  failedAttempts: number;
  lockoutUntilMs: number | null;
  biometricEnabled: boolean;
}

export function createPinRecord(
  pin: string,
  saltBytes: Uint8Array,
  biometricEnabled = false,
  iterations = PIN_KDF_ITERATIONS,
): PinLockRecord {
  if (!/^\d{6}$/.test(pin)) {
    throw new Error('PIN must be exactly 6 digits.');
  }
  const verifier = pbkdf2HmacSha256(encodeUtf8(pin), saltBytes, iterations, 32);
  return {
    version: 1,
    algorithm: 'PBKDF2-HMAC-SHA256',
    iterations,
    saltHex: bytesToHex(saltBytes),
    verifierHex: bytesToHex(verifier),
    failedAttempts: 0,
    lockoutUntilMs: null,
    biometricEnabled,
  };
}

export interface PinVerificationResult {
  success: boolean;
  lockedOut: boolean;
  remainingAttempts: number;
  remainingCooldownSeconds: number;
  nextRecord: PinLockRecord;
}

export function evaluatePinAttempt(
  record: PinLockRecord,
  candidatePin: string,
  nowMs = Date.now(),
): PinVerificationResult {
  if (record.lockoutUntilMs && record.lockoutUntilMs > nowMs) {
    const remainingCooldownSeconds = Math.ceil((record.lockoutUntilMs - nowMs) / 1000);
    return {
      success: false,
      lockedOut: true,
      remainingAttempts: 0,
      remainingCooldownSeconds,
      nextRecord: record,
    };
  }

  // Cooldown expired: reset lockout window cleanly before evaluating new attempt
  const baseFailedAttempts =
    record.lockoutUntilMs && record.lockoutUntilMs <= nowMs ? 0 : record.failedAttempts;

  const salt = hexToBytes(record.saltHex);
  const expected = hexToBytes(record.verifierHex);
  const derived = pbkdf2HmacSha256(encodeUtf8(candidatePin), salt, record.iterations, 32);
  const matched = constantTimeEqual(derived, expected);

  if (matched) {
    return {
      success: true,
      lockedOut: false,
      remainingAttempts: PIN_MAX_ATTEMPTS,
      remainingCooldownSeconds: 0,
      nextRecord: {
        ...record,
        failedAttempts: 0,
        lockoutUntilMs: null,
      },
    };
  }

  const nextFailures = baseFailedAttempts + 1;
  if (nextFailures >= PIN_MAX_ATTEMPTS) {
    const lockoutUntilMs = nowMs + PIN_COOLDOWN_SECONDS * 1000;
    return {
      success: false,
      lockedOut: true,
      remainingAttempts: 0,
      remainingCooldownSeconds: PIN_COOLDOWN_SECONDS,
      nextRecord: {
        ...record,
        failedAttempts: nextFailures,
        lockoutUntilMs,
      },
    };
  }

  return {
    success: false,
    lockedOut: false,
    remainingAttempts: PIN_MAX_ATTEMPTS - nextFailures,
    remainingCooldownSeconds: 0,
    nextRecord: {
      ...record,
      failedAttempts: nextFailures,
      lockoutUntilMs: null,
    },
  };
}
