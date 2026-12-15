import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User, UserRole, UserStatus } from '@prisma/client';
import { EncryptionService } from '../common/crypto/encryption.service';
import { hashPassword, verifyPassword } from '../common/crypto/password-hash.util';
import { isStrongPassword } from '../common/utils/password-policy.util';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

describe('Password Policy, Proactive Change & Admin Offline Reset (Mục 3)', () => {
  describe('isStrongPassword complexity policy', () => {
    it('rejects weak passwords and accepts compliant strong passwords', () => {
      expect(isStrongPassword('12345678')).toBe(false);
      expect(isStrongPassword('aaaaaaaa')).toBe(false);
      expect(isStrongPassword('NoSpecial123')).toBe(false);
      expect(isStrongPassword('noupper#123')).toBe(false);
      expect(isStrongPassword('NOLOWER#123')).toBe(false);
      expect(isStrongPassword('NoDigits#abc')).toBe(false);
      expect(isStrongPassword('Sh0rt!')).toBe(false);

      expect(isStrongPassword('SecurePark#2026')).toBe(true);
      expect(isStrongPassword('StaffNew@2027')).toBe(true);
    });
  });

  describe('AuthService.changePassword & UsersService.adminResetUserPassword', () => {
    let authService: AuthService;
    let usersService: UsersService;

    const usersById = new Map<string, User>();
    let sessionsStore: Array<{ id: string; userId: string; revokedAt: Date | null }>;
    const auditEvents: Array<{ eventType: string }> = [];

    const adminId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
    const staffId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    beforeEach(async () => {
      usersById.clear();
      auditEvents.length = 0;
      const now = new Date();
      const initialHash = await hashPassword('SecurePark#2026');

      usersById.set(adminId, {
        id: adminId,
        fullName: 'Nguyen Van Admin',
        email: 'admin@securepark.test',
        passwordHash: initialHash,
        phoneEncrypted: null,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpLastUsedStep: null,
        failedLoginCount: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      });

      usersById.set(staffId, {
        id: staffId,
        fullName: 'Tran Van Staff',
        email: 'staff@securepark.test',
        passwordHash: initialHash,
        phoneEncrypted: null,
        role: UserRole.STAFF,
        status: UserStatus.ACTIVE,
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpLastUsedStep: null,
        failedLoginCount: 5,
        lockedUntil: new Date(now.getTime() + 5 * 60_000),
        createdAt: now,
        updatedAt: now,
      });

      sessionsStore = [
        { id: 'sid-current', userId: staffId, revokedAt: null },
        { id: 'sid-other-1', userId: staffId, revokedAt: null },
        { id: 'sid-other-2', userId: staffId, revokedAt: null },
      ];

      const prismaMock: Record<string, unknown> = {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
            const u = usersById.get(where.id);
            return u ? { ...u } : null;
          }),
          update: jest.fn(
            async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
              const existing = usersById.get(where.id)!;
              const updated = { ...existing, ...data };
              usersById.set(where.id, updated);
              return { ...updated };
            },
          ),
        },
        loginSession: {
          updateMany: jest.fn(
            async ({
              where,
              data,
            }: {
              where: { userId: string; id?: { not: string }; revokedAt: null };
              data: { revokedAt: Date };
            }) => {
              let count = 0;
              for (const s of sessionsStore) {
                if (
                  s.userId === where.userId &&
                  s.revokedAt === null &&
                  (!where.id || s.id !== where.id.not)
                ) {
                  s.revokedAt = data.revokedAt;
                  count++;
                }
              }
              return { count };
            },
          ),
        },
        refreshToken: {
          updateMany: jest.fn(async () => ({ count: 2 })),
        },
        mfaChallenge: {
          deleteMany: jest.fn(async () => ({ count: 0 })),
        },
      };
      prismaMock.$transaction = jest.fn(
        async (cb: (tx: Record<string, unknown>) => Promise<unknown>) => cb(prismaMock),
      );

      const configMock = {
        get: jest.fn((_k: string, fb?: unknown) => fb),
        getOrThrow: jest.fn((k: string) => {
          if (k === 'AES_ACTIVE_KEY_ID') return 'k1';
          if (k === 'AES_KEYS_JSON') {
            return JSON.stringify({ k1: Buffer.alloc(32, 9).toString('base64') });
          }
          throw new Error(k);
        }),
      } as unknown as ConfigService;

      const encryptionService = new EncryptionService(configMock);
      const auditMock = {
        recordEvent: jest.fn(async (ev: { eventType: string }) => {
          auditEvents.push(ev);
        }),
      };

      usersService = new UsersService(
        prismaMock as never,
        encryptionService,
        auditMock as never,
      );

      authService = new AuthService(
        prismaMock as never,
        {} as JwtService,
        configMock,
        usersService,
        auditMock as never,
        {} as never,
      );
    });

    it('changes own password, rejects wrong or identical password, and revokes only OTHER sessions', async () => {
      const actor = {
        userId: staffId,
        sid: 'sid-current',
        role: UserRole.STAFF,
        email: 'staff@securepark.test',
        fullName: 'Tran Van Staff',
      };

      // Wrong current password -> 401
      await expect(
        authService.changePassword(actor, {
          currentPassword: 'WrongCurrentPassword#1',
          newPassword: 'BrandNewPassword#2027',
        }),
      ).rejects.toThrow(UnauthorizedException);

      // Identical new password -> 400 PASSWORD_SAME_AS_OLD
      await expect(
        authService.changePassword(actor, {
          currentPassword: 'SecurePark#2026',
          newPassword: 'SecurePark#2026',
        }),
      ).rejects.toThrow(BadRequestException);

      // Valid change -> revokes 2 other sessions while keeping sid-current active
      const changed = await authService.changePassword(actor, {
        currentPassword: 'SecurePark#2026',
        newPassword: 'BrandNewPassword#2027',
      });
      expect(changed).toEqual({ changed: true, revokedOtherSessionsCount: 2 });
      expect(sessionsStore.find((s) => s.id === 'sid-current')?.revokedAt).toBeNull();
      expect(sessionsStore.find((s) => s.id === 'sid-other-1')?.revokedAt).not.toBeNull();
      expect(sessionsStore.find((s) => s.id === 'sid-other-2')?.revokedAt).not.toBeNull();

      const updatedStaff = usersById.get(staffId)!;
      expect(await verifyPassword(updatedStaff.passwordHash, 'BrandNewPassword#2027')).toBe(true);
      expect(auditEvents.some((e) => e.eventType === 'PASSWORD_CHANGED')).toBe(true);
    });

    it('allows Admin to reset another user password, clears lockout, revokes all sessions, and blocks self-reset', async () => {
      // Admin cannot bypass currentPassword check by calling adminResetUserPassword on themselves
      await expect(
        usersService.adminResetUserPassword(
          adminId,
          { newPassword: 'AdminResetSelf#2027' },
          adminId,
        ),
      ).rejects.toThrow(BadRequestException);

      // Admin resets staff account -> clears lockout & revokes ALL 3 active sessions
      const resetRes = await usersService.adminResetUserPassword(
        staffId,
        { newPassword: 'DeskResetPassword#2027', reason: 'Verified ID card at desk' },
        adminId,
      );
      expect(resetRes).toEqual({
        reset: true,
        targetUserId: staffId,
        revokedSessionsCount: 3,
      });

      const updatedStaff = usersById.get(staffId)!;
      expect(updatedStaff.failedLoginCount).toBe(0);
      expect(updatedStaff.lockedUntil).toBeNull();
      expect(await verifyPassword(updatedStaff.passwordHash, 'DeskResetPassword#2027')).toBe(true);
      expect(sessionsStore.every((s) => s.revokedAt !== null)).toBe(true);
      expect(auditEvents.some((e) => e.eventType === 'ADMIN_PASSWORD_RESET')).toBe(true);
    });
  });
});
