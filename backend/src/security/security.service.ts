import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, SecurityEventType, SecuritySeverity } from '@prisma/client';
import { EncryptionService } from '../common/crypto/encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditContext } from '../users/users.service';
import { AuditService } from './audit.service';
import { DeviceAttestationService } from './device-attestation.service';
import { ListSecurityAlertsQueryDto } from './dto/list-security-alerts-query.dto';
import { ListSecurityLogsQueryDto } from './dto/list-security-logs-query.dto';
import { UpdateAlertStatusDto } from './dto/update-alert-status.dto';
import { RedisThrottlerStorage } from './redis-throttler.storage';

@Injectable()
export class SecurityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly encryptionService: EncryptionService,
    private readonly redisThrottlerStorage: RedisThrottlerStorage,
    private readonly attestationService: DeviceAttestationService,
  ) {}

  private buildDateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    if (!from && !to) {
      return undefined;
    }
    const filter: Prisma.DateTimeFilter = {};
    if (from) {
      filter.gte = new Date(from);
    }
    if (to) {
      filter.lte = new Date(to);
    }
    if (filter.gte && filter.lte && filter.gte > filter.lte) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: '"from" timestamp must be earlier than or equal to "to".',
      });
    }
    return filter;
  }

  async listLogs(query: ListSecurityLogsQueryDto) {
    const where: Prisma.SecurityLogWhereInput = {};
    if (query.eventType) {
      where.eventType = query.eventType;
    }
    if (query.severity) {
      where.severity = query.severity;
    }
    if (query.userId) {
      where.userId = query.userId;
    }

    const createdAtFilter = this.buildDateRange(query.from, query.to);
    if (createdAtFilter) {
      where.createdAt = createdAtFilter;
    }

    if (query.search && query.search.trim().length > 0) {
      const term = query.search.trim();
      where.OR = [
        { description: { contains: term, mode: 'insensitive' } },
        { requestId: { contains: term, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [total, logs] = await Promise.all([
      this.prisma.securityLog.count({ where }),
      this.prisma.securityLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              role: true,
            },
          },
        },
      }),
    ]);

    return {
      data: logs,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async listAlerts(query: ListSecurityAlertsQueryDto) {
    const where: Prisma.SecurityAlertWhereInput = {};
    if (query.status) {
      where.status = query.status;
    }
    if (query.severity) {
      where.severity = query.severity;
    }
    if (query.alertType) {
      where.alertType = query.alertType;
    }

    const lastSeenFilter = this.buildDateRange(query.from, query.to);
    if (lastSeenFilter) {
      where.lastSeenAt = lastSeenFilter;
    }

    const skip = (query.page - 1) * query.limit;
    const [total, alerts] = await Promise.all([
      this.prisma.securityAlert.count({ where }),
      this.prisma.securityAlert.findMany({
        where,
        orderBy: [{ lastSeenAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          handledBy: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      }),
    ]);

    return {
      data: alerts,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async updateAlertStatus(
    alertId: string,
    dto: UpdateAlertStatusDto,
    adminUserId: string,
    context?: AuditContext,
  ) {
    const existing = await this.prisma.securityAlert.findUnique({ where: { id: alertId } });
    if (!existing) {
      throw new NotFoundException({
        code: 'ALERT_NOT_FOUND',
        message: 'Security alert not found.',
      });
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      const alert = await tx.securityAlert.update({
        where: { id: alertId },
        data: {
          status: dto.status,
          handledById: adminUserId,
          handledAt: now,
          resolutionNote: dto.resolutionNote ?? existing.resolutionNote,
        },
        include: {
          handledBy: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      });

      await this.auditService.recordEvent(
        {
          userId: adminUserId,
          eventType: SecurityEventType.ALERT_STATUS_CHANGED,
          severity: SecuritySeverity.INFO,
          ipAddress: context?.ipAddress,
          requestId: context?.requestId,
          description: `Admin ${adminUserId} updated alert ${alertId} status from ${existing.status} to ${dto.status}.`,
          metadata: {
            alertId,
            newStatus: dto.status,
          },
        },
        tx,
      );

      return alert;
    });

    return updated;
  }

  /**
   * Inspects PostgreSQL system catalogs (`pg_roles`, `pg_class`, `pg_policies`) to verify
   * that Row-Level Security and the non-bypass `securepark_app` role are active in the database.
   */
  async getRlsStatus() {
    const [roles, tables, policies] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{ rolname: string; rolsuper: boolean; rolbypassrls: boolean }>
      >`
        SELECT rolname, rolsuper, rolbypassrls
        FROM pg_roles
        WHERE rolname = 'securepark_app'
      `,
      this.prisma.$queryRaw<
        Array<{ relname: string; rls_enabled: boolean; rls_forced: boolean }>
      >`
        SELECT c.relname, c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relname IN ('vehicles', 'parking_sessions', 'login_sessions')
        ORDER BY c.relname ASC
      `,
      this.prisma.$queryRaw<
        Array<{ tablename: string; policyname: string; cmd: string; roles: string[] }>
      >`
        SELECT tablename, policyname, cmd, roles::text[] AS roles
        FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename IN ('vehicles', 'parking_sessions', 'login_sessions')
        ORDER BY tablename ASC, policyname ASC
      `,
    ]);

    const appRole = roles[0] ?? null;
    const allTablesEnabled =
      tables.length === 3 && tables.every((t) => Boolean(t.rls_enabled));

    return {
      active: Boolean(appRole && !appRole.rolsuper && !appRole.rolbypassrls && allTablesEnabled),
      appRole: appRole
        ? {
            name: appRole.rolname,
            isSuperuser: appRole.rolsuper,
            canBypassRls: appRole.rolbypassrls,
          }
        : null,
      tables: tables.map((t) => ({
        table: t.relname,
        rlsEnabled: t.rls_enabled,
        rlsForced: t.rls_forced,
      })),
      policies: policies.map((p) => ({
        table: p.tablename,
        name: p.policyname,
        command: p.cmd,
        roles: p.roles,
      })),
    };
  }

  /**
   * Returns a live enterprise security posture snapshot: AES-256-GCM keyring health,
   * distributed Redis vs in-memory rate-limit backend, and server-side attestation mode.
   */
  getSecurityPosture() {
    return {
      encryption: this.encryptionService.getKeyRingPosture(),
      rateLimiting: this.redisThrottlerStorage.getBackendStatus(),
      attestation: {
        mode: this.attestationService.getMode(),
        supportedProviders: ['PLAY_INTEGRITY', 'APP_ATTEST', 'DEV_SELF_ATTESTED'],
      },
    };
  }

  /**
   * Zero-downtime AES-256-GCM key rotation: re-encrypts all `phoneEncrypted` and
   * `totpSecretEncrypted` fields encrypted with older keys to the currently active `AES_ACTIVE_KEY_ID`.
   */
  async rotateEncryptionKey(adminUserId: string, context?: AuditContext) {
    const activeKeyId = this.encryptionService.getActiveKeyId();
    const users = await this.prisma.user.findMany({
      where: {
        OR: [{ phoneEncrypted: { not: null } }, { totpSecretEncrypted: { not: null } }],
      },
      select: {
        id: true,
        phoneEncrypted: true,
        totpSecretEncrypted: true,
      },
    });

    let rotatedPhones = 0;
    let rotatedTotpSecrets = 0;
    let skippedRecords = 0;

    for (const user of users) {
      const updateData: Prisma.UserUpdateInput = {};

      if (user.phoneEncrypted) {
        const res = this.encryptionService.reEncryptToActiveKey(
          user.phoneEncrypted,
          `user:${user.id}:phone`,
        );
        if (res.rotated) {
          updateData.phoneEncrypted = res.payload;
          rotatedPhones += 1;
        } else {
          skippedRecords += 1;
        }
      }

      if (user.totpSecretEncrypted) {
        const res = this.encryptionService.reEncryptToActiveKey(
          user.totpSecretEncrypted,
          `user:${user.id}:totp`,
        );
        if (res.rotated) {
          updateData.totpSecretEncrypted = res.payload;
          rotatedTotpSecrets += 1;
        } else {
          skippedRecords += 1;
        }
      }

      if (Object.keys(updateData).length > 0) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: updateData,
        });
      }
    }

    await this.auditService.recordEvent({
      userId: adminUserId,
      eventType: SecurityEventType.ALERT_STATUS_CHANGED,
      severity: SecuritySeverity.INFO,
      ipAddress: context?.ipAddress,
      requestId: context?.requestId,
      description: `Admin ${adminUserId} rotated encrypted user fields to AES key "${activeKeyId}" (phones=${rotatedPhones}, totp=${rotatedTotpSecrets}).`,
      metadata: {
        keyId: activeKeyId,
        reason: `ROTATED_PHONES_${rotatedPhones}_TOTP_${rotatedTotpSecrets}`,
      },
    });

    return {
      activeKeyId,
      scannedUsers: users.length,
      rotatedPhones,
      rotatedTotpSecrets,
      skippedRecords,
    };
  }
}
