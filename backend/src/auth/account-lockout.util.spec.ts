import { HttpException, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User, UserRole, UserStatus } from '@prisma/client';
import { hashPassword } from '../common/crypto/password-hash.util';
import {
  evaluateProgressiveAccountLockout,
  formatLockoutRetryVi,
} from './account-lockout.util';
import { AuthService } from './auth.service';

describe('Account Brute-Force Lockout (Mục 2)', () => {
  describe('evaluateProgressiveAccountLockout & formatLockoutRetryVi', () => {
    it('applies 5m at 5th failure, 15m at 10th failure, and 30m at >=15 failures', () => {
      for (const n of [1, 2, 3, 4]) {
        expect(evaluateProgressiveAccountLockout(n, 5).shouldLock).toBe(false);
      }

      const tier1 = evaluateProgressiveAccountLockout(5, 5);
      expect(tier1).toEqual({
        shouldLock: true,
        lockDurationMs: 5 * 60_000,
        lockoutMinutes: 5,
      });

      for (const n of [6, 7, 8, 9]) {
        expect(evaluateProgressiveAccountLockout(n, 5).shouldLock).toBe(false);
      }

      const tier2 = evaluateProgressiveAccountLockout(10, 5);
      expect(tier2).toEqual({
        shouldLock: true,
        lockDurationMs: 15 * 60_000,
        lockoutMinutes: 15,
      });

      for (const n of [15, 16, 20]) {
        const tier3 = evaluateProgressiveAccountLockout(n, 5);
        expect(tier3).toEqual({
          shouldLock: true,
          lockDurationMs: 30 * 60_000,
          lockoutMinutes: 30,
        });
      }
    });

    it('formats retry countdown cleanly in Vietnamese', () => {
      expect(formatLockoutRetryVi(300)).toBe('5 phút');
      expect(formatLockoutRetryVi(292)).toBe('4 phút 52 giây');
      expect(formatLockoutRetryVi(45)).toBe('45 giây');
    });
  });

  describe('AuthService.login progressive per-account lockout', () => {
    let authService: AuthService;
    const usersByEmail = new Map<string, User>();
    const auditEvents: Array<{ eventType: string; userId?: string | null }> = [];

    beforeEach(async () => {
      usersByEmail.clear();
      auditEvents.length = 0;

      const passwordHash = await hashPassword('SecurePark#2026');
      const now = new Date();
      usersByEmail.set('customer@securepark.test', {
        id: '22222222-2222-2222-2222-222222222222',
        fullName: 'Le Thi Customer',
        email: 'customer@securepark.test',
        passwordHash,
        phoneEncrypted: null,
        role: UserRole.CUSTOMER,
        status: UserStatus.ACTIVE,
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpLastUsedStep: null,
        failedLoginCount: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      });

      usersByEmail.set('staff@securepark.test', {
        id: '33333333-3333-3333-3333-333333333333',
        fullName: 'Tran Van Staff',
        email: 'staff@securepark.test',
        passwordHash,
        phoneEncrypted: null,
        role: UserRole.STAFF,
        status: UserStatus.ACTIVE,
        totpEnabled: false,
        totpSecretEncrypted: null,
        totpLastUsedStep: null,
        failedLoginCount: 0,
        lockedUntil: null,
        createdAt: now,
        updatedAt: now,
      });

      const prismaMock: Record<string, unknown> = {
        user: {
          findUnique: jest.fn(async ({ where }: { where: { email?: string; id?: string } }) => {
            if (where.email) {
              const found = usersByEmail.get(where.email);
              return found ? { ...found } : null;
            }
            for (const u of usersByEmail.values()) {
              if (u.id === where.id) return { ...u };
            }
            return null;
          }),
          update: jest.fn(
            async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
              for (const [email, u] of usersByEmail.entries()) {
                if (u.id === where.id) {
                  const updated = { ...u, ...data };
                  usersByEmail.set(email, updated);
                  return { ...updated };
                }
              }
              throw new Error('User not found');
            },
          ),
        },
        loginSession: {
          create: jest.fn(async ({ data }: { data: { userId: string } }) => ({
            id: 'session-1',
            userId: data.userId,
          })),
        },
        refreshToken: {
          create: jest.fn(async () => ({ id: 'rt-1' })),
        },
      };
      prismaMock.$transaction = jest.fn(
        async (cb: (tx: Record<string, unknown>) => Promise<unknown>) => cb(prismaMock),
      );

      const jwtMock = {
        signAsync: jest.fn(async () => 'signed-jwt-access-token'),
      } as unknown as JwtService;

      const configMock = {
        get: jest.fn((key: string, fallback?: unknown) => fallback),
      } as unknown as ConfigService;

      const usersServiceMock = {
        toSafeUserView: jest.fn(async (u: User) => ({
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          phone: null,
          role: u.role,
          status: u.status,
          totpEnabled: u.totpEnabled,
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
        })),
      };

      const auditMock = {
        recordEvent: jest.fn(async (ev: { eventType: string; userId?: string | null }) => {
          auditEvents.push(ev);
        }),
      };

      const mfaMock = {
        createLoginChallenge: jest.fn(),
        verifyLoginChallenge: jest.fn(),
      };

      authService = new AuthService(
        prismaMock as never,
        jwtMock,
        configMock,
        usersServiceMock as never,
        auditMock as never,
        mfaMock as never,
      );
    });

    it('locks only the targeted email after 5 wrong attempts, leaves other accounts unaffected, and resets on valid login after expiry', async () => {
      // 1..4 wrong password attempts -> 401 INVALID_CREDENTIALS
      for (let i = 1; i <= 4; i++) {
        await expect(
          authService.login(
            { email: 'customer@securepark.test', password: 'WrongPassword!' },
            'Pixel 8',
          ),
        ).rejects.toThrow(UnauthorizedException);
      }
      expect(usersByEmail.get('customer@securepark.test')?.failedLoginCount).toBe(4);
      expect(usersByEmail.get('customer@securepark.test')?.lockedUntil).toBeNull();

      // 5th wrong attempt -> 429 ACCOUNT_TEMPORARILY_LOCKED + ACCOUNT_TEMP_LOCKED audit event
      let fifthError: unknown;
      try {
        await authService.login(
          { email: 'customer@securepark.test', password: 'WrongPassword!' },
          'Pixel 8',
        );
      } catch (err) {
        fifthError = err;
      }
      expect(fifthError).toBeInstanceOf(HttpException);
      expect((fifthError as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect((fifthError as HttpException).getResponse()).toMatchObject({
        code: 'ACCOUNT_TEMPORARILY_LOCKED',
      });
      expect(
        auditEvents.some((e) => e.eventType === 'ACCOUNT_TEMP_LOCKED'),
      ).toBe(true);

      // Even submitting the CORRECT password while lockedUntil > now is still blocked (429)!
      await expect(
        authService.login(
          { email: 'customer@securepark.test', password: 'SecurePark#2026' },
          'Pixel 8',
        ),
      ).rejects.toMatchObject({ status: HttpStatus.TOO_MANY_REQUESTS });

      // Another account on the exact same IP/network (`staff@securepark.test`) logs in smoothly!
      const staffRes = await authService.login(
        { email: 'staff@securepark.test', password: 'SecurePark#2026' },
        'Pixel 8',
      );
      expect('tokens' in staffRes && staffRes.tokens.accessToken).toBe('signed-jwt-access-token');

      // Simulate lockout expiration -> valid password succeeds and resets failedLoginCount to 0!
      const lockedCustomer = usersByEmail.get('customer@securepark.test')!;
      usersByEmail.set('customer@securepark.test', {
        ...lockedCustomer,
        lockedUntil: new Date(Date.now() - 1_000),
      });

      const custRes = await authService.login(
        { email: 'customer@securepark.test', password: 'SecurePark#2026' },
        'Pixel 8',
      );
      expect('tokens' in custRes && custRes.user.email).toBe('customer@securepark.test');
      expect(usersByEmail.get('customer@securepark.test')?.failedLoginCount).toBe(0);
      expect(usersByEmail.get('customer@securepark.test')?.lockedUntil).toBeNull();
    });
  });
});
