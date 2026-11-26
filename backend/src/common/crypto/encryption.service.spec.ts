import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'node:crypto';
import { DecryptionError, EncryptionService } from './encryption.service';

function makeConfig(activeKeyId: string, keys: Record<string, string>): ConfigService {
  return {
    getOrThrow: (key: string) => {
      if (key === 'AES_ACTIVE_KEY_ID') {
        return activeKeyId;
      }
      if (key === 'AES_KEYS_JSON') {
        return JSON.stringify(keys);
      }
      throw new Error(`Unexpected config key: ${key}`);
    },
  } as unknown as ConfigService;
}

describe('EncryptionService (AES-256-GCM)', () => {
  const key1 = randomBytes(32).toString('base64');
  const key2 = randomBytes(32).toString('base64');

  it('encrypts with fresh 96-bit nonces and decrypts round-trip with matching AAD', () => {
    const service = new EncryptionService(makeConfig('k1', { k1: key1 }));
    const aad = 'user:11111111-1111-1111-1111-111111111111:phone';
    const plaintext = '+84901234567';

    const c1 = service.encrypt(plaintext, aad);
    const c2 = service.encrypt(plaintext, aad);

    expect(c1).not.toEqual(c2);
    expect(c1.startsWith('v1:k1:')).toBe(true);
    expect(c1).not.toContain(plaintext);
    expect(service.decrypt(c1, aad)).toBe(plaintext);
    expect(service.decrypt(c2, aad)).toBe(plaintext);
  });

  it('rejects tampered ciphertext and mismatched AAD context', () => {
    const service = new EncryptionService(makeConfig('k1', { k1: key1 }));
    const aad = 'user:11111111-1111-1111-1111-111111111111:phone';
    const encrypted = service.encrypt('+84901234567', aad);

    const parts = encrypted.split(':');
    const tamperedBytes = Buffer.from(parts[4], 'base64');
    tamperedBytes[0] = tamperedBytes[0] ^ 0xff;
    parts[4] = tamperedBytes.toString('base64');
    const tampered = parts.join(':');

    expect(() => service.decrypt(tampered, aad)).toThrow(DecryptionError);
    expect(() =>
      service.decrypt(encrypted, 'user:22222222-2222-2222-2222-222222222222:phone'),
    ).toThrow(DecryptionError);
  });

  it('reads payloads encrypted with old key while writing with rotated active key', () => {
    const legacyService = new EncryptionService(makeConfig('k1', { k1: key1 }));
    const aad = 'user:11111111-1111-1111-1111-111111111111:phone';
    const oldPayload = legacyService.encrypt('+84909999999', aad);

    const rotatedService = new EncryptionService(makeConfig('k2', { k1: key1, k2: key2 }));
    expect(rotatedService.decrypt(oldPayload, aad)).toBe('+84909999999');

    const newPayload = rotatedService.encrypt('+84908888888', aad);
    expect(newPayload.startsWith('v1:k2:')).toBe(true);
    expect(rotatedService.decrypt(newPayload, aad)).toBe('+84908888888');
  });
});
