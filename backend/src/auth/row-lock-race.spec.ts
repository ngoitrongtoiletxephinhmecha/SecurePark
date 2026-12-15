import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User, UserRole, UserStatus } from '@prisma/client';
import { createHash } from 'node:crypto';
import { EncryptionService } from '../common/crypto/encryption.service';
import { hashPassword } from '../common/crypto/password-hash.util';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

/**
 * Lightweight async mutex manager simulating PostgreSQL row-level exclusive locks
 * (`SELECT ... FOR NO KEY UPDATE` on `users` and `SELECT ... FOR UPDATE` on `login_sessions`).
 */
class RowLockCoordinator {
  private readonly queues = new Map<string, Promise<void>>();

  async acquire(key: string): Promise<() => void> {
    const previous = this.queues.get(key) ?? Promise.resolve();
    let releaseFn!: () => void;
    const next = new Promise<void>((resolve) => {
      releaseFn = resolve;
    });
    const chained = previous.then(() => next);
    this.queues.set(key, chained);
    await previous;
    return () => {
      releaseFn();
    };
  }
}

describe('Row-Level Locking & TOCTOU Race Condition Protection (Mục 4)', () => {
  let authService: AuthService;
  let usersService: UsersService;
  let lockCoordinator: RowLockCoordinator;

  const adminId = '10000000-0000-0000-0000-000000000001';
  const customerId = '20000000-0000-0000-0000-000000000002';
  const sessionStolenId = '30000000-0000-0000-0000-000000000003';
  const sessionOwnerId = '40000000-0000-0000-0000-000000000004';
  const rawRefreshToken = 'valid-single-use-refresh-token-value-123456';
  const refreshTokenHash = createHash('sha256').update(rawRefreshToken, 'utf8').digest('hex');

  const users = new Map<string, User>();
  let sessions: Array<{
    id: string;
    userId: string;
    deviceLabel: string;
    createdAt: Date;
    lastSeenAt: Date;
    expiresAt: Date;
    revokedAt: Date | null;
  }>;
  let refreshTokens: Array<{
    id: string;
    loginSessionId: string;
    tokenHash: string;
    expiresAt: Date;
    usedAt: Date | null;
    revokedAt: Date | null;
  }>;
  const auditEvents: Array<{ eventType: string }> = [];

  beforeEach(async () => {
    lockCoordinator = new RowLockCoordinator();
    users.clear();
    auditEvents.length = 0;

    const now = new Date();
    const future = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const pwdHash = await hashPassword('SecurePark#2026');

    users.set(adminId, {
      id: adminId,
      fullName: 'Admin',
      email: 'admin@securepark.test',
      passwordHash: pwdHash,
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

    users.set(customerId, {
      id: customerId,
      fullName: 'Customer',
      email: 'customer@securepark.test',
      passwordHash: pwdHash,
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

    sessions = [
      {
        id: sessionStolenId,
        userId: customerId,
        deviceLabel: 'Device B',
        createdAt: now,
        lastSeenAt: now,
        expiresAt: future,
        revokedAt: null,
      },
      {
        id: sessionOwnerId,
        userId: customerId,
        deviceLabel: 'Device A',
        createdAt: now,
        lastSeenAt: now,
        expiresAt: future,
        revokedAt: null,
      },
    ];

    refreshTokens = [
      {
        id: 'rt-stolen-1',
        loginSessionId: sessionStolenId,
        tokenHash: refreshTokenHash,
        expiresAt: future,
        usedAt: null,
        revokedAt: null,
      },
    ];

    const buildTxClient = (heldReleases: Array<() => void>) => {
      const acquiredKeys = new Set<string>();
      const lockOnce = async (key: string) => {
        if (acquiredKeys.has(key)) return;
        const release = await lockCoordinator.acquire(key);
        acquiredKeys.add(key);
        heldReleases.push(release);
      };

      return {
        $queryRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
          const sql = strings.join('?');
          const id = String(values[0]);
          if (sql.includes('FROM users')) {
            await lockOnce(`users:${id}`);
            const u = users.get(id);
            return u ? [{ id: u.id }] : [];
          }
          if (sql.includes('FROM login_sessions')) {
            await lockOnce(`login_sessions:${id}`);
            const s = sessions.find((item) => item.id === id);
            return s
              ? [
                  {
                    id: s.id,
                    user_id: s.userId,
                    revoked_at: s.revokedAt,
                    expires_at: s.expiresAt,
                  },
                ]
              : [];
          }
          return [];
        }),
        user: {
          findUnique: jest.fn(async ({ where }: { where: { id?: string; email?: string } }) => {
            if (where.id) {
              const u = users.get(where.id);
              return u ? { ...u } : null;
            }
            for (const u of users.values()) {
              if (u.email === where.email) return { ...u };
            }
            return null;
          }),
          update: jest.fn(
            async ({ where, data }: { where: { id: string }; data: Partial<User> }) => {
              const current = users.get(where.id)!;
              const next = { ...current, ...data };
              users.set(where.id, next);
              return { ...next };
            },
          ),
        },
        loginSession: {
          findUnique: jest.fn(async ({ where }: { where: { id: string } }) => {
            const s = sessions.find((item) => item.id === where.id);
            return s ? { ...s } : null;
          }),
          create: jest.fn(
            async ({
              data,
            }: {
              data: { userId: string; deviceLabel: string; lastSeenAt: Date; expiresAt: Date };
            }) => {
              const created = {
                id: `sid-${sessions.length + 1}`,
                userId: data.userId,
                deviceLabel: data.deviceLabel,
                createdAt: new Date(),
                lastSeenAt: data.lastSeenAt,
                expiresAt: data.expiresAt,
                revokedAt: null,
              };
              sessions.push(created);
              return created;
            },
          ),
          update: jest.fn(
            async ({
              where,
              data,
            }: {
              where: { id: string };
              data: { lastSeenAt?: Date; expiresAt?: Date; revokedAt?: Date };
            }) => {
              const s = sessions.find((item) => item.id === where.id)!;
              Object.assign(s, data);
              return { ...s };
            },
          ),
          updateMany: jest.fn(
            async ({
              where,
              data,
            }: {
              where: { id?: string | { not: string }; userId?: string; revokedAt?: null };
              data: { revokedAt: Date };
            }) => {
              let count = 0;
              for (const s of sessions) {
                const matchUser = !where.userId || s.userId === where.userId;
                const matchRevoked = where.revokedAt === null ? s.revokedAt === null : true;
                const matchId =
                  where.id === undefined
                    ? true
                    : typeof where.id === 'string'
                      ? s.id === where.id
                      : s.id !== where.id.not;
                if (matchUser && matchRevoked && matchId) {
                  s.revokedAt = data.revokedAt;
                  count++;
                }
              }
              return { count };
            },
          ),
        },
        refreshToken: {
          findUnique: jest.fn(async ({ where }: { where: { tokenHash: string } }) => {
            const rt = refreshTokens.find((item) => item.tokenHash === where.tokenHash);
            if (!rt) return null;
            const sess = sessions.find((s) => s.id === rt.loginSessionId)!;
            const usr = users.get(sess.userId)!;
            return {
              ...rt,
              loginSession: {
                ...sess,
                user: { ...usr },
              },
            };
          }),
          create: jest.fn(
            async ({
              data,
            }: {
              data: { loginSessionId: string; tokenHash: string; expiresAt: Date };
            }) => {
              const created = {
                id: `rt-${refreshTokens.length + 1}`,
                loginSessionId: data.loginSessionId,
                tokenHash: data.tokenHash,
                expiresAt: data.expiresAt,
                usedAt: null,
                revokedAt: null,
              };
              refreshTokens.push(created);
              return created;
            },
          ),
          updateMany: jest.fn(
            async ({
              where,
              data,
            }: {
              where: {
                id?: string;
                loginSessionId?: string;
                usedAt?: null;
                revokedAt?: null;
                loginSession?: { userId: string; id?: { not: string } };
              };
              data: { usedAt?: Date; revokedAt?: Date };
            }) => {
              let count = 0;
              for (const rt of refreshTokens) {
                const sess = sessions.find((s) => s.id === rt.loginSessionId)!;
                if (where.id && rt.id !== where.id) continue;
                if (where.loginSessionId && rt.loginSessionId !== where.loginSessionId) continue;
                if (where.usedAt === null && rt.usedAt !== null) continue;
                if (where.revokedAt === null && rt.revokedAt !== null) continue;
                if (where.loginSession) {
                  if (sess.userId !== where.loginSession.userId) continue;
                  if (where.loginSession.id && sess.id === where.loginSession.id.not) continue;
                }
                if (data.usedAt) rt.usedAt = data.usedAt;
                if (data.revokedAt) rt.revokedAt = data.revokedAt;
                count++;
              }
              return { count };
            },
          ),
        },
        mfaChallenge: {
          deleteMany: jest.fn(async () => ({ count: 0 })),
        },
      };
    };

    const rootPrisma: Record<string, unknown> = {
      ...buildTxClient([]),
      $transaction: jest.fn(async (cb: (tx: Record<string, unknown>) => Promise<unknown>) => {
        const releases: Array<() => void> = [];
        const tx = buildTxClient(releases);
        try {
          return await cb(tx);
        } finally {
          for (const rel of releases.reverse()) {
            rel();
          }
        }
      }),
    };

    const configMock = {
      get: jest.fn((_k: string, fb?: unknown) => fb),
      getOrThrow: jest.fn((k: string) => {
        if (k === 'AES_ACTIVE_KEY_ID') return 'k1';
        if (k === 'AES_KEYS_JSON') {
          return JSON.stringify({ k1: Buffer.alloc(32, 3).toString('base64') });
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

    usersService = new UsersService(rootPrisma as never, encryptionService, auditMock as never);
    authService = new AuthService(
      rootPrisma as never,
      { signAsync: jest.fn(async () => 'jwt-token') } as unknown as JwtService,
      configMock,
      usersService,
      auditMock as never,
      {} as never,
    );
  });

  it('blocks in-flight refresh() when Admin locks the account while the row lock is held', async () => {
    // Hold the PostgreSQL `users` row lock first (simulating Admin's lock transaction winning the race)
    const releaseAdminLock = await lockCoordinator.acquire(`users:${customerId}`);

    // Start refresh() concurrently -> its pre-read sees ACTIVE, then it blocks waiting for `users` row lock
    const refreshPromise = authService.refresh({ refreshToken: rawRefreshToken });

    // Yield microtasks so refresh() completes its unlocked pre-read and queues on `lockUserRow`
    await new Promise((r) => setTimeout(r, 15));

    // Simulate Admin transaction mutating status=LOCKED & revoking sessions before releasing row lock
    const cust = users.get(customerId)!;
    users.set(customerId, { ...cust, status: UserStatus.LOCKED });
    for (const s of sessions) {
      if (s.userId === customerId) s.revokedAt = new Date();
    }
    releaseAdminLock();

    // Post-lock re-validation inside refresh() must catch LOCKED and reject with 403!
    await expect(refreshPromise).rejects.toThrow(ForbiddenException);
  });

  it('blocks in-flight refresh() on Device B when Device A concurrently changes password and revokes other sessions', async () => {
    // Hold `users` row lock while Device B's refresh() passes unlocked pre-check
    const releaseOwnerLock = await lockCoordinator.acquire(`users:${customerId}`);

    const stolenRefreshPromise = authService.refresh({ refreshToken: rawRefreshToken });
    await new Promise((r) => setTimeout(r, 15));

    // Device A revokes all sessions other than `sessionOwnerId` while holding the row lock
    const targetSession = sessions.find((s) => s.id === sessionStolenId)!;
    targetSession.revokedAt = new Date();
    releaseOwnerLock();

    // Device B acquires lock next, re-reads `login_sessions FOR UPDATE`, sees revokedAt != null -> 401!
    await expect(stolenRefreshPromise).rejects.toThrow(UnauthorizedException);
  });

  it('handles two concurrent refresh() calls with the same token: exactly 1 rotates and 1 triggers REFRESH_REUSE_DETECTED', async () => {
    const results = await Promise.allSettled([
      authService.refresh({ refreshToken: rawRefreshToken }),
      authService.refresh({ refreshToken: rawRefreshToken }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(auditEvents.some((e) => e.eventType === 'REFRESH_REUSE_DETECTED')).toBe(true);

    // Entire compromised session must now be revoked!
    expect(sessions.find((s) => s.id === sessionStolenId)?.revokedAt).not.toBeNull();
  });
});
