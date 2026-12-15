import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';

export interface SecurityCleanupReport {
  retentionDays: number;
  challengeRetentionHours: number;
  deleted: {
    mfaChallenges: number;
    qrTokens: number;
    refreshTokens: number;
    loginSessions: number;
    total: number;
  };
  executedAt: string;
}

const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const INITIAL_SWEEP_DELAY_MS = 30 * 1000;
const CHALLENGE_RETENTION_HOURS = 24;

/**
 * Periodically purges stale expired authentication/QR tokens from PostgreSQL
 * while strictly preserving recent tokens inside the `TOKEN_RETENTION_DAYS` window
 * (default 30 days) so `QR_REPLAY` and `REFRESH_REUSE_DETECTED` checks stay accurate.
 */
@Injectable()
export class SecurityCleanupService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SecurityCleanupService.name);
  private initialTimer: NodeJS.Timeout | null = null;
  private intervalTimer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    if (nodeEnv === 'test') {
      return;
    }

    this.initialTimer = setTimeout(() => {
      void this.purgeExpiredArtifacts().catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        this.logger.warn(`Initial token cleanup sweep skipped: ${msg}`);
      });
    }, INITIAL_SWEEP_DELAY_MS);
    this.initialTimer.unref();

    this.intervalTimer = setInterval(() => {
      void this.purgeExpiredArtifacts().catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        this.logger.warn(`Scheduled token cleanup sweep failed: ${msg}`);
      });
    }, SIX_HOURS_MS);
    this.intervalTimer.unref();
  }

  onModuleDestroy(): void {
    if (this.initialTimer) {
      clearTimeout(this.initialTimer);
      this.initialTimer = null;
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = null;
    }
  }

  async purgeExpiredArtifacts(now: Date = new Date()): Promise<SecurityCleanupReport> {
    const retentionDays = Math.max(
      1,
      Number(this.configService.get<number>('TOKEN_RETENTION_DAYS', 30)),
    );
    const tokenCutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
    const challengeCutoff = new Date(
      now.getTime() - CHALLENGE_RETENTION_HOURS * 60 * 60 * 1000,
    );

    const deleted = await this.prisma.$transaction(async (tx) => {
      const mfaChallengesRes = await tx.mfaChallenge.deleteMany({
        where: {
          expiresAt: { lt: challengeCutoff },
        },
      });

      const qrTokensRes = await tx.qrToken.deleteMany({
        where: {
          expiresAt: { lt: tokenCutoff },
        },
      });

      // Delete child refresh_tokens BEFORE parent login_sessions (onDelete: Restrict)
      const refreshTokensRes = await tx.refreshToken.deleteMany({
        where: {
          expiresAt: { lt: tokenCutoff },
        },
      });

      const loginSessionsRes = await tx.loginSession.deleteMany({
        where: {
          expiresAt: { lt: tokenCutoff },
          refreshTokens: { none: {} },
        },
      });

      const total =
        mfaChallengesRes.count +
        qrTokensRes.count +
        refreshTokensRes.count +
        loginSessionsRes.count;

      return {
        mfaChallenges: mfaChallengesRes.count,
        qrTokens: qrTokensRes.count,
        refreshTokens: refreshTokensRes.count,
        loginSessions: loginSessionsRes.count,
        total,
      };
    });

    if (deleted.total > 0) {
      this.logger.log(
        `Purged ${deleted.total} expired token/session record(s) (qr=${deleted.qrTokens}, refresh=${deleted.refreshTokens}, sessions=${deleted.loginSessions}, mfaChallenges=${deleted.mfaChallenges}).`,
      );
    }

    return {
      retentionDays,
      challengeRetentionHours: CHALLENGE_RETENTION_HOURS,
      deleted,
      executedAt: now.toISOString(),
    };
  }
}
