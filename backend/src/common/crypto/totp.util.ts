import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BACKUP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DEFAULT_ISSUER = 'SecurePark';

/**
 * Encodes arbitrary bytes into RFC 4648 Base32 without '=' padding.
 */
export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;

    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decodes an RFC 4648 Base32 string (case-insensitive, ignoring spaces/hyphens/'=') into bytes.
 */
export function base32Decode(encoded: string): Buffer {
  const cleaned = encoded.replace(/[\s=-]+/g, '').toUpperCase();
  if (!cleaned) {
    throw new Error('Base32 input cannot be empty.');
  }

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character: ${cleaned[i]}`);
    }
    value = (value << 5) | idx;
    bits += 5;

    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generates a 160-bit (20-byte) CSPRNG secret encoded in Base32 per RFC 4226 §4.
 */
export function generateTotpSecret(byteLength = 20): string {
  return base32Encode(randomBytes(byteLength));
}

/**
 * Builds an otpauth:// URI compatible with Google Authenticator, Microsoft Authenticator, and Authy.
 */
export function buildOtpAuthUri(params: {
  secretBase32: string;
  accountEmail: string;
  issuer?: string;
}): string {
  const issuer = params.issuer ?? TOTP_DEFAULT_ISSUER;
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(params.accountEmail)}`;
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

export function getTotpTimeStep(nowMs: number = Date.now(), periodSeconds = TOTP_PERIOD_SECONDS): number {
  return Math.floor(nowMs / 1000 / periodSeconds);
}

/**
 * Computes the 6-digit RFC 6238 / RFC 4226 HMAC-SHA1 code for a given time step counter.
 */
export function computeTotpAtStep(secretBase32: string, step: number, digits = TOTP_DIGITS): string {
  const key = base32Decode(secretBase32);
  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(step / 0x1_0000_0000);
  const low = step >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const otp = binary % 10 ** digits;
  return String(otp).padStart(digits, '0');
}

export interface VerifyTotpResult {
  valid: boolean;
  matchedStep: number | null;
}

/**
 * Verifies a 6-digit TOTP candidate within a ±windowSteps clock-drift window
 * using constant-time comparison and monotonic step replay protection.
 */
export function verifyTotpCode(params: {
  secretBase32: string;
  candidateCode: string;
  nowMs?: number;
  windowSteps?: number;
  lastUsedStep?: number | null;
}): VerifyTotpResult {
  const cleaned = params.candidateCode.trim();
  if (!/^\d{6}$/.test(cleaned)) {
    return { valid: false, matchedStep: null };
  }

  const currentStep = getTotpTimeStep(params.nowMs ?? Date.now());
  const windowSteps = params.windowSteps ?? 1;
  const candidateBuf = Buffer.from(cleaned, 'utf8');

  let matchedStep: number | null = null;

  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const step = currentStep + delta;
    if (step < 0) {
      continue;
    }
    const expected = computeTotpAtStep(params.secretBase32, step);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === candidateBuf.length && timingSafeEqual(expectedBuf, candidateBuf)) {
      matchedStep = step;
    }
  }

  if (matchedStep === null) {
    return { valid: false, matchedStep: null };
  }

  if (
    params.lastUsedStep !== undefined &&
    params.lastUsedStep !== null &&
    matchedStep <= params.lastUsedStep
  ) {
    return { valid: false, matchedStep: null };
  }

  return { valid: true, matchedStep };
}

/**
 * Generates 8 single-use backup recovery codes formatted as `XXXX-XXXX` (~40 bits entropy each)
 * using unambiguous uppercase alphanumeric characters (no 0/O/1/I).
 */
export function generateBackupRecoveryCodes(count = 8): string[] {
  const codes = new Set<string>();
  while (codes.size < count) {
    const bytes = randomBytes(8);
    let chars = '';
    for (let i = 0; i < 8; i++) {
      chars += BACKUP_CODE_ALPHABET[bytes[i] % BACKUP_CODE_ALPHABET.length];
    }
    codes.add(`${chars.slice(0, 4)}-${chars.slice(4, 8)}`);
  }
  return Array.from(codes);
}

export function normalizeBackupCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function isBackupCodeFormat(raw: string): boolean {
  const normalized = normalizeBackupCode(raw);
  return /^[A-Z2-9]{8}$/.test(normalized);
}

/**
 * Domain-separated SHA-256 hash binding a backup recovery code to its owner userId.
 */
export function hashBackupCode(userId: string, rawCode: string): string {
  const normalized = normalizeBackupCode(rawCode);
  return createHash('sha256')
    .update(`mfa-backup:${userId}:${normalized}`, 'utf8')
    .digest('hex');
}
