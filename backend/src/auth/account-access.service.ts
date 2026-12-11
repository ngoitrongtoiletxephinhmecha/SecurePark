import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  AccountCodePurpose,
  Prisma,
  ReviewStatus,
  SecurityEventType,
  SecuritySeverity,
  UserStatus,
} from '@prisma/client';
import { createHash, randomBytes } from 'node:crypto';
import { hashPassword } from '../common/crypto/password-hash.util';
import { normalizeEmail } from '../common/utils/normalization.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext } from '../users/users.service';
import { AccountMailService } from './account-mail.service';

const COOLDOWN_MS = 60_000;
const EXPIRATION_MS = 30 * 60_000;
const hashCode = (code: string) => createHash('sha256').update(code).digest('hex');

@Injectable()
export class AccountAccessService {
  private readonly logger = new Logger(AccountAccessService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: AccountMailService,
    private readonly audit: AuditService,
  ) {}

  private async lockUser(tx: Prisma.TransactionClient, userId: string) {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
    return tx.user.findUnique({ where: { id: userId } });
  }

  startVerification(userId: string): void {
    void this.sendVerification(userId).catch(() =>
      this.logger.warn('Verification email could not be delivered.'),
    );
  }

  async sendVerification(userId: string) {
    await this.issueCode({ id: userId }, AccountCodePurpose.VERIFY_EMAIL);
    return { accepted: true };
  }

  requestPasswordReset(email: string) {
    // Respond uniformly and do not wait for a mailbox provider on this public route.
    void this.issueCode({ email: normalizeEmail(email) }, AccountCodePurpose.RESET_PASSWORD).catch(
      () => this.logger.warn('Password reset email could not be delivered.'),
    );
    return { accepted: true };
  }

  private async issueCode(where: Prisma.UserWhereUniqueInput, purpose: AccountCodePurpose) {
    const candidate = await this.prisma.user.findUnique({ where, select: { id: true } });
    if (!candidate) {
      return;
    }
    const code = randomBytes(24).toString('base64url');
    const codeHash = hashCode(code);
    const to = await this.prisma.$transaction(async (tx) => {
      const user = await this.lockUser(tx, candidate.id);
      if (!user || user.status === UserStatus.LOCKED) {
        return null;
      }
      if (purpose === AccountCodePurpose.VERIFY_EMAIL && user.emailVerifiedAt) {
        return null;
      }
      // An unapproved signup can recover through proof of mailbox ownership. Existing
      // accounts must enroll a verified address from an authenticated session first.
      if (
        purpose === AccountCodePurpose.RESET_PASSWORD &&
        !user.emailVerifiedAt &&
        user.residentStatus !== ReviewStatus.PENDING &&
        user.residentStatus !== ReviewStatus.REJECTED
      ) {
        return null;
      }
      const key = { userId: user.id, purpose };
      const previous = await tx.accountCode.findUnique({ where: { userId_purpose: key } });
      const now = new Date();
      if (previous && now.getTime() - previous.issuedAt.getTime() < COOLDOWN_MS) {
        return null;
      }
      const details = {
        codeHash,
        issuedAt: now,
        expiresAt: new Date(now.getTime() + EXPIRATION_MS),
      };
      await tx.accountCode.upsert({
        where: { userId_purpose: key },
        create: { ...key, ...details },
        update: details,
      });
      return user.email;
    });
    if (to) {
      try {
        await this.mail.sendCode(to, purpose, code);
      } catch {
        // Revoke failed deliveries without touching a newer code from a concurrent send.
        await this.prisma.accountCode.deleteMany({ where: { codeHash } });
        throw new ServiceUnavailableException({
          code: 'MAIL_UNAVAILABLE',
          message: 'Chưa gửi được email. Vui lòng thử lại sau.',
        });
      }
    }
  }

  async verifyEmail(userId: string, code: string, context?: AuditContext) {
    await this.prisma.$transaction(async (tx) => {
      const user = await this.lockUser(tx, userId);
      if (!user || user.status !== UserStatus.ACTIVE) {
        throw this.invalidCode();
      }
      const now = await this.consumeCode(
        tx,
        user.id,
        AccountCodePurpose.VERIFY_EMAIL,
        hashCode(code),
      );
      await tx.user.update({ where: { id: user.id }, data: { emailVerifiedAt: now } });
      await this.audit.recordEvent(
        {
          ...context,
          userId: user.id,
          eventType: SecurityEventType.EMAIL_VERIFIED,
          severity: SecuritySeverity.INFO,
          description: 'The account email address was verified.',
        },
        tx,
      );
    });
    return { verified: true };
  }

  async resetPassword(code: string, password: string, context?: AuditContext) {
    const codeHash = hashCode(code);
    const candidate = await this.prisma.accountCode.findUnique({ where: { codeHash } });
    if (
      !candidate ||
      candidate.purpose !== AccountCodePurpose.RESET_PASSWORD ||
      candidate.expiresAt <= new Date()
    ) {
      throw this.invalidCode();
    }
    const passwordHash = await hashPassword(password);
    await this.prisma.$transaction(async (tx) => {
      const user = await this.lockUser(tx, candidate.userId);
      if (!user || user.status !== UserStatus.ACTIVE) {
        throw this.invalidCode();
      }
      const now = await this.consumeCode(tx, user.id, AccountCodePurpose.RESET_PASSWORD, codeHash);
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, emailVerifiedAt: user.emailVerifiedAt ?? now },
      });
      await tx.accountCode.deleteMany({ where: { userId: user.id } });
      await tx.loginSession.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { loginSession: { userId: user.id }, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.recordEvent(
        {
          ...context,
          userId: user.id,
          eventType: SecurityEventType.PASSWORD_RESET,
          severity: SecuritySeverity.INFO,
          description: 'The password was reset and existing login sessions were revoked.',
        },
        tx,
      );
    });
    return { reset: true };
  }

  private async consumeCode(
    tx: Prisma.TransactionClient,
    userId: string,
    purpose: AccountCodePurpose,
    codeHash: string,
  ) {
    const now = new Date();
    const consumed = await tx.accountCode.deleteMany({
      where: { userId, purpose, codeHash, expiresAt: { gt: now } },
    });
    if (consumed.count !== 1) {
      throw this.invalidCode();
    }
    return now;
  }

  private invalidCode() {
    return new BadRequestException({
      code: 'INVALID_ACCOUNT_CODE',
      message: 'Mã không hợp lệ hoặc đã hết hạn.',
    });
  }
}
