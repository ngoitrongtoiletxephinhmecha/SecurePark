import { Prisma, User } from '@prisma/client';

export interface LockedLoginSessionSnapshot {
  id: string;
  userId: string;
  revokedAt: Date | null;
  expiresAt: Date;
}

interface RawLockedLoginSessionRow {
  id: string;
  user_id: string;
  revoked_at: Date | null;
  expires_at: Date;
}

/**
 * Acquires a PostgreSQL `FOR NO KEY UPDATE` row lock on `users` and returns the fresh `User` row.
 *
 * Lock Ordering Rule (Deadlock Prevention):
 * Always lock `users` BEFORE locking `login_sessions` or mutating `refresh_tokens` / `mfa_*`.
 * Using `FOR NO KEY UPDATE` serializes concurrent account mutations while allowing child tables
 * (`login_sessions`, `security_logs`) to acquire `FOR KEY SHARE` foreign-key checks without blocking.
 */
export async function lockUserRow(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<User | null> {
  if (typeof tx.$queryRaw === 'function') {
    await tx.$queryRaw`
      SELECT id
      FROM users
      WHERE id = ${userId}::uuid
      FOR NO KEY UPDATE
    `;
  }
  return tx.user.findUnique({ where: { id: userId } });
}

/**
 * Acquires a PostgreSQL `FOR UPDATE` row lock on `login_sessions` and returns its latest state.
 * Must be called AFTER `lockUserRow` whenever both `users` and `login_sessions` are locked.
 */
export async function lockLoginSessionRow(
  tx: Prisma.TransactionClient,
  sessionId: string,
): Promise<LockedLoginSessionSnapshot | null> {
  if (typeof tx.$queryRaw === 'function') {
    const rows = await tx.$queryRaw<RawLockedLoginSessionRow[]>`
      SELECT id, user_id, revoked_at, expires_at
      FROM login_sessions
      WHERE id = ${sessionId}::uuid
      FOR UPDATE
    `;
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      id: row.id,
      userId: row.user_id,
      revokedAt: row.revoked_at,
      expiresAt: row.expires_at,
    };
  }

  const fallback = await tx.loginSession.findUnique({
    where: { id: sessionId },
    select: { id: true, userId: true, revokedAt: true, expiresAt: true },
  });
  return fallback ?? null;
}

/**
 * Retries an atomic database transaction if PostgreSQL aborts due to transient
 * serialization failure (`40001` / `P2034`) or deadlock detection (`40P01`).
 */
export async function runWithLockRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 3,
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      const isTransient =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        (error.code === 'P2034' ||
          error.message.includes('40001') ||
          error.message.includes('40P01'));
      if (!isTransient || attempt === maxAttempts) {
        throw error;
      }
    }
  }
  throw lastError;
}
