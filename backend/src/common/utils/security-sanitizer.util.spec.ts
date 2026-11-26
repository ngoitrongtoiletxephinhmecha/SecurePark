import { maskEmail, normalizeIpForAudit, sanitizeAuditMetadata } from './security-sanitizer.util';

describe('security-sanitizer.util', () => {
  it('masks IPv4 and IPv6 addresses while keeping localhost exact', () => {
    expect(normalizeIpForAudit('127.0.0.1')).toBe('127.0.0.1');
    expect(normalizeIpForAudit('::ffff:192.168.1.45')).toBe('192.168.1.0/24');
    expect(normalizeIpForAudit('2001:db8:85a3:0:0:8a2e:370:7334')).toBe('2001:db8:85a3:0::/64');
    expect(normalizeIpForAudit(undefined)).toBeNull();
  });

  it('filters audit metadata via allowlist and drops sensitive keys', () => {
    const result = sanitizeAuditMetadata(
      {
        role: 'CUSTOMER',
        password: 'secret',
        accessToken: 'jwt-value',
        phone: '+84901234567',
        extraField: 'ignored',
        reason: 'invalid_password',
      },
      ['role', 'password', 'reason'],
    );

    expect(result).toEqual({
      role: 'CUSTOMER',
      reason: 'invalid_password',
    });
  });

  it('masks email addresses safely', () => {
    expect(maskEmail('customer@securepark.test')).toBe('cu***@securepark.test');
    expect(maskEmail('a@b.com')).toBe('a***@b.com');
  });
});
