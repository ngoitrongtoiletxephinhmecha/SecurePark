import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  computeTotpAtStep,
  generateBackupRecoveryCodes,
  generateTotpSecret,
  getTotpTimeStep,
  hashBackupCode,
  isBackupCodeFormat,
  verifyTotpCode,
} from './totp.util';

describe('totp.util (RFC 6238 & Backup Recovery Codes)', () => {
  // RFC 6238 Appendix B standard ASCII secret: "12345678901234567890" (20 bytes)
  const rfcSecretBase32 = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

  it('round-trips Base32 encoding and decoding accurately', () => {
    const secret = generateTotpSecret(20);
    expect(secret).toMatch(/^[A-Z2-7]+$/);
    const decoded = base32Decode(secret);
    expect(decoded.length).toBe(20);
    expect(base32Encode(decoded)).toBe(secret);
  });

  it('matches official RFC 6238 SHA-1 test vectors (6 digits)', () => {
    // T = 59s -> step 1 -> 8-digit RFC vector 94287082 -> 6-digit mod 10^6 is 287082
    expect(computeTotpAtStep(rfcSecretBase32, getTotpTimeStep(59_000))).toBe('287082');
    // T = 1111111109s -> step 37037036 -> 8-digit 07081804 -> 6-digit 081804
    expect(computeTotpAtStep(rfcSecretBase32, getTotpTimeStep(1_111_111_109_000))).toBe('081804');
    // T = 1234567890s -> step 41152263 -> 8-digit 89005924 -> 6-digit 005924
    expect(computeTotpAtStep(rfcSecretBase32, getTotpTimeStep(1_234_567_890_000))).toBe('005924');
  });

  it('accepts valid code within ±1 window and blocks replay of the same or earlier step', () => {
    const nowMs = 1_700_000_000_000;
    const step = getTotpTimeStep(nowMs);
    const currentCode = computeTotpAtStep(rfcSecretBase32, step);
    const previousStepCode = computeTotpAtStep(rfcSecretBase32, step - 1);

    const firstVerify = verifyTotpCode({
      secretBase32: rfcSecretBase32,
      candidateCode: currentCode,
      nowMs,
      lastUsedStep: null,
    });
    expect(firstVerify).toEqual({ valid: true, matchedStep: step });

    // Replaying exact same step must be rejected
    const replaySame = verifyTotpCode({
      secretBase32: rfcSecretBase32,
      candidateCode: currentCode,
      nowMs,
      lastUsedStep: step,
    });
    expect(replaySame.valid).toBe(false);

    // Replaying an earlier step within ±1 window must also be rejected
    const replayOlder = verifyTotpCode({
      secretBase32: rfcSecretBase32,
      candidateCode: previousStepCode,
      nowMs,
      lastUsedStep: step,
    });
    expect(replayOlder.valid).toBe(false);
  });

  it('builds valid otpauth:// URI and domain-separated backup recovery codes', () => {
    const uri = buildOtpAuthUri({
      secretBase32: 'JBSWY3DPEHPK3PXP',
      accountEmail: 'admin@securepark.test',
      issuer: 'SecurePark',
    });
    expect(uri).toContain('otpauth://totp/SecurePark:admin%40securepark.test?');
    expect(uri).toContain('secret=JBSWY3DPEHPK3PXP');

    const codes = generateBackupRecoveryCodes(8);
    expect(codes).toHaveLength(8);
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(isBackupCodeFormat(c)).toBe(true);
    }

    // Same code hashes differently for different users (domain separation)
    const h1 = hashBackupCode('user-1', codes[0]);
    const h2 = hashBackupCode('user-2', codes[0]);
    expect(h1).not.toBe(h2);
    // Hyphen/lowercase insensitive normalization
    expect(hashBackupCode('user-1', codes[0].replace('-', '').toLowerCase())).toBe(h1);
  });
});
