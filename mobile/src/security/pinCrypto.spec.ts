import {
  bytesToHex,
  createPinRecord,
  evaluatePinAttempt,
  pbkdf2HmacSha256,
} from './pinCrypto';

describe('pinCrypto (PBKDF2-HMAC-SHA256 & Lockout)', () => {
  it('matches official RFC 6070 PBKDF2-HMAC-SHA256 test vectors', () => {
    const enc = new TextEncoder();
    const dk1 = pbkdf2HmacSha256(enc.encode('password'), enc.encode('salt'), 1, 32);
    expect(bytesToHex(dk1)).toBe(
      '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b',
    );

    const dk2 = pbkdf2HmacSha256(enc.encode('password'), enc.encode('salt'), 2, 32);
    expect(bytesToHex(dk2)).toBe(
      'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43',
    );
  });

  it('verifies correct PIN, tracks 5 wrong attempts, enforces 30s cooldown, and resets after cooldown', () => {
    const salt = new Uint8Array(16).fill(0xab);
    let record = createPinRecord('246810', salt, false, 1000);

    expect(record.verifierHex).not.toContain('246810');

    // 4 wrong attempts
    for (let i = 1; i <= 4; i++) {
      const res = evaluatePinAttempt(record, '000000', 10_000 + i);
      expect(res.success).toBe(false);
      expect(res.lockedOut).toBe(false);
      expect(res.remainingAttempts).toBe(5 - i);
      record = res.nextRecord;
    }

    // 5th wrong attempt triggers 30s cooldown
    const locked = evaluatePinAttempt(record, '000000', 20_000);
    expect(locked.success).toBe(false);
    expect(locked.lockedOut).toBe(true);
    expect(locked.remainingCooldownSeconds).toBe(30);
    record = locked.nextRecord;

    // Even correct PIN is rejected during active cooldown (e.g. +10s)
    const duringCooldown = evaluatePinAttempt(record, '246810', 30_000);
    expect(duringCooldown.success).toBe(false);
    expect(duringCooldown.lockedOut).toBe(true);
    expect(duringCooldown.remainingCooldownSeconds).toBe(20);

    // After 30s cooldown expires (+31s), correct PIN unlocks and resets counter
    const afterCooldown = evaluatePinAttempt(record, '246810', 51_000);
    expect(afterCooldown.success).toBe(true);
    expect(afterCooldown.lockedOut).toBe(false);
    expect(afterCooldown.nextRecord.failedAttempts).toBe(0);
    expect(afterCooldown.nextRecord.lockoutUntilMs).toBeNull();
  });
});
