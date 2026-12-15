import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { SecurityEventType, SecuritySeverity, UserRole } from '@prisma/client';
import {
  lockLoginSessionRow,
  lockUserRow,
  runWithLockRetry,
} from '../common/database/row-lock.util';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../security/audit.service';
import { AuditContext } from '../users/users.service';

@Injectable()
export class SessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listOwnSessions(userId: string, currentSid: string, role: UserRole = UserRole.CUSTOMER) {
    const now = new Date();
    const sessions = await this.prisma.runWithRlsContext({ userId, role }, (tx) =>
      tx.loginSession.findMany({
        where: { userId },
        orderBy: { lastSeenAt: 'desc' },
        take: 50,
      }),
    );

    return sessions.map((session) => ({
      id: session.id,
      deviceLabel: session.deviceLabel,
      createdAt: session.createdAt,
      lastSeenAt: session.lastSeenAt,
      expiresAt: session.expiresAt,
      revokedAt: session.revokedAt,
      isCurrent: session.id === currentSid,
      isActive: session.revokedAt === null && session.expiresAt > now,
    }));
  }

  async revokeOwnSession(
    userId: string,
    sessionId: string,
    context?: AuditContext,
  ): Promise<{ revoked: boolean; sessionId: string }> {
    const session = await this.prisma.loginSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) {
      throw new NotFoundException({
        code: 'SESSION_NOT_FOUND',
        message: 'Login session not found.',
      });
    }

    if (session.userId !== userId) {
      await this.auditService.recordEvent({
        userId,
        eventType: SecurityEventType.ACCESS_DENIED,
        severity: SecuritySeverity.WARNING,
        ipAddress: context?.ipAddress,
        requestId: context?.requestId,
        description: `User ${userId} attempted to revoke session ${sessionId} owned by another account.`,
        metadata: {
          sessionId,
          targetUserId: session.userId,
        },
      });
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'You do not have permission to revoke this session.',
      });
    }

    const now = new Date();
    await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await lockUserRow(tx, userId);
        const lockedSession = await lockLoginSessionRow(tx, sessionId);

        if (lockedSession && lockedSession.revokedAt === null) {
          await tx.loginSession.update({
            where: { id: sessionId },
            data: { revokedAt: now },
          });
        }

        await tx.refreshToken.updateMany({
          where: { loginSessionId: sessionId, revokedAt: null },
          data: { revokedAt: now },
        });

        await this.auditService.recordEvent(
          {
            userId,
            eventType: SecurityEventType.SESSION_REVOKED,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User revoked login session ${sessionId}.`,
            metadata: { sessionId },
          },
          tx,
        );
      }),
    );

    return { revoked: true, sessionId };
  }

  async revokeAllOwnSessions(
    userId: string,
    currentSid: string,
    keepCurrent: boolean,
    context?: AuditContext,
  ): Promise<{ revokedCount: number }> {
    const now = new Date();
    const sessionWhere = keepCurrent
      ? { userId, revokedAt: null, id: { not: currentSid } }
      : { userId, revokedAt: null };

    const revokedCount = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await lockUserRow(tx, userId);

        const updated = await tx.loginSession.updateMany({
          where: sessionWhere,
          data: { revokedAt: now },
        });

        await tx.refreshToken.updateMany({
          where: {
            revokedAt: null,
            loginSession: keepCurrent ? { userId, id: { not: currentSid } } : { userId },
          },
          data: { revokedAt: now },
        });

        await this.auditService.recordEvent(
          {
            userId,
            eventType: SecurityEventType.ALL_SESSIONS_REVOKED,
            severity: SecuritySeverity.INFO,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `User revoked all login sessions (keepCurrent=${keepCurrent}, count=${updated.count}).`,
            metadata: {
              revokedCount: updated.count,
            },
          },
          tx,
        );

        return updated.count;
      }),
    );

    return { revokedCount };
  }

  async adminRevokeUserSessions(
    targetUserId: string,
    adminUserId: string,
    context?: AuditContext,
  ): Promise<{ targetUserId: string; revokedCount: number }> {
    const targetUser = await this.prisma.user.findUnique({ where: { id: targetUserId } });
    if (!targetUser) {
      throw new NotFoundException({ code: 'USER_NOT_FOUND', message: 'User not found.' });
    }

    const now = new Date();
    const revokedCount = await runWithLockRetry(() =>
      this.prisma.$transaction(async (tx) => {
        await lockUserRow(tx, targetUserId);

        const updated = await tx.loginSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: now },
        });

        await tx.refreshToken.updateMany({
          where: {
            loginSession: { userId: targetUserId },
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        await this.auditService.recordEvent(
          {
            userId: adminUserId,
            eventType: SecurityEventType.ALL_SESSIONS_REVOKED,
            severity: SecuritySeverity.HIGH,
            ipAddress: context?.ipAddress,
            requestId: context?.requestId,
            description: `Admin ${adminUserId} revoked all sessions for account ${targetUserId}.`,
            metadata: {
              targetUserId,
              revokedCount: updated.count,
            },
          },
          tx,
        );

        return updated.count;
      }),
    );

    return { targetUserId, revokedCount };
  }
}
