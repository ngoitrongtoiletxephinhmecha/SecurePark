import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User, UserRole, UserStatus } from '@prisma/client';
import { EncryptionService } from '../common/crypto/encryption.service';
import { hashPassword } from '../common/crypto/password-hash.util';
import { computeTotpAtStep, getTotpTimeStep } from '../common/crypto/totp.util';
import { MfaService } from './mfa.service';

describe('MfaService (2FA TOTP & Backup Recovery Lifecycle)', () => {
  let mfaService: MfaService;
  let encryptionService: EncryptionService;

  let userRecord: User;
  let backupCodesStore: Array<{ id: string; userId: string; codeHash: string; usedAt: Date | null }>;
  let challengesStore: Array<{
    id: string;
    userId: string;
    tokenHash: string;
    deviceLabel: string;
    failedAttempts: number;
    expiresAt: Date;
    usedAt: Date | null;
  }>;

  const auditEvents: Array<{ eventType: string }> = [];

  beforeEach(async () => {
    backupCodesStore = [];
    challengesStore = [];
    auditEvents.length = 0;

    const passwordHash = await hashPassword('SecurePark#2026');
    userRecord = {
      id: '11111111-1111-1111-1111-111111111111',
      fullName: 'Test Admin',
      email: 'admin@securepark.test',
      passwordHash,
      phoneEncrypted: null,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      totpEnabled: false,
      totpSecretEncrypted: null,
      totpLastUsedStep: null,
      failedLoginCount: 0,
      lockedUntil: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const configService = {
      getOrThrow: (key: string) => {
        if (key === 'AES_ACTIVE_KEY_ID') return 'k1';
        if (key === 'AES_KEYS_JSON') {
          return JSON.stringify({ k1: Buffer.alloc(32, 7).toString('base64') });
        }
        throw new Error(`Missing key ${key}`);
      },
    } as unknown as ConfigService;

    encryptionService = new EncryptionService(configService);

    const prismaMock: Record<string, unknown> = {
      user: {
        findUnique: jest.fn(async () => ({ ...userRecord })),
        update: jest.fn(async ({ data }: { data: Partial<User> }) => {
          userRecord = { ...userRecord, ...data };
          return { ...userRecord };
        }),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { OR?: Array<{ totpLastUsedStep?: null | { lt: number } }> };
            data: Partial<User>;
          }) => {
            const currentStep = userRecord.totpLastUsedStep;
            const ltCond = where.OR?.find(
              (c) => c.totpLastUsedStep && typeof c.totpLastUsedStep === 'object',
            )?.totpLastUsedStep as { lt: number } | undefined;

            const allowed =
              currentStep === null || (ltCond !== undefined && currentStep < ltCond.lt);
            if (!allowed) {
              return { count: 0 };
            }
            userRecord = { ...userRecord, ...data };
            return { count: 1 };
          },
        ),
      },
      mfaBackupCode: {
        count: jest.fn(
          async () => backupCodesStore.filter((c) => c.usedAt === null).length,
        ),
        deleteMany: jest.fn(async () => {
          backupCodesStore = [];
          return { count: 0 };
        }),
        createMany: jest.fn(
          async ({ data }: { data: Array<{ userId: string; codeHash: string }> }) => {
            backupCodesStore.push(
              ...data.map((item, idx) => ({
                id: `bc-${idx}`,
                userId: item.userId,
                codeHash: item.codeHash,
                usedAt: null,
              })),
            );
            return { count: data.length };
          },
        ),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { userId: string; codeHash: string; usedAt: null };
            data: { usedAt: Date };
          }) => {
            const found = backupCodesStore.find(
              (b) =>
                b.userId === where.userId &&
                b.codeHash === where.codeHash &&
                b.usedAt === null,
            );
            if (!found) return { count: 0 };
            found.usedAt = data.usedAt;
            return { count: 1 };
          },
        ),
      },
      mfaChallenge: {
        deleteMany: jest.fn(async () => ({ count: 0 })),
        create: jest.fn(
          async ({
            data,
          }: {
            data: {
              userId: string;
              tokenHash: string;
              deviceLabel: string;
              expiresAt: Date;
            };
          }) => {
            const item = {
              id: `ch-${challengesStore.length + 1}`,
              userId: data.userId,
              tokenHash: data.tokenHash,
              deviceLabel: data.deviceLabel,
              failedAttempts: 0,
              expiresAt: data.expiresAt,
              usedAt: null,
            };
            challengesStore.push(item);
            return item;
          },
        ),
        findUnique: jest.fn(async ({ where }: { where: { tokenHash: string } }) => {
          const ch = challengesStore.find((c) => c.tokenHash === where.tokenHash);
          if (!ch) return null;
          return { ...ch, user: { ...userRecord } };
        }),
        update: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string };
            data: { failedAttempts: number; expiresAt?: Date };
          }) => {
            const ch = challengesStore.find((c) => c.id === where.id);
            if (ch) {
              ch.failedAttempts = data.failedAttempts;
              if (data.expiresAt) ch.expiresAt = data.expiresAt;
            }
            return ch;
          },
        ),
        updateMany: jest.fn(
          async ({
            where,
            data,
          }: {
            where: { id: string; usedAt: null; expiresAt: { gt: Date } };
            data: { usedAt: Date };
          }) => {
            const ch = challengesStore.find(
              (c) =>
                c.id === where.id &&
                c.usedAt === null &&
                c.expiresAt.getTime() > where.expiresAt.gt.getTime(),
            );
            if (!ch) return { count: 0 };
            ch.usedAt = data.usedAt;
            return { count: 1 };
          },
        ),
      },
    };
    prismaMock.$transaction = jest.fn(
      async (cb: (tx: Record<string, unknown>) => Promise<unknown>) => cb(prismaMock),
    );

    const auditMock = {
      recordEvent: jest.fn(async (event: { eventType: string }) => {
        auditEvents.push(event);
      }),
    };

    mfaService = new MfaService(
      prismaMock as never,
      encryptionService,
      auditMock as never,
    );
  });

  it('completes setup, enables TOTP, blocks same-step replay, verifies backup code once, and disables 2FA', async () => {
    // 1. Rejects setup with wrong current password
    await expect(mfaService.setupTotp(userRecord.id, 'WrongPass#123')).rejects.toThrow(
      UnauthorizedException,
    );

    // 2. Initializes encrypted TOTP secret
    const setup = await mfaService.setupTotp(userRecord.id, 'SecurePark#2026');
    expect(setup.secret).toMatch(/^[A-Z2-7]+$/);
    expect(userRecord.totpSecretEncrypted).toContain('v1:k1:');
    expect(userRecord.totpEnabled).toBe(false);

    // 3. Activates 2FA using current 6-digit TOTP and receives 8 backup codes
    const stepNow = getTotpTimeStep();
    const validCode = computeTotpAtStep(setup.secret, stepNow);
    const enabled = await mfaService.enableTotp(userRecord.id, validCode);
    expect(enabled.enabled).toBe(true);
    expect(enabled.backupCodes).toHaveLength(8);
    expect(userRecord.totpEnabled).toBe(true);

    // 4. Creates a login challenge; replaying exact same TOTP step must fail!
    const challenge1 = await mfaService.createLoginChallenge(userRecord, 'Pixel 8');
    await expect(
      mfaService.verifyLoginChallenge(challenge1.challengeToken, validCode),
    ).rejects.toThrow(UnauthorizedException);

    // 5. Next 30-second step (+1 within ±1 window) succeeds
    const nextStepCode = computeTotpAtStep(setup.secret, stepNow + 1);
    const verifiedTotp = await mfaService.verifyLoginChallenge(
      challenge1.challengeToken,
      nextStepCode,
    );
    expect(verifiedTotp.mfaMethod).toBe('TOTP');

    // 6. Second login challenge consumed using a one-time backup recovery code
    const challenge2 = await mfaService.createLoginChallenge(userRecord, 'Pixel 8');
    const recoveryCode = enabled.backupCodes[0];
    const verifiedBackup = await mfaService.verifyLoginChallenge(
      challenge2.challengeToken,
      recoveryCode,
    );
    expect(verifiedBackup.mfaMethod).toBe('BACKUP_CODE');

    const statusAfterBackup = await mfaService.getStatus(userRecord.id);
    expect(statusAfterBackup.remainingBackupCodes).toBe(7);

    // 7. Reusing the same backup recovery code on a third login challenge is rejected
    const challenge3 = await mfaService.createLoginChallenge(userRecord, 'Pixel 8');
    await expect(
      mfaService.verifyLoginChallenge(challenge3.challengeToken, recoveryCode),
    ).rejects.toThrow(UnauthorizedException);

    // 8. Disabling 2FA with password + another unused backup code clears secret & codes
    const disableRes = await mfaService.disableTotp(
      userRecord.id,
      'SecurePark#2026',
      enabled.backupCodes[1],
    );
    expect(disableRes.disabled).toBe(true);
    expect(userRecord.totpEnabled).toBe(false);
    expect(userRecord.totpSecretEncrypted).toBeNull();
  });
});
