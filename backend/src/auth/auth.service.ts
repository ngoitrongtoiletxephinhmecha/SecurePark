import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  Prisma,
  ReviewStatus,
  SecurityEventType,
  SecuritySeverity,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hashPassword, verifyPassword } from '../common/crypto/password-hash.util';
import { AuthenticatedUser, JwtAccessPayload } from '../common/types/auth-user.type';
import { normalizeEmail } from '../common/utils/normalization.util';
import { maskEmail } from '../common/utils/security-sanitizer.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext, SafeUserView, UsersService } from '../users/users.service';
import { AccountAccessService } from './account-access.service';
import { DEMO_ACCOUNT_EMAILS, DEMO_EXAMPLE_PASSWORD } from './demo-accounts';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { RegisterDto } from './dto/register.dto';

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

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly auditService: AuditService,
    private readonly accountAccess: AccountAccessService,
  ) {}

  async listDemoAccounts() {
    if (
      this.configService.get<string>('NODE_ENV') !== 'development' ||
      this.configService.get<string>('DEMO_ACCOUNTS_ENABLED') !== 'true'
    ) {
      return { accounts: [] };
    }
    const roles = [UserRole.ADMIN, UserRole.STAFF, UserRole.CUSTOMER];
    const seededAccounts = roles.map((role) => ({ role, email: DEMO_ACCOUNT_EMAILS[role] }));
    const activeAccounts = await this.prisma.user.findMany({
      where: { OR: seededAccounts, status: UserStatus.ACTIVE },
      select: { email: true },
    });
    const activeEmails = new Set(activeAccounts.map(({ email }) => email));
    const accounts = seededAccounts.filter(({ email }) => activeEmails.has(email));
    return {
      accounts,
      // Only the public sample password is available to the demo UI. A custom value remains private.
      examplePassword:
        accounts.length > 0 &&
        this.configService.get<string>('SEED_DEMO_PASSWORD') === DEMO_EXAMPLE_PASSWORD
          ? DEMO_EXAMPLE_PASSWORD
          : undefined,
    };
  }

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

    const { user, session } = await this.prisma
      .$transaction(async (tx) => {
        const createdUser = await tx.user.create({
          data: {
            id: userId,
            fullName: dto.fullName,
            email,
            passwordHash,
            phoneEncrypted,
            role: UserRole.CUSTOMER,
            status: UserStatus.ACTIVE,
            residentStatus: ReviewStatus.PENDING,
            requestedRoomCode: dto.roomCode,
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
      })
      .catch((error: unknown) => {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw new ConflictException({
            code: 'EMAIL_ALREADY_EXISTS',
            message: 'An account with this email already exists.',
          });
        }
        throw error;
      });

    this.accountAccess.startVerification(user.id);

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
  ): Promise<AuthResponsePayload> {
    const email = normalizeEmail(dto.email);
    const user = await this.prisma.user.findUnique({ where: { email } });

    const passwordValid = user ? await verifyPassword(user.passwordHash, dto.password) : false;
    if (!user || !passwordValid) {
      await this.auditService.recordEvent({
        userId: user?.id ?? null,
        eventType: SecurityEventType.LOGIN_FAILED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `Failed login attempt for ${maskEmail(email)}.`,
        metadata: {
          emailMasked: maskEmail(email),
          reason: user ? 'invalid_password' : 'unknown_email',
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

    const rawRefreshToken = this.generateOpaqueRefreshToken();
    const refreshTokenHash = this.hashToken(rawRefreshToken);
    const now = new Date();
    const refreshExpiresAt = new Date(now.getTime() + this.getRefreshTtlMs());
    const deviceLabel = this.resolveDeviceLabel(dto.deviceLabel, userAgent);

    const session = await this.prisma.$transaction(async (tx) => {
      // Serialize session creation with password resets and account locks.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR NO KEY UPDATE`;
      const current = await tx.user.findUnique({ where: { id: user.id } });
      if (
        !current ||
        current.status !== UserStatus.ACTIVE ||
        current.passwordHash !== user.passwordHash
      ) {
        throw new UnauthorizedException({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid email or password.',
        });
      }
      const createdSession = await tx.loginSession.create({
        data: {
          userId: user.id,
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
          userId: user.id,
          eventType: SecurityEventType.LOGIN_SUCCESS,
          severity: SecuritySeverity.INFO,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `User ${user.id} signed in successfully.`,
          metadata: {
            role: user.role,
            sessionId: createdSession.id,
          },
        },
        tx,
      );

      return createdSession;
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

  private async handleRefreshTokenReuse(
    loginSessionId: string,
    userId: string,
    context?: AuditContext,
  ): Promise<never> {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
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
    });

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

    const rotated = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id}::uuid FOR NO KEY UPDATE`;
      const sessions = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM login_sessions
        WHERE id = ${loginSession.id}::uuid AND revoked_at IS NULL AND expires_at > now()
        FOR UPDATE
      `;
      if (sessions.length === 0) {
        throw new UnauthorizedException({
          code: 'SESSION_EXPIRED',
          message: 'Session has expired or been revoked.',
        });
      }
      const updated = await tx.refreshToken.updateMany({
        where: {
          id: existingToken.id,
          usedAt: null,
          revokedAt: null,
        },
        data: { usedAt: now },
      });

      if (updated.count === 0) {
        return false;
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

      return true;
    });

    if (!rotated) {
      await this.handleRefreshTokenReuse(loginSession.id, user.id, context);
    }

    const accessToken = await this.signAccessToken({
      sub: user.id,
      sid: loginSession.id,
      role: user.role,
    });

    const safeUser = await this.usersService.toSafeUserView(user, context);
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
    await this.prisma.$transaction(async (tx) => {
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
    });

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
}
