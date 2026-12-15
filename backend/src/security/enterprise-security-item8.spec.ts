import { ConfigService } from '@nestjs/config';
import { ThrottlerStorageService } from '@nestjs/throttler';
import { randomBytes } from 'node:crypto';
import {
  DecryptionError,
  EncryptionService,
  isWeakAesKey,
} from '../common/crypto/encryption.service';
import { validateEnvironment } from '../config/env.validation';
import { AuditService } from './audit.service';
import { DeviceAttestationService } from './device-attestation.service';
import {
  encodeRespCommand,
  parseRespReply,
  RedisThrottlerStorage,
} from './redis-throttler.storage';

function mockConfigService(values: Record<string, string | undefined>): ConfigService {
  return {
    get: <T>(key: string, defaultValue?: T): T =>
      (values[key] !== undefined ? values[key] : defaultValue) as T,
    getOrThrow: <T>(key: string): T => {
      const value = values[key];
      if (value === undefined) {
        throw new Error(`Missing config key ${key}`);
      }
      return value as T;
    },
  } as unknown as ConfigService;
}

describe('Mục 8: Enterprise Security (Key Rotation, Redis Throttler & Device Attestation)', () => {
  describe('AES-256-GCM Weak Key Detection & Zero-Downtime Key Rotation', () => {
    const weakKeyB64 = Buffer.alloc(32, 0).toString('base64'); // AAAA...=
    const strongKeyB64 = randomBytes(32).toString('base64');

    it('identifies all-zero placeholder key as weak and CSPRNG key as strong', () => {
      expect(isWeakAesKey(Buffer.from(weakKeyB64, 'base64'))).toBe(true);
      expect(isWeakAesKey(Buffer.from(strongKeyB64, 'base64'))).toBe(false);
    });

    it('re-encrypts ciphertext from older key k1 to active key k2 while enforcing AAD', () => {
      const oldSvc = new EncryptionService(
        mockConfigService({
          AES_ACTIVE_KEY_ID: 'k1',
          AES_KEYS_JSON: JSON.stringify({ k1: weakKeyB64 }),
        }),
      );
      const aad = 'user:11111111-1111-4111-8111-111111111111:phone';
      const oldCipher = oldSvc.encrypt('0901234567', aad);
      expect(oldSvc.extractKeyId(oldCipher)).toBe('k1');
      expect(oldSvc.getKeyRingPosture().isProductionSafe).toBe(false);

      const rotatedSvc = new EncryptionService(
        mockConfigService({
          AES_ACTIVE_KEY_ID: 'k2',
          AES_KEYS_JSON: JSON.stringify({ k1: weakKeyB64, k2: strongKeyB64 }),
        }),
      );

      const rotated = rotatedSvc.reEncryptToActiveKey(oldCipher, aad);
      expect(rotated.rotated).toBe(true);
      expect(rotated.fromKeyId).toBe('k1');
      expect(rotatedSvc.extractKeyId(rotated.payload)).toBe('k2');
      expect(rotatedSvc.decrypt(rotated.payload, aad)).toBe('0901234567');

      // Re-running on an already-rotated record is a no-op
      const secondPass = rotatedSvc.reEncryptToActiveKey(rotated.payload, aad);
      expect(secondPass.rotated).toBe(false);

      // Tampered AAD must still fail authentication
      expect(() => rotatedSvc.reEncryptToActiveKey(oldCipher, 'user:wrong:phone')).toThrow(
        DecryptionError,
      );
    });

    it('rejects weak placeholder AES keys when NODE_ENV=production', () => {
      const baseEnv = {
        NODE_ENV: 'production',
        PORT: '3000',
        DATABASE_URL: 'postgresql://securepark:pass@localhost:5432/securepark',
        JWT_ACCESS_SECRET: 'a-very-strong-jwt-secret-key-at-least-32-chars',
        AES_ACTIVE_KEY_ID: 'k1',
        AES_KEYS_JSON: JSON.stringify({ k1: weakKeyB64 }),
      };

      expect(() => validateEnvironment(baseEnv)).toThrow(/weak\/placeholder key/i);

      expect(() =>
        validateEnvironment({
          ...baseEnv,
          AES_KEYS_JSON: JSON.stringify({ k1: strongKeyB64 }),
        }),
      ).not.toThrow();
    });
  });

  describe('RedisThrottlerStorage RESP2 protocol & memory fallback', () => {
    it('encodes RESP2 commands and parses RESP2 integer/string replies accurately', () => {
      expect(encodeRespCommand(['INCR', 'rl:test'])).toBe('*2\r\n$4\r\nINCR\r\n$7\r\nrl:test\r\n');
      expect(parseRespReply(':42\r\n')).toBe(42);
      expect(parseRespReply('+OK\r\n')).toBe('OK');
      expect(parseRespReply('$4\r\nPONG\r\n')).toBe('PONG');
      expect(parseRespReply('$-1\r\n')).toBeNull();
    });

    it('falls back cleanly to in-memory storage when REDIS_URL is unset', async () => {
      const memory = new ThrottlerStorageService();
      const storage = new RedisThrottlerStorage(mockConfigService({}), memory);

      expect(storage.getBackendStatus()).toEqual({
        backend: 'memory',
        redisConfigured: false,
        lastFallbackReason: null,
      });

      const rec1 = await storage.increment('ip:1.2.3.4', 60_000, 5, 0, 'default');
      const rec2 = await storage.increment('ip:1.2.3.4', 60_000, 5, 0, 'default');
      expect(rec1.totalHits).toBe(1);
      expect(rec2.totalHits).toBe(2);
    });
  });

  describe('Server-Side Device Integrity Attestation', () => {
    const auditMock = {
      recordEvent: jest.fn().mockResolvedValue(undefined),
    } as unknown as AuditService;

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('verifies single-use challenge-response and blocks nonce replay', async () => {
      const service = new DeviceAttestationService(
        mockConfigService({ ATTESTATION_MODE: 'advisory' }),
        auditMock,
      );

      const challenge = service.issueChallenge('user-1', 'sess-1');
      expect(challenge.nonce.length).toBeGreaterThanOrEqual(32);

      const result = await service.verifyAttestation('user-1', 'sess-1', {
        nonce: challenge.nonce,
        platform: 'android',
        provider: 'PLAY_INTEGRITY',
        attestationToken: 'eyJhbGciOiJFUzI1NiJ9.signed-play-integrity-token-payload',
        deviceSignals: {
          isDevBuild: false,
          isEmulatorOrTestKeys: false,
          signals: [],
        },
      });

      expect(result.verified).toBe(true);
      expect(result.verdict).toBe('TRUSTED');
      expect(result.riskLevel).toBe('LOW');

      // Replaying the same nonce must be rejected
      await expect(
        service.verifyAttestation('user-1', 'sess-1', {
          nonce: challenge.nonce,
          platform: 'android',
          provider: 'PLAY_INTEGRITY',
          attestationToken: 'eyJhbGciOiJFUzI1NiJ9.signed-play-integrity-token-payload',
          deviceSignals: {
            isDevBuild: false,
            isEmulatorOrTestKeys: false,
            signals: [],
          },
        }),
      ).rejects.toMatchObject({
        response: { code: 'ATTESTATION_NONCE_INVALID' },
      });
    });

    it('flags emulator / rooted signals as COMPROMISED_OR_EMULATOR and enforces strict mode', async () => {
      const strictService = new DeviceAttestationService(
        mockConfigService({ ATTESTATION_MODE: 'strict' }),
        auditMock,
      );

      const c1 = strictService.issueChallenge('user-2', 'sess-2');
      const emulatorResult = await strictService.verifyAttestation('user-2', 'sess-2', {
        nonce: c1.nonce,
        platform: 'android',
        provider: 'DEV_SELF_ATTESTED',
        deviceSignals: {
          isDevBuild: true,
          isEmulatorOrTestKeys: true,
          signals: ['Phát hiện môi trường giả lập hoặc test-keys ROM'],
        },
      });
      expect(emulatorResult.verified).toBe(false);
      expect(emulatorResult.verdict).toBe('COMPROMISED_OR_EMULATOR');
      expect(emulatorResult.riskLevel).toBe('HIGH');

      const c2 = strictService.issueChallenge('user-2', 'sess-2');
      const devInStrict = await strictService.verifyAttestation('user-2', 'sess-2', {
        nonce: c2.nonce,
        platform: 'android',
        provider: 'DEV_SELF_ATTESTED',
        deviceSignals: {
          isDevBuild: true,
          isEmulatorOrTestKeys: false,
          signals: [],
        },
      });
      expect(devInStrict.verified).toBe(false);
      expect(devInStrict.verdict).toBe('DEV_ATTESTED');
      expect(devInStrict.mode).toBe('strict');
    });
  });
});
