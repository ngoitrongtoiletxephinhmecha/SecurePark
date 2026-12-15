import { Request } from 'express';

const SENSITIVE_KEY_PATTERN =
  /(password|pin|authorization|cookie|token|secret|aes|key|phone|ciphertext|totp|otp|recovery|backup|challenge)/i;

/**
 * Extracts client IP respecting Express `trust proxy` configuration.
 * Normalizes IPv6-mapped IPv4 addresses (::ffff:127.0.0.1 -> 127.0.0.1).
 */
export function extractClientIp(request: Request): string {
  const raw = request.ip || request.socket?.remoteAddress || 'unknown';
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

/**
 * Masks an IPv4/IPv6 address according to privacy-preserving log policy.
 * Keeps prefix for correlation without storing full client IP if desired,
 * or preserves localhost addresses in local test/dev.
 */
export function normalizeIpForAudit(ip: string | undefined): string | null {
  if (!ip || ip === 'unknown') {
    return null;
  }
  const cleaned = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  if (cleaned === '127.0.0.1' || cleaned === '::1') {
    return cleaned;
  }
  const ipv4Parts = cleaned.split('.');
  if (ipv4Parts.length === 4) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.${ipv4Parts[2]}.0/24`;
  }
  const ipv6Parts = cleaned.split(':');
  if (ipv6Parts.length >= 4) {
    return `${ipv6Parts.slice(0, 4).join(':')}::/64`;
  }
  return 'masked';
}

/**
 * Filters metadata using an explicit allowlist of keys and drops/redacts any sensitive keys.
 */
export function sanitizeAuditMetadata(
  metadata: Record<string, unknown> | undefined,
  allowedKeys: readonly string[],
): Record<string, unknown> | undefined {
  if (!metadata) {
    return undefined;
  }

  const sanitized: Record<string, unknown> = {};
  for (const key of allowedKeys) {
    if (!(key in metadata)) {
      continue;
    }
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      continue;
    }
    const value = metadata[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value === 'string') {
      sanitized[key] = value.slice(0, 256);
    } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
      sanitized[key] = value;
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

/**
 * Masks an email address for safe audit logging (e.g. "cu***@securepark.test").
 */
export function maskEmail(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) {
    return '***';
  }
  const [local, domain] = parts;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}
