import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SecurityEventType, SecuritySeverity, UserRole, UserStatus } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from '../common/crypto/password-hash.util';
import {
  lockLoginSessionRow,
  lockUserRow,
  runWithLockRetry,
} from '../common/database/row-lock.util';
import { AuthenticatedUser, JwtAccessPayload } from '../common/types/auth-user.type';
import { normalizeEmail } from '../common/utils/normalization.util';
import { maskEmail } from '../common/utils/security-sanitizer.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext, SafeUserView, UsersService } from '../users/users.service';
import {
  evaluateProgressiveAccountLockout,
  formatLockoutRetryVi,
} from './account-lockout.util';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { MfaVerifyLoginDto } from './dto/mfa.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';
import { MfaLoginChallengePayload, MfaService } from './mfa.service';

export interface AuthTokenPair {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  accessExpiresIn: string;
  refreshExpiresAt: string;
}

export interface AuthResponsePayload {
  user: SafeUserView;
  tokens: AuthTokenPair;
}

export type LoginResultPayload = AuthResponsePayload | MfaLoginChallengePayload;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
    private readonly mfaService: MfaService,
  ) {}

  private hashToken(rawToken: string): string {
    return createHash('sha256').update(rawToken, 'utf8').digest('hex');
  }

  private generateOpaqueRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  private getRefreshTtlMs(): number {
    const days = Number(this.configService.get<number>('REFRESH_TOKEN_TTL_DAYS', 7));
    return days * 24 * 60 * 60 * 1000;
  }

  private async signAccessToken(payload: JwtAccessPayload): Promise<string> {
    const expiresIn = this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m');
    return this.jwtService.signAsync(payload, {
      expiresIn: expiresIn as never,
    });
  }

  private resolveDeviceLabel(dtoLabel?: string, userAgent?: string): string {
    const candidate = dtoLabel?.trim() || userAgent?.trim() || 'Mobile Client';
    return candidate.slice(0, 255);
  }

  async register(
    dto: RegisterDto,
    userAgent: string | undefined,
    context?: AuditContext,
  ): Promise<AuthResponsePayload> {
    const email = normalizeEmail(dto.email);
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException({
        code: 'EMAIL_ALREADY_EXISTS',
        message: 'An account with this email already exists.',
      });
    }

    const userId = randomUUID();
    const passwordHash = await hashPassword(dto.password);
    const phoneEncrypted = dto.phone ? this.usersService.encryptPhone(userId, dto.phone) : null;
    const rawRefreshToken = this.generateOpaqueRefreshToken();
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const now = new Date();
    const refreshExpiresAt = new Date(now.getTime() + this.getRefreshTtlMs());
    const deviceLabel = this.resolveDeviceLabel(dto.deviceLabel, userAgent);

    const { user, session } = await this.prisma.$transaction(async (tx) => {
      const createdUser = await tx.user.create({
        data: {
          id: userId,
          fullName: dto.fullName,
          email,
          passwordHash,
          phoneEncrypted,
          role: UserRole.CUSTOMER,
          status: UserStatus.ACTIVE,
        },
      });

      const createdSession = await tx.loginSession.create({
        data: {
          userId: createdUser.id,
          deviceLabel,
          lastSeenAt: now,
          expiresAt: refreshExpiresAt,
        },
      });

      await tx.refreshToken.create({
        data: {
          loginSessionId: createdSession.id,
          tokenHash: refreshTokenHash,
          expiresAt: refreshExpiresAt,
        },
      });

      await this.auditService.recordEvent(
        {
          userId: createdUser.id,
          eventType: SecurityEventType.LOGIN_SUCCESS,
          severity: SecuritySeverity.INFO,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: 'Customer registered and initiated authenticated session.',
          metadata: {
            role: UserRole.CUSTOMER,
            sessionId: createdSession.id,
          },
        },
        tx,
      );

      return { user: createdUser, session: createdSession };
    });

    const accessToken = await this.signAccessToken({
      sub: user.id,
      sid: session.id,
      role: user.role,
    });

    const safeUser = await this.usersService.toSafeUserView(user, context);
    return {
      user: safeUser,
      tokens: {
        accessToken,
        refreshToken: rawRefreshToken,
        tokenType: 'Bearer',
        accessExpiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m'),
        refreshExpiresAt: refreshExpiresAt.toISOString(),
      },
    };
  }

  async login(
    dto: LoginDto,
    userAgent: string | undefined,
    context?: AuditContext,
  ): Promise<LoginResultPayload> {
    const email = normalizeEmail(dto.email);
    const now = new Date();
    const user = await this.prisma.user.findUnique({ where: { email } });

    if (user?.lockedUntil && user.lockedUntil.getTime() > now.getTime()) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000),
      );
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.LOGIN_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Blocked login attempt during active temporary lockout for ${maskEmail(email)}.`,
        metadata: {
          emailMasked: maskEmail(email),
          failedLoginCount: user.failedLoginCount,
          reason: 'account_temp_locked',
        },
      });

      throw new HttpException(
        {
          code: 'ACCOUNT_TEMPORARILY_LOCKED',
          message: `Tài khoản đang bị khóa tạm thời do nhập sai mật khẩu nhiều lần. Vui lòng thử lại sau ${formatLockoutRetryVi(retryAfterSeconds)}.`,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const passwordValid = user ? await verifyPassword(user.passwordHash, dto.password) : false;
    if (!user) {
      await this.auditService.recordEvent({
        userId: null,
        eventType: SecurityEventType.LOGIN_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Failed login attempt for ${maskEmail(email)}.`,
        metadata: {
          emailMasked: maskEmail(email),
          reason: 'unknown_email',
        },
      });

      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (!passwordValid) {
      const nextFailedCount = user.failedLoginCount + 1;
      const lockoutThreshold = Number(process.env.ACCOUNT_LOCKOUT_THRESHOLD || 5);
      const decision = evaluateProgressiveAccountLockout(nextFailedCount, lockoutThreshold);

      if (decision.shouldLock) {
        const lockedUntil = new Date(now.getTime() + decision.lockDurationMs);
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginCount: nextFailedCount,
            lockedUntil,
          },
        });

        await this.auditService.recordEvent({
          userId: user.id,
          eventType: SecurityEventType.ACCOUNT_TEMP_LOCKED,
          severity: SecuritySeverity.HIGH,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Account ${maskEmail(email)} temporarily locked for ${decision.lockoutMinutes} minutes after ${nextFailedCount} consecutive failed logins.`,
          metadata: {
            emailMasked: maskEmail(email),
            failedLoginCount: nextFailedCount,
            lockoutMinutes: decision.lockoutMinutes,
            reason: 'progressive_account_lockout',
          },
        });

        throw new HttpException(
          {
            code: 'ACCOUNT_TEMPORARILY_LOCKED',
            message: `Tài khoản tạm thời bị khóa ${decision.lockoutMinutes} phút do nhập sai mật khẩu ${nextFailedCount} lần liên tiếp. Vui lòng thử lại sau ${formatLockoutRetryVi(decision.lockDurationMs / 1000)}.`,
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextFailedCount,
          lockedUntil: null,
        },
      });

      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.LOGIN_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Failed login attempt (${nextFailedCount}) for ${maskEmail(email)}.`,
        metadata: {
          emailMasked: maskEmail(email),
          failedLoginCount: nextFailedCount,
          reason: 'invalid_password',
        },
      });

      throw new UnauthorizedException({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid email or password.',
      });
    }

    if (user.status === UserStatus.LOCKED) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.LOGIN_FAILED,
        severity: SecuritySeverity.HIGH,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Blocked login attempt for locked account ${user.id}.`,
        metadata: {
          emailMasked: maskEmail(email),
          reason: 'account_locked',
        },
      });

      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'This account is currently locked. Please contact an administrator.',
      });
    }

    const deviceLabel = this.resolveDeviceLabel(dto.deviceLabel, userAgent);
    if (user.totpEnabled) {
      if (user.failedLoginCount > 0 || user.lockedUntil !== null) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { failedLoginCount: 0, lockedUntil: null },
        });
      }
      return this.mfaService.createLoginChallenge(user, deviceLabel);
    }

    const rawRefreshToken = this.generateOpaqueRefreshToken();
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const refreshExpiresAt = new Date(now.getTime() + this.getRefreshTtlMs());

    const { session, freshUser } = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await lockUserRow(tx, user.id);
        if (!current || current.passwordHash !== user.passwordHash) {
          throw new UnauthorizedException({
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password.',
          });
        }

        if (current.status === UserStatus.LOCKED) {
          throw new ForbiddenException({
            code: 'ACCOUNT_LOCKED',
            message: 'This account is currently locked. Please contact an administrator.',
          });
        }

        if (current.lockedUntil && current.lockedUntil.getTime() > now.getTime()) {
          const retryAfterSeconds = Math.max(
            1,
            Math.ceil((current.lockedUntil.getTime() - now.getTime()) / 1000),
          );
          throw new HttpException(
            {
              code: 'ACCOUNT_TEMPORARILY_LOCKED',
              message: `Tài khoản đang bị khóa tạm thời do nhập sai mật khẩu nhiều lần. Vui lòng thử lại sau ${formatLockoutRetryVi(retryAfterSeconds)}.`,
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }

        const nextUser =
          current.failedLoginCount > 0 || current.lockedUntil !== null
            ? await tx.user.update({
                where: { id: current.id },
                data: { failedLoginCount: 0, lockedUntil: null },
              })
            : current;

        const createdSession = await tx.loginSession.create({
          data: {
            userId: nextUser.id,
            deviceLabel,
            lastSeenAt: now,
            expiresAt: refreshExpiresAt,
          },
        });

        await tx.refreshToken.create({
          data: {
            loginSessionId: createdSession.id,
            tokenHash: refreshTokenHash,
            expiresAt: refreshExpiresAt,
          },
        });

        await this.auditService.recordEvent(
          {
            userId: nextUser.id,
            eventType: SecurityEventType.LOGIN_SUCCESS,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User ${nextUser.id} signed in successfully.`,
            metadata: {
              role: nextUser.role,
              sessionId: createdSession.id,
            },
          },
          tx,
        );

        return { session: createdSession, freshUser: nextUser };
      }),
    );

    const accessToken = await this.signAccessToken({
      sub: freshUser.id,
      sid: session.id,
      role: freshUser.role,
    });

    const safeUser = await this.usersService.toSafeUserView(freshUser, context);
    return {
      user: safeUser,
      tokens: {
        accessToken,
        refreshToken: rawRefreshToken,
        tokenType: 'Bearer',
        accessExpiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m'),
        refreshExpiresAt: refreshExpiresAt.toISOString(),
      },
    };
  }

  async completeMfaLogin(
    dto: MfaVerifyLoginDto,
    context?: AuditContext,
  ): Promise<AuthResponsePayload> {
    const verified = await this.mfaService.verifyLoginChallenge(
      dto.challengeToken,
      dto.code,
      context,
    );

    const rawRefreshToken = this.generateOpaqueRefreshToken();
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const now = new Date();
    const refreshExpiresAt = new Date(now.getTime() + this.getRefreshTtlMs());

    const { session, freshUser } = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await lockUserRow(tx, verified.user.id);
        if (!current || current.status !== UserStatus.ACTIVE) {
          throw new ForbiddenException({
            code: 'ACCOUNT_LOCKED',
            message: 'This account is currently locked.',
          });
        }
        if (!current.totpEnabled) {
          throw new BadRequestException({
            code: 'MFA_NOT_ENABLED',
            message: 'Two-factor authentication is no longer enabled on this account.',
          });
        }

        const createdSession = await tx.loginSession.create({
          data: {
            userId: current.id,
            deviceLabel: verified.deviceLabel,
            lastSeenAt: now,
            expiresAt: refreshExpiresAt,
          },
        });

        await tx.refreshToken.create({
          data: {
            loginSessionId: createdSession.id,
            tokenHash: refreshTokenHash,
            expiresAt: refreshExpiresAt,
          },
        });

        await this.auditService.recordEvent(
          {
            userId: current.id,
            eventType: SecurityEventType.LOGIN_SUCCESS,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User ${current.id} signed in successfully with 2FA (${verified.mfaMethod}).`,
            metadata: {
              role: current.role,
              sessionId: createdSession.id,
              mfaMethod: verified.mfaMethod,
            },
          },
          tx,
        );

        return { session: createdSession, freshUser: current };
      }),
    );

    const accessToken = await this.signAccessToken({
      sub: freshUser.id,
      sid: session.id,
      role: freshUser.role,
    });

    const safeUser = await this.usersService.toSafeUserView(freshUser, context);
    return {
      user: safeUser,
      tokens: {
        accessToken,
        refreshToken: rawRefreshToken,
        tokenType: 'Bearer',
        accessExpiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m'),
        refreshExpiresAt: refreshExpiresAt.toISOString(),
      },
    };
  }

  private async handleRefreshTokenReuse(
    loginSessionId: string,
    userId: string,
    context?: AuditContext,
  ): Promise<never> {
    const now = new Date();
    await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await lockUserRow(tx, userId);
        await lockLoginSessionRow(tx, loginSessionId);

        await tx.loginSession.updateMany({
          where: { id: loginSessionId, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.refreshToken.updateMany({
          where: { loginSessionId, revokedAt: null },
          data: { revokedAt: now },
        });

        await this.auditService.recordEvent(
          {
            userId,
            eventType: SecurityEventType.REFRESH_REUSE_DETECTED,
            severity: SecuritySeverity.CRITICAL,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Refresh token reuse detected for session ${loginSessionId}; entire session revoked.`,
            metadata: {
              sessionId: loginSessionId,
              reason: 'refresh_token_replay',
            },
          },
          tx,
        );
      }),
    );

    throw new UnauthorizedException({
      code: 'REFRESH_TOKEN_REUSED',
      message: 'Refresh token reuse detected. Session has been revoked.',
    });
  }

  async refresh(dto: RefreshTokenDto, context?: AuditContext): Promise<AuthResponsePayload> {
    const tokenHash = this.hashToken(dto.refreshToken);
    const existingToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        loginSession: {
          include: {
            user: true,
          },
        },
      },
    });

    if (!existingToken) {
      throw new UnauthorizedException({
        code: 'INVALID_REFRESH_TOKEN',
        message: 'Refresh token is invalid.',
      });
    }

    const { loginSession } = existingToken;
    const { user } = loginSession;
    const now = new Date();

    if (existingToken.usedAt !== null || existingToken.revokedAt !== null) {
      await this.handleRefreshTokenReuse(loginSession.id, user.id, context);
    }

    if (
      existingToken.expiresAt <= now ||
      loginSession.revokedAt !== null ||
      loginSession.expiresAt <= now
    ) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Session or refresh token has expired or been revoked.',
      });
    }

    if (user.status === UserStatus.LOCKED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account has been locked.',
      });
    }

    const newRawRefreshToken = this.generateOpaqueRefreshToken();
    const newRefreshTokenHash = this.hashToken(newRawRefreshToken);
    const newRefreshExpiresAt = new Date(now.getTime() + this.getRefreshTtlMs());

    type RefreshTxOutcome =
      | { rotated: true; currentUser: typeof user }
      | { rotated: false };

    const txOutcome = await runWithLockRetry<RefreshTxOutcome>(() =>
      this.prisma.$transaction(async (tx): Promise<RefreshTxOutcome> => {
        // 1. Lock parent `users` row FIRST to serialize with account lock / password change / reset.
        const currentUser = await lockUserRow(tx, user.id);
        if (!currentUser) {
          throw new UnauthorizedException({
            code: 'INVALID_REFRESH_TOKEN',
            message: 'Refresh token owner no longer exists.',
          });
        }
        if (currentUser.status === UserStatus.LOCKED) {
          throw new ForbiddenException({
            code: 'ACCOUNT_LOCKED',
            message: 'Account has been locked.',
          });
        }

        // 2. Lock `login_sessions` row SECOND to serialize with logout / session revocation.
        const lockedSession = await lockLoginSessionRow(tx, loginSession.id);
        if (
          !lockedSession ||
          lockedSession.revokedAt !== null ||
          lockedSession.expiresAt <= now
        ) {
          throw new UnauthorizedException({
            code: 'SESSION_EXPIRED',
            message: 'Session or refresh token has expired or been revoked.',
          });
        }

        // 3. Atomically consume the single-use refresh token.
        const updated = await tx.refreshToken.updateMany({
          where: {
            id: existingToken.id,
            usedAt: null,
            revokedAt: null,
          },
          data: { usedAt: now },
        });

        if (updated.count === 0) {
          return { rotated: false as const };
        }

        await tx.refreshToken.create({
          data: {
            loginSessionId: loginSession.id,
            tokenHash: newRefreshTokenHash,
            expiresAt: newRefreshExpiresAt,
          },
        });

        await tx.loginSession.update({
          where: { id: loginSession.id },
          data: {
            lastSeenAt: now,
            expiresAt: newRefreshExpiresAt,
          },
        });

        return { rotated: true as const, currentUser };
      }),
    );

    if (!txOutcome.rotated) {
      return this.handleRefreshTokenReuse(loginSession.id, user.id, context);
    }

    const freshUser = txOutcome.currentUser;
    const accessToken = await this.signAccessToken({
      sub: freshUser.id,
      sid: loginSession.id,
      role: freshUser.role,
    });

    const safeUser = await this.usersService.toSafeUserView(freshUser, context);
    return {
      user: safeUser,
      tokens: {
        accessToken,
        refreshToken: newRawRefreshToken,
        tokenType: 'Bearer',
        accessExpiresIn: this.configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m'),
        refreshExpiresAt: newRefreshExpiresAt.toISOString(),
      },
    };
  }

  async logout(user: AuthenticatedUser, context?: AuditContext): Promise<{ loggedOut: boolean }> {
    const now = new Date();
    await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await lockUserRow(tx, user.userId);
        await lockLoginSessionRow(tx, user.sid);

        await tx.loginSession.updateMany({
          where: { id: user.sid, userId: user.userId, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.refreshToken.updateMany({
          where: { loginSessionId: user.sid, revokedAt: null },
          data: { revokedAt: now },
        });

        await this.auditService.recordEvent(
          {
            userId: user.userId,
            eventType: SecurityEventType.LOGOUT,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User ${user.userId} logged out of session ${user.sid}.`,
            metadata: { sessionId: user.sid },
          },
          tx,
        );
      }),
    );

    return { loggedOut: true };
  }

  async getMe(userId: string, context?: AuditContext): Promise<SafeUserView> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException({
        code: 'USER_NOT_FOUND',
        message: 'Authenticated user no longer exists.',
      });
    }
    return this.usersService.toSafeUserView(user, context);
  }

  async changePassword(
    actor: AuthenticatedUser,
    dto: ChangePasswordDto,
    context?: AuditContext,
  ): Promise<{ changed: true; revokedOtherSessionsCount: number }> {
    const user = await this.prisma.user.findUnique({ where: { id: actor.userId } });
    if (!user) {
      throw new UnauthorizedException({
        code: 'USER_NOT_FOUND',
        message: 'Authenticated user no longer exists.',
      });
    }

    if (user.status === UserStatus.LOCKED) {
      throw new ForbiddenException({
        code: 'ACCOUNT_LOCKED',
        message: 'This account is currently locked.',
      });
    }

    const currentValid = await verifyPassword(user.passwordHash, dto.currentPassword);
    if (!currentValid) {
      await this.auditService.recordEvent({
        userId: user.id,
        eventType: SecurityEventType.LOGIN_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Failed current-password re-authentication during password change for ${user.id}.`,
        metadata: {
          role: user.role,
          sessionId: actor.sid,
          reason: 'invalid_current_password',
        },
      });
      throw new UnauthorizedException({
        code: 'INVALID_CURRENT_PASSWORD',
        message: 'Current password is incorrect.',
      });
    }

    const isSameAsCurrent = await verifyPassword(user.passwordHash, dto.newPassword);
    if (isSameAsCurrent) {
      throw new BadRequestException({
        code: 'PASSWORD_SAME_AS_OLD',
        message: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
      });
    }

    const nextPasswordHash = await hashPassword(dto.newPassword);
    const now = new Date();

    const revokedOtherSessionsCount = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const current = await lockUserRow(tx, user.id);
        if (!current || current.status !== UserStatus.ACTIVE) {
          throw new ForbiddenException({
            code: 'ACCOUNT_LOCKED',
            message: 'This account is currently locked.',
          });
        }
        if (current.passwordHash !== user.passwordHash) {
          throw new ConflictException({
            code: 'CONCURRENT_PASSWORD_UPDATE',
            message: 'Mật khẩu vừa được thay đổi bởi một yêu cầu khác. Vui lòng thử lại.',
          });
        }

        await tx.user.update({
          where: { id: user.id },
          data: {
            passwordHash: nextPasswordHash,
            failedLoginCount: 0,
            lockedUntil: null,
          },
        });

        const revokedOtherSessions = await tx.loginSession.updateMany({
          where: {
            userId: user.id,
            id: { not: actor.sid },
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        await tx.refreshToken.updateMany({
          where: {
            loginSession: {
              userId: user.id,
              id: { not: actor.sid },
            },
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        await this.auditService.recordEvent(
          {
            userId: user.id,
            eventType: SecurityEventType.PASSWORD_CHANGED,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User ${user.id} changed password and revoked ${revokedOtherSessions.count} other session(s).`,
            metadata: {
              role: user.role,
              sessionId: actor.sid,
              revokedCount: revokedOtherSessions.count,
            },
          },
          tx,
        );

        return revokedOtherSessions.count;
      }),
    );

    return {
      changed: true,
      revokedOtherSessionsCount,
    };
  }
}
