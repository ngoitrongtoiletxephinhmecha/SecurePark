import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { UserStatus } from '@prisma/client';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { AuthenticatedUser, JwtAccessPayload } from '../../common/types/auth-user.type';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor(
    configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      issuer: configService.get<string>('JWT_ISSUER', 'securepark-api'),
      audience: configService.get<string>('JWT_AUDIENCE', 'securepark-mobile'),
    });
  }

  async validate(payload: JwtAccessPayload): Promise<AuthenticatedUser> {
    if (!payload?.sub || !payload?.sid) {
      throw new UnauthorizedException({
        code: 'INVALID_TOKEN_CLAIMS',
        message: 'Access token is missing required claims.',
      });
    }

    const session = await this.prisma.loginSession.findUnique({
      where: { id: payload.sid },
      include: { user: true },
    });

    const now = new Date();
    if (!session || session.userId !== payload.sub) {
      throw new UnauthorizedException({
        code: 'SESSION_NOT_FOUND',
        message: 'Login session is invalid.',
      });
    }

    if (session.revokedAt !== null || session.expiresAt <= now) {
      throw new UnauthorizedException({
        code: 'SESSION_REVOKED',
        message: 'Session has expired or been revoked.',
      });
    }

    if (session.user.status === UserStatus.LOCKED) {
      throw new UnauthorizedException({
        code: 'ACCOUNT_LOCKED',
        message: 'Account has been locked.',
      });
    }

    // Throttle lastSeenAt updates to avoid extra writes on rapid sequential calls.
    if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
      void this.prisma.loginSession
        .update({
          where: { id: session.id },
          data: { lastSeenAt: now },
        })
        .catch(() => undefined);
    }

    return {
      userId: session.user.id,
      sid: session.id,
      role: session.user.role,
      email: session.user.email,
      fullName: session.user.fullName,
      residentStatus: session.user.residentStatus,
    };
  }
}
