import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { SecurityEventType, SecuritySeverity, User, UserStatus } from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { DecryptionError, EncryptionService } from '../common/crypto/encryption.service';
import { verifyPassword } from '../common/crypto/password-hash.util';
import { lockUserRow, runWithLockRetry } from '../common/database/row-lock.util';
import {
  buildOtpAuthUri,
  generateBackupRecoveryCodes,
  generateTotpSecret,
  hashBackupCode,
  isBackupCodeFormat,
  TOTP_DEFAULT_ISSUER,
  TOTP_DIGITS,
  TOTP_PERIOD_SECONDS,
  verifyTotpCode,
} from '../common/crypto/totp.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext } from '../users/users.service';

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGE_FAILURES = 5;

export interface MfaLoginChallengePayload {
  mfaRequired: true;
  challengeToken: string;
  expiresInSeconds: number;
  email: string;
}

export interface VerifiedMfaChallengeResult {
  user: User;
  deviceLabel: string;
  mfaMethod: 'TOTP' | 'BACKUP_CODE';
}

@Injectable()
export class MfaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly encryptionService: EncryptionService,
    private readonly auditService: AuditService,
  ) {}

  buildTotpAad(userId: string): string {
    return `user:${userId}:totp`;
  }

  private hashChallengeToken(rawToken: string): string {
    return createHash('sha256').update(`mfa-challenge:${rawToken}`, 'utf8').digest('hex');
  }

  private decryptUserTotpSecret(user: Pick<User, 'id' | 'totpSecretEncrypted'>): string {
    if (!user.totpSecretEncrypted) {
      throw new BadRequestException({
        code: 'MFA_SETUP_NOT_STARTED',
        message: '2FA secret has not been initialized.',
      });
    }
    return this.encryptionService.decrypt(user.totpSecretEncrypted, this.buildTotpAad(user.id));
  }

  async getStatus(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, totpEnabled: true },
    });
    if (!user) {
      throw new UnauthorizedException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const remainingBackupCodes = user.totpEnabled
      ? await this.prisma.mfaBackupCode.count({
          where: { userId, usedAt: null },
        })
      : 0;

    return {
      totpEnabled: user.totpEnabled,
      remainingBackupCodes,
    };
  }

  async setupTotp(userId: string, currentPassword: string, context?: AuditContext) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account is unavailable.',
      });
    }

    const passwordOk = await verifyPassword(user.passwordHash, currentPassword);
    if (!passwordOk) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: 'Failed password re-authentication during 2FA setup.',
        metadata: { reason: 'invalid_current_password' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
      });
    }

    if (user.totpEnabled) {
      throw new ConflictException({
        code: 'MFA_ALREADY_ENABLED',
        message: 'Two-factor authentication is already enabled on this account.',
      });
    }

    const secretBase32 = generateTotpSecret(20);
    const encryptedSecret = this.encryptionService.encrypt(
      secretBase32,
      this.buildTotpAad(user.id),
    );

    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        totpSecretEncrypted: encryptedSecret,
        totpEnabled: false,
        totpLastUsedStep: null,
      },
    });

    return {
      secret: secretBase32,
      otpauthUrl: buildOtpAuthUri({
        secretBase32,
        accountEmail: user.email,
        issuer: TOTP_DEFAULT_ISSUER,
      }),
      issuer: TOTP_DEFAULT_ISSUER,
      accountEmail: user.email,
      periodSeconds: TOTP_PERIOD_SECONDS,
      digits: TOTP_DIGITS,
    };
  }

  async enableTotp(userId: string, code: string, context?: AuditContext) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account is unavailable.',
      });
    }

    if (user.totpEnabled) {
      throw new ConflictException({
        code: 'MFA_ALREADY_ENABLED',
        message: 'Two-factor authentication is already enabled.',
      });
    }

    let secretBase32: string;
    try {
      secretBase32 = this.decryptUserTotpSecret(user);
    } catch (error) {
      if (error instanceof DecryptionError) {
        await this.auditService.recordEvent({
          userId: user.id,
          eventType: SecurityEventType.DECRYPTION_FAILED,
          severity: SecuritySeverity.HIGH,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Controlled AES-GCM decryption failure for TOTP secret (${error.reason}).`,
          metadata: { targetUserId: user.id, reason: error.reason },
        });
      }
      throw error;
    }

    const verification = verifyTotpCode({
      secretBase32,
      candidateCode: code,
      lastUsedStep: user.totpLastUsedStep,
    });

    if (!verification.valid || verification.matchedStep === null) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: 'Invalid 6-digit TOTP code submitted while enabling 2FA.',
        metadata: { reason: 'invalid_totp_during_enable' },
      });
      throw new BadRequestException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid 6-digit authentication code.',
      });
    }

    const backupCodes = generateBackupRecoveryCodes(8);
    const matchedStep = verification.matchedStep;

    await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await lockUserRow(tx, user.id);
        if (!current || current.status !== UserStatus.ACTIVE) {
          throw new ForbiddenException({
            code: 'ACCOUNT_LOCKED',
            message: 'Account is unavailable.',
          });
        }
        if (current.totpEnabled) {
          throw new ConflictException({
            code: 'MFA_ALREADY_ENABLED',
            message: 'Two-factor authentication is already enabled.',
          });
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            totpEnabled: true,
            totpLastUsedStep: matchedStep,
          },
        });

        await tx.mfaBackupCode.deleteMany({ where: { userId: user.id } });
        await tx.mfaBackupCode.createMany({
          data: backupCodes.map((raw) => ({
            userId: user.id,
            codeHash: hashBackupCode(user.id, raw),
          })),
        });

        await this.auditService.recordEvent(
          {
            userId: user.id,
            eventType: SecurityEventType.MFA_ENABLED,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User ${user.id} enabled TOTP two-factor authentication.`,
            metadata: { role: user.role, mfaMethod: 'TOTP' },
          },
          tx,
        );
      }),
    );

    return {
      enabled: true as const,
      backupCodes,
    };
  }

  async createLoginChallenge(user: User, deviceLabel: string): Promise<MfaLoginChallengePayload> {
    const rawChallenge = randomBytes(24).toString('base64url');
    const tokenHash = this.hashChallengeToken(rawChallenge);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);

    await this.prisma.mfaChallenge.deleteMany({
      where: {
        userId: user.id,
        OR: [{ expiresAt: { lte: now } }, { usedAt: { not: null } }],
      },
    });

    await this.prisma.mfaChallenge.create({
      data: {
        userId: user.id,
        tokenHash,
        deviceLabel,
        expiresAt,
      },
    });

    return {
      mfaRequired: true,
      challengeToken: rawChallenge,
      expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
      email: user.email,
    };
  }

  private async verifySecondFactorForUser(
    user: User,
    rawCode: string,
    context?: AuditContext,
  ): Promise<{ ok: true; method: 'TOTP' | 'BACKUP_CODE'; matchedStep?: number } | { ok: false }> {
    const trimmed = rawCode.trim();

    if (/^\d{6}$/.test(trimmed)) {
      let secretBase32: string;
      try {
        secretBase32 = this.decryptUserTotpSecret(user);
      } catch (error) {
        if (error instanceof DecryptionError) {
          await this.auditService.recordEvent({
            userId: user.id,
            eventType: SecurityEventType.DECRYPTION_FAILED,
            severity: SecuritySeverity.HIGH,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Controlled AES-GCM decryption failure for TOTP secret (${error.reason}).`,
            metadata: { targetUserId: user.id, reason: error.reason },
          });
        }
        return { ok: false };
      }

      const verified = verifyTotpCode({
        secretBase32,
        candidateCode: trimmed,
        lastUsedStep: user.totpLastUsedStep,
      });

      if (!verified.valid || verified.matchedStep === null) {
        return { ok: false };
      }

      const stepUpdated = await this.prisma.user.updateMany({
        where: {
          id: user.id,
          OR: [{ totpLastUsedStep: null }, { totpLastUsedStep: { lt: verified.matchedStep } }],
        },
        data: { totpLastUsedStep: verified.matchedStep },
      });

      if (stepUpdated.count !== 1) {
        return { ok: false };
      }

      return { ok: true, method: 'TOTP', matchedStep: verified.matchedStep };
    }

    if (isBackupCodeFormat(trimmed)) {
      const codeHash = hashBackupCode(user.id, trimmed);
      const now = new Date();
      const consumed = await this.prisma.mfaBackupCode.updateMany({
        where: {
          userId: user.id,
          codeHash,
          usedAt: null,
        },
        data: { usedAt: now },
      });

      if (consumed.count === 1) {
        await this.auditService.recordEvent({
          userId: user.id,
          eventType: SecurityEventType.MFA_RECOVERY_CODE_USED,
          severity: SecuritySeverity.WARNING,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `User ${user.id} consumed a one-time 2FA backup recovery code.`,
          metadata: { role: user.role, mfaMethod: 'BACKUP_CODE' },
        });
        return { ok: true, method: 'BACKUP_CODE' };
      }
    }

    return { ok: false };
  }

  async verifyLoginChallenge(
    rawChallengeToken: string,
    code: string,
    context?: AuditContext,
  ): Promise<VerifiedMfaChallengeResult> {
    const tokenHash = this.hashChallengeToken(rawChallengeToken);
    const challenge = await this.prisma.mfaChallenge.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    const now = new Date();
    if (
      !challenge ||
      challenge.usedAt !== null ||
      challenge.expiresAt <= now ||
      challenge.failedAttempts >= MAX_CHALLENGE_FAILURES
    ) {
      throw new UnauthorizedException({
        code: 'MFA_CHALLENGE_EXPIRED',
        message: '2FA verification session has expired. Please sign in again.',
      });
    }

    const { user } = challenge;
    if (user.status === UserStatus.LOCKED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'This account is currently locked.',
      });
    }

    if (!user.totpEnabled) {
      throw new BadRequestException({
        code: 'MFA_NOT_ENABLED',
        message: 'Two-factor authentication is not enabled for this account.',
      });
    }

    const factorResult = await this.verifySecondFactorForUser(user, code, context);
    if (!factorResult.ok) {
      const nextFailures = challenge.failedAttempts + 1;
      await this.prisma.mfaChallenge.update({
        where: { id: challenge.id },
        data: {
          failedAttempts: nextFailures,
          ...(nextFailures >= MAX_CHALLENGE_FAILURES ? { expiresAt: now } : {}),
        },
      });

      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity:
          nextFailures >= MAX_CHALLENGE_FAILURES ? SecuritySeverity.HIGH : SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Failed 2FA login verification attempt (${nextFailures}/${MAX_CHALLENGE_FAILURES}).`,
        metadata: {
          role: user.role,
          reason:
            nextFailures >= MAX_CHALLENGE_FAILURES
              ? 'mfa_challenge_max_attempts'
              : 'invalid_mfa_code',
        },
      });

      if (nextFailures >= MAX_CHALLENGE_FAILURES) {
        throw new UnauthorizedException({
          code: 'MFA_CHALLENGE_EXPIRED',
          message: 'Too many invalid 2FA attempts. Please sign in again.',
        });
      }

      throw new UnauthorizedException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid two-factor authentication or recovery code.',
      });
    }

    const markedUsed = await this.prisma.mfaChallenge.updateMany({
      where: {
        id: challenge.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (markedUsed.count !== 1) {
      throw new UnauthorizedException({
        code: 'MFA_CHALLENGE_EXPIRED',
        message: '2FA verification session was already consumed.',
      });
    }

    return {
      user,
      deviceLabel: challenge.deviceLabel,
      mfaMethod: factorResult.method,
    };
  }

  async regenerateBackupCodes(
    userId: string,
    currentPassword: string,
    code: string,
    context?: AuditContext,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({ code: 'ACCOUNT_LOCKED', message: 'Account is unavailable.' });
    }
    if (!user.totpEnabled) {
      throw new BadRequestException({
        code: 'MFA_NOT_ENABLED',
        message: 'Two-factor authentication is not enabled.',
      });
    }

    const passwordOk = await verifyPassword(user.passwordHash, currentPassword);
    if (!passwordOk) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: 'Failed password verification while regenerating 2FA backup codes.',
        metadata: { reason: 'invalid_current_password' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
      });
    }

    const factor = await this.verifySecondFactorForUser(user, code, context);
    if (!factor.ok) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: 'Invalid 2FA code while regenerating backup codes.',
        metadata: { reason: 'invalid_mfa_code' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid two-factor authentication code.',
      });
    }

    const backupCodes = generateBackupRecoveryCodes(8);
    await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await lockUserRow(tx, user.id);
        if (!current || current.status !== UserStatus.ACTIVE || !current.totpEnabled) {
          throw new BadRequestException({
            code: 'MFA_NOT_ENABLED',
            message: 'Two-factor authentication is not enabled.',
          });
        }
        await tx.mfaBackupCode.deleteMany({ where: { userId: user.id } });
        await tx.mfaBackupCode.createMany({
          data: backupCodes.map((raw) => ({
            userId: user.id,
            codeHash: hashBackupCode(user.id, raw),
          })),
        });
      }),
    );

    return { backupCodes };
  }

  async disableTotp(
    userId: string,
    currentPassword: string,
    code: string,
    context?: AuditContext,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new ForbiddenException({ code: 'ACCOUNT_LOCKED', message: 'Account is unavailable.' });
    }
    if (!user.totpEnabled) {
      throw new BadRequestException({
        code: 'MFA_NOT_ENABLED',
        message: 'Two-factor authentication is not enabled.',
      });
    }

    const passwordOk = await verifyPassword(user.passwordHash, currentPassword);
    if (!passwordOk) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: 'Failed password verification while disabling 2FA.',
        metadata: { reason: 'invalid_current_password' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
      });
    }

    const factor = await this.verifySecondFactorForUser(user, code, context);
    if (!factor.ok) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.MFA_CHALLENGE_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: 'Invalid 2FA code while disabling 2FA.',
        metadata: { reason: 'invalid_mfa_code' },
      });
      throw new UnauthorizedException({
        code: 'INVALID_MFA_CODE',
        message: 'Invalid two-factor authentication or recovery code.',
      });
    }

    await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await lockUserRow(tx, user.id);
        await tx.user.update({
          where: { id: user.id },
          data: {
            totpEnabled: false,
            totpSecretEncrypted: null,
            totpLastUsedStep: null,
          },
        });
        await tx.mfaBackupCode.deleteMany({ where: { userId: user.id } });
        await tx.mfaChallenge.deleteMany({ where: { userId: user.id } });

        await this.auditService.recordEvent(
          {
            userId: user.id,
            eventType: SecurityEventType.MFA_DISABLED,
            severity: SecuritySeverity.HIGH,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User ${user.id} disabled two-factor authentication.`,
            metadata: { role: user.role, mfaMethod: factor.method },
          },
          tx,
        );
      }),
    );

    return { disabled: true as const };
  }
}
